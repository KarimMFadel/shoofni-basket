package api

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
)

// An invitation goes from the coach straight to the family: the guardian answers for a player
// under 18, an adult for themselves. Any change of details asks again, and a yes names the
// revision it answers, so nobody approves a place or time they did not see. The club's officers
// and our reviewers are told of each one and can call it off.

type InvitationDetails struct {
	StartsAt time.Time `json:"starts_at"`
	Venue    string    `json:"venue" minLength:"1" maxLength:"200" doc:"The exact place, gate included"`
	Handover string    `json:"handover" required:"false" maxLength:"200" doc:"Who receives the player and hands them back. Needed for a player under 18 (handover_needed), and always empty for an adult"`
	CostNote string    `json:"cost_note" minLength:"1" maxLength:"200" doc:"Any cost to the family, or that there is none"`
}

type Invitation struct {
	ID           uuid.UUID          `json:"id"`
	State        string             `json:"state" enum:"awaiting_club,awaiting_guardian,accepted,club_declined,guardian_declined,cancelled" doc:"awaiting_guardian is the first. awaiting_club and club_declined are only in invitations from before 2027-01"`
	Revision     int32              `json:"revision"`
	As           string             `json:"as" enum:"guardian,player,coach,officer" doc:"Which side the signed-in person is on. player can only read"`
	Adult        bool               `json:"adult" doc:"The player is 18 or older and answers themselves, as guardian in every field and state. False as well while player is null"`
	Details      *InvitationDetails `json:"details" doc:"No longer null for anyone"`
	EndedBy      string             `json:"ended_by,omitempty" enum:"guardian,coach,officer,reviewer,system" doc:"Who declined it or called it off. system: it lost the family's agreement or the coach's mandate"`
	EndReason    string             `json:"end_reason" doc:"no_longer_allowed, or their own words. The guardian never gets the coach's or officer's words, only ended_by"`
	Over         bool               `json:"over" doc:"The trial's time has passed, so nothing can be answered or changed"`
	Club         InvitationClub     `json:"club"`
	CoachName    string             `json:"coach_name"`
	ConfirmedBy  *Officer           `json:"confirmed_by" doc:"Only in old invitations: clubs no longer confirm"`
	Player       *InvitedPlayer     `json:"player" doc:"null for the coach and the club once the family withdrew, blocked them or was suspended, or when it ended and the card isn't published"`
	GuardianTel  *string            `json:"guardian_phone" doc:"Only for the club's officer, or for the coach while the club has none, after a yes that agreed to share it"`
	UpdatedAt    time.Time          `json:"updated_at"`
	NeedsRelease bool               `json:"needs_release_check" doc:"The player is, or may be, registered with another club"`
}

type InvitationClub struct {
	ID            uuid.UUID `json:"id"`
	Name          string    `json:"name"`
	OfficialPhone string    `json:"official_phone" doc:"The guardian can call it to check the invitation. Empty for the player"`
}

type Officer struct {
	Name  string `json:"name"`
	Title string `json:"title"`
}

type InvitedPlayer struct {
	ID           uuid.UUID `json:"id"`
	FirstName    string    `json:"first_name"`
	Age          int32     `json:"age"`
	Category     string    `json:"category" enum:"boys,girls"`
	Position     string    `json:"position"`
	HeightCm     *int32    `json:"height_cm"`
	Registration string    `json:"registration"`
	Governorate  string    `json:"governorate"`
}

