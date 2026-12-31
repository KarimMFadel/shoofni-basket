package api

import (
	"context"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"scouting/internal/db"
	"scouting/internal/jobs"
)

type ReviewQueue struct {
	Players     []Player        `json:"players"`
	Videos      []VideoToReview `json:"videos"`
	OpenReports int32           `json:"open_reports"`
}

type VideoToReview struct {
	PlayerID  uuid.UUID `json:"player_id"`
	FirstName string    `json:"first_name" doc:"The player's"`
	Age       int       `json:"age"`
	Video
}

type ReviewRequest struct {
	ByID
	Body struct {
		Approve bool   `json:"approve"`
		Reason  string `json:"reason,omitempty" maxLength:"300" doc:"Shown to the guardian. Needed for a no"`
	}
}

type Person struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	Phone      string    `json:"phone"`
	IsReviewer bool      `json:"is_reviewer"`
	Verified   bool      `json:"verified"`
	Suspended  bool      `json:"suspended"`
	Mandates   []Mandate `json:"mandates" doc:"Current ones. One that ended or was revoked is not listed"`
}

type NewPersonRequest struct {
	Body struct {
		Name  string `json:"name" minLength:"1" maxLength:"80"`
		Phone string `json:"phone" pattern:"^\\+[1-9][0-9]{7,14}$"`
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
	At      time.Time  `json:"at"`
	ActorID *uuid.UUID `json:"actor_id"`
	Entity  string     `json:"entity"`
	Action  string     `json:"action"`
	Changed []string   `json:"changed"`
	State   string     `json:"state"`
}

func (s *Server) reviewRoutes() {
	handle(s, reviewer, "review", "review-queue", "GET", "/review/queue", "Cards and clips waiting for a decision", s.reviewQueue)
	handle(s, reviewer, "review", "review-player", "POST", "/review/players/{id}", "Publish a card or send it back", s.reviewPlayer)
	handle(s, reviewer, "review", "hide-player", "POST", "/review/players/{id}/hide", "Take a published card down. The guardian can fix it and submit again", s.hidePlayer)
	handle(s, reviewer, "review", "review-cancel-invitation", "POST", "/review/invitations/{id}/cancel", "Call an invitation off. Everyone in it is told", s.reviewCancel)
	handle(s, reviewer, "review", "review-video", "POST", "/review/videos/{id}", "Approve a clip or refuse it", s.reviewVideo)
	handle(s, reviewer, "review", "trial-numbers", "GET", "/review/trial", "For each need: did the coach answer, and in time",
		func(ctx context.Context, _ db.User, _ *Empty) (*Out[[]NeedNumbers], error) {
			rows, err := s.q.TrialNumbers(ctx)
			return out(each(rows, showNumbers)), err
		})
	handle(s, reviewer, "review", "list-people", "GET", "/review/people", "Newest accounts",
		s.listPeople)
	handle(s, reviewer, "review", "create-person", "POST", "/review/people", "Add an account. The trial is by invitation, so nobody signs up alone", s.createPerson)
	handle(s, reviewer, "review", "verify-person", "POST", "/review/people/{id}/verify", "Record that the person's identity was checked", s.verifyPerson)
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
	handle(s, reviewer, "review", "get-history", "GET", "/review/history/{id}", "Who changed one person, player, video or invitation, and when", s.history)
}

func (s *Server) reviewQueue(ctx context.Context, me db.User, _ *Empty) (*Out[ReviewQueue], error) {
	rows, err := s.q.PlayersInReview(ctx)
	if err != nil {
		return nil, err
	}
	queue := ReviewQueue{Players: []Player{}}
	for _, r := range rows {
		p, err := s.showPlayer(ctx, r)
		if err != nil {
			return nil, err
		}
		queue.Players = append(queue.Players, p.Body)
	}
	if queue.OpenReports, err = s.q.CountOpenReportsFor(ctx, me.ID); err != nil {
		return nil, err
	}
	videos, err := s.q.VideosInReview(ctx)
	queue.Videos = each(videos, func(r db.VideosInReviewRow) VideoToReview {
		return VideoToReview{r.Video.PlayerID, r.FirstName, ageOn(r.BirthDate, time.Now()), showVideo(r.Video)}
	})
	return out(queue), err
}

var (
	errReasonNeeded = invalid("reason_needed", "say why, so the guardian can fix it")
	errNotWaiting   = conflict("not_in_review", "this is not waiting for review")
)

func (s *Server) reviewPlayer(ctx context.Context, me db.User, in *ReviewRequest) (*Empty, error) {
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
		n, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: status, ReviewNote: in.Body.Reason, FromStatus: []string{"in_review"}})
		if err != nil {
			return err
		}
		if n == 0 {
			return errNotWaiting
		}
		return q.InsertNotification(ctx, db.InsertNotificationParams{UserID: p.GuardianID, Kind: kind, PlayerID: &p.ID})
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
		n, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: "rejected", ReviewNote: in.Body.Reason, FromStatus: []string{"published"}})
		if err != nil {
			return err
		}
		if n == 0 {
			return conflict("not_published", "this card is not published")
		}
		return q.InsertNotification(ctx, db.InsertNotificationParams{UserID: p.GuardianID, Kind: "player_sent_back", PlayerID: &p.ID})
	})
}

