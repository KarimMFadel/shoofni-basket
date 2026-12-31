package api

import (
	"context"
	"errors"
	"time"
	_ "time/tzdata" // the small server image has no time zones
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/jobs"
)

// PlayerCard is the player card from the coach's kit. Position and height must
// always be answered; a null height means "not known".
type PlayerCard struct {
	FirstName         string   `json:"first_name" minLength:"1" maxLength:"40"`
	Category          string   `json:"category" enum:"boys,girls"`
	Position          string   `json:"position" enum:"point_guard,shooting_guard,small_forward,power_forward,center"`
	SecondPosition    *string  `json:"second_position,omitempty" enum:"point_guard,shooting_guard,small_forward,power_forward,center"`
	HeightCm          *int32   `json:"height_cm" required:"true" nullable:"true" minimum:"100" maximum:"240" doc:"null means not known"`
	HeightMeasuredOn  *string  `json:"height_measured_on,omitempty" format:"date"`
	DominantHand      *string  `json:"dominant_hand,omitempty" enum:"right,left,both"`
	Experience        string   `json:"experience" maxLength:"500" doc:"Where they played, and in which seasons"`
	Registration      string   `json:"registration" enum:"free,registered,unsure" doc:"As the player says it, not checked with the federation"`
	Governorate       string   `json:"governorate" minLength:"1" maxLength:"40"`
	Travel            string   `json:"travel,omitempty" maxLength:"200" doc:"How far they can travel"`
	TrainingDays      []string `json:"training_days,omitempty" maxItems:"7" uniqueItems:"true" enum:"sat,sun,mon,tue,wed,thu,fri"`
	Strengths         []string `json:"strengths,omitempty" maxItems:"2" maxLength:"100"`
	Improving         string   `json:"improving,omitempty" maxLength:"200"`
	Stats             string   `json:"stats,omitempty" maxLength:"500" doc:"The number, its season and its source"`
	InformationSource string   `json:"information_source" enum:"player,former_coach,match_video"`
}

type PlayerInput struct {
	PlayerCard
	BirthDate string `json:"birth_date" format:"date" doc:"Coaches only ever see the age"`
}

// Player is what the family and the reviewer see.
type Player struct {
	ID uuid.UUID `json:"id"`
	PlayerInput
	Revision   int32     `json:"revision" doc:"Goes up with every edit. The reviewer sends back the one they read"`
	Status     string    `json:"status" enum:"draft,in_review,published,rejected"`
	ReviewNote string    `json:"review_note"`
	Synthetic  bool      `json:"synthetic" doc:"Made-up player. Always true for now"`
	Consents   []Consent `json:"consents"`
	Videos     []Video   `json:"videos"`
	OwnAccount bool      `json:"own_account" doc:"The player signed up themselves, so deleting the card erases that account too"`
}

type Consent struct {
	Kind        string     `json:"kind"`
	Version     int32      `json:"version"`
	Language    string     `json:"language" enum:"ar,en" doc:"The text the guardian read"`
	GrantedAt   time.Time  `json:"granted_at"`
	ExpiresAt   time.Time  `json:"expires_at"`
	WithdrawnAt *time.Time `json:"withdrawn_at"`
}

type ConsentText struct {
	Kind      string `json:"kind"`
	Version   int32  `json:"version"`
	Body      string `json:"body" doc:"In Arabic"`
	BodyEn    string `json:"body_en" doc:"The same version in English"`
	ValidDays int32  `json:"valid_days"`
}

type NewPlayerRequest struct {
	Once
	Body PlayerInput
}

// maxPlayers keeps one account from filling the reviewer's queue.
const maxPlayers = 10

type ChangePlayerRequest struct {
	ByID
	Body PlayerInput
}

type GrantRequest struct {
	ByID
	Body struct {
		Kind    string `json:"kind" enum:"show_profile,ask_previous_club"`
		Version int32  `json:"version" doc:"The version of the text the guardian read"`
		// Apps from before the English version only ever show the Arabic text.
		Language string `json:"language,omitempty" enum:"ar,en" default:"ar" doc:"The language of the text on the screen. Always send it"`
	}
}

type WithdrawRequest struct {
	ByID
	Kind string `path:"kind" enum:"show_profile,ask_previous_club"`
}

