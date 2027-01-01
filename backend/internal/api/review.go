package api

import (
	"context"
	"errors"
	"slices"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
)

type ReviewQueue struct {
	Players       []PlayerToReview `json:"players"`
	HeldApprovals int32            `json:"held_approvals" doc:"Waiting in /review/approvals, without those of my own family"`
	Videos        []VideoToReview  `json:"videos"`
	Photos        []PhotoToReview  `json:"photos"`
	OpenReports   int32            `json:"open_reports"`
	AdultsToCheck []Person         `json:"adults_to_check" doc:"Adults who can't see other families' cards before your yes, the longest waiting first. Answer with allow-cards"`
}

type PlayerToReview struct {
	Player
	Guardian CardGuardian `json:"guardian" doc:"The player themselves, if adult"`
}

type CardGuardian struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	Phone      string     `json:"phone"`
	CalledAt   *time.Time `json:"called_at" doc:"When a reviewer last recorded a call about this player. Not needed for publishing. Another name, birth date or category clears it"`
	SameDevice bool       `json:"same_device" doc:"Only a note: approved in a browser where a player signed up or is signed in. Families share phones"`
	Relation   string     `json:"relation,omitempty" enum:"father,mother,other"`
}

type VideoToReview struct {
	PlayerID  uuid.UUID  `json:"player_id"`
	FirstName string     `json:"first_name" doc:"The player's"`
	Age       int        `json:"age"`
	Adult     bool       `json:"adult" doc:"Signed up as 18 or older. If the clip says otherwise, use needs-guardian with account_id"`
	AccountID *uuid.UUID `json:"account_id,omitempty" doc:"The player's own account. Left out for a card that a guardian made"`
	Video
}

type ReviewRequest struct {
	ByID
	Body struct {
		Approve bool   `json:"approve"`
		Reason  string `json:"reason,omitempty" maxLength:"300" doc:"Shown to the guardian. Needed for a no"`
	}
}

type CalledRequest struct {
	ByID
	Body struct {
		Revision int32 `json:"revision" doc:"Of the card that was read during the call. An edit since then is refused with card_changed"`
	}
}

type ReviewPlayerRequest struct {
	ByID
	Body struct {
		Revision int32  `json:"revision" doc:"The revision of the card that was read. An edit since then is refused with card_changed"`
		Approve  bool   `json:"approve"`
		Reason   string `json:"reason,omitempty" maxLength:"300" doc:"Shown to the guardian. Needed for a no"`
	}
}

// PersonDetails is where the reviewer finds a player or an invitation without a report.
type PersonDetails struct {
	Person
	// Without it nobody could tell why a new account starts without the cards.
	ShutOutBefore bool               `json:"shut_out_before" doc:"An erased account on this phone was shut out of the cards, or a family had blocked it. This one sees none until a reviewer allows it"`
	Players       []Player           `json:"players" doc:"As a guardian, or the player's own card"`
	Accounts      []PlayerAccount    `json:"accounts" doc:"Players' own accounts that this person approved"`
	Guardian      *PersonsGuardian   `json:"guardian,omitempty" doc:"Of a player who signed up, once somebody approved. Left out for an adult"`
	BirthDate     *string            `json:"birth_date,omitempty" doc:"Only for a player who signed up"`
	ReviewerNote  string             `json:"reviewer_note,omitempty" doc:"Why a reviewer last changed the birth date or sent the account back to wait"`
	Invitations   []InvitationToRead `json:"invitations" doc:"On any side, newest first"`
}

type PersonsGuardian struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	Phone      string    `json:"phone"`
	Relation   string    `json:"relation" enum:"father,mother,other"`
	SameDevice bool      `json:"same_device" doc:"Only a note: approved in a browser where a player signed up or is signed in"`
}

type InvitationToRead struct {
	ID         uuid.UUID `json:"id"`
	State      string    `json:"state" enum:"awaiting_club,awaiting_guardian,accepted,club_declined,guardian_declined,cancelled"`
	Over       bool      `json:"over"`
	PlayerID   uuid.UUID `json:"player_id"`
	PlayerName string    `json:"player_name"`
	Adult      bool      `json:"adult" doc:"The player is 18 or older and answers for themselves. Otherwise the guardian does"`
	ClubName   string    `json:"club_name"`
	CoachName  string    `json:"coach_name"`
	InvitationDetails
}