type InviteRequest struct {
	Once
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
		SharePhone bool   `json:"share_phone,omitempty" doc:"Let the club's officer, or the coach while the club has none, see the guardian's phone. The page must say both"`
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
	handle(s, evenClosed, "invitation", "list-invitations", "GET", "/invitations", "Invitations I am part of", s.listInvitations)
	handle(s, evenClosed, "invitation", "get-invitation", "GET", "/invitations/{id}", "One invitation",
		func(ctx context.Context, me db.User, in *ByID) (*Out[Invitation], error) {
			return s.showInvitation(ctx, me, in.ID)
		})
	handle(s, signedIn, "invitation", "invite", "POST", "/invitations", "Coach: invite a player. Also records the answer as trial", s.invite)
	handle(s, signedIn, "invitation", "change-invitation", "PUT", "/invitations/{id}/details", "Coach: change the details. The family is asked again", s.changeInvitation)
	handle(s, signedIn, "invitation", "club-decision", "POST", "/invitations/{id}/club-decision", "Nothing waits for the club any more, so this always answers invitation_changed. Kept for older apps", s.clubDecision,
		func(op *huma.Operation) { op.Deprecated = true })
	handle(s, signedIn, "invitation", "guardian-decision", "POST", "/invitations/{id}/guardian-decision", "Guardian: accept or decline", s.guardianDecision)
	handle(s, evenClosed, "invitation", "cancel-invitation", "POST", "/invitations/{id}/cancel", "Guardian, coach or officer: call it off", s.cancelInvitation)
}

func showInvitation(r db.InvitationsForRow) Invitation {
	i := r.Invitation
	v := Invitation{
		ID: i.ID, State: i.State, Revision: i.Revision, As: "officer", EndedBy: i.EndedBy, EndReason: i.EndReason,
		Over:      i.StartsAt.Before(time.Now()),
		Details:   &InvitationDetails{i.StartsAt, i.Venue, i.Handover, i.CostNote},
		Club:      InvitationClub{i.ClubID, r.ClubName, r.OfficialPhone},
		CoachName: r.CoachName, UpdatedAt: i.UpdatedAt,
	}
	if r.ShowsPlayer {
		v.Player = &InvitedPlayer{i.PlayerID, r.FirstName, r.PlayerAge, r.Category, r.Position, r.HeightCm, r.Registration, r.Governorate}
		v.Adult = r.PlayerAge >= guardian.Adult
		v.NeedsRelease = r.Registration != "free"
	}
	if i.ClubDecidedBy != nil && i.State != "club_declined" {
		v.ConfirmedBy = &Officer{r.OfficerName, r.OfficerTitle}
	}
	switch {
	case r.AsFamily:
		v.As = "guardian"
		if !r.AsGuardian { // reads what the guardian reads, without phones or the guardian's own words
			v.As, v.Club.OfficialPhone = "player", ""
			if i.EndedBy == "guardian" {
				v.EndReason = ""
			}
		}
		// The coach's or officer's own words could hold another place, or a phone.
		if i.EndedBy == "coach" || i.EndedBy == "officer" || i.EndedBy == "" {
			v.EndReason = ""
		}
	case r.AsCoach:
		v.As = "coach"
	}
	if (r.AsOfficer || r.AsCoach && !r.HasOfficer) && r.ShowsPlayer && i.State == "accepted" && i.SharePhone && i.OverAt == nil {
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

// checkDetails also puts each text on one line: the family reads them next to the site's own lines,
// and a second line could pass for one of those, such as the club's official number.
func checkDetails(d *InvitationDetails) error {
	d.Venue, d.Handover, d.CostNote = oneLine(d.Venue), oneLine(d.Handover), oneLine(d.CostNote)
	if d.Venue == "" || d.CostNote == "" {
		return invalid("invalid_request", "the venue and the cost note can't be empty")
	}
	if d.StartsAt.Before(time.Now()) {
		return invalid("time_has_passed", "the trial must be in the future")
	}
	if d.StartsAt.After(time.Now().AddDate(1, 0, 0)) {
		return invalid("time_too_far", "the trial must be within a year")
	}
	return nil
}

// oneLine turns line breaks and the like into spaces, and drops what changes the order of the letters around it.
func oneLine(s string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		switch {
		case unicode.Is(unicode.Bidi_Control, r):
			return -1
		case unicode.IsControl(r), unicode.In(r, unicode.Zl, unicode.Zp):
			return ' '
		}
		return r
	}, s)), " ")
}

