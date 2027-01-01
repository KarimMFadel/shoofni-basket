package api

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
)

// PlayerCard is the player card from the coach's kit. Position and height must
// always be answered; a null height means "not known".
type PlayerCard struct {
	FirstName         string      `json:"first_name" minLength:"1" maxLength:"40"`
	Category          string      `json:"category" enum:"boys,girls"`
	Position          string      `json:"position" enum:"point_guard,shooting_guard,small_forward,power_forward,center"`
	OtherPositions    []string    `json:"other_positions,omitempty" maxItems:"4" uniqueItems:"true" enum:"point_guard,shooting_guard,small_forward,power_forward,center" doc:"Every other position they play, in their own order. Left out of a change, the list stays as it was, except for what second_position says; [] empties it"`
	SecondPosition    *string     `json:"second_position,omitempty" enum:"point_guard,shooting_guard,small_forward,power_forward,center" deprecated:"true" doc:"The first of other_positions, for older apps. Ignored next to other_positions"`
	HeightCm          *int32      `json:"height_cm" required:"true" nullable:"true" minimum:"50" maximum:"240" doc:"null means not known"`
	HeightMeasuredOn  *string     `json:"height_measured_on,omitempty" format:"date"`
	WeightKg          Weight      `json:"weight_kg,omitzero"`
	DominantHand      *string     `json:"dominant_hand,omitempty" enum:"right,left,both"`
	Experience        string      `json:"experience" maxLength:"500" doc:"Where they played, and in which seasons"`
	Clubs             []PlayedFor `json:"clubs,omitempty" maxItems:"10" doc:"As the player says it, not checked by us. Left out of a change, the list stays as it was; [] empties it"`
	Registration      string      `json:"registration" enum:"free,registered,unsure" doc:"As the player says it, not checked with the federation"`
	Governorate       string      `json:"governorate" minLength:"1" maxLength:"40"`
	Travel            string      `json:"travel,omitempty" maxLength:"200" doc:"How far they can travel"`
	TrainingDays      []string    `json:"training_days,omitempty" maxItems:"7" uniqueItems:"true" enum:"sat,sun,mon,tue,wed,thu,fri"`
	Strengths         []string    `json:"strengths,omitempty" maxItems:"2" maxLength:"100"`
	Improving         string      `json:"improving,omitempty" maxLength:"200"`
	Stats             string      `json:"stats,omitempty" maxLength:"500" doc:"The number, its season and its source"`
	InformationSource string      `json:"information_source" enum:"player,former_coach,match_video"`
}

// PlayedFor is one line of a player's history.
type PlayedFor struct {
	Name         string `json:"name" minLength:"1" maxLength:"60" doc:"The club, without a branch or address"`
	FromYear     int32  `json:"from_year" minimum:"1950" maximum:"2100"`
	ToYear       *int32 `json:"to_year,omitempty" minimum:"1950" maximum:"2100" doc:"Left out means still there, which tells every viewer where the player trains"`
	Team         string `json:"team,omitempty" maxLength:"60" doc:"Team or age group"`
	Achievements string `json:"achievements,omitempty" maxLength:"200"`
}

type PlayerInput struct {
	PlayerCard
	BirthDate string   `json:"birth_date" format:"date" doc:"Coaches only ever see the age"`
	Social    []Social `json:"social,omitempty" maxItems:"5" doc:"Optional, one for each site. social_shown says whether others see them. Left out of a change, the list stays as it was; [] empties it"`
}

// Player is what the family and the reviewer see.
type Player struct {
	ID uuid.UUID `json:"id"`
	PlayerInput
	Revision    int32      `json:"revision" doc:"Goes up with every edit. The reviewer sends back the one they read"`
	Status      string     `json:"status" enum:"draft,in_review,published,rejected"`
	ShownTo     string     `json:"shown_to" enum:"nobody,coaches,everyone" doc:"Who sees the card now. coaches: the yes is to an older text. Ask for the current one, then everyone with an open account sees it"`
	SocialShown bool       `json:"social_shown" doc:"Whether those who open the card see the social media names. If not, agree to the current text of show_profile or show_own_profile, which names them"`
	ReviewNote  string     `json:"review_note"`
	Synthetic   bool       `json:"synthetic" doc:"Made-up player. Always true for now"`
	Consents    []Consent  `json:"consents"`
	Videos      []Video    `json:"videos"`
	Photos      []OwnPhoto `json:"photos" doc:"At most one in each state"`
	OwnAccount  bool       `json:"own_account" doc:"The player signed up themselves, so deleting the card erases that account too"`
	NoMarketing bool       `json:"no_marketing" doc:"A reviewer recorded that the family, or the adult player, wants no marketing"`
	Adult       bool       `json:"adult" doc:"The player is 18 or older and answers for themselves: what is said of the guardian is theirs to do"`
}

