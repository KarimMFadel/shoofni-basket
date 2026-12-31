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

// An invitation goes coach -> club officer -> guardian. Any change of details
// starts again from the club, and a yes names the revision it answers, so nobody
// approves a place or time they did not see.

type InvitationDetails struct {
	StartsAt time.Time `json:"starts_at"`
	Venue    string    `json:"venue" minLength:"1" maxLength:"200" doc:"The exact place, gate included"`
	Handover string    `json:"handover" minLength:"1" maxLength:"200" doc:"Who receives the player and hands them back"`
	CostNote string    `json:"cost_note" minLength:"1" maxLength:"200" doc:"Any cost to the family, or that there is none"`
}

type Invitation struct {
	ID           uuid.UUID          `json:"id"`
	State        string             `json:"state" enum:"awaiting_club,awaiting_guardian,accepted,club_declined,guardian_declined,cancelled"`
	Revision     int32              `json:"revision"`
	As           string             `json:"as" enum:"guardian,coach,officer" doc:"Which side the signed-in person is on"`
	Details      *InvitationDetails `json:"details" doc:"null for the guardian while the club has not confirmed the latest change"`
	EndReason    string             `json:"end_reason"`
	Club         InvitationClub     `json:"club"`
	CoachName    string             `json:"coach_name"`
	ConfirmedBy  *Officer           `json:"confirmed_by"`
	Player       InvitedPlayer      `json:"player"`
	GuardianTel  *string            `json:"guardian_phone" doc:"Only for the club's officer, after a yes that agreed to share it"`
	UpdatedAt    time.Time          `json:"updated_at"`
	NeedsRelease bool               `json:"needs_release_check" doc:"The player is, or may be, registered with another club"`
}

type InvitationClub struct {
	ID            uuid.UUID `json:"id"`
	Name          string    `json:"name"`
	OfficialPhone string    `json:"official_phone" doc:"The guardian can call it to check the invitation"`
}

type Officer struct {
	Name  string `json:"name"`
	Title string `json:"title"`
}

type InvitedPlayer struct {
	ID           uuid.UUID `json:"id"`
	FirstName    string    `json:"first_name"`
	Age          int32     `json:"age"`
	Position     string    `json:"position"`
	HeightCm     *int32    `json:"height_cm"`
	Registration string    `json:"registration"`
	Governorate  string    `json:"governorate"`
}

type InviteRequest struct {
	Body struct {
		NeedID   uuid.UUID `json:"need_id"`
		PlayerID uuid.UUID `json:"player_id"`
		InvitationDetails
	}
}

type ChangeInvitationRequest struct {
	ByID
	Body InvitationDetails
}

type ClubDecisionRequest struct {
	ByID
	Body struct {
		Revision int32  `json:"revision" doc:"The revision being answered"`
		Approve  bool   `json:"approve"`
		Reason   string `json:"reason,omitempty" maxLength:"300"`
	}
}

type GuardianDecisionRequest struct {
	ByID
	Body struct {
		Revision   int32  `json:"revision" doc:"The revision being answered"`
		Accept     bool   `json:"accept"`
		SharePhone bool   `json:"share_phone,omitempty" doc:"Let the club's officer see the guardian's phone"`
		Reason     string `json:"reason,omitempty" maxLength:"300"`
	}
}

type CancelRequest struct {
	ByID
	Body struct {
		Reason string `json:"reason,omitempty" maxLength:"300"`
	}
}

func (s *Server) invitationRoutes() {
	handle(s, signedIn, "invitation", "list-invitations", "GET", "/invitations", "Invitations I am part of", s.listInvitations)
	handle(s, signedIn, "invitation", "get-invitation", "GET", "/invitations/{id}", "One invitation",
		func(ctx context.Context, me db.User, in *ByID) (*Out[Invitation], error) {
			return s.showInvitation(ctx, me, in.ID)
		})
	handle(s, signedIn, "invitation", "invite", "POST", "/invitations", "Coach: invite a player. Also records the answer as trial", s.invite)
	handle(s, signedIn, "invitation", "change-invitation", "PUT", "/invitations/{id}/details", "Coach: change the details. Every earlier yes is void", s.changeInvitation)
	handle(s, signedIn, "invitation", "club-decision", "POST", "/invitations/{id}/club-decision", "Officer: confirm or decline for the club", s.clubDecision)
	handle(s, signedIn, "invitation", "guardian-decision", "POST", "/invitations/{id}/guardian-decision", "Guardian: accept or decline", s.guardianDecision)
	handle(s, signedIn, "invitation", "cancel-invitation", "POST", "/invitations/{id}/cancel", "Any side: call it off", s.cancelInvitation)
}