func (s *Server) playerRoutes() {
	handle(s, signedIn, "guardian", "list-my-players", "GET", "/players", "My players", s.listPlayers)
	handle(s, signedIn, "guardian", "create-player", "POST", "/players", "Add a player card", s.createPlayer)
	handle(s, signedIn, "guardian", "get-player", "GET", "/players/{id}", "One of my players", s.getPlayer)
	handle(s, signedIn, "guardian", "change-player", "PUT", "/players/{id}", "Change a card. A published card goes back to review", s.changePlayer)
	handle(s, signedIn, "guardian", "delete-player", "DELETE", "/players/{id}", "Erase a player, their videos and invitations. Also the player's own account, if own_account", s.deletePlayer)
	handle(s, signedIn, "guardian", "submit-player", "POST", "/players/{id}/submit", "Send the card to the reviewer. Needs the show_profile consent", s.submitPlayer)
	handle(s, signedIn, "guardian", "list-consent-texts", "GET", "/consent-texts", "The current consent texts", s.listConsentTexts)
	handle(s, signedIn, "guardian", "grant-consent", "POST", "/players/{id}/consents", "Agree to one text", s.grantConsent)
	handle(s, signedIn, "guardian", "withdraw-consent", "DELETE", "/players/{id}/consents/{kind}",
		"Withdraw a consent. Withdrawing show_profile hides the card at once, cancels invitations and erases the videos", s.withdrawConsent)
}

var egypt = func() *time.Location {
	place, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		panic(err) // time/tzdata is built in, so this can't happen
	}
	return place
}()

// ageToday counts by the date in Egypt, like need_shows_player in the database.
func ageToday(birth time.Time) int {
	day := time.Now().In(egypt)
	age := day.Year() - birth.Year()
	if day.Month() < birth.Month() || day.Month() == birth.Month() && day.Day() < birth.Day() {
		age--
	}
	return age
}

type playerDates struct {
	birth    time.Time
	measured *time.Time
}

func checkPlayer(in PlayerInput) (d playerDates, err error) {
	if d.birth, err = parseDate(in.BirthDate); err != nil {
		return d, err
	}
	// The first trial is for under 18s. The lowest age is still open.
	if age := ageToday(d.birth); age < 6 || age > 17 {
		return d, invalid("age_not_accepted", "players must be 6 to 17 years old")
	}
	d.measured, err = parseOptionalDate(in.HeightMeasuredOn)
	return d, err
}

func list(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}

func (s *Server) createPlayer(ctx context.Context, me db.User, in *NewPlayerRequest) (*Out[Player], error) {
	b := in.Body
	d, err := checkPlayer(b)
	if err != nil {
		return nil, err
	}
	var p db.Player
	err = s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		// The lock keeps the count right, and waits for an account that is being erased.
		if _, err := q.LockUser(ctx, me.ID); errors.Is(err, pgx.ErrNoRows) {
			return errSignedOut
		} else if err != nil {
			return err
		}
		earlier, err := in.made(ctx, q, me.ID, "player", in.Body)
		if err != nil {
			return err
		}
		if earlier != nil {
			p, err = q.MyPlayer(ctx, db.MyPlayerParams{ID: *earlier, Who: me.ID})
			return err
		}
		guardian, account := me.ID, (*uuid.UUID)(nil)
		if isPlayer(ctx) {
			if guardian, err = ownCard(ctx, q, me, d.birth); err != nil {
				return err
			}
			account = &me.ID
		} else {
			mine, err := q.PlayersUnderGuardian(ctx, me.ID)
			if err != nil {
				return err
			}
			if mine >= maxPlayers {
				return errTooManyPlayers
			}
		}
		p, err = q.InsertPlayer(ctx, db.InsertPlayerParams{
			GuardianID: guardian, PlayerUserID: account, FirstName: b.FirstName, BirthDate: d.birth, Category: b.Category, Position: b.Position,
			SecondPosition: b.SecondPosition, HeightCm: b.HeightCm, HeightMeasuredOn: d.measured, DominantHand: b.DominantHand,
			Experience: b.Experience, Registration: b.Registration, Governorate: b.Governorate, Travel: b.Travel,
			TrainingDays: list(b.TrainingDays), Strengths: list(b.Strengths), Improving: b.Improving, Stats: b.Stats, Source: b.InformationSource,
		})
		if err != nil {
			return err
		}
		if account != nil { // the next step, agreeing to show it, is the guardian's
			if err := q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_card_added", PlayerID: p.ID, ExceptID: me.ID}); err != nil {
				return err
			}
		}
		return in.keep(ctx, q, me.ID, "player", p.ID)
	})
	if err != nil {
		return nil, err
	}
	return s.showPlayer(ctx, p)
}

