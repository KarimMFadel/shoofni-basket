package jobs

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"scouting/internal/db"
	"scouting/internal/guardian"
)

// Sender delivers messages to phones. SMS or WhatsApp goes behind this. What its errors say
// is never logged or stored, because a provider's answer may repeat the phone and the text.
type Sender interface {
	// SendCode sends a code to sign in (login), to open a player's account (signup)
	// or to approve one as the guardian (approve), in Arabic (ar) or English (en).
	SendCode(ctx context.Context, purpose, phone, language, code string) error
	SendText(ctx context.Context, phone, text string) error
}

var (
	errNotSent = errors.New("the message was not accepted")
	errTooSlow = errors.New("the message was not accepted in time")
)

// SendError is all that may be written down about a message that didn't leave.
func SendError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, context.DeadlineExceeded):
		return errTooSlow
	}
	return errNotSent
}

// MessageGuardian sends one message about a player's account. It carries ids only,
// because finished jobs stay in the database for a while.
type MessageGuardian struct {
	Message     string    `json:"message"`    // ask, remind or confirmed
	RequestID   uuid.UUID `json:"request_id"` // for ask and remind
	LinkVersion int32     `json:"link_version"`
	AccountID   uuid.UUID `json:"account_id"` // for confirmed
	QueuedAt    time.Time `json:"queued_at"`  // for ask and remind
}

func (MessageGuardian) Kind() string { return "message_guardian" }

// 14 tries take about a day.
func (MessageGuardian) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: 14, Queue: messageQueue}
}

// Two messages that waited for the provider together don't both go out.
const apart = 30 * time.Minute

type messageGuardian struct {
	river.WorkerDefaults[MessageGuardian]
	Deps
}

func (w *messageGuardian) NextRetry(job *river.Job[MessageGuardian]) time.Time {
	return time.Now().Add(waitAfter(job.Attempt))
}

func (w *messageGuardian) Work(ctx context.Context, job *river.Job[MessageGuardian]) error {
	q, a := db.New(w.Pool), job.Args
	var phone, text string
	givenUp := func() error { // the player no longer reads that a message is on its way
		if a.Message == guardian.Confirmed {
			return nil
		}
		return q.MessageGivenUp(ctx, db.MessageGivenUpParams{ID: a.RequestID, QueuedAt: a.QueuedAt})
	}
	if a.Message == guardian.Confirmed {
		r, err := q.ApprovedAccount(ctx, a.AccountID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // withdrawn in the meantime
		}
		if err != nil {
			return err
		}
		phone, text = r.GuardianPhone, guardian.Text(a.Message, r.Language, r.Name, w.Guardian.Site)
	} else {
		r, err := q.GuardianRequest(ctx, a.RequestID)
		if errors.Is(err, pgx.ErrNoRows) || err == nil && r.GuardianRequest.LinkVersion != a.LinkVersion {
			return nil // answered, or the phone was corrected
		}
		if err != nil {
			return err
		}
		if last := r.GuardianRequest.LastMessageAt; last != nil && time.Since(*last) < apart {
			return givenUp()
		}
		sent, _ := w.Guardian.Links(a.RequestID, a.LinkVersion)
		phone, text = r.GuardianRequest.GuardianPhone, guardian.Text(a.Message, r.GuardianRequest.Language, r.Name, w.Guardian.URL(sent))
	}
	soon, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := SendError(w.Sender.SendText(soon, phone, text)); err != nil {
		if job.Attempt >= job.MaxAttempts {
			w.Log.ErrorContext(ctx, "a message to a guardian was given up", "message", a.Message, "job", job.ID)
			return errors.Join(err, givenUp())
		}
		return err
	}
	if a.Message != guardian.Confirmed {
		if err := q.MessageLeft(ctx, db.MessageLeftParams{ID: a.RequestID, LinkVersion: a.LinkVersion}); err != nil {
			w.Log.ErrorContext(ctx, "a message left, but its time was not saved", "error", err) // trying again would send it twice
		}
	}
	return nil
}