func showInvitation(r db.InvitationsForRow) Invitation {
	i := r.Invitation
	v := Invitation{
		ID: i.ID, State: i.State, Revision: i.Revision, As: "officer", EndReason: i.EndReason,
		Details:   &InvitationDetails{i.StartsAt, i.Venue, i.Handover, i.CostNote},
		Club:      InvitationClub{i.ClubID, r.ClubName, r.OfficialPhone},
		CoachName: r.CoachName, UpdatedAt: i.UpdatedAt, NeedsRelease: r.Registration != "free",
		Player: InvitedPlayer{i.PlayerID, r.FirstName, r.PlayerAge, r.Position, r.HeightCm, r.Registration, r.Governorate},
	}
	if i.ClubDecidedBy != nil && i.State != "club_declined" {
		v.ConfirmedBy = &Officer{r.OfficerName, r.OfficerTitle}
	}
	switch {
	case r.AsGuardian:
		v.As = "guardian"
		if i.State == "awaiting_club" || i.State == "club_declined" {
			v.Details = nil
		}
	case r.AsCoach:
		v.As = "coach"
	}
	if r.AsOfficer && i.State == "accepted" && i.SharePhone {
		v.GuardianTel = &r.GuardianPhone
	}
	return v
}

func (s *Server) listInvitations(ctx context.Context, me db.User, _ *Empty) (*Out[[]Invitation], error) {
	rows, err := s.q.InvitationsFor(ctx, db.InvitationsForParams{Viewer: me.ID})
	return out(each(rows, showInvitation)), err
}

func (s *Server) showInvitation(ctx context.Context, me db.User, id uuid.UUID) (*Out[Invitation], error) {
	r, err := s.findInvitation(ctx, s.q, me, id)
	if err != nil {
		return nil, err
	}
	return out(showInvitation(r)), nil
}

// findInvitation loads an invitation only for someone who is part of it.
func (s *Server) findInvitation(ctx context.Context, q *db.Queries, me db.User, id uuid.UUID) (db.InvitationsForRow, error) {
	rows, err := q.InvitationsFor(ctx, db.InvitationsForParams{Viewer: me.ID, ID: &id})
	if err != nil {
		return db.InvitationsForRow{}, err
	}
	if len(rows) == 0 {
		return db.InvitationsForRow{}, errNotFound
	}
	return rows[0], nil
}

func checkDetails(d InvitationDetails) error {
	if d.StartsAt.Before(time.Now()) {
		return invalid("time_has_passed", "the trial must be in the future")
	}
	return nil
}

func (s *Server) invite(ctx context.Context, me db.User, in *InviteRequest) (*Out[Invitation], error) {
	b := in.Body
	if err := checkDetails(b.InvitationDetails); err != nil {
		return nil, err
	}
	var i db.Invitation
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		n, err := needAndPlayer(ctx, q, me.ID, b.NeedID, b.PlayerID)
		if err != nil {
			return err
		}
		if err := q.MarkTrial(ctx, db.MarkTrialParams{NeedID: n.ID, PlayerID: b.PlayerID}); err != nil {
			return err
		}
		i, err = q.InsertInvitation(ctx, db.InsertInvitationParams{
			NeedID: n.ID, PlayerID: b.PlayerID, CoachID: me.ID, ClubID: n.ClubID,
			StartsAt: b.StartsAt, Venue: b.Venue, Handover: b.Handover, CostNote: b.CostNote,
		})
		if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.ConstraintName == "one_live_invitation" {
			return conflict("already_invited", "this player already has an open invitation for this need")
		}
		if err != nil {
			return err
		}
		return q.NotifyOfficers(ctx, db.NotifyOfficersParams{Kind: "invitation_to_confirm", InvitationID: i.ID, ExceptID: me.ID})
	})
	if err != nil {
		return nil, err
	}
	return s.showInvitation(ctx, me, i.ID)
}

