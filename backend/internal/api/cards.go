package api

import (
	"context"
	"errors"
	"net/http"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
)

// Everyone with an open account sees the cards whose family agreed to that. The one rule is
// viewer_sees_player in the database; nothing here decides it a second time.

// Card is what somebody outside the family sees of a player. It has its own fields, so a new
// one on PlayerCard, such as a phone or a school, never gets here by itself.
type Card struct {
	ID               uuid.UUID `json:"id"`
	FirstName        string    `json:"first_name"`
	Age              int       `json:"age"`
	Category         string    `json:"category" enum:"boys,girls"`
	Position         string    `json:"position" enum:"point_guard,shooting_guard,small_forward,power_forward,center"`
	OtherPositions   []string  `json:"other_positions" enum:"point_guard,shooting_guard,small_forward,power_forward,center" doc:"In the player's own order"`
	SecondPosition   *string   `json:"second_position,omitempty" enum:"point_guard,shooting_guard,small_forward,power_forward,center" deprecated:"true" doc:"The first of other_positions"`
	HeightCm         *int32    `json:"height_cm" nullable:"true" doc:"null means not known"`
	HeightMeasuredIn string    `json:"height_measured_in,omitempty" doc:"The month, such as 2026-11"`
	WeightKg         *int32    `json:"weight_kg,omitempty"`
	DominantHand     *string   `json:"dominant_hand,omitempty" enum:"right,left,both"`
	Registration     string    `json:"registration" enum:"free,registered,unsure"`
	Governorate      string    `json:"governorate"`
	Strengths        []string  `json:"strengths"`
	Clips            int32     `json:"clips" doc:"How many approved clips there are"`
	ClipsMs          int32     `json:"clips_ms" doc:"Their length together"`
	Photo            *Photo    `json:"photo,omitempty" doc:"Left out when there is no approved one. In a list both links open the small copy"`
	Synthetic        bool      `json:"synthetic" doc:"Made-up player. Always true for now"`
}

type CardPage struct {
	Cards []Card     `json:"cards"`
	Next  *uuid.UUID `json:"next,omitempty" doc:"Send it as before for the next page. Left out on the last one"`
}

// WholeCard is one card, opened.
type WholeCard struct {
	Card
	Experience string      `json:"experience"`
	Clubs      []PlayedFor `json:"clubs" doc:"As the player says it, not checked by us"`
	Social     []Social    `json:"social" doc:"Their accounts elsewhere, as the player says them. Empty too when they aren't shown"`
	Videos     []CardClip  `json:"videos"`
	// Where a child is and when, so only for a coach whose need shows them.
	Travel       string   `json:"travel,omitempty" doc:"Only for a coach with an open need that shows this player"`
	TrainingDays []string `json:"training_days,omitempty" doc:"Only for a coach with an open need that shows this player"`
	Mine         bool     `json:"mine" doc:"My own card or that of a player I answer for, as others see it"`
}

type CardClip struct {
	ID         uuid.UUID `json:"id"`
	DurationMs int32     `json:"duration_ms"`
	Setting    string    `json:"setting" enum:"match,training"`
	Jersey     string    `json:"jersey"`
	Moments    []Moment  `json:"moments"`
}

type SearchRequest struct {
	Category    string `query:"category" enum:"boys,girls"`
	Position    string `query:"position" enum:"point_guard,shooting_guard,small_forward,power_forward,center" doc:"Everyone who plays it, as their main position or another"`
	MinAge      int32  `query:"min_age" minimum:"0" maximum:"100"`
	MaxAge      int32  `query:"max_age" minimum:"0" maximum:"100" default:"100"`
	MinHeightCm int32  `query:"min_height_cm" minimum:"0" maximum:"240" doc:"Players whose height isn't known are still shown"`
	Governorate string `query:"governorate" maxLength:"40"`
	Hand        string `query:"dominant_hand" enum:"right,left,both"`
	Name        string `query:"name" maxLength:"40" doc:"Part of the first name"`
	Before      string `query:"before" format:"uuid" doc:"next of the page before this one"`
}

const cardsOnPage = 20

// searchesAtOnce is for one account in 15 minutes, so a program can't walk through everybody.
const searchesAtOnce = 120

var (
	errTooManyCards    = fail(http.StatusTooManyRequests, "too_many_cards", "this account opened the most cards it can in one day")
	errTooManySearches = fail(http.StatusTooManyRequests, "too_many_searches", "wait 15 minutes before searching again")
)

