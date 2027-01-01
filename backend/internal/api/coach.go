package api

import (
	"context"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
)

type NeedInput struct {
	ClubID      uuid.UUID `json:"club_id"`
	Category    string    `json:"category" enum:"boys,girls"`
	Position    string    `json:"position" enum:"point_guard,shooting_guard,small_forward,power_forward,center"`
	MinAge      int32     `json:"min_age" minimum:"0" maximum:"100"`
	MaxAge      int32     `json:"max_age" minimum:"0" maximum:"100"`
	MinHeightCm *int32    `json:"min_height_cm,omitempty" minimum:"50" maximum:"240" doc:"Players whose height isn't known are still shown"`
	Note        string    `json:"note,omitempty" maxLength:"500"`
}

type Need struct {
	ID uuid.UUID `json:"id"`
	NeedInput
	ReplyBy   time.Time `json:"reply_by"`
	Open      bool      `json:"open"`
	CreatedAt time.Time `json:"created_at"`
}

// Candidate is all a coach sees of a player: no birth date, no family name, no
// phone. Those columns never reach this type.
type Candidate struct {
	ID  uuid.UUID `json:"id"`
	Age int       `json:"age"`
	PlayerCard
	Adult              bool      `json:"adult" doc:"18 or older, and answers for themselves. An invitation then needs no handover"`
	MayAskPreviousClub bool      `json:"may_ask_previous_club" doc:"The guardian agreed that the coach asks about the player at their previous club"`
	Synthetic          bool      `json:"synthetic"`
	Photo              *Photo    `json:"photo,omitempty" doc:"Left out when there is none to show"`
	Videos             []Video   `json:"videos"`
	Response           *Response `json:"response"`
}

type ResponseInput struct {
	Decision string `json:"decision" enum:"trial,question,save,decline" doc:"See them in a trial, need to know something, keep for later, not suitable"`
	Note     string `json:"note,omitempty" maxLength:"500" doc:"Only this coach reads it"`
}

type Response struct {
	ResponseInput
	UpdatedAt time.Time `json:"updated_at"`
}

type NewNeedRequest struct {
	Once
	Body NeedInput
}

type RespondRequest struct {
	ByID
	PlayerID uuid.UUID `path:"player_id"`
	Body     ResponseInput
}

func (s *Server) coachRoutes() {
	handle(s, signedIn, "coach", "list-my-needs", "GET", "/needs", "My needs",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[[]Need], error) {
			rows, err := s.q.NeedsOfCoach(ctx, me.ID)
			return out(each(rows, showNeed)), err
		})
	handle(s, signedIn, "coach", "create-need", "POST", "/needs", "Say which player the team needs", s.createNeed)
	handle(s, signedIn, "coach", "close-need", "POST", "/needs/{id}/close", "Stop looking. Its players are no longer shown", s.closeNeed)
	handle(s, signedIn, "coach", "list-candidates", "GET", "/needs/{id}/players", "Players who fit the need, with my answers", s.listCandidates)
	handle(s, signedIn, "coach", "respond", "PUT", "/needs/{id}/players/{player_id}/response", "Answer one player card", s.respond)
}

func showNeed(n db.Need) Need {
	return Need{n.ID, NeedInput{n.ClubID, n.Category, n.Position, n.MinAge, n.MaxAge, n.MinHeightCm, n.Note}, n.ReplyBy, n.ClosedAt == nil, n.CreatedAt}
}

var errNoMandate = fail(403, "no_mandate", "a verified identity and a current mandate from the club are needed")

func requireMandate(ctx context.Context, q *db.Queries, who, club uuid.UUID, kind string) error {
	ok, err := q.HasMandate(ctx, db.HasMandateParams{Who: who, Club: club, Kind: kind})
	if err == nil && !ok {
		return errNoMandate
	}
	return err
}

func (s *Server) createNeed(ctx context.Context, me db.User, in *NewNeedRequest) (*Out[Need], error) {
	b := in.Body
	if b.MinAge > b.MaxAge {
		return nil, invalid("bad_age_range", "min_age is above max_age")
	}
	var n db.Need
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if err := requireMandate(ctx, q, me.ID, b.ClubID, "coach"); err != nil {
			return err
		}
		earlier, err := in.made(ctx, q, me.ID, "need", in.Body)
		if err != nil {
			return err
		}
		if earlier != nil {
			n, err = q.NeedOfCoach(ctx, db.NeedOfCoachParams{ID: *earlier, CoachID: me.ID})
			return err
		}
		n, err = q.InsertNeed(ctx, db.InsertNeedParams{
			CoachID: me.ID, ClubID: b.ClubID, Category: b.Category, Position: b.Position, MinAge: b.MinAge, MaxAge: b.MaxAge,
			MinHeightCm: b.MinHeightCm, Note: b.Note, ReplyBy: time.Now().Add(time.Duration(s.cfg.ReplyHours) * time.Hour),
		})
		if err != nil {
			return err
		}
		return in.keep(ctx, q, me.ID, "need", n.ID)
	})
	if err != nil {
		return nil, err
	}
	return out(showNeed(n)), nil
}