var errTooManyPlayers = conflict("too_many_players", "this account has the most players it can have")

// ownCard checks that a player may make their card now, and moves the birth date the
// guardian approved onto it. It returns the guardian.
func ownCard(ctx context.Context, q *db.Queries, me db.User, birth time.Time) (uuid.UUID, error) {
	a, err := q.LockPlayerAccount(ctx, me.ID)
	if err != nil {
		return uuid.UUID{}, err
	}
	// Again under the lock: the guardian may have withdrawn since the request came in.
	if state, err := q.AccountState(ctx, me.ID); err != nil || state != "open" {
		return uuid.UUID{}, errors.Join(err, errClosed)
	}
	if a.BirthDate == nil {
		return uuid.UUID{}, conflict("card_exists", "this account already has its card")
	}
	if !birth.Equal(*a.BirthDate) {
		return uuid.UUID{}, errGuardianOnly
	}
	return *a.GuardianID, q.MoveBirthDate(ctx, me.ID)
}

func (s *Server) changePlayer(ctx context.Context, me db.User, in *ChangePlayerRequest) (*Out[Player], error) {
	b := in.Body
	d, err := checkPlayer(b)
	if err != nil {
		return nil, err
	}
	var p db.Player
	err = s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		before, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if !d.birth.Equal(before.BirthDate) {
			if before.GuardianID != me.ID {
				return errGuardianOnly
			}
			if before.PlayerUserID != nil && ageToday(d.birth) < s.cfg.Guardian.MinAge {
				return errAge // too young for an account of their own
			}
		}
		if before.GuardianID != me.ID && before.Status == "published" {
			if err := q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_changed_card", PlayerID: before.ID, ExceptID: me.ID}); err != nil {
				return err
			}
		}
		p, err = q.UpdatePlayer(ctx, db.UpdatePlayerParams{
			ID: in.ID, FirstName: b.FirstName, BirthDate: d.birth, Category: b.Category, Position: b.Position,
			SecondPosition: b.SecondPosition, HeightCm: b.HeightCm, HeightMeasuredOn: d.measured, DominantHand: b.DominantHand,
			Experience: b.Experience, Registration: b.Registration, Governorate: b.Governorate, Travel: b.Travel,
			TrainingDays: list(b.TrainingDays), Strengths: list(b.Strengths), Improving: b.Improving, Stats: b.Stats, Source: b.InformationSource,
		})
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.showPlayer(ctx, p)
}

func (s *Server) listPlayers(ctx context.Context, me db.User, _ *Empty) (*Out[[]Player], error) {
	rows, err := s.q.MyPlayers(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	players := make([]Player, len(rows))
	for i, r := range rows {
		p, err := s.showPlayer(ctx, r)
		if err != nil {
			return nil, err
		}
		players[i] = p.Body
	}
	return out(players), nil
}

func (s *Server) getPlayer(ctx context.Context, me db.User, in *ByID) (*Out[Player], error) {
	p, err := s.q.MyPlayer(ctx, db.MyPlayerParams{ID: in.ID, Who: me.ID})
	if err != nil {
		return nil, err
	}
	return s.showPlayer(ctx, p)
}

func (s *Server) showPlayer(ctx context.Context, p db.Player) (*Out[Player], error) {
	consents, err := s.q.ConsentsOfPlayer(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	videos, err := s.q.VideosOfPlayer(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	return out(Player{
		ID: p.ID, PlayerInput: PlayerInput{PlayerCard: showCard(p), BirthDate: p.BirthDate.Format(dateLayout)},
		Revision: p.Revision, Status: p.Status, ReviewNote: p.ReviewNote, Synthetic: p.Synthetic,
		Consents: each(consents, showConsent),
		Videos:   each(videos, showVideo), OwnAccount: p.PlayerUserID != nil,
	}), nil
}

func showConsent(c db.Consent) Consent {
	return Consent{c.Kind, c.Version, c.Language, c.GrantedAt, c.ExpiresAt, c.WithdrawnAt}
}

func showCard(p db.Player) PlayerCard {
	return PlayerCard{
		FirstName: p.FirstName, Category: p.Category, Position: p.Position, SecondPosition: p.SecondPosition,
		HeightCm: p.HeightCm, HeightMeasuredOn: showDate(p.HeightMeasuredOn), DominantHand: p.DominantHand, Experience: p.Experience,
		Registration: p.Registration, Governorate: p.Governorate, Travel: p.Travel, TrainingDays: p.TrainingDays,
		Strengths: p.Strengths, Improving: p.Improving, Stats: p.Stats, InformationSource: p.Source,
	}
}

func (s *Server) deletePlayer(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if p.PlayerUserID == nil {
			return s.erasePlayer(ctx, tx, q, p)
		}
		if p.GuardianID != me.ID {
			return s.deletePlayerMe(ctx, tx, q, me)
		}
		return s.eraseAccount(ctx, tx, q, *p.PlayerUserID)
	})
}

// erasePlayer deletes the player with everything attached, after telling the
// club that any trial they expected is off.
func (s *Server) erasePlayer(ctx context.Context, tx pgx.Tx, q *db.Queries, p db.Player) error {
	if err := s.endConsent(ctx, tx, q, p, "show_profile"); err != nil {
		return err
	}
	if _, err := q.DeletePlayer(ctx, p.ID); err != nil {
		return err
	}
	_, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.PlayerPrefix(p.ID)}, nil)
	return err
}