type Consent struct {
	Kind        string     `json:"kind"`
	Version     int32      `json:"version"`
	Language    string     `json:"language" enum:"ar,en" doc:"The text that was read"`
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
		Kind    string `json:"kind" enum:"show_profile,show_own_profile,ask_previous_club" doc:"show_own_profile from an adult player, show_profile from a guardian"`
		Version int32  `json:"version" doc:"The version of the text that was read"`
		// Apps from before the English version only ever show the Arabic text.
		Language string `json:"language,omitempty" enum:"ar,en" default:"ar" doc:"The language of the text on the screen. Always send it"`
	}
}

type WithdrawRequest struct {
	ByID
	Kind string `path:"kind" enum:"show_profile,show_own_profile,ask_previous_club"`
}

func (s *Server) playerRoutes() {
	handle(s, evenClosed, "guardian", "list-my-players", "GET", "/players", "My players", s.listPlayers)
	handle(s, signedIn, "guardian", "create-player", "POST", "/players", "Add a player card", s.createPlayer)
	handle(s, signedIn, "guardian", "get-player", "GET", "/players/{id}", "One of my players", s.getPlayer)
	handle(s, signedIn, "guardian", "change-player", "PUT", "/players/{id}", "Change a card. A published card goes back to review. The birth date belongs to the guardian, and for an adult to a reviewer", s.changePlayer)
	handle(s, evenClosed, "guardian", "delete-player", "DELETE", "/players/{id}", "Erase a player, their videos and invitations. Also the player's own account, if own_account", s.deletePlayer)
	handle(s, evenClosed, "guardian", "remove-social", "DELETE", "/players/{id}/social/{site}", "Take one social media name off a card. A published card stays published", s.removeSocial)
	handle(s, signedIn, "guardian", "submit-player", "POST", "/players/{id}/submit", "Send the card to the reviewer. Needs the consent to show it: show_profile, or show_own_profile from an adult", s.submitPlayer)
	handle(s, public, "guardian", "list-consent-texts", "GET", "/consent-texts", "The current consent texts. open_own_account and show_own_profile are for adult players", s.listConsentTexts)
	handle(s, signedIn, "guardian", "grant-consent", "POST", "/players/{id}/consents", "Agree to one text", s.grantConsent)
	handle(s, evenClosed, "guardian", "withdraw-consent", "DELETE", "/players/{id}/consents/{kind}",
		"Withdraw a consent. Withdrawing show_profile or show_own_profile hides the card at once, cancels invitations and erases the videos and the photo", s.withdrawConsent)
}

// ageToday counts by the date in Egypt, like need_shows_player in the database.
func ageToday(birth time.Time) int { return guardian.Age(birth) }

type playerDates struct {
	birth    time.Time
	measured *time.Time
}

func checkPlayer(in PlayerInput) (d playerDates, err error) {
	if d.birth, err = parseBirthDate(in.BirthDate); err != nil {
		return d, err
	}
	year := int32(time.Now().In(guardian.Egypt).Year())
	for _, c := range in.Clubs {
		if strings.TrimSpace(c.Name) == "" || c.FromYear > year || c.ToYear != nil && (*c.ToYear > year || *c.ToYear < c.FromYear) {
			return d, invalid("bad_clubs", "each club has a name, and years in order that aren't in the future")
		}
	}
	if err := checkSocial(in.Social); err != nil {
		return d, err
	}
	d.measured, err = parseOptionalDate(in.HeightMeasuredOn)
	return d, err
}