func (s *Server) reviewCancel(ctx context.Context, me db.User, in *ReasonRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		i, err := q.LockInvitation(ctx, in.ID)
		if err != nil {
			return err
		}
		n, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: i.ID, Reason: in.Body.Reason})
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
	status, kind := "approved", "video_approved"
	if !in.Body.Approve {
		status, kind = "rejected", "video_rejected"
		if in.Body.Reason == "" {
			return nil, errReasonNeeded
		}
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		v, err := q.Video(ctx, in.ID)
		if err != nil {
			return err
		}
		n, err := q.SetVideoStatus(ctx, db.SetVideoStatusParams{ID: v.ID, FromStatus: "in_review", Status: status, Failure: in.Body.Reason})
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
		p, err := q.Player(ctx, v.PlayerID)
		if err != nil {
			return err
		}
		return q.InsertNotification(ctx, db.InsertNotificationParams{UserID: p.GuardianID, Kind: kind, PlayerID: &p.ID})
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

func (s *Server) showPeople(ctx context.Context, rows []db.User) ([]Person, error) {
	mandates, err := s.q.MandatesOf(ctx, each(rows, func(u db.User) uuid.UUID { return u.ID }))
	if err != nil {
		return nil, err
	}
	people := each(rows, showPerson)
	at := map[uuid.UUID]int{}
	for i, p := range people {
		at[p.ID] = i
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
		u, err = q.InsertUser(ctx, db.InsertUserParams{Phone: in.Body.Phone, Name: in.Body.Name})
		return err
	})
	if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.Code == "23505" {
		return nil, conflict("phone_taken", "this phone already has an account")
	}
	if err != nil {
		return nil, err
	}
	return out(showPerson(u)), nil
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
		return jobs.RecheckInvitations(ctx, q)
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
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) (err error) {
		m, err = q.InsertMandate(ctx, db.InsertMandateParams{UserID: b.UserID, ClubID: b.ClubID, Kind: b.Kind, Title: b.Title, ValidUntil: b.ValidUntil})
		return err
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
		return jobs.RecheckInvitations(ctx, q)
	})
}

func (s *Server) history(ctx context.Context, _ db.User, in *ByID) (*Out[[]AuditEntry], error) {
	rows, err := s.q.AuditFor(ctx, in.ID)
	return out(each(rows, func(a db.AuditLog) AuditEntry {
		return AuditEntry{a.At, a.ActorID, a.Entity, a.Action, a.Changed, a.State}
	})), err
}
