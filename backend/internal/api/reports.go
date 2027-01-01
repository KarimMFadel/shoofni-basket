package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/jobs"
)

// People never learn that they were reported, or by whom. They don't have each
// other's ids either, so a report names a side of an invitation, or a card, or only says what happened.

type ReportInput struct {
	About        string     `json:"about" enum:"coach,officer,guardian,player_card,invitation,general" doc:"player_card goes with player_id, general with neither id, the rest with invitation_id. invitation is for a problem with the details. general is for anything else, and the only one while a player's account isn't open"`
	Reason       string     `json:"reason" enum:"money,changed_place,impersonation,behaviour,false_information,inappropriate_content,looks_under_18,other" doc:"looks_under_18 is only for an adult player: about the player_card, or about guardian in an invitation"`
	Note         string     `json:"note,omitempty" maxLength:"1000" doc:"Needed for general"`
	InvitationID *uuid.UUID `json:"invitation_id,omitempty"`
	PlayerID     *uuid.UUID `json:"player_id,omitempty"`
	Block        string     `json:"block,omitempty" enum:"coach,club" doc:"Only for the guardian: block at the same time"`
}

type MyReport struct {
	ID        uuid.UUID `json:"id"`
	About     string    `json:"about"`
	Reason    string    `json:"reason"`
	Note      string    `json:"note"`
	Status    string    `json:"status" enum:"open,closed"`
	CreatedAt time.Time `json:"created_at"`
}

type NewReportRequest struct {
	Once
	Body ReportInput
}

type BlockRequest struct {
	Body struct {
		InvitationID uuid.UUID `json:"invitation_id"`
		Who          string    `json:"who" enum:"coach,club" doc:"club covers everyone who coaches for it now or later, also through another club"`
	}
}