func (s *Server) submitPlayer(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID}); err != nil {
			return err
		}
		agreed, err := q.HasConsent(ctx, db.HasConsentParams{PlayerID: in.ID, Kind: "show_profile"})
		if err != nil {
			return err
		}
		if !agreed {
			return conflict("consent_needed", "the guardian must agree to show the profile first")
		}
		n, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: in.ID, Status: "in_review", FromStatus: []string{"draft", "rejected"}})
		if err == nil && n == 0 {
			return conflict("already_submitted", "the card is already with the reviewer or published")
		}
		return err
	})
}

func (s *Server) listConsentTexts(ctx context.Context, _ db.User, _ *Empty) (*Out[[]ConsentText], error) {
	rows, err := s.q.CurrentConsentTexts(ctx)
	return out(each(rows, showText)), err
}

func showText(t db.ConsentText) ConsentText {
	return ConsentText{t.Kind, t.Version, t.BodyAr, t.BodyEn, t.ValidDays}
}

func (s *Server) grantConsent(ctx context.Context, me db.User, in *GrantRequest) (*Out[Consent], error) {
	var c db.Consent
	err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if p.GuardianID != me.ID {
			return errGuardianOnly
		}
		// A new yes replaces the old one, which stays on record as ended.
		if _, err := q.WithdrawConsent(ctx, db.WithdrawConsentParams{PlayerID: in.ID, Kind: in.Body.Kind}); err != nil {
			return err
		}
		c, err = q.GrantConsent(ctx, db.GrantConsentParams{PlayerID: in.ID, Kind: in.Body.Kind, Version: in.Body.Version, Language: in.Body.Language, GrantedBy: me.ID})
		if err == pgx.ErrNoRows {
			return errTextChanged
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return out(showConsent(c)), nil
}

func (s *Server) withdrawConsent(ctx context.Context, me db.User, in *WithdrawRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if p.GuardianID != me.ID {
			return errGuardianOnly
		}
		return s.endConsent(ctx, tx, q, p, in.Kind)
	})
}

func (s *Server) endConsent(ctx context.Context, tx pgx.Tx, q *db.Queries, p db.Player, kind string) error {
	if _, err := q.WithdrawConsent(ctx, db.WithdrawConsentParams{PlayerID: p.ID, Kind: kind}); err != nil {
		return err
	}
	if kind != "show_profile" {
		return nil
	}
	if _, err := q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: p.ID, Status: "draft", FromStatus: []string{"in_review", "published"}}); err != nil {
		return err
	}
	videos, err := q.DeleteVideosOfPlayer(ctx, p.ID)
	if err != nil {
		return err
	}
	// One by one, not the player's whole folder: an erasure that is tried again
	// late must not touch clips added after a new yes.
	for _, v := range videos {
		if _, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.VideoPrefix(p.ID, v)}, nil); err != nil {
			return err
		}
	}
	return jobs.RecheckInvitations(ctx, q, &p.ID)
}
