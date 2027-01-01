package jobs

import (
	"context"
	"errors"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/guardian"
)

// Erasing removes people and players inside one transaction.
type Erasing struct {
	Tx    pgx.Tx
	Q     *db.Queries
	Queue *Client
	Rules guardian.Rules
}

// LockAccount locks a player's own account in the order every change uses: the request,
// the guardian, the player, the account. The card comes after that.
func LockAccount(ctx context.Context, q *db.Queries, id uuid.UUID) (db.PlayerAccount, error) {
	a, err := q.PlayerAccount(ctx, id)
	if err != nil {
		return a, err
	}
	people := []uuid.UUID{id}
	if a.GuardianID == nil {
		if _, err := q.LockOldRequestOfAccount(ctx, id); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return a, err
		}
	} else {
		people = []uuid.UUID{*a.GuardianID, id}
	}
	for _, p := range people {
		if _, err := q.LockUser(ctx, p); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return a, err
		}
	}
	return q.LockPlayerAccount(ctx, id) // it may have been approved or erased while we waited
}

// Account erases a player's own account with the card and everything on it, whether it
// ever opened or not.
func (e Erasing) Account(ctx context.Context, id uuid.UUID) error {
	a, err := LockAccount(ctx, e.Q, id)
	if err != nil {
		return err
	}
	reported, err := e.Q.HasReported(ctx, id)
	if err != nil {
		return err
	}
	if !reported && (a.GuardianID == nil || len(a.Held) > 0) { // never opened: nothing that must stay points at it
		if err := e.forgetPhone(ctx, id); err != nil {
			return err
		}
		return e.Q.DeleteUser(ctx, id)
	}
	card, err := e.Q.CardOfAccount(ctx, id)
	if err == nil {
		err = e.Player(ctx, card)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err := e.Q.ForgetPlayerAccount(ctx, id); err != nil {
		return err
	}
	return e.User(ctx, id)
}

// Refuse ends an approval that waited for a reviewer. The guardian's account goes too if
// this approval made it and nothing else is under it. Otherwise it needs a call for every
// child it adds from now on. Both phones are remembered for a while: the next approval with one
// of them waits for a reviewer as well.
func (e Erasing) Refuse(ctx context.Context, a db.PlayerAccount) error {
	people, err := e.Q.UsersByID(ctx, []uuid.UUID{a.ID, *a.GuardianID})
	if err != nil {
		return err
	}
	for _, u := range people {
		if u.Phone == nil {
			continue
		}
		if err := e.Q.Mark(ctx, db.MarkParams{Kind: "refused", PhoneHash: e.Rules.HidePhone(*u.Phone)}); err != nil {
			return err
		}
	}
	if err := e.Account(ctx, a.ID); err != nil {
		return err
	}
	empty, err := e.Q.HasNothingLeft(ctx, db.HasNothingLeftParams{Who: *a.GuardianID, ApprovedAt: *a.ApprovedAt})
	if err != nil {
		return err
	}
	if empty {
		return e.User(ctx, *a.GuardianID)
	}
	if err := e.Q.RefuseUser(ctx, db.RefuseUserParams{ID: *a.GuardianID, ApprovedAt: *a.ApprovedAt}); err != nil {
		return err
	}
	if _, err := e.Q.LockPlayersOf(ctx, *a.GuardianID); err != nil {
		return err
	}
	cards, err := e.Q.ReviewAgain(ctx, *a.GuardianID) // changed and published while the approval waited
	if err != nil {
		return err
	}
	for _, card := range cards {
		if err := RecheckInvitations(ctx, e.Q, &card); err != nil {
			return err
		}
	}
	return e.Q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "account_refused"})
}

// User forgets who a person was. Their players must be erased first.
func (e Erasing) User(ctx context.Context, id uuid.UUID) error {
	if err := e.forgetPhone(ctx, id); err != nil {
		return err
	}
	for _, forget := range []func(context.Context, uuid.UUID) error{
		e.Q.DeleteUserSessions, e.Q.DeletePasskeysOf, e.Q.DeletePasskeyCode, e.Q.DeleteBlocksOf, e.Q.ForgetReportNotes, e.Q.DeleteKeysOf, e.Q.EraseUser,
	} {
		if err := forget(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

// forgetPhone leaves only a mark for an account that a reviewer stopped, so that erasing
// it and signing up again isn't a way back in.
func (e Erasing) forgetPhone(ctx context.Context, id uuid.UUID) error {
	users, err := e.Q.UsersByID(ctx, []uuid.UUID{id})
	if err != nil || len(users) == 0 || users[0].Phone == nil {
		return err
	}
	if users[0].SuspendedAt != nil {
		if err := e.Q.Mark(ctx, db.MarkParams{Kind: "suspended", PhoneHash: e.Rules.HidePhone(*users[0].Phone)}); err != nil {
			return err
		}
	}
	return e.Q.ForgetCodes(ctx, *users[0].Phone)
}

// Player deletes the card with everything attached, after telling the club that any
// trial they expected is off.
func (e Erasing) Player(ctx context.Context, p db.Player) error {
	if err := e.EndConsent(ctx, p, "show_profile"); err != nil {
		return err
	}
	if _, err := e.Q.DeletePlayer(ctx, p.ID); err != nil {
		return err
	}
	_, err := e.Queue.InsertTx(ctx, e.Tx, EraseFiles{Prefix: PlayerPrefix(p.ID)}, nil)
	return err
}

// EndConsent withdraws one yes. Without show_profile the card is hidden, its invitations
// are called off and its clips erased.
func (e Erasing) EndConsent(ctx context.Context, p db.Player, kind string) error {
	if _, err := e.Q.WithdrawConsent(ctx, db.WithdrawConsentParams{PlayerID: p.ID, Kind: kind}); err != nil {
		return err
	}
	if kind != "show_profile" {
		return nil
	}
	if _, err := e.Q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: "draft", FromStatus: []string{"in_review", "published"}}); err != nil {
		return err
	}
	videos, err := e.Q.DeleteVideosOfPlayer(ctx, p.ID)
	if err != nil {
		return err
	}
	// One by one, not the player's whole folder: an erasure that is tried again
	// late must not touch clips added after a new yes.
	for _, v := range videos {
		if _, err := e.Queue.InsertTx(ctx, e.Tx, EraseFiles{Prefix: VideoPrefix(p.ID, v)}, nil); err != nil {
			return err
		}
	}
	return RecheckInvitations(ctx, e.Q, &p.ID)
}