func (s *Server) cardRoutes() {
	handle(s, signedIn, "cards", "search-cards", "GET", "/cards",
		"Players' cards, newest first. Unless /me says that cards is open, only those of my own family. Nobody learns how many there are", s.searchCards)
	handle(s, signedIn, "cards", "open-card", "GET", "/cards/{id}",
		"One card with its approved clips. Kept on record, and limited for each account and day", s.openCard)
	handle(s, reviewer, "review", "allow-cards", "PUT", "/review/people/{id}/cards",
		"Let an adult see other families' cards, or shut any account out of them. A coach who is shut out still sees the players of their needs: revoke the mandate or suspend the account for that", s.allowCards)
}

func cardOf(p db.Player, clips, ms int32) Card {
	c := Card{
		ID: p.ID, FirstName: p.FirstName, Age: ageToday(p.BirthDate), Category: p.Category, Position: p.Position, OtherPositions: p.OtherPositions, SecondPosition: second(p),
		HeightCm: p.HeightCm, WeightKg: p.WeightKg, DominantHand: p.DominantHand, Registration: p.Registration, Governorate: p.Governorate,
		Strengths: p.Strengths, Clips: clips, ClipsMs: ms, Synthetic: p.Synthetic,
	}
	if p.HeightMeasuredOn != nil {
		c.HeightMeasuredIn = p.HeightMeasuredOn.Format("2006-01")
	}
	return c
}

func (s *Server) searchCards(ctx context.Context, me db.User, in *SearchRequest) (*Out[CardPage], error) {
	if !s.searches.allow(me.ID.String(), time.Now()) {
		s.log.WarnContext(ctx, "an account searches the cards faster than a person", "viewer", me.ID)
		return nil, errTooManySearches
	}
	var before *uuid.UUID
	if in.Before != "" {
		id, err := uuid.Parse(in.Before)
		if err != nil {
			return nil, invalid("bad_page", "before is the next of an earlier page")
		}
		before = &id
	}
	access, err := s.q.CardsAccess(ctx, db.CardsAccessParams{Viewer: me.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck})
	if err != nil {
		return nil, err
	}
	rows, err := s.q.SearchCards(ctx, db.SearchCardsParams{
		OnlyOwn: access != "open", // the rule would say no to each of the others, one by one
		Viewer:  me.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck, Before: before, Category: in.Category, Position: in.Position, MinAge: in.MinAge, MaxAge: in.MaxAge,
		MinHeightCm: in.MinHeightCm, Governorate: in.Governorate, Hand: in.Hand, Name: in.Name, Most: cardsOnPage + 1,
	})
	if err != nil {
		return nil, err
	}
	page := CardPage{}
	if len(rows) > cardsOnPage {
		rows = rows[:cardsOnPage]
		page.Next = &rows[cardsOnPage-1].Player.ID
	}
	photos, err := s.cardPhotos(ctx, s.q, each(rows, func(r db.SearchCardsRow) uuid.UUID { return r.Player.ID }))
	if err != nil {
		return nil, err
	}
	var others []uuid.UUID
	for _, r := range rows {
		if !r.Mine {
			others = append(others, r.Player.ID)
		}
	}
	if err := s.recordPhotos(ctx, me.ID, others, photos); err != nil {
		return nil, err
	}
	page.Cards = each(rows, func(r db.SearchCardsRow) Card {
		c := cardOf(r.Player, r.Clips, r.ClipsMs)
		if f := photos[c.ID]; f != nil { // the large ones only with the card, whose openings are limited
			c.Photo = &Photo{f.Small, f.Small}
		}
		return c
	})
	return out(page), nil
}

// seesCard answers not_found unless the person may see this card now, also if it doesn't exist.
func (s *Server) seesCard(ctx context.Context, q *db.Queries, me, player uuid.UUID) (db.HowSeenRow, error) {
	how, err := q.HowSeen(ctx, db.HowSeenParams{Viewer: me, Player: player, AdultsNeedCheck: s.cfg.AdultsNeedCheck})
	if err == nil && !how.AsViewer && !how.AsCoach {
		return how, errNotFound
	}
	return how, err
}