// AskGuardian sends the request's link to the guardian's phone, unless one of the
// limits is reached or that phone declined. It says whether it did, and never why not.
func AskGuardian(ctx context.Context, tx pgx.Tx, q *db.Queries, queue *Client, rules guardian.Rules, r db.GuardianRequest, playerPhone, kind string) (bool, error) {
	if int(r.Messages) >= rules.PerRequest {
		return false, nil
	}
	// The limit holds across players who name this phone at the same moment.
	if err := q.LockPhone(ctx, r.GuardianPhone); err != nil {
		return false, err
	}
	to, by := rules.HidePhone(r.GuardianPhone), rules.HidePhone(playerPhone)
	for _, limit := range []struct {
		kind       string
		hash       []byte
		most, days int
	}{
		{"declined", to, 1, rules.DeclinedDays},
		{"declined_pair", rules.HidePair(playerPhone, r.GuardianPhone), 1, rules.DeclinedDays},
		{"asked", to, rules.PerPhone, 7},
		{"asked_by", by, rules.PerPlayer, 7},
	} {
		n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: limit.kind, PhoneHash: limit.hash, Days: int32(limit.days)})
		if err != nil || int(n) >= limit.most {
			return false, err
		}
	}
	if err := q.Mark(ctx, db.MarkParams{Kind: "asked", PhoneHash: to}); err != nil {
		return false, err
	}
	if err := q.Mark(ctx, db.MarkParams{Kind: "asked_by", PhoneHash: by}); err != nil {
		return false, err
	}
	queued, err := q.CountMessage(ctx, r.ID)
	if err != nil {
		return false, err
	}
	_, err = queue.InsertTx(ctx, tx, MessageGuardian{Message: kind, RequestID: r.ID, LinkVersion: r.LinkVersion, QueuedAt: queued}, nil)
	return err == nil, err
}

// RenewLinks makes the links of open requests match the key. Run it at start: after a
// new LINK_KEY the links that are out there stop working, and the player shares a new one.
func RenewLinks(ctx context.Context, pool *pgxpool.Pool, rules guardian.Rules) error {
	return db.InTx(ctx, pool, uuid.Nil(), func(_ pgx.Tx, q *db.Queries) error {
		rows, err := q.RequestLinks(ctx)
		if err != nil {
			return err
		}
		for _, r := range rows {
			sent, shared := rules.Links(r.ID, r.LinkVersion)
			if bytes.Equal(r.SentHash, guardian.HashLink(sent)) && bytes.Equal(r.SharedHash, guardian.HashLink(shared)) {
				continue
			}
			if err := q.SetRequestLinks(ctx, db.SetRequestLinksParams{ID: r.ID, SentHash: guardian.HashLink(sent), SharedHash: guardian.HashLink(shared)}); err != nil {
				return err
			}
		}
		return nil
	})
}