// checkHandover returns what to keep: nobody hands over an adult.
func checkHandover(handover string, age int) (string, error) {
	if age >= guardian.Adult {
		return "", nil
	}
	if strings.TrimSpace(handover) == "" {
		return "", invalid("handover_needed", "say who receives the player and hands them back")
	}
	return handover, nil
}

var errInvited = conflict("already_invited", "this player already has an open invitation from you")

func (s *Server) invite(ctx context.Context, me db.User, in *InviteRequest) (*Out[Invitation], error) {
	b := in.Body
	if err := checkDetails(&b.InvitationDetails); err != nil {
		return nil, err
	}
	var i db.Invitation
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		need, err := q.NeedOfCoach(ctx, db.NeedOfCoachParams{ID: b.NeedID, CoachID: me.ID})
		if err != nil {
			return err
		}
		if err := q.LockMandates(ctx, db.LockMandatesParams{ClubID: need.ClubID, UserIds: []uuid.UUID{me.ID}}); err != nil {
			return err
		}
		// Waits for a withdrawal that is happening right now, then sees it.
		p, err := q.LockPlayer(ctx, b.PlayerID)
		if err != nil {
			return err
		}
		earlier, err := in.made(ctx, q, me.ID, "invitation", in.Body)
		if err != nil {
			return err
		}
		if earlier != nil {
			i.ID = *earlier
			return nil
		}
		n, err := needAndPlayer(ctx, q, me.ID, b.NeedID, b.PlayerID)
		if err != nil {
			return err
		}
		handover, err := checkHandover(b.Handover, ageToday(p.BirthDate))
		if err != nil {
			return err
		}
		if err := q.MarkTrial(ctx, db.MarkTrialParams{NeedID: n.ID, PlayerID: b.PlayerID}); err != nil {
			return err
		}
		if err := q.EndPastInvitation(ctx, db.EndPastInvitationParams{NeedID: n.ID, PlayerID: b.PlayerID}); err != nil {
			return err
		}
		// Whatever the need: a lost answer and a second press, or two tabs, must not give the family two.
		if live, err := q.LiveInvitation(ctx, db.LiveInvitationParams{CoachID: me.ID, PlayerID: b.PlayerID}); err != nil {
			return err
		} else if live {
			return errInvited
		}
		i, err = q.InsertInvitation(ctx, db.InsertInvitationParams{
			NeedID: n.ID, PlayerID: b.PlayerID, CoachID: me.ID, ClubID: n.ClubID,
			StartsAt: b.StartsAt, Venue: b.Venue, Handover: handover, CostNote: b.CostNote,
		})
		if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.ConstraintName == "one_live_invitation" {
			return errInvited
		}
		if err != nil {
			return err
		}
		if err := in.keep(ctx, q, me.ID, "invitation", i.ID); err != nil {
			return err
		}
		return jobs.NotifyAll(ctx, q, i, "invitation_received", me.ID)
	})
	if err != nil {
		return nil, err
	}
	return s.showInvitation(ctx, me, i.ID)
}

// lockInvitation locks the player and then the invitation, the order every change uses.
func lockInvitation(ctx context.Context, q *db.Queries, id uuid.UUID) (db.Invitation, error) {
	i, err := q.Invitation(ctx, id)
	if err != nil {
		return i, err
	}
	if _, err := q.LockPlayer(ctx, i.PlayerID); err != nil {
		return i, err
	}
	return q.LockInvitation(ctx, id)
}

