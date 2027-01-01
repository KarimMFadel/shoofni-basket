package api

import (
	"context"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/guardian"
)

type TermsRequest struct {
	Version int32 `query:"version" minimum:"0" doc:"An older version that somebody accepted. Leave it out for the live one"`
}

type Terms struct {
	Version   int32     `json:"version"`
	Arabic    string    `json:"text_ar" doc:"Plain text. A line that begins with # or ## is a heading, one with - a point"`
	English   string    `json:"text_en"`
	CreatedAt time.Time `json:"created_at"`
}

type AcceptTermsRequest struct {
	Body struct {
		Version  int32  `json:"version" doc:"The version that was on the screen"`
		Language string `json:"language" enum:"ar,en" doc:"The language it was read in"`
	}
}

type MarketingRequest struct {
	ByID
	Body struct {
		Allowed bool `json:"allowed" doc:"false: the family or the adult player asked for no marketing. true: they take that back"`
	}
}

type MarketingAnswer struct {
	MayUse bool `json:"may_use" doc:"Whether the photo, clips and card may be used in marketing now: the live terms and a consent text that names marketing were agreed to, the card is published, and nobody asked for none. Nothing uses them yet"`
}

var (
	errTermsNeeded  = fail(403, "terms_needed", "accept the terms first")
	errTermsMissing = invalid("terms_needed", "accept the terms first")
	errTermsChanged = conflict("terms_changed", "there is a newer version of the terms; show it and ask again")
)

func (s *Server) termsRoutes() {
	handle(s, public, "account", "get-terms", "GET", "/terms", "The terms of use, in both languages",
		func(ctx context.Context, _ db.User, in *TermsRequest) (*Out[Terms], error) {
			t, err := s.q.Terms(ctx, in.Version)
			return out(Terms{t.Version, t.TextAr, t.TextEn, t.CreatedAt}), err
		})
	handle(s, anyAccount, "account", "accept-terms", "POST", "/terms/accept", "Accept the live terms, when /me says terms_needed. Signing up as an adult, agreeing at 18 and approving a player do it themselves",
		func(ctx context.Context, me db.User, in *AcceptTermsRequest) (*Empty, error) {
			return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
				if ctx.Value(accountKey{}) != notPlayer {
					if birth, err := q.BirthOf(ctx, me.ID); err != nil || ageToday(birth) < guardian.Adult {
						return errors.Join(err, errGuardianOnly)
					}
				}
				return s.acceptTerms(ctx, q, me.ID, in.Body.Version, in.Body.Language)
			})
		})
	handle(s, reviewer, "review", "get-marketing", "GET", "/review/players/{id}/marketing", "May this player's uploads be used in marketing",
		func(ctx context.Context, _ db.User, in *ByID) (*Out[MarketingAnswer], error) {
			if _, err := s.q.Player(ctx, in.ID); err != nil {
				return nil, err
			}
			may, err := s.q.MayUseInMarketing(ctx, in.ID)
			return out(MarketingAnswer{may}), err
		})
	handle(s, reviewer, "review", "set-marketing", "PUT", "/review/players/{id}/marketing", "Record that the family or the adult player wants no marketing, or takes that back. The card stays as visible as it was",
		func(ctx context.Context, me db.User, in *MarketingRequest) (*Empty, error) {
			return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
				return found(q.SetMarketing(ctx, db.SetMarketingParams{ID: in.ID, Allowed: in.Body.Allowed}))
			})
		})
}

// acceptTerms keeps who accepted which version, in which language and when.
func (s *Server) acceptTerms(ctx context.Context, q *db.Queries, who uuid.UUID, version int32, language string) error {
	if version == 0 {
		if s.cfg.TermsNeeded {
			return errTermsMissing
		}
		return nil
	}
	live, err := q.LiveTerms(ctx)
	if err != nil {
		return err
	}
	if version != live {
		return errTermsChanged
	}
	return q.AcceptTerms(ctx, db.AcceptTermsParams{UserID: who, Version: version, Language: language})
}