type Block struct {
	ID        uuid.UUID `json:"id"`
	Who       string    `json:"who" enum:"coach,club"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
}

// Report is what the reviewer sees.
type Report struct {
	MyReport
	Reporter     Person              `json:"reporter"`
	Reported     *Person             `json:"reported" doc:"null when the report is about the invitation itself"`
	ReportedName string              `json:"reported_name" doc:"As it was when reported"`
	PlayerID     *uuid.UUID          `json:"player_id"`
	InvitationID *uuid.UUID          `json:"invitation_id" doc:"null once the invitation was erased"`
	Invitation   *ReportedInvitation `json:"invitation" doc:"As it was when reported"`
	Outcome      *string             `json:"outcome" enum:"acted,no_action"`
	OutcomeNote  string              `json:"outcome_note"`
	ClosedAt     *time.Time          `json:"closed_at"`
}

// ReportedInvitation says nothing about the player, so it may outlive an erasure.
type ReportedInvitation struct {
	State string `json:"state"`
	InvitationDetails
	ClubName    string `json:"club_name"`
	CoachName   string `json:"coach_name"`
	OfficerName string `json:"officer_name"`
}

type CloseReportRequest struct {
	ByID
	Body struct {
		Outcome string `json:"outcome" enum:"acted,no_action"`
		Note    string `json:"note,omitempty" maxLength:"1000" doc:"Only reviewers read it"`
	}
}

const (
	maxOpenReports = 10
	// From one phone in 7 days, also if the account was erased and opened again in between.
	maxReports        = 20
	maxReportsNotOpen = 10
)

var errTooManyReports = fail(http.StatusTooManyRequests, "too_many_reports", "the reviewer has to answer your earlier reports first")

var errNotAdult = invalid("not_an_adult", "looks_under_18 is about a player who signed up as 18 or older")

func (s *Server) reportRoutes() {
	handle(s, anyAccount, "report", "create-report", "POST", "/reports", "Tell the reviewer about a person, a card, an invitation or anything else", s.createReport)
	handle(s, anyAccount, "report", "list-my-reports", "GET", "/reports", "Reports I sent",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[[]MyReport], error) {
			rows, err := s.q.ReportsBy(ctx, me.ID)
			return out(each(rows, showMyReport)), err
		})
	handle(s, evenClosed, "report", "create-block", "POST", "/blocks",
		"Guardian: shut out a coach or a club. They stop seeing my players, and open invitations are cancelled without saying why", s.createBlock)
	handle(s, signedIn, "report", "list-blocks", "GET", "/blocks", "Who I blocked",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[[]Block], error) {
			rows, err := s.q.BlocksOf(ctx, me.ID)
			return out(each(rows, showBlock)), err
		})
	handle(s, signedIn, "report", "delete-block", "DELETE", "/blocks/{id}", "Unblock. Cancelled invitations stay cancelled",
		func(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
			return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
				return found(q.DeleteBlock(ctx, db.DeleteBlockParams{ID: in.ID, GuardianID: me.ID}))
			})
		})
	handle(s, reviewer, "review", "list-reports", "GET", "/review/reports", "Reports, open ones first and the oldest of them on top. One I am part of, or my own child sent, is left out", s.listReports)
	handle(s, reviewer, "review", "close-report", "POST", "/review/reports/{id}/close", "Record what was decided", s.closeReport)
}

func (s *Server) createReport(ctx context.Context, me db.User, in *NewReportRequest) (*Out[MyReport], error) {
	b := in.Body
	general := b.About == "general"
	if (b.About == "player_card") != (b.PlayerID != nil) || (b.About == "player_card" || general) == (b.InvitationID != nil) || general && b.Block != "" {
		return nil, invalid("wrong_target", "player_card goes with player_id, general with nothing, the rest with invitation_id")
	}
	if general && strings.TrimSpace(b.Note) == "" {
		return nil, invalid("note_needed", "write what happened")
	}
	most := int32(maxReports)
	if state := ctx.Value(accountKey{}); state == "waiting" || state == "held" || state == "closed" {
		most = maxReportsNotOpen
		if !general && state == "closed" {
			return nil, errClosed
		} else if !general {
			return nil, errAwaiting
		}
	}
	if b.Reason == "looks_under_18" && b.About != "player_card" && b.About != "guardian" {
		return nil, errNotAdult
	}
	var report db.Report
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockUser(ctx, me.ID); err != nil { // keeps the count below right
			return err
		}
		earlier, err := in.made(ctx, q, me.ID, "report", in.Body)
		if err != nil {
			return err
		}
		if earlier != nil {
			report, err = q.ReportBy(ctx, db.ReportByParams{ID: *earlier, ReporterID: me.ID})
			return err
		}
		open, err := q.CountOpenReportsBy(ctx, me.ID)
		if err != nil {
			return err
		}
		if open >= maxOpenReports {
			return errTooManyReports
		}
		phone := s.cfg.Guardian.HidePhone(*me.Phone)
		lately, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "reported", PhoneHash: phone, Days: 7})
		if err != nil {
			return err
		}
		if lately >= most {
			return errTooManyReports
		}
		if err := q.Mark(ctx, db.MarkParams{Kind: "reported", PhoneHash: phone}); err != nil {
			return err
		}
		row := db.InsertReportParams{ReporterID: me.ID, About: b.About, Reason: b.Reason, Note: b.Note, InvitationID: b.InvitationID, Involved: []uuid.UUID{me.ID}}
		switch b.About {
		case "general":
		case "player_card":
			err = s.reportCard(ctx, q, me, *b.PlayerID, &row)
		default:
			err = s.reportInvitation(ctx, q, me, b, &row)
		}
		if err != nil {
			return err
		}
		if b.Reason == "looks_under_18" {
			if p, err := q.Player(ctx, *row.PlayerID); err != nil {
				return err
			} else if !isAdult(p) {
				return errNotAdult
			}
		}
		if report, err = q.InsertReport(ctx, row); err != nil {
			return err
		}
		if err := in.keep(ctx, q, me.ID, "report", report.ID); err != nil {
			return err
		}
		if err := q.KeepFromGuardian(ctx, me.ID); err != nil {
			return err
		}
		if report, err = q.ReportBy(ctx, db.ReportByParams{ID: report.ID, ReporterID: me.ID}); err != nil {
			return err
		}
		told, err := q.NotifyReviewers(ctx, db.NotifyReviewersParams{Kind: "report_opened", ExceptIds: report.Involved})
		if err == nil && told == 0 {
			s.log.ErrorContext(ctx, "nobody can handle this report: every reviewer is part of it. Add a reviewer", "report", report.ID)
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return out(showMyReport(report)), nil
}

func (s *Server) reportCard(ctx context.Context, q *db.Queries, me db.User, player uuid.UUID, row *db.InsertReportParams) error {
	how, err := s.seesCard(ctx, q, me.ID, player)
	if err != nil {
		return err
	}
	if how.AsFamily {
		return invalid("own_side", "this is your own card")
	}
	p, err := q.Player(ctx, player)
	row.PlayerID, row.AboutID, row.Involved = &p.ID, &p.GuardianID, append(row.Involved, p.GuardianID)
	return err
}

func (s *Server) reportInvitation(ctx context.Context, q *db.Queries, me db.User, b ReportInput, row *db.InsertReportParams) error {
	r, err := s.findInvitation(ctx, q, me, *b.InvitationID)
	if err != nil {
		return err
	}
	i := r.Invitation
	row.PlayerID = &i.PlayerID
	row.Involved = append(row.Involved, i.CoachID, r.GuardianID)
	row.Involved = append(row.Involved, i.Deciders...)
	switch b.About {
	case "coach":
		row.AboutID = &i.CoachID
	case "guardian":
		// Whoever answered when it was sent: the player of 18 isn't to blame for a former guardian.
		then, err := q.AnsweredAt(ctx, db.AnsweredAtParams{PlayerID: i.PlayerID, At: i.CreatedAt})
		if errors.Is(err, pgx.ErrNoRows) {
			then = r.GuardianID
		} else if err != nil {
			return err
		}
		row.AboutID, row.Involved = &then, append(row.Involved, then)
	case "officer":
		if i.ClubDecidedBy == nil {
			return invalid("nobody_to_report", "no officer has answered this invitation")
		}
		row.AboutID = i.ClubDecidedBy
	}
	if row.AboutID != nil && *row.AboutID == me.ID {
		return invalid("own_side", "this is you")
	}
	if row.Invitation, err = json.Marshal(ReportedInvitation{
		i.State, InvitationDetails{i.StartsAt, i.Venue, i.Handover, i.CostNote}, r.ClubName, r.CoachName, r.OfficerName,
	}); err != nil {
		return err
	}
	if b.Block == "" {
		return nil
	}
	_, err = block(ctx, q, me, r, b.Block)
	return err
}

func block(ctx context.Context, q *db.Queries, me db.User, r db.InvitationsForRow, who string) (db.Block, error) {
	if !r.AsGuardian {
		return db.Block{}, fail(http.StatusForbidden, "wrong_side", "only the guardian can block")
	}
	row := db.SaveBlockParams{GuardianID: me.ID}
	if who == "club" {
		row.ClubID = &r.Invitation.ClubID
	} else {
		row.CoachID = &r.Invitation.CoachID
	}
	// Waits for an invitation that is being sent right now, so the check below sees it.
	if _, err := q.LockPlayersOf(ctx, me.ID); err != nil {
		return db.Block{}, err
	}
	b, err := q.SaveBlock(ctx, row)
	if err != nil {
		return b, err
	}
	if err := jobs.RecheckInvitations(ctx, q, nil); err != nil {
		return b, err
	}
	return b, q.NoTextFor(ctx, me.ID)
}

func (s *Server) createBlock(ctx context.Context, me db.User, in *BlockRequest) (*Out[Block], error) {
	var result Block
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		r, err := s.findInvitation(ctx, q, me, in.Body.InvitationID)
		if err != nil {
			return err
		}
		b, err := block(ctx, q, me, r, in.Body.Who)
		result = Block{b.ID, in.Body.Who, r.CoachName, b.CreatedAt}
		if in.Body.Who == "club" {
			result.Name = r.ClubName
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return out(result), nil
}

func showBlock(b db.BlocksOfRow) Block {
	who := "coach"
	if b.ClubID != nil {
		who = "club"
	}
	return Block{b.ID, who, b.Name, b.CreatedAt}
}

func showMyReport(r db.Report) MyReport {
	status := "open"
	if r.ClosedAt != nil {
		status = "closed"
	}
	return MyReport{r.ID, r.About, r.Reason, r.Note, status, r.CreatedAt}
}

func (s *Server) listReports(ctx context.Context, me db.User, _ *Empty) (*Out[[]Report], error) {
	rows, err := s.q.ReportsForReviewer(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	var ids []uuid.UUID
	for _, r := range rows {
		ids = append(ids, r.ReporterID)
		if r.AboutID != nil {
			ids = append(ids, *r.AboutID)
		}
	}
	users, err := s.q.UsersByID(ctx, ids)
	if err != nil {
		return nil, err
	}
	people, err := s.showPeople(ctx, users)
	if err != nil {
		return nil, err
	}
	byID := map[uuid.UUID]Person{}
	for _, p := range people {
		byID[p.ID] = p
	}
	reports := make([]Report, len(rows))
	for i, r := range rows {
		v := Report{
			MyReport: showMyReport(r), Reporter: byID[r.ReporterID], ReportedName: r.AboutName, PlayerID: r.PlayerID, InvitationID: r.InvitationID,
			Outcome: r.Outcome, OutcomeNote: r.OutcomeNote, ClosedAt: r.ClosedAt,
		}
		if r.AboutID != nil {
			p := byID[*r.AboutID]
			v.Reported = &p
		}
		if r.Invitation != nil {
			if err := json.Unmarshal(r.Invitation, &v.Invitation); err != nil {
				return nil, err
			}
		}
		reports[i] = v
	}
	return out(reports), nil
}

func (s *Server) closeReport(ctx context.Context, me db.User, in *CloseReportRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		r, err := q.LockReport(ctx, in.ID)
		if err != nil {
			return err
		}
		if slices.Contains(r.Involved, me.ID) {
			return fail(http.StatusForbidden, "own_report", "another reviewer has to handle this one")
		}
		if r.ClosedAt != nil {
			return conflict("already_closed", "this report is already closed")
		}
		if err := q.CloseReport(ctx, db.CloseReportParams{ID: r.ID, ReviewerID: me.ID, Outcome: in.Body.Outcome, OutcomeNote: in.Body.Note}); err != nil {
			return err
		}
		return q.InsertNotification(ctx, db.InsertNotificationParams{UserID: r.ReporterID, Kind: "report_closed"})
	})
}