// InvitationToFollow is what the reviewers read of every invitation.
type InvitationToFollow struct {
	InvitationToRead
	PlayerAge  int32      `json:"player_age"`
	CoachID    uuid.UUID  `json:"coach_id"`
	ClubID     uuid.UUID  `json:"club_id"`
	Revision   int32      `json:"revision" doc:"Above 1 when the coach changed the details"`
	AnsweredAt *time.Time `json:"answered_at" doc:"When the guardian or the adult player answered these details"`
	EndedBy    string     `json:"ended_by,omitempty" enum:"guardian,coach,officer,reviewer,system"`
	EndReason  string     `json:"end_reason,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
	UpdatedAt  time.Time  `json:"updated_at"`
}

type Person struct {
	ID            uuid.UUID `json:"id"`
	Name          string    `json:"name"`
	Phone         string    `json:"phone"`
	IsReviewer    bool      `json:"is_reviewer"`
	Verified      bool      `json:"verified"`
	Suspended     bool      `json:"suspended"`
	Mandates      []Mandate `json:"mandates" doc:"Current ones. One that ended or was revoked is not listed"`
	PlayerAccount string    `json:"player_account,omitempty" enum:"waiting,held,open,closed" doc:"Only for a player who signed up"`
	Cards         string    `json:"cards" enum:"open,needs_check,shut" doc:"Whether they see other families' cards"`
	AdultPlayer   bool      `json:"adult_player" doc:"The player signed up as 18 or older, or agreed for themselves since"`
}

type NewPersonRequest struct {
	Body struct {
		Name  string `json:"name" minLength:"1" maxLength:"80"`
		Phone string `json:"phone" pattern:"^\\+201[0-9]{9}$"`
	}
}

type ClubInput struct {
	Name          string `json:"name" minLength:"1" maxLength:"80"`
	Governorate   string `json:"governorate" minLength:"1" maxLength:"40"`
	OfficialPhone string `json:"official_phone" minLength:"3" maxLength:"20" doc:"From an official source, not from the coach"`
}

type Club struct {
	ID uuid.UUID `json:"id"`
	ClubInput
}

type NewClubRequest struct{ Body ClubInput }

type MandateRequest struct {
	Body struct {
		UserID     uuid.UUID `json:"user_id"`
		ClubID     uuid.UUID `json:"club_id"`
		Kind       string    `json:"kind" enum:"coach,officer"`
		Title      string    `json:"title" minLength:"1" maxLength:"80"`
		ValidUntil time.Time `json:"valid_until"`
	}
}

// NeedNumbers holds counts only. What a coach wrote about a player stays theirs.
type NeedNumbers struct {
	NeedID    uuid.UUID `json:"need_id"`
	CoachName string    `json:"coach_name"`
	ClubName  string    `json:"club_name"`
	Position  string    `json:"position"`
	CreatedAt time.Time `json:"created_at"`
	ReplyBy   time.Time `json:"reply_by"`
	Open      bool      `json:"open"`
	Waiting   int32     `json:"waiting" doc:"Cards the coach can see now and has not answered. 0 once the need is closed"`
	Answered  int32     `json:"answered"`
	InTime    int32     `json:"in_time" doc:"Of those, first answered before reply_by"`
	Trial     int32     `json:"trial"`
	Question  int32     `json:"question"`
	Save      int32     `json:"save"`
	Decline   int32     `json:"decline"`
}

func showNumbers(r db.TrialNumbersRow) NeedNumbers {
	n := r.Need
	return NeedNumbers{n.ID, r.CoachName, r.ClubName, n.Position, n.CreatedAt, n.ReplyBy, n.ClosedAt == nil,
		r.Waiting, r.Answered, r.InTime, r.Trial, r.Question, r.Save, r.Decline}
}

type Created struct {
	ID uuid.UUID `json:"id"`
}

type AuditEntry struct {
	At       time.Time  `json:"at"`
	ActorID  *uuid.UUID `json:"actor_id"`
	Entity   string     `json:"entity"`
	EntityID uuid.UUID  `json:"entity_id"`
	Action   string     `json:"action" enum:"insert,update,delete,watch,open,photo" doc:"watch: the actor was given a link to the clip. open: the actor opened the card, with the last time of each day. photo: the card's photo was shown to them in a list, and no more"`
	Changed  []string   `json:"changed"`
	State    string     `json:"state"`
}

func (s *Server) reviewRoutes() {
	handle(s, reviewer, "review", "review-queue", "GET", "/review/queue", "Cards and clips waiting for a decision", s.reviewQueue)
	handle(s, reviewer, "review", "review-player", "POST", "/review/players/{id}", "Publish a card or send it back", s.reviewPlayer)
	handle(s, reviewer, "review", "guardian-called", "POST", "/review/players/{id}/guardian-called", "Record that you called the guardian about this player. Not needed for publishing, and says nothing about their identity", s.guardianCalled)
	handle(s, reviewer, "review", "hide-player", "POST", "/review/players/{id}/hide", "Take down a card that is published or back in review, and cancel its invitations. The guardian can fix it and submit again", s.hidePlayer)
	handle(s, reviewer, "review", "follow-invitations", "GET", "/review/invitations", "Every invitation with its details and the answer, the latest news first",
		func(ctx context.Context, _ db.User, _ *Empty) (*Out[[]InvitationToFollow], error) {
			rows, err := s.q.InvitationsToFollow(ctx, nil)
			return out(each(rows, followInvitation)), err
		})
	handle(s, reviewer, "review", "follow-invitation", "GET", "/review/invitations/{id}", "One invitation, as a notification names it",
		func(ctx context.Context, _ db.User, in *ByID) (*Out[InvitationToFollow], error) {
			rows, err := s.q.InvitationsToFollow(ctx, &in.ID)
			if err != nil {
				return nil, err
			}
			if len(rows) == 0 {
				return nil, errNotFound
			}
			return out(followInvitation(rows[0])), nil
		})
	handle(s, reviewer, "review", "review-cancel-invitation", "POST", "/review/invitations/{id}/cancel", "Call an invitation off. Everyone in it is told", s.reviewCancel)
	handle(s, reviewer, "review", "review-video", "POST", "/review/videos/{id}", "Approve a clip or refuse it. An approved clip can still be refused, which erases it", s.reviewVideo)
	handle(s, reviewer, "review", "trial-numbers", "GET", "/review/trial", "For each need: did the coach answer, and in time",
		func(ctx context.Context, _ db.User, _ *Empty) (*Out[[]NeedNumbers], error) {
			rows, err := s.q.TrialNumbers(ctx)
			return out(each(rows, showNumbers)), err
		})
	handle(s, reviewer, "review", "list-people", "GET", "/review/people", "Newest accounts",
		s.listPeople)
	handle(s, reviewer, "review", "get-person", "GET", "/review/people/{id}", "One account with its players and invitations", s.getPerson)
	handle(s, reviewer, "review", "create-person", "POST", "/review/people", "Add an account. Players can also sign up themselves", s.createPerson)
	handle(s, reviewer, "review", "verify-person", "POST", "/review/people/{id}/verify", "Record that the person's identity was checked", s.verifyPerson)
	handle(s, reviewer, "review", "erase-person", "DELETE", "/review/people/{id}", "Erase an account for good, with its players, cards and clips, for somebody who can't do it themselves", s.erasePerson)
	handle(s, reviewer, "review", "suspend-person", "POST", "/review/people/{id}/suspend", "Stop an account on every device at once", s.suspendPerson)
	handle(s, reviewer, "review", "unsuspend-person", "POST", "/review/people/{id}/unsuspend", "Let the person sign in again", s.unsuspendPerson)
	handle(s, reviewer, "review", "list-clubs", "GET", "/review/clubs", "Clubs",
		func(ctx context.Context, _ db.User, _ *Empty) (*Out[[]Club], error) {
			rows, err := s.q.ListClubs(ctx)
			return out(each(rows, showClub)), err
		})
	handle(s, reviewer, "review", "create-club", "POST", "/review/clubs", "Add a club", s.createClub)
	handle(s, reviewer, "review", "create-mandate", "POST", "/review/mandates", "Let someone act for a club until a date", s.createMandate)
	handle(s, reviewer, "review", "revoke-mandate", "POST", "/review/mandates/{id}/revoke", "End a mandate now", s.revokeMandate)
	handle(s, reviewer, "review", "get-history", "GET", "/review/history/{id}", "Who changed one person, player, video or invitation, and who was given a link to a clip", s.history)
}

func (s *Server) reviewQueue(ctx context.Context, me db.User, _ *Empty) (*Out[ReviewQueue], error) {
	rows, err := s.q.PlayersInReview(ctx)
	if err != nil {
		return nil, err
	}
	queue := ReviewQueue{Players: []PlayerToReview{}}
	for _, r := range rows {
		p, err := s.showPlayer(ctx, r.Player)
		if err != nil {
			return nil, err
		}
		queue.Players = append(queue.Players, PlayerToReview{p.Body, CardGuardian{r.Player.GuardianID, r.GuardianName, r.GuardianPhone, r.Player.GuardianCalledAt, r.SameDevice, r.Relation}})
	}
	if err := s.recordOwnPhotos(ctx, me.ID, each(queue.Players, func(p PlayerToReview) Player { return p.Player })); err != nil {
		return nil, err
	}
	if queue.OpenReports, err = s.q.CountOpenReportsFor(ctx, me.ID); err != nil {
		return nil, err
	}
	if queue.HeldApprovals, err = s.q.CountHeldFor(ctx, me.ID); err != nil {
		return nil, err
	}
	if queue.Photos, err = s.photosToReview(ctx, me.ID); err != nil {
		return nil, err
	}
	adults, err := s.q.AdultsToCheck(ctx, s.cfg.AdultsNeedCheck)
	if err != nil {
		return nil, err
	}
	if queue.AdultsToCheck, err = s.showPeople(ctx, adults); err != nil {
		return nil, err
	}
	videos, err := s.q.VideosInReview(ctx)
	queue.Videos = each(videos, func(r db.VideosInReviewRow) VideoToReview {
		return VideoToReview{r.Video.PlayerID, r.FirstName, ageToday(r.BirthDate), r.OwnGuardian && ageToday(r.BirthDate) >= guardian.Adult, r.PlayerUserID, showVideo(r.Video)}
	})
	return out(queue), err
}

var (
	errReasonNeeded = invalid("reason_needed", "say why, so the guardian can fix it")
	errNotWaiting   = conflict("not_in_review", "this is not waiting for review")
	errCardChanged  = conflict("card_changed", "the guardian changed the card; read it again")
)

func (s *Server) reviewPlayer(ctx context.Context, me db.User, in *ReviewPlayerRequest) (*Empty, error) {
	status, kind := "published", "player_published"
	if !in.Body.Approve {
		status, kind = "rejected", "player_sent_back"
		if in.Body.Reason == "" {
			return nil, errReasonNeeded
		}
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockPlayer(ctx, in.ID)
		if err != nil {
			return err
		}
		if p.Revision != in.Body.Revision {
			return errCardChanged
		}
		if in.Body.Approve {
			if p.GuardianID == me.ID {
				return errOwnCase
			}
		}
		n, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: status, ReviewNote: in.Body.Reason, FromStatus: []string{"in_review"}})
		if err != nil {
			return err
		}
		if n == 0 {
			return errNotWaiting
		}
		if !in.Body.Approve { // an invitation from before the edit must not show the refused text
			if err := jobs.CallOffAll(ctx, q, p.ID); err != nil {
				return err
			}
		}
		return q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: kind, PlayerID: p.ID})
	})
}

func (s *Server) guardianCalled(ctx context.Context, me db.User, in *CalledRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockPlayer(ctx, in.ID)
		if err != nil {
			return err
		}
		if p.GuardianID == me.ID {
			return errOwnCase
		}
		if p.Revision != in.Body.Revision {
			return errCardChanged
		}
		return q.GuardianCalledAboutCard(ctx, p.ID)
	})
}

type ReasonRequest struct {
	ByID
	Body struct {
		Reason string `json:"reason" minLength:"1" maxLength:"300" doc:"Shown to the people concerned, so don't mention a report"`
	}
}

func (s *Server) hidePlayer(ctx context.Context, me db.User, in *ReasonRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockPlayer(ctx, in.ID)
		if err != nil {
			return err
		}
		n, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: "rejected", ReviewNote: in.Body.Reason, FromStatus: []string{"published", "in_review"}})
		if err != nil {
			return err
		}
		if n == 0 {
			return conflict("not_published", "this card is neither published nor in review")
		}
		if err := jobs.CallOffAll(ctx, q, p.ID); err != nil {
			return err
		}
		return q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_sent_back", PlayerID: p.ID})
	})
}

func followInvitation(r db.InvitationsToFollowRow) InvitationToFollow {
	i := r.Invitation
	return InvitationToFollow{
		InvitationToRead: InvitationToRead{i.ID, i.State, i.StartsAt.Before(time.Now()), i.PlayerID, r.FirstName, r.PlayerAge >= guardian.Adult, r.ClubName, r.CoachName,
			InvitationDetails{i.StartsAt, i.Venue, i.Handover, i.CostNote}},
		PlayerAge: r.PlayerAge, CoachID: i.CoachID, ClubID: i.ClubID, Revision: i.Revision,
		AnsweredAt: i.GuardianDecidedAt, EndedBy: i.EndedBy, EndReason: i.EndReason, CreatedAt: i.CreatedAt, UpdatedAt: i.UpdatedAt,
	}
}

func (s *Server) reviewCancel(ctx context.Context, me db.User, in *ReasonRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		i, err := lockInvitation(ctx, q, in.ID)
		if err != nil {
			return err
		}
		n, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: i.ID, Reason: in.Body.Reason, EndedBy: "reviewer"})
		if err != nil {
			return err
		}
		if n == 0 {
			return errInvitationMoved
		}
		return jobs.NotifyAll(ctx, q, i, "invitation_cancelled", me.ID)
	})
}

func (s *Server) reviewVideo(ctx context.Context, me db.User, in *ReviewRequest) (*Empty, error) {
	status, kind, from := "approved", "video_approved", []string{"in_review"}
	if !in.Body.Approve {
		status, kind, from = "rejected", "video_rejected", []string{"in_review", "approved"}
		if in.Body.Reason == "" {
			return nil, errReasonNeeded
		}
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		v, err := q.Video(ctx, in.ID)
		if err != nil {
			return err
		}
		if in.Body.Approve {
			if p, err := q.Player(ctx, v.PlayerID); err != nil {
				return err
			} else if p.GuardianID == me.ID {
				return errOwnCase
			}
		}
		n, err := q.SetVideoStatus(ctx, db.SetVideoStatusParams{ID: v.ID, FromStatus: from, Status: status, Failure: in.Body.Reason})
		if err != nil {
			return err
		}
		if n == 0 {
			return errNotWaiting
		}
		if !in.Body.Approve {
			if _, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.VideoPrefix(v.PlayerID, v.ID)}, nil); err != nil {
				return err
			}
		}
		return q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: kind, PlayerID: v.PlayerID})
	})
}

func (s *Server) listPeople(ctx context.Context, _ db.User, _ *Empty) (*Out[[]Person], error) {
	rows, err := s.q.ListUsers(ctx)
	if err != nil {
		return nil, err
	}
	people, err := s.showPeople(ctx, rows)
	return out(people), err
}

func (s *Server) getPerson(ctx context.Context, me db.User, in *ByID) (*Out[PersonDetails], error) {
	users, err := s.q.UsersByID(ctx, []uuid.UUID{in.ID})
	if err != nil {
		return nil, err
	}
	if len(users) == 0 || users[0].ErasedAt != nil {
		return nil, errNotFound
	}
	people, err := s.showPeople(ctx, users)
	if err != nil {
		return nil, err
	}
	before, err := s.shutOutBefore(ctx, s.q, users[0])
	if err != nil {
		return nil, err
	}
	d := PersonDetails{ShutOutBefore: before, Person: people[0], Players: []Player{}, Accounts: []PlayerAccount{}}
	players, err := s.q.PlayersOf(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	for _, r := range players {
		p, err := s.showPlayer(ctx, r)
		if err != nil {
			return nil, err
		}
		d.Players = append(d.Players, p.Body)
	}
	if err := s.recordOwnPhotos(ctx, me.ID, d.Players); err != nil {
		return nil, err
	}
	if d.PlayerAccount == "" {
		accounts, err := s.listAccounts(ctx, users[0], nil)
		if err != nil {
			return nil, err
		}
		d.Accounts = accounts.Body
	} else if err = s.showAccount(ctx, in.ID, &d); err != nil {
		return nil, err
	}
	if d.AdultPlayer { // may have approved others
		accounts, err := s.listAccounts(ctx, users[0], nil)
		if err != nil {
			return nil, err
		}
		d.Accounts = accounts.Body
	}
	invitations, err := s.q.InvitationsOfPerson(ctx, in.ID)
	d.Invitations = each(invitations, func(r db.InvitationsOfPersonRow) InvitationToRead {
		i := r.Invitation
		return InvitationToRead{i.ID, i.State, i.StartsAt.Before(time.Now()), i.PlayerID, r.FirstName, r.PlayerAge >= guardian.Adult, r.ClubName, r.CoachName,
			InvitationDetails{i.StartsAt, i.Venue, i.Handover, i.CostNote}}
	})
	return out(d), err
}

// showAccount adds what only a player's own account has.
func (s *Server) showAccount(ctx context.Context, player uuid.UUID, d *PersonDetails) error {
	a, err := s.q.PlayerAccount(ctx, player)
	if err != nil {
		return err
	}
	birth, err := s.q.BirthOf(ctx, player)
	if err != nil {
		return err
	}
	d.BirthDate, d.ReviewerNote = showDate(&birth), a.ReviewerNote
	if a.GuardianID == nil || *a.GuardianID == player {
		return nil
	}
	g, err := s.q.UsersByID(ctx, []uuid.UUID{*a.GuardianID})
	if err != nil || len(g) == 0 {
		return err
	}
	p := showPerson(g[0])
	d.Guardian = &PersonsGuardian{p.ID, p.Name, p.Phone, a.Relation, a.SameDevice}
	return nil
}

func (s *Server) showPeople(ctx context.Context, rows []db.User) ([]Person, error) {
	ids := each(rows, func(u db.User) uuid.UUID { return u.ID })
	mandates, err := s.q.MandatesOf(ctx, ids)
	if err != nil {
		return nil, err
	}
	accounts, err := s.q.PlayerAccountsAmong(ctx, ids)
	if err != nil {
		return nil, err
	}
	access, err := s.q.CardsAccessAmong(ctx, db.CardsAccessAmongParams{Ids: ids, AdultsNeedCheck: s.cfg.AdultsNeedCheck})
	if err != nil {
		return nil, err
	}
	people := each(rows, showPerson)
	at := map[uuid.UUID]int{}
	for i, p := range people {
		at[p.ID] = i
	}
	for _, a := range access {
		people[at[a.ID]].Cards = a.Access
	}
	for _, a := range accounts {
		people[at[a.ID]].PlayerAccount, people[at[a.ID]].AdultPlayer = a.State, a.Adult
	}
	for _, m := range mandates {
		p := &people[at[m.UserID]]
		p.Mandates = append(p.Mandates, showMandate(m))
	}
	return people, nil
}

func showPerson(u db.User) Person {
	p := Person{ID: u.ID, Name: u.Name, IsReviewer: u.IsReviewer, Verified: u.VerifiedAt != nil, Suspended: u.SuspendedAt != nil, Mandates: []Mandate{}}
	if u.Phone != nil {
		p.Phone = *u.Phone
	}
	return p
}

func (s *Server) createPerson(ctx context.Context, me db.User, in *NewPersonRequest) (*Out[Person], error) {
	var u db.User
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) (err error) {
		if err := q.LockPhone(ctx, in.Body.Phone); err != nil { // a player may be signing up with it
			return err
		}
		// A reviewer who adds the phone again knows that it was stopped.
		if err := q.ForgetMarks(ctx, db.ForgetMarksParams{Kind: "suspended", PhoneHash: s.cfg.Guardian.HidePhone(in.Body.Phone)}); err != nil {
			return err
		}
		u, err = s.newUser(ctx, q, db.InsertUserParams{Phone: in.Body.Phone, Name: in.Body.Name})
		return err
	})
	if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.Code == "23505" {
		return nil, conflict("phone_taken", "this phone already has an account")
	}
	if err != nil {
		return nil, err
	}
	p := showPerson(u)
	p.Cards, err = s.q.CardsAccess(ctx, db.CardsAccessParams{Viewer: u.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck})
	return out(p), err
}

func found(n int64, err error) error {
	if err == nil && n == 0 {
		return errNotFound
	}
	return err
}

func (s *Server) verifyPerson(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error { return found(q.VerifyUser(ctx, in.ID)) })
}

func (s *Server) erasePerson(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		users, err := q.UsersByID(ctx, []uuid.UUID{in.ID})
		if err != nil {
			return err
		}
		if len(users) == 0 || users[0].ErasedAt != nil {
			return errNotFound
		}
		if users[0].IsReviewer {
			return conflict("reviewer_account", "a reviewer erases their own account")
		}
		state, err := q.AccountState(ctx, in.ID)
		if err != nil {
			return err
		}
		if state != notPlayer {
			return s.erasePlayerAccount(ctx, tx, q, in.ID)
		}
		return s.eraseAdult(ctx, tx, q, in.ID)
	})
}

func (s *Server) suspendPerson(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	if in.ID == me.ID {
		return nil, conflict("own_account", "you can't suspend yourself")
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if err := found(q.SuspendUser(ctx, in.ID)); err != nil {
			return err
		}
		if err := q.DeleteUserSessions(ctx, in.ID); err != nil {
			return err
		}
		if _, err := q.LockPlayersOf(ctx, in.ID); err != nil {
			return err
		}
		return jobs.RecheckInvitations(ctx, q, nil)
	})
}

func (s *Server) unsuspendPerson(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error { return found(q.UnsuspendUser(ctx, in.ID)) })
}

func showClub(c db.Club) Club {
	return Club{c.ID, ClubInput{c.Name, c.Governorate, c.OfficialPhone}}
}

func (s *Server) createClub(ctx context.Context, me db.User, in *NewClubRequest) (*Out[Club], error) {
	c, err := s.q.InsertClub(ctx, db.InsertClubParams{Name: in.Body.Name, Governorate: in.Body.Governorate, OfficialPhone: in.Body.OfficialPhone})
	if err != nil {
		return nil, err
	}
	return out(showClub(c)), nil
}

func (s *Server) createMandate(ctx context.Context, me db.User, in *MandateRequest) (*Out[Created], error) {
	b := in.Body
	if b.ValidUntil.Before(time.Now()) || b.ValidUntil.After(time.Now().AddDate(1, 0, 1)) {
		return nil, invalid("bad_mandate_end", "a mandate ends within a year")
	}
	var m db.Mandate
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		state, err := q.AccountState(ctx, b.UserID)
		if err != nil {
			return err
		}
		if state != notPlayer {
			return conflict("player_account", "a player can't act for a club")
		}
		m, err = q.InsertMandate(ctx, db.InsertMandateParams{UserID: b.UserID, ClubID: b.ClubID, Kind: b.Kind, Title: b.Title, ValidUntil: b.ValidUntil})
		if err != nil {
			return err
		}
		return jobs.RecheckInvitations(ctx, q, nil) // no trial of their own child at this club
	})
	if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.Code == "23503" {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	return out(Created{m.ID}), nil
}

func (s *Server) revokeMandate(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.RevokeMandate(ctx, in.ID); err != nil {
			return err
		}
		return jobs.RecheckInvitations(ctx, q, nil)
	})
}

func (s *Server) history(ctx context.Context, _ db.User, in *ByID) (*Out[[]AuditEntry], error) {
	rows, err := s.q.AuditFor(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	links, err := s.q.VideoLinksFor(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	list := append(each(rows, func(a db.AuditLog) AuditEntry {
		return AuditEntry{a.At, a.ActorID, a.Entity, a.EntityID, a.Action, a.Changed, a.State}
	}), each(links, func(l db.VideoLink) AuditEntry {
		return AuditEntry{l.At, &l.ViewerID, "videos", l.VideoID, "watch", []string{}, ""}
	})...)
	views, err := s.q.CardViewsFor(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	list = append(list, each(views, func(v db.CardView) AuditEntry {
		action := "open"
		if !v.Opened {
			action = "photo"
		}
		return AuditEntry{v.At, &v.ViewerID, "players", v.PlayerID, action, []string{}, ""}
	})...)
	slices.SortStableFunc(list, func(a, b AuditEntry) int { return b.At.Compare(a.At) })
	return out(list), nil
}