// accounts looks after players' own accounts, each in its own transaction, so that one
// that fails holds up none of the others.
func (w *cleanUp) accounts(ctx context.Context) error {
	q := db.New(w.Pool)
	err := errors.Join(
		w.each(ctx, func(ctx context.Context, after uuid.UUID) ([]uuid.UUID, error) {
			return q.ExpiredAccounts(ctx, db.ExpiredAccountsParams{Days: int32(w.Guardian.EndedDays), After: after})
		}, func(e Erasing, id uuid.UUID) error {
			r, err := e.Q.LockOldRequestOfAccount(ctx, id)
			if err != nil || r.ExpiresAt.After(time.Now()) {
				return err
			}
			if until, err := e.Q.WaitsUntil(ctx, db.WaitsUntilParams{Days: int32(w.Guardian.EndedDays), AccountID: id}); err != nil || until.After(time.Now()) {
				return err
			}
			return e.Account(ctx, id)
		}),
		w.each(ctx, func(ctx context.Context, after uuid.UUID) ([]uuid.UUID, error) {
			return q.AccountsHeldTooLong(ctx, db.AccountsHeldTooLongParams{Days: int32(w.Guardian.HeldDays), After: after})
		}, func(e Erasing, id uuid.UUID) error {
			a, err := LockAccount(ctx, e.Q, id)
			if err != nil || len(a.Held) == 0 { // a reviewer was faster
				return err
			}
			return e.Refuse(ctx, a)
		}),
		w.each(ctx, func(ctx context.Context, after uuid.UUID) ([]uuid.UUID, error) {
			return q.AccountsLongEnded(ctx, db.AccountsLongEndedParams{Days: int32(w.Guardian.EndedDays), After: after})
		}, func(e Erasing, id uuid.UUID) error {
			a, err := LockAccount(ctx, e.Q, id)
			if err != nil {
				return err
			}
			// Again under the lock: the guardian may have agreed anew.
			if ended, err := e.Q.IsLongEnded(ctx, db.IsLongEndedParams{AccountID: id, Days: int32(w.Guardian.EndedDays)}); err != nil || !ended {
				return err
			}
			birth, err := e.Q.BirthOf(ctx, id)
			if err != nil {
				return err
			}
			if a.GuardianID != nil && *a.GuardianID != id && guardian.Under18(birth) {
				if err := e.Q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "player_account_erased"}); err != nil {
					return err
				}
			}
			return e.Account(ctx, id)
		}),
		w.each(ctx, q.AccountsTurned18, func(e Erasing, id uuid.UUID) error {
			a, err := LockAccount(ctx, e.Q, id)
			if err != nil {
				return err
			}
			return e.Turned18(ctx, a)
		}),
		w.each(ctx, q.CardsTurned18, func(e Erasing, id uuid.UUID) error {
			if _, err := e.Q.LockPlayer(ctx, id); err != nil {
				return err
			}
			guardian, err := e.Q.CardTold18(ctx, id)
			if err != nil {
				return err
			}
			if err := e.Q.EndCardConsents(ctx, id); err != nil {
				return err
			}
			if err := RecheckInvitations(ctx, e.Q, &id); err != nil {
				return err
			}
			return e.Q.InsertNotification(ctx, db.InsertNotificationParams{UserID: guardian, Kind: "card_turned_18", PlayerID: &id})
		}),
		w.each(ctx, func(ctx context.Context, after uuid.UUID) ([]uuid.UUID, error) {
			return q.CardsLongEnded(ctx, db.CardsLongEndedParams{Days: int32(w.Guardian.EndedDays), After: after})
		}, func(e Erasing, id uuid.UUID) error {
			p, err := e.Q.LockPlayer(ctx, id)
			if err != nil {
				return err
			}
			return e.Player(ctx, p)
		}),
		w.each(ctx, q.AccountsToRemind, func(e Erasing, id uuid.UUID) error { return w.remind(ctx, e, id) }),
	)
	alone, failed := q.CountHeldWithoutReviewer(ctx)
	if alone > 0 {
		w.Log.ErrorContext(ctx, "approvals wait that no reviewer may decide. Add a reviewer", "approvals", alone)
	}
	return errors.Join(err, failed)
}

// each goes through accounts in the order of their ids, a hundred at a time.
func (w *cleanUp) each(ctx context.Context, next func(context.Context, uuid.UUID) ([]uuid.UUID, error), do func(Erasing, uuid.UUID) error) error {
	var failed error
	after := uuid.Nil()
	for {
		ids, err := next(ctx, after)
		if err != nil || len(ids) == 0 {
			return errors.Join(failed, err)
		}
		for _, id := range ids {
			after = id
			err := db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
				return do(Erasing{tx, q, river.ClientFromContext[pgx.Tx](ctx), w.Guardian}, id)
			})
			if err != nil && !errors.Is(err, pgx.ErrNoRows) { // no rows: it went in the meantime
				failed = errors.Join(failed, fmt.Errorf("account %s: %w", id, err))
			}
		}
	}
}

func (w *cleanUp) remind(ctx context.Context, e Erasing, account uuid.UUID) error {
	r, err := e.Q.RequestOfAccount(ctx, account)
	if err != nil {
		return err
	}
	if err := e.Q.LockPhone(ctx, r.GuardianPhone); err != nil {
		return err
	}
	if r, err = e.Q.LockRequestOfAccount(ctx, account); err != nil {
		return err
	}
	if n, err := e.Q.Reminded(ctx, r.ID); err != nil || n == 0 {
		return err
	}
	users, err := e.Q.UsersByID(ctx, []uuid.UUID{account})
	if err != nil || len(users) == 0 || users[0].Phone == nil {
		return err
	}
	_, err = AskGuardian(ctx, e.Tx, e.Q, e.Queue, e.Rules, r, *users[0].Phone, guardian.Remind)
	return err
}
