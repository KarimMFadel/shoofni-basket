package jobs

import (
	"context"
	"errors"
	"time"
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
	if err := e.markUnder18(ctx, id); err != nil {
		return err
	}
	if err := e.AccountsUnder(ctx, id); err != nil { // an adult player may answer for others
		return err
	}
	named, err := e.Q.StillNamed(ctx, id)
	if err != nil {
		return err
	}
	card, err := e.Q.CardOfAccount(ctx, id) // also while it waits, if it was open before
	hasCard := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if !named && !hasCard && (a.GuardianID == nil || len(a.Held) > 0) { // never opened: nothing that must stay points at it
		if err := e.forgetPhone(ctx, id); err != nil {
			return err
		}
		if err := e.Q.ForgetPlayerAccount(ctx, id); err != nil { // first, as an adult's points back at the user
			return err
		}
		return e.Q.DeleteUser(ctx, id)
	}
	if hasCard {
		if err := e.Player(ctx, card); err != nil {
			return err
		}
	}
	if err := e.Q.ForgetPlayerAccount(ctx, id); err != nil {
		return err
	}
	return e.User(ctx, id)
}

// AccountsUnder ends the accounts of the players a guardian answers for, before the guardian goes.
func (e Erasing) AccountsUnder(ctx context.Context, guardian uuid.UUID) error {
	under, err := e.Q.AccountsOfGuardian(ctx, guardian)
	if err != nil {
		return err
	}
	for _, u := range under {
		if err := e.EndApproval(ctx, u.ID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	return nil
}

// EndApproval is a guardian's own way out of a player's account, which erases it. If a reviewer
// hasn't let the approval count yet, nobody knows that this is the guardian, so the account only
// goes back to wait for another one.
func (e Erasing) EndApproval(ctx context.Context, id uuid.UUID) error {
	a, err := LockAccount(ctx, e.Q, id)
	if err != nil {
		return err
	}
	if len(a.Held) == 0 {
		return e.Account(ctx, id)
	}
	birth, err := e.Q.BirthOf(ctx, id)
	if err != nil {
		return err
	}
	return e.sendBack(ctx, a, birth, a.ReviewerNote)
}

// markUnder18 remembers a phone that belongs to a player under 18, so that the account can't be
// erased to sign up as an adult right away.
func (e Erasing) markUnder18(ctx context.Context, id uuid.UUID) error {
	people, err := e.Q.UsersByID(ctx, []uuid.UUID{id})
	if err != nil || len(people) == 0 || people[0].Phone == nil {
		return err
	}
	birth, err := e.Q.BirthOf(ctx, id)
	if err != nil || !guardian.Under18(birth) {
		return err
	}
	return e.Q.Mark(ctx, e.Rules.SaidUnder18(*people[0].Phone, birth))
}

// Refuse ends an approval, or an adult's own sign-up, that waited for a reviewer. Both phones
// are remembered for a while: the next approval with one of them waits for a reviewer as well.
func (e Erasing) Refuse(ctx context.Context, a db.PlayerAccount) error {
	if err := e.markRefused(ctx, a.ID, *a.GuardianID); err != nil {
		return err
	}
	if err := e.Account(ctx, a.ID); err != nil || *a.GuardianID == a.ID {
		return err
	}
	return e.refuseGuardian(ctx, a)
}

func (e Erasing) markRefused(ctx context.Context, who ...uuid.UUID) error {
	people, err := e.Q.UsersByID(ctx, who)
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
	return nil
}

// refuseGuardian erases the guardian's account too if this approval made it and nothing else
// is under it. Otherwise it only tells them.
func (e Erasing) refuseGuardian(ctx context.Context, a db.PlayerAccount) error {
	empty, err := e.Q.HasNothingLeft(ctx, db.HasNothingLeftParams{Who: *a.GuardianID, ApprovedAt: *a.ApprovedAt})
	if err != nil {
		return err
	}
	if empty {
		return e.User(ctx, *a.GuardianID)
	}
	return e.Q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "account_refused"})
}

