package jobs

import (
	"context"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"

	"scouting/internal/db"
	"scouting/internal/guardian"
)

// Sender delivers messages to phones. SMS or WhatsApp goes behind this.
type Sender interface {
	// SendCode sends a code to sign in (login), to open a player's account (signup)
	// or to approve one as the guardian (approve), in Arabic (ar) or English (en).
	SendCode(ctx context.Context, purpose, phone, language, code string) error
	SendText(ctx context.Context, phone, text string) error
}

// MessageGuardian sends one message about a player's account. It carries ids only,
// because finished jobs stay in the database for a while.
type MessageGuardian struct {
	Message     string    `json:"message"`    // ask, remind or confirmed
	RequestID   uuid.UUID `json:"request_id"` // for ask and remind
	LinkVersion int32     `json:"link_version"`
	AccountID   uuid.UUID `json:"account_id"` // for confirmed
}

func (MessageGuardian) Kind() string { return "message_guardian" }

func (MessageGuardian) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 5} }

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
		sent, _ := w.Guardian.Links(a.RequestID, a.LinkVersion)
		phone, text = r.GuardianRequest.GuardianPhone, guardian.Text(a.Message, r.GuardianRequest.Language, r.Name, w.Guardian.URL(sent))
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return w.Sender.SendText(ctx, phone, text)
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
	if err := q.CountMessage(ctx, r.ID); err != nil {
		return false, err
	}
	_, err := queue.InsertTx(ctx, tx, MessageGuardian{Message: kind, RequestID: r.ID, LinkVersion: r.LinkVersion}, nil)
	return err == nil, err
}

// EraseWaiting removes an account that never opened, with every trace of its phones.
func EraseWaiting(ctx context.Context, q *db.Queries, account uuid.UUID, playerPhone, guardianPhone string) error {
	if err := q.ForgetCodes(ctx, playerPhone); err != nil {
		return err
	}
	if err := q.ForgetApprovalCodes(ctx, guardianPhone); err != nil {
		return err
	}
	return q.DeleteUser(ctx, account)
}

// waitingAccounts reminds guardians once and erases the accounts nobody approved in time.
func (w *cleanUp) waitingAccounts(ctx context.Context, tx pgx.Tx, q *db.Queries) error {
	expired, err := q.ExpiredRequests(ctx)
	if err != nil {
		return err
	}
	for _, r := range expired {
		if err := EraseWaiting(ctx, q, r.AccountID, r.Phone, r.GuardianPhone); err != nil {
			return err
		}
	}
	due, err := q.RequestsToRemind(ctx)
	if err != nil {
		return err
	}
	for _, r := range due {
		if _, err := AskGuardian(ctx, tx, q, river.ClientFromContext[pgx.Tx](ctx), w.Guardian, r.GuardianRequest, r.PlayerPhone, guardian.Remind); err != nil {
			return err
		}
	}
	return q.DeleteOldMarks(ctx, int32(w.Guardian.DeclinedDays))
}