func (s *Server) openCard(ctx context.Context, me db.User, in *ByID) (*Out[WholeCard], error) {
	var card WholeCard
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockUser(ctx, me.ID); errors.Is(err, pgx.ErrNoRows) { // keeps the count below right
			return errSignedOut
		} else if err != nil {
			return err
		}
		how, err := s.seesCard(ctx, q, me.ID, in.ID)
		if err != nil {
			return err
		}
		if !how.AsFamily {
			others, err := q.OtherCardsToday(ctx, db.OtherCardsTodayParams{ViewerID: me.ID, PlayerID: in.ID})
			if err != nil {
				return err
			}
			if int(others) >= s.cfg.CardsPerDay {
				s.log.WarnContext(ctx, "an account reached its limit of cards for today", "viewer", me.ID, "cards", others)
				return errTooManyCards
			}
			if err := q.SaveCardView(ctx, db.SaveCardViewParams{ViewerID: me.ID, PlayerID: in.ID}); err != nil {
				return err
			}
		}
		p, err := q.Player(ctx, in.ID)
		if err != nil {
			return err
		}
		videos, err := q.ApprovedVideosOfPlayers(ctx, []uuid.UUID{p.ID})
		if err != nil {
			return err
		}
		card = WholeCard{Experience: p.Experience, Mine: how.AsFamily, Videos: []CardClip{}, Clubs: []PlayedFor{}, Social: []Social{}}
		var ms int32
		for _, row := range videos {
			v := showVideo(row)
			ms += v.DurationMs
			card.Videos = append(card.Videos, CardClip{v.ID, v.DurationMs, v.Setting, v.Jersey, v.Moments})
		}
		card.Card = cardOf(p, int32(len(videos)), ms)
		if how.AsViewer { // an older yes covers neither the photo nor the clubs
			photos, err := s.cardPhotos(ctx, q, []uuid.UUID{p.ID})
			if err != nil {
				return err
			}
			card.Photo, card.Clubs = photos[p.ID], playedFor(p)
			shown, err := q.SocialShown(ctx, p.ID)
			if err != nil {
				return err
			}
			if shown {
				card.Social = socialOf(p)
			}
		}
		if how.AsCoach {
			card.Travel, card.TrainingDays = p.Travel, p.TrainingDays
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out(card), nil
}

type AllowCardsRequest struct {
	ByID
	Body struct {
		Allow bool `json:"allow" doc:"A player under 18 needs no yes: true only takes an earlier no back"`
	}
}

func (s *Server) allowCards(ctx context.Context, me db.User, in *AllowCardsRequest) (*Empty, error) {
	if in.ID == me.ID {
		return nil, conflict("own_account", "another reviewer decides about your account")
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockUser(ctx, in.ID); err != nil {
			return err
		}
		people, err := q.UsersByID(ctx, []uuid.UUID{in.ID})
		if err != nil {
			return err
		}
		access := db.CardsAccessParams{Viewer: in.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck}
		before, err := q.CardsAccess(ctx, access)
		if err != nil {
			return err
		}
		if in.Body.Allow && len(people) == 1 && people[0].Phone != nil { // a reviewer who lets them in knows
			if err := q.ForgetMarks(ctx, db.ForgetMarksParams{Kind: "shut_out", PhoneHash: s.cfg.Guardian.HidePhone(*people[0].Phone)}); err != nil {
				return err
			}
		}
		if err := q.AllowCards(ctx, db.AllowCardsParams{ID: in.ID, Allow: in.Body.Allow}); err != nil {
			return err
		}
		after, err := q.CardsAccess(ctx, access)
		if err != nil || after != "open" || before == "open" {
			return err
		}
		return q.InsertNotification(ctx, db.InsertNotificationParams{UserID: in.ID, Kind: "cards_opened"})
	})
}

// newUser makes an account. On the phone of one that was shut out it starts shut out too.
func (s *Server) newUser(ctx context.Context, q *db.Queries, in db.InsertUserParams) (db.User, error) {
	u, err := q.InsertUser(ctx, in)
	if err != nil {
		return u, err
	}
	before, err := s.shutOutBefore(ctx, q, u)
	if err != nil || !before {
		return u, err
	}
	no := false
	u.MaySeeCards = &no
	return u, q.AllowCards(ctx, db.AllowCardsParams{ID: u.ID, Allow: no})
}

func (s *Server) shutOutBefore(ctx context.Context, q *db.Queries, u db.User) (bool, error) {
	if u.Phone == nil {
		return false, nil
	}
	n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "shut_out", PhoneHash: s.cfg.Guardian.HidePhone(*u.Phone), Days: int32(s.cfg.Guardian.DeclinedDays)})
	return n > 0, err
}