// act locks an invitation, checks that I am on the given side, runs fn, and tells the others.
func (s *Server) act(ctx context.Context, me db.User, id uuid.UUID, side string, kind string,
	fn func(q *db.Queries, i db.Invitation) error) (*Out[Invitation], error) {
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockInvitation(ctx, id); err != nil {
			return err
		}
		r, err := s.findInvitation(ctx, q, me, id)
		if err != nil {
			return err
		}
		mine := map[string]bool{"guardian": r.AsGuardian, "coach": r.AsCoach, "officer": r.AsOfficer, "any": true}
		if !mine[side] {
			return fail(403, "wrong_side", "this step belongs to the "+side)
		}
		if err := fn(q, r.Invitation); err != nil {
			return err
		}
		// Read again: this step may be the one that first shows it to the guardian.
		after, err := q.LockInvitation(ctx, id)
		if err != nil {
			return err
		}
		return jobs.NotifyAll(ctx, q, after, kind, me.ID)
	})
	if err != nil {
		return nil, err
	}
	return s.showInvitation(ctx, me, id)
}

var errInvitationMoved = conflict("invitation_changed", "the invitation changed or was already answered; load it again")

func (s *Server) changeInvitation(ctx context.Context, me db.User, in *ChangeInvitationRequest) (*Out[Invitation], error) {
	if err := checkDetails(in.Body); err != nil {
		return nil, err
	}
	return s.act(ctx, me, in.ID, "coach", "invitation_changed", func(q *db.Queries, i db.Invitation) error {
		_, err := q.ChangeInvitation(ctx, db.ChangeInvitationParams{
			ID: i.ID, StartsAt: in.Body.StartsAt, Venue: in.Body.Venue, Handover: in.Body.Handover, CostNote: in.Body.CostNote,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return errInvitationMoved
		}
		return err
	})
}

func (s *Server) clubDecision(ctx context.Context, me db.User, in *ClubDecisionRequest) (*Out[Invitation], error) {
	b, kind := in.Body, "invitation_club_declined"
	if b.Approve {
		kind = "invitation_confirmed_by_club"
	}
	return s.act(ctx, me, in.ID, "officer", kind, func(q *db.Queries, i db.Invitation) error {
		if i.CoachID == me.ID {
			return fail(403, "own_invitation", "someone other than the coach must confirm for the club")
		}
		if err := requireMandate(ctx, q, i.CoachID, i.ClubID, "coach"); err != nil {
			return err
		}
		n, err := q.ClubDecides(ctx, db.ClubDecidesParams{ID: i.ID, Revision: b.Revision, Approve: b.Approve, OfficerID: me.ID, Reason: b.Reason})
		if err == nil && n == 0 {
			return errInvitationMoved
		}
		return err
	})
}

func (s *Server) guardianDecision(ctx context.Context, me db.User, in *GuardianDecisionRequest) (*Out[Invitation], error) {
	b, kind := in.Body, "invitation_guardian_declined"
	if b.Accept {
		kind = "invitation_accepted"
	}
	return s.act(ctx, me, in.ID, "guardian", kind, func(q *db.Queries, i db.Invitation) error {
		if b.Accept {
			if err := requireMandate(ctx, q, i.CoachID, i.ClubID, "coach"); err != nil {
				return err
			}
		}
		n, err := q.GuardianDecides(ctx, db.GuardianDecidesParams{
			ID: i.ID, Revision: b.Revision, Accept: b.Accept, SharePhone: b.Accept && b.SharePhone, Reason: b.Reason,
		})
		if err == nil && n == 0 {
			return errInvitationMoved
		}
		return err
	})
}

func (s *Server) cancelInvitation(ctx context.Context, me db.User, in *CancelRequest) (*Out[Invitation], error) {
	return s.act(ctx, me, in.ID, "any", "invitation_cancelled", func(q *db.Queries, i db.Invitation) error {
		n, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: i.ID, Reason: in.Body.Reason})
		if err == nil && n == 0 {
			return errInvitationMoved
		}
		return err
	})
}