// act locks an invitation, checks that I am on the given side, runs fn, and tells the others.
func (s *Server) act(ctx context.Context, me db.User, id uuid.UUID, side string, kind string,
	fn func(q *db.Queries, r db.InvitationsForRow) error) (*Out[Invitation], error) {
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		i, err := q.Invitation(ctx, id)
		if err != nil {
			return err
		}
		if err := q.LockMandates(ctx, db.LockMandatesParams{ClubID: i.ClubID, UserIds: []uuid.UUID{me.ID, i.CoachID}}); err != nil {
			return err
		}
		if _, err := lockInvitation(ctx, q, id); err != nil {
			return err
		}
		r, err := s.findInvitation(ctx, q, me, id)
		if err != nil {
			return err
		}
		mine := map[string]bool{"guardian": r.AsGuardian, "coach": r.AsCoach, "officer": r.AsOfficer, "any": r.AsGuardian || r.AsCoach || r.AsOfficer}
		if !mine[side] {
			return fail(403, "wrong_side", "this step belongs to somebody else: "+side)
		}
		if r.Invitation.StartsAt.Before(time.Now()) {
			return errInvitationMoved // the trial took place, or its time passed
		}
		if err := fn(q, r); err != nil {
			return err
		}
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

// requireFamily refuses to go on without the family's live agreement. Losing it
// cancels the invitation at once, so this only catches one that just ran out by date.
func requireFamily(ctx context.Context, q *db.Queries, i db.Invitation) error {
	ok, err := q.FamilyAgrees(ctx, db.FamilyAgreesParams{PlayerID: i.PlayerID, CoachID: i.CoachID, ClubID: i.ClubID})
	if err == nil && !ok {
		return errInvitationMoved
	}
	return err
}

func (s *Server) changeInvitation(ctx context.Context, me db.User, in *ChangeInvitationRequest) (*Out[Invitation], error) {
	if err := checkDetails(&in.Body); err != nil {
		return nil, err
	}
	return s.act(ctx, me, in.ID, "coach", "invitation_changed", func(q *db.Queries, r db.InvitationsForRow) error {
		i := r.Invitation
		if err := requireFamily(ctx, q, i); err != nil {
			return err
		}
		handover, err := checkHandover(in.Body.Handover, int(r.PlayerAge))
		if err != nil {
			return err
		}
		_, err = q.ChangeInvitation(ctx, db.ChangeInvitationParams{
			ID: i.ID, StartsAt: in.Body.StartsAt, Venue: in.Body.Venue, Handover: handover, CostNote: in.Body.CostNote,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return errInvitationMoved
		}
		return err
	})
}

func (s *Server) clubDecision(ctx context.Context, me db.User, in *ClubDecisionRequest) (*Out[Invitation], error) {
	if _, err := s.findInvitation(ctx, s.q, me, in.ID); err != nil {
		return nil, err
	}
	return nil, errInvitationMoved
}

func (s *Server) guardianDecision(ctx context.Context, me db.User, in *GuardianDecisionRequest) (*Out[Invitation], error) {
	b, kind := in.Body, "invitation_guardian_declined"
	if b.Accept {
		kind = "invitation_accepted"
	}
	return s.act(ctx, me, in.ID, "guardian", kind, func(q *db.Queries, r db.InvitationsForRow) error {
		i := r.Invitation
		if b.Accept {
			if err := requireFamily(ctx, q, i); err != nil {
				return err
			}
			if err := requireMandate(ctx, q, i.CoachID, i.ClubID, "coach"); err != nil {
				return err
			}
			if problem, err := q.InvitationProblem(ctx, i.ID); err != nil || problem != "" {
				return errors.Join(err, errInvitationMoved)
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
	return s.act(ctx, me, in.ID, "any", "invitation_cancelled", func(q *db.Queries, r db.InvitationsForRow) error {
		as := showInvitation(r).As
		n, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: r.Invitation.ID, Reason: in.Body.Reason, EndedBy: as})
		if err == nil && n == 0 {
			return errInvitationMoved
		}
		if err == nil && as == "officer" {
			return q.ActedForClub(ctx, db.ActedForClubParams{ID: r.Invitation.ID, OfficerID: me.ID})
		}
		return err
	})
}