func (s *Server) closeNeed(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.NeedOfCoach(ctx, db.NeedOfCoachParams{ID: in.ID, CoachID: me.ID}); err != nil {
			return err
		}
		_, err := q.CloseNeed(ctx, db.CloseNeedParams{ID: in.ID, CoachID: me.ID})
		return err
	})
}

func (s *Server) listCandidates(ctx context.Context, me db.User, in *ByID) (*Out[[]Candidate], error) {
	n, err := s.q.NeedOfCoach(ctx, db.NeedOfCoachParams{ID: in.ID, CoachID: me.ID})
	if err != nil {
		return nil, err
	}
	// The query shows nobody without a mandate; this explains the empty list.
	if err := requireMandate(ctx, s.q, me.ID, n.ClubID, "coach"); err != nil {
		return nil, err
	}
	rows, err := s.q.PlayersForNeed(ctx, db.PlayersForNeedParams{NeedID: n.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck})
	if err != nil {
		return nil, err
	}
	videos, err := s.q.ApprovedVideosOfPlayers(ctx, each(rows, func(r db.PlayersForNeedRow) uuid.UUID { return r.Player.ID }))
	if err != nil {
		return nil, err
	}
	var withPhoto []uuid.UUID
	for _, r := range rows {
		if r.CurrentYes {
			withPhoto = append(withPhoto, r.Player.ID)
		}
	}
	photos, err := s.cardPhotos(ctx, s.q, withPhoto)
	if err != nil {
		return nil, err
	}
	if len(rows) > 0 { // a whole card, with or without a photo
		if err := s.q.SavePhotoViews(ctx, db.SavePhotoViewsParams{ViewerID: me.ID, PlayerIds: each(rows, func(r db.PlayersForNeedRow) uuid.UUID { return r.Player.ID })}); err != nil {
			return nil, err
		}
	}
	byPlayer := map[uuid.UUID][]Video{}
	for _, v := range videos {
		byPlayer[v.PlayerID] = append(byPlayer[v.PlayerID], showVideo(v))
	}
	return out(each(rows, func(r db.PlayersForNeedRow) Candidate {
		c := Candidate{
			ID: r.Player.ID, Age: ageToday(r.Player.BirthDate), PlayerCard: showCard(r.Player),
			MayAskPreviousClub: r.MayAskPreviousClub, Synthetic: r.Player.Synthetic, Adult: isAdult(r.Player), Photo: photos[r.Player.ID], Videos: byPlayer[r.Player.ID],
		}
		if !r.CurrentYes {
			c.Clubs = []PlayedFor{}
		}
		if c.Videos == nil {
			c.Videos = []Video{}
		}
		if r.Decision != nil {
			c.Response = &Response{ResponseInput{*r.Decision, *r.ResponseNote}, *r.RespondedAt}
		}
		return c
	})), nil
}

// needAndPlayer checks that the need is mine and shows this player right now.
func needAndPlayer(ctx context.Context, q *db.Queries, me, need, player uuid.UUID) (db.Need, error) {
	n, err := q.NeedOfCoach(ctx, db.NeedOfCoachParams{ID: need, CoachID: me})
	if err != nil {
		return n, err
	}
	if err := requireMandate(ctx, q, me, n.ClubID, "coach"); err != nil {
		return n, err
	}
	ok, err := q.NeedShowsPlayer(ctx, db.NeedShowsPlayerParams{NeedID: need, PlayerID: player})
	if err == nil && !ok {
		return n, errNotFound
	}
	return n, err
}

func (s *Server) respond(ctx context.Context, me db.User, in *RespondRequest) (*Out[Response], error) {
	if in.Body.Decision == "question" && in.Body.Note == "" {
		return nil, invalid("question_missing", "say what you need to know")
	}
	var r db.Response
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := needAndPlayer(ctx, q, me.ID, in.ID, in.PlayerID); err != nil {
			return err
		}
		var err error
		r, err = q.SaveResponse(ctx, db.SaveResponseParams{NeedID: in.ID, PlayerID: in.PlayerID, Decision: in.Body.Decision, Note: in.Body.Note})
		return err
	})
	if err != nil {
		return nil, err
	}
	return out(Response{ResponseInput{r.Decision, r.Note}, r.UpdatedAt}), nil
}