// BackToWaiting takes the yes away from whoever answered for a player under 18 and shouldn't
// have: the player, who signed up as an adult, or a false guardian. The card is hidden, its
// invitations are called off, and the account waits until the player names a guardian who
// approves. The clips stay, unseen, until then or until the wait is over.
func (e Erasing) BackToWaiting(ctx context.Context, a db.PlayerAccount, birth time.Time, note string) error {
	self := *a.GuardianID == a.ID
	if self {
		// Nobody under 18 answers for somebody else either.
		under, err := e.Q.AccountsOfGuardian(ctx, a.ID)
		if err != nil {
			return err
		}
		for _, u := range under {
			child, err := LockAccount(ctx, e.Q, u.ID)
			if err != nil {
				return err
			}
			theirs, err := e.Q.BirthOf(ctx, u.ID)
			if err != nil {
				return err
			}
			// What was blocked for the child stays blocked, and goes on to the next guardian.
			if _, err := e.Q.CarryBlocks(ctx, db.CarryBlocksParams{GuardianID: u.ID, AccountID: a.ID}); err != nil {
				return err
			}
			// Only the child's phone: this player is about to get a guardian of their own.
			if err := e.markRefused(ctx, u.ID); err != nil {
				return err
			}
			if err := e.sendBack(ctx, child, theirs, ""); err != nil {
				return err
			}
		}
	}
	if !self {
		if err := e.markRefused(ctx, a.ID, *a.GuardianID); err != nil {
			return err
		}
	}
	if err := e.sendBack(ctx, a, birth, note); err != nil || self {
		return err
	}
	return e.refuseGuardian(ctx, a)
}

func (e Erasing) sendBack(ctx context.Context, a db.PlayerAccount, birth time.Time, note string) error {
	people, err := e.Q.UsersByID(ctx, []uuid.UUID{a.ID})
	if err != nil {
		return err
	}
	if len(people) == 0 || people[0].Phone == nil {
		return pgx.ErrNoRows
	}
	if err := e.Q.Mark(ctx, e.Rules.SaidUnder18(*people[0].Phone, birth)); err != nil {
		return err
	}
	card, err := e.Q.CardOfAccount(ctx, a.ID)
	if err == nil {
		err = e.hideForGuardian(ctx, card, a.ID, birth)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err := e.Q.WithdrawOpenAccount(ctx, a.ID); err != nil {
		return err
	}
	if err := e.Q.ForgetCardsYes(ctx, a.ID); err != nil {
		return err
	}
	if err := e.Q.WaitForGuardian(ctx, a.ID); err != nil {
		return err
	}
	if err := e.Q.CorrectBirthDate(ctx, db.CorrectBirthDateParams{ID: a.ID, BirthDate: birth, Note: note}); err != nil {
		return err
	}
	language := "ar"
	if people[0].Language != nil {
		language = *people[0].Language
	}
	id := uuid.NewV7()
	sent, shared := e.Rules.Links(id, 1)
	_, err = e.Q.InsertGuardianRequest(ctx, db.InsertGuardianRequestParams{ // no phone: the player gives it
		ID: id, AccountID: a.ID, Language: language,
		SentHash: guardian.HashLink(sent), SharedHash: guardian.HashLink(shared), ExpiresAt: time.Now().AddDate(0, 0, e.Rules.HeldDays),
	})
	return err
}

// hideForGuardian puts a card away until another guardian answers for it. Until then it is
// under the player, whose account isn't open.
func (e Erasing) hideForGuardian(ctx context.Context, card db.Player, account uuid.UUID, birth time.Time) error {
	if err := CallOffAll(ctx, e.Q, card.ID); err != nil {
		return err
	}
	if _, err := e.Q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: card.ID, Status: "draft", FromStatus: []string{"in_review", "published"}}); err != nil {
		return err
	}
	if err := e.Q.WithdrawCardConsents(ctx, card.ID); err != nil {
		return err
	}
	if err := e.Q.ForgetGuardiansWords(ctx, card.ID); err != nil {
		return err
	}
	if err := e.Q.GiveCardTo(ctx, db.GiveCardToParams{AccountID: account, GuardianID: account}); err != nil {
		return err
	}
	return e.Q.CorrectCardBirthDate(ctx, db.CorrectCardBirthDateParams{AccountID: account, BirthDate: birth})
}