// isAdult says whether the card belongs to a player who answers for themselves.
func isAdult(p db.Player) bool {
	return p.PlayerUserID != nil && *p.PlayerUserID == p.GuardianID && ageToday(p.BirthDate) >= guardian.Adult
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
		answers, account, called := me.ID, (*uuid.UUID)(nil), (*time.Time)(nil)
		if isPlayer(ctx) {
			a, err := ownCard(ctx, q, me, d.birth)
			if err != nil {
				return err
			}
			answers = *a.GuardianID
			if b.FirstName == me.Name { // otherwise the call was about somebody else
				called = a.GuardianCalledAt
			}
			account = &me.ID
		} else {
			if ageToday(d.birth) >= guardian.Adult {
				return errAge
			}
			mine, err := q.PlayersUnderGuardian(ctx, me.ID)
			if err != nil {
				return err
			}
			if mine >= maxPlayers {
				return errTooManyPlayers
			}
			if held, err := q.OnlyHeldApproval(ctx, me.ID); err != nil {
				return err
			} else if held {
				return conflict("approval_held", "a reviewer looks at your approval first")
			}
		}
		clubs, err := json.Marshal(each(b.Clubs, func(c PlayedFor) PlayedFor { return c }))
		if err != nil {
			return err
		}
		social, err := keepSocial(b.Social)
		if err != nil {
			return err
		}
		p, err = q.InsertPlayer(ctx, db.InsertPlayerParams{
			GuardianID: answers, PlayerUserID: account, GuardianCalledAt: called, FirstName: b.FirstName, BirthDate: d.birth, Category: b.Category, Position: b.Position,
			OtherPositions: otherPositions(b.PlayerCard, nil), HeightCm: b.HeightCm, HeightMeasuredOn: d.measured, DominantHand: b.DominantHand,
			Experience: b.Experience, Registration: b.Registration, Governorate: b.Governorate, Travel: b.Travel,
			TrainingDays: list(b.TrainingDays), Strengths: list(b.Strengths), Improving: b.Improving, Stats: b.Stats, Source: b.InformationSource, WeightKg: b.WeightKg.Kg, Clubs: clubs, Social: social,
		})
		if err != nil {
			return err
		}
		if account != nil { // the next step, agreeing to show it, is the guardian's
			if err := q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_card_added", PlayerID: p.ID, ExceptID: me.ID}); err != nil {
				return err
			}
			if err := tellSocial(ctx, q, me.ID, p, nil); err != nil {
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
// guardian approved onto it. It returns the account as it was.
func ownCard(ctx context.Context, q *db.Queries, me db.User, birth time.Time) (db.PlayerAccount, error) {
	a, err := q.LockPlayerAccount(ctx, me.ID)
	if err != nil {
		return a, err
	}
	// Again under the lock: the guardian may have withdrawn since the request came in.
	if state, err := q.AccountState(ctx, me.ID); err != nil || state != "open" {
		return a, errors.Join(err, errClosed)
	}
	if a.BirthDate == nil {
		return a, conflict("card_exists", "this account already has its card")
	}
	if !birth.Equal(*a.BirthDate) {
		if *a.GuardianID == me.ID {
			return a, errReviewerOnly
		}
		return a, errGuardianOnly
	}
	return a, q.MoveToCard(ctx, me.ID)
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
		changed := !d.birth.Equal(before.BirthDate)
		switch {
		case changed && isAdult(before):
			return errReviewerOnly // otherwise a child could make themselves an adult, or an adult a child
		case changed && before.GuardianID != me.ID:
			return errGuardianOnly
		// A card made by a guardian ends at 18.
		case (changed || before.PlayerUserID == nil) && ageToday(d.birth) >= guardian.Adult,
			before.PlayerUserID == nil && ageToday(before.BirthDate) >= guardian.Adult: // nor is it made younger again
			return errAge
		}
		if before.GuardianID != me.ID && before.Status == "published" {
			if err := q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_changed_card", PlayerID: before.ID, ExceptID: me.ID}); err != nil {
				return err
			}
		}
		weight := before.WeightKg
		if b.WeightKg.Sent {
			weight = b.WeightKg.Kg
		}
		clubs := before.Clubs
		if b.Clubs != nil { // apps of before the list don't send it
			if clubs, err = json.Marshal(b.Clubs); err != nil {
				return err
			}
		}
		social := before.Social
		if b.Social != nil {
			if social, err = keepSocial(b.Social); err != nil {
				return err
			}
		}
		p, err = q.UpdatePlayer(ctx, db.UpdatePlayerParams{
			ID: in.ID, FirstName: b.FirstName, BirthDate: d.birth, Category: b.Category, Position: b.Position,
			OtherPositions: otherPositions(b.PlayerCard, before.OtherPositions), HeightCm: b.HeightCm, HeightMeasuredOn: d.measured, DominantHand: b.DominantHand,
			Experience: b.Experience, Registration: b.Registration, Governorate: b.Governorate, Travel: b.Travel,
			TrainingDays: list(b.TrainingDays), Strengths: list(b.Strengths), Improving: b.Improving, Stats: b.Stats, Source: b.InformationSource, WeightKg: weight, Clubs: clubs, Social: social,
		})
		if err != nil {
			return err
		}
		return tellSocial(ctx, q, me.ID, p, socialOf(before))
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
	social, err := s.q.SocialShown(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	shown, err := s.q.CardShownTo(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	rows, err := s.q.PhotosOfPlayer(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	photos := make([]OwnPhoto, len(rows))
	for i, r := range rows {
		if photos[i], err = s.showPhoto(ctx, r); err != nil {
			return nil, err
		}
	}
	return out(Player{
		ID: p.ID, PlayerInput: PlayerInput{PlayerCard: showCard(p), BirthDate: p.BirthDate.Format(dateLayout), Social: socialOf(p)},
		Revision: p.Revision, Status: p.Status, ShownTo: shown, SocialShown: social, ReviewNote: p.ReviewNote, Synthetic: p.Synthetic,
		Consents: each(consents, showConsent),
		Videos:   each(videos, showVideo), Photos: photos, OwnAccount: p.PlayerUserID != nil, NoMarketing: p.NoMarketing, Adult: isAdult(p),
	}), nil
}

func showConsent(c db.Consent) Consent {
	return Consent{c.Kind, c.Version, c.Language, c.GrantedAt, c.ExpiresAt, c.WithdrawnAt}
}

func playedFor(p db.Player) []PlayedFor {
	clubs := []PlayedFor{}
	_ = json.Unmarshal(p.Clubs, &clubs) // written only by createPlayer and changePlayer
	return clubs
}

func showCard(p db.Player) PlayerCard {
	return PlayerCard{
		Clubs:     playedFor(p),
		FirstName: p.FirstName, Category: p.Category, Position: p.Position, OtherPositions: p.OtherPositions, SecondPosition: second(p),
		HeightCm: p.HeightCm, HeightMeasuredOn: showDate(p.HeightMeasuredOn), WeightKg: Weight{Kg: p.WeightKg}, DominantHand: p.DominantHand, Experience: p.Experience,
		Registration: p.Registration, Governorate: p.Governorate, Travel: p.Travel, TrainingDays: p.TrainingDays,
		Strengths: p.Strengths, Improving: p.Improving, Stats: p.Stats, InformationSource: p.Source,
	}
}

func (s *Server) deletePlayer(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		mine := db.LockMyPlayerParams{ID: in.ID, Who: me.ID}
		p, err := q.MyPlayer(ctx, db.MyPlayerParams(mine))
		if err != nil {
			return err
		}
		if p.PlayerUserID != nil { // accounts are locked before cards
			if p.GuardianID != me.ID {
				return s.erasePlayerAccount(ctx, tx, q, me.ID)
			}
			return s.erasing(tx, q).Account(ctx, *p.PlayerUserID)
		}
		if p, err = q.LockMyPlayer(ctx, mine); err != nil {
			return err
		}
		return s.erasing(tx, q).Player(ctx, p)
	})
}

func (s *Server) submitPlayer(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		agreed, err := q.HasConsent(ctx, db.HasConsentParams{PlayerID: in.ID, Kind: jobs.ShowKind(p)})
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
		if err := rightKind(p, in.Body.Kind); err != nil {
			return err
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
		if err := rightKind(p, in.Kind); err != nil {
			return err
		}
		if err := s.erasing(tx, q).EndConsent(ctx, p, in.Kind); err != nil {
			return err
		}
		return q.NoTextFor(ctx, me.ID)
	})
}

// rightKind refuses a guardian's words from an adult player, and the other way round.
func rightKind(p db.Player, kind string) error {
	if kind != "ask_previous_club" && kind != jobs.ShowKind(p) {
		return invalid("wrong_consent", "an adult player agrees to show_own_profile, a guardian to show_profile")
	}
	return nil
}