// Turned18 ends what the guardian agreed to for a player who is 18 now, and tells them. The
// database stopped counting it on the birthday. It does nothing the second time.
func (e Erasing) Turned18(ctx context.Context, a db.PlayerAccount) error {
	if a.GuardianID == nil || *a.GuardianID == a.ID {
		return nil
	}
	if n, err := e.Q.AccountTold18(ctx, a.ID); err != nil || n == 0 {
		return err
	}
	if err := e.Q.EndOpenAccount(ctx, a.ID); err != nil {
		return err
	}
	card, err := e.Q.CardOfAccount(ctx, a.ID)
	if err == nil {
		if err = e.Q.EndCardConsents(ctx, card.ID); err == nil {
			err = RecheckInvitations(ctx, e.Q, &card.ID)
		}
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	return e.Q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "player_turned_18"})
}

// CarryBlocks gives a guardian whose approval counts now what the player blocked before, when they
// had signed up as an adult. Those of a false guardian are never carried.
func (e Erasing) CarryBlocks(ctx context.Context, account, guardian uuid.UUID) error {
	n, err := e.Q.CarryBlocks(ctx, db.CarryBlocksParams{GuardianID: guardian, AccountID: account})
	if err != nil || n == 0 {
		return err
	}
	return RecheckInvitations(ctx, e.Q, nil)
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

// forgetPhone leaves only a mark for an account that was stopped or shut out, so that erasing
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
	shut, err := e.Q.WasShutOut(ctx, id)
	if err != nil {
		return err
	}
	if shut {
		if err := e.Q.Mark(ctx, db.MarkParams{Kind: "shut_out", PhoneHash: e.Rules.HidePhone(*users[0].Phone)}); err != nil {
			return err
		}
	}
	return e.Q.ForgetCodes(ctx, *users[0].Phone)
}

// Player deletes the card with everything attached, after telling the club that any
// trial they expected is off.
func (e Erasing) Player(ctx context.Context, p db.Player) error {
	if err := e.EndConsent(ctx, p, ShowKind(p)); err != nil {
		return err
	}
	if _, err := e.Q.DeletePlayer(ctx, p.ID); err != nil {
		return err
	}
	_, err := e.Queue.InsertTx(ctx, e.Tx, EraseFiles{Prefix: PlayerPrefix(p.ID)}, nil)
	return err
}

// ShowKind is the yes that shows a card: the guardian's, or an adult player's own.
func ShowKind(p db.Player) string {
	if p.PlayerUserID != nil && *p.PlayerUserID == p.GuardianID {
		return "show_own_profile"
	}
	return "show_profile"
}

// EndConsent withdraws one yes. Without the one to show it, the card is hidden, its invitations
// are called off and its clips and photo erased.
func (e Erasing) EndConsent(ctx context.Context, p db.Player, kind string) error {
	if _, err := e.Q.WithdrawConsent(ctx, db.WithdrawConsentParams{PlayerID: p.ID, Kind: kind}); err != nil {
		return err
	}
	if kind != ShowKind(p) {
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
	if err := e.Photos(ctx, p.ID, AnyPhoto...); err != nil {
		return err
	}
	return RecheckInvitations(ctx, e.Q, &p.ID)
}

// AnyPhoto is every state a photo can be in.
var AnyPhoto = []string{"uploading", "in_review", "approved", "rejected"}

// Photos erases a player's photos in these states.
func (e Erasing) Photos(ctx context.Context, player uuid.UUID, statuses ...string) error {
	photos, err := e.Q.DeletePhotos(ctx, db.DeletePhotosParams{PlayerID: player, Statuses: statuses})
	if err != nil {
		return err
	}
	for _, id := range photos {
		if _, err := e.Queue.InsertTx(ctx, e.Tx, EraseFiles{Prefix: PhotoPrefix(player, id)}, nil); err != nil {
			return err
		}
	}
	return nil
}
