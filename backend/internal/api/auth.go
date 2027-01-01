package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"slices"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
)

type Meta struct {
	MinAppVersion    string `json:"min_app_version" doc:"An older app must ask the user to update"`
	MaxClips         int    `json:"max_clips"`
	MaxPlayerSeconds int    `json:"max_player_seconds" doc:"All clips of one player together"`
	MaxUploadBytes   int64  `json:"max_upload_bytes"`
	TermsVersion     int32  `json:"terms_version" doc:"Of the live terms. Send it with an acceptance if the page shows that version"`
	MinSignUpAge     int    `json:"min_signup_age" doc:"Always 0: any age can sign up. Kept for older apps"`
	MaxSignUpAge     int    `json:"max_signup_age" doc:"Always 100: a birth date of longer ago is a typing mistake"`
	AdultAge         int    `json:"adult_age" doc:"From this age on a player signs up without a guardian"`
	MinNeedAge       int    `json:"min_need_age" doc:"Always 0, as min_signup_age"`
	MaxNeedAge       int    `json:"max_need_age" doc:"Always 100"`
}

type CodeRequest struct {
	Body struct {
		Phone string `json:"phone" pattern:"^\\+201[0-9]{9}$" example:"+201000000001"`
	}
}

type CodeSent struct {
	RequestID        uuid.UUID `json:"request_id" doc:"Send it back with the code. Then codes that somebody else asks for with this phone can't get in the way"`
	ExpiresInSeconds int       `json:"expires_in_seconds"`
	DevCode          string    `json:"dev_code,omitempty" doc:"Only in development, instead of a message"`
}

type LoginRequest struct {
	Body struct {
		Phone     string    `json:"phone" pattern:"^\\+201[0-9]{9}$"`
		Code      string    `json:"code" pattern:"^[0-9]{6}$"`
		RequestID uuid.UUID `json:"request_id" doc:"From the answer to /auth/code"`
		Client    string    `json:"client" enum:"app,web" doc:"app gets a token to keep safely; web gets a cookie scripts can't read"`
	}
}

type LoginResult struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
	Body      struct {
		Token string `json:"token,omitempty" doc:"Only for client=app"`
		Me    Me     `json:"me"`
	}
}

type Me struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	Phone      string    `json:"phone"`
	IsReviewer bool      `json:"is_reviewer"`
	Language   *string   `json:"language,omitempty" enum:"ar,en" doc:"Left out until the person chooses one"`
	// Left out for everyone else, so older apps see the same answer as before.
	ReviewerStep  string    `json:"reviewer_step,omitempty" enum:"enrol,verify,done" doc:"Only for reviewers: what is left before the review pages open"`
	Verified      bool      `json:"verified" doc:"A reviewer checked this person's identity"`
	Mandates      []Mandate `json:"mandates" doc:"The clubs this person may act for now"`
	PlayerAccount string    `json:"player_account,omitempty" enum:"waiting,held,open,closed" doc:"Only for a player who signed up. Until it is open, only /signup works. Left out for an adult player whose account is open: they may do all a guardian may, for their own card"`
	Cards         string    `json:"cards" enum:"open,needs_check,shut" doc:"Whether I see other families' cards. needs_check: an adult waits for a reviewer. My own are always there"`
	TermsNeeded   bool      `json:"terms_needed" doc:"Show the live terms and call /terms/accept. Until then almost everything answers terms_needed, except withdrawing, deleting, reporting and signing out. Never for a player under 18: their guardian accepts"`
	AdultPlayer   bool      `json:"adult_player" doc:"A player of 18 or older with an account of their own, and no guardian"`
}

type Mandate struct {
	ID         uuid.UUID `json:"id"`
	ClubID     uuid.UUID `json:"club_id"`
	ClubName   string    `json:"club_name"`
	Kind       string    `json:"kind" enum:"coach,officer"`
	Title      string    `json:"title"`
	ValidUntil time.Time `json:"valid_until"`
	Active     bool      `json:"active" doc:"False until the person's identity is verified"`
}

type LanguageRequest struct {
	Body struct {
		Language string `json:"language" enum:"ar,en"`
	}
}

type LogoutRequest struct {
	Body struct {
		Everywhere bool `json:"everywhere" doc:"Also sign out every other device"`
	}
}

type SetCookie struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
}

type Notification struct {
	ID           uuid.UUID  `json:"id"`
	Kind         string     `json:"kind"`
	PlayerID     *uuid.UUID `json:"player_id"`
	InvitationID *uuid.UUID `json:"invitation_id"`
	NeedID       *uuid.UUID `json:"need_id,omitempty" doc:"Only for answers_due"`
	Read         bool       `json:"read"`
	CreatedAt    time.Time  `json:"created_at"`
}

const codeLifetime = 5 * time.Minute

// Codes for one phone. Those asked for from one address have the tighter
// limits, so a stranger can't use up the owner's.
const (
	codesHereNow   = 3 // in 15 minutes
	codesHereToday = 12
	codesLately    = 15 // in 2 hours, from everywhere
	// Past this many login codes in a day, 2 in 2 hours: fewer paid messages and guesses. An
	// address that hasn't asked that day may go a little further, so the owner isn't shut out.
	codesToday     = 40
	codesSlowly    = 2
	codesNewcomers = 6
)

// codeFor says what a code is for.
type codeFor struct {
	purpose  string // login, signup or approve
	phone    string
	language string               // for a phone without an account
	request  *db.RequestByLinkRow // only to approve
}

// For signing up and approving, where the phone may belong to a stranger, codes are counted
// by marks that stay when the account or the request is erased.
//
// Past the usual number only newcomers get a code, up to the most there is, so that one
// stranger can't use up what somebody else needs. A newcomer is a player who asked for
// fewer than 2 codes to this guardian in 7 days or, when signing up, an address that
// hasn't asked that day.
type codeBudget struct {
	mark                  string
	aDay, in7Days, atMost int
}

const codesForPair = 2

var (
	signUpCodes = codeBudget{"code_signup", 6, 12, 20}
	sharedCodes = codeBudget{"code_shared", 6, 12, 20}
	sentCodes   = codeBudget{"code_sent", 6, 12, 12}   // through the link we sent: others can't use these up
	afterNo     = codeBudget{"code_after_no", 0, 0, 8} // newcomers only
)

func (s *Server) authRoutes() {
	handle(s, public, "account", "get-meta", "GET", "/meta", "Limits and versions the clients need",
		func(ctx context.Context, _ db.User, _ *Empty) (*Out[Meta], error) {
			terms, err := s.q.LiveTerms(ctx)
			return out(Meta{s.cfg.MinAppVersion, s.cfg.MaxClips, s.cfg.MaxPlayerSeconds, s.cfg.MaxUploadBytes, terms, 0, oldest, guardian.Adult, 0, oldest}), err
		})
	handle(s, public, "account", "request-code", "POST", "/auth/code", "Send a login code", s.requestCode)
	handle(s, public, "account", "login", "POST", "/auth/login", "Sign in with a code", s.login)
	handle(s, anyAccount, "account", "logout", "POST", "/auth/logout", "Sign out", s.logout)
	handle(s, anyAccount, "account", "get-me", "GET", "/me", "The signed-in person and what they may do",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[Me], error) {
			m, err := s.showMe(ctx, me)
			return out(m), err
		})
	handle(s, anyAccount, "account", "set-language", "PUT", "/me/language", "Remember the person's language on every device",
		func(ctx context.Context, me db.User, in *LanguageRequest) (*Empty, error) {
			return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
				return q.SetLanguage(ctx, db.SetLanguageParams{ID: me.ID, Language: in.Body.Language})
			})
		})
	handle(s, anyAccount, "account", "delete-me", "DELETE", "/me", "Erase the account, its players and their videos. A player's own account goes with its card, also while it is closed", s.deleteMe)
	handle(s, signedIn, "account", "list-notifications", "GET", "/notifications", "Latest notifications", s.listNotifications)
	handle(s, signedIn, "account", "read-notifications", "POST", "/notifications/read", "Mark all as read",
		func(ctx context.Context, me db.User, _ *Empty) (*Empty, error) {
			return nil, s.q.ReadNotifications(ctx, me.ID)
		})
}

func hashCode(phone, code string) []byte {
	h := sha256.Sum256([]byte(phone + ":" + code))
	return h[:]
}

// The answer is the same whether or not the phone has an account.
func (s *Server) requestCode(ctx context.Context, _ db.User, in *CodeRequest) (*Out[CodeSent], error) {
	return s.newCode(ctx, codeFor{purpose: "login", phone: in.Body.Phone})
}

func (s *Server) newCode(ctx context.Context, c codeFor) (*Out[CodeSent], error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return nil, err
	}
	code, lifetime := fmt.Sprintf("%06d", n), codeLifetime
	if c.purpose != "login" {
		lifetime = signUpCodeLifetime
	}
	address, _ := ctx.Value(addressKey{}).(string)
	sent := CodeSent{ExpiresInSeconds: int(lifetime.Seconds())}
	err = s.tx(ctx, db.User{}, func(_ pgx.Tx, q *db.Queries) error {
		if err := q.LockPhone(ctx, c.phone); err != nil {
			return err
		}
		var request *uuid.UUID
		if c.request != nil {
			if err := lockLink(ctx, q, c.request.GuardianRequest); err != nil {
				return err
			}
			request = &c.request.GuardianRequest.ID
		}
		if err := s.mayGetCode(ctx, q, c, request, address); err != nil {
			return err
		}
		sent.RequestID, err = q.InsertCode(ctx, db.InsertCodeParams{
			Phone: c.phone, CodeHash: hashCode(c.phone, code), ExpiresAt: time.Now().Add(lifetime), Address: address, Purpose: c.purpose, GuardianRequestID: request,
		})
		return err
	})
	if err != nil {
		return nil, err
	}
	if s.cfg.Dev {
		sent.DevCode = code
	}
	// Not waited for, so the time to answer doesn't tell who has an account. Not a
	// saved job either, because that would keep the code itself in the database.
	go s.sendCode(context.WithoutCancel(ctx), c.purpose, c.phone, c.language, code)
	return out(sent), nil
}

// mayGetCode counts one more code to this phone, or refuses it.
func (s *Server) mayGetCode(ctx context.Context, q *db.Queries, c codeFor, request *uuid.UUID, address string) error {
	recent, err := q.CountCodes(ctx, db.CountCodesParams{Phone: c.phone, Address: address, Purpose: c.purpose, GuardianRequestID: request})
	if err != nil {
		return err
	}
	if recent.HereNow >= codesHereNow {
		return errTooManyCodes
	}
	if c.purpose == "login" {
		lately := codesLately
		if recent.Today >= codesToday {
			s.log.WarnContext(ctx, "one phone is asked for very many login codes")
			if lately = codesSlowly; recent.HereToday == 0 {
				lately = codesNewcomers
			}
		}
		if recent.HereToday >= codesHereToday || int(recent.Lately) >= lately {
			return errTooManyCodes
		}
		return nil
	}
	budget, rules, newcomer := signUpCodes, s.cfg.Guardian, recent.HereToday == 0
	hash := rules.HidePhone(c.phone)
	count := func(kind string, hash []byte, days int32) (int, error) {
		n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: kind, PhoneHash: hash, Days: days})
		return int(n), err
	}
	var pair []byte
	if c.request != nil {
		if budget = sharedCodes; c.request.FromMessage {
			budget = sentCodes
		} else {
			pair = rules.HidePair(c.request.PlayerPhone, c.phone)
			asked, err := count("code_pair", pair, 7)
			if err != nil {
				return err
			}
			newcomer = asked < codesForPair
			no, err := saidNo(ctx, q, rules, c.request.PlayerPhone, c.phone)
			if err != nil {
				return err
			}
			if no {
				budget = afterNo
			}
		}
	}
	today, err := count(budget.mark, hash, 1)
	if err != nil {
		return err
	}
	week, err := count(budget.mark, hash, 7)
	if err != nil {
		return err
	}
	if usual := today < budget.aDay && week < budget.in7Days; !usual && !newcomer || week >= budget.atMost {
		return errTooManyCodes
	}
	if pair != nil {
		if err := q.Mark(ctx, db.MarkParams{Kind: "code_pair", PhoneHash: pair}); err != nil {
			return err
		}
	}
	return q.Mark(ctx, db.MarkParams{Kind: budget.mark, PhoneHash: hash})
}

// saidNo is about a guardian's phone: to everybody, or to this player.
func saidNo(ctx context.Context, q *db.Queries, rules guardian.Rules, player, phone string) (bool, error) {
	for kind, hash := range map[string][]byte{"declined": rules.HidePhone(phone), "declined_pair": rules.HidePair(player, phone)} {
		n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: kind, PhoneHash: hash, Days: int32(rules.DeclinedDays)})
		if err != nil || n > 0 {
			return n > 0, err
		}
	}
	return false, nil
}

func (s *Server) sendCode(ctx context.Context, purpose, phone, language, code string) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	u, err := s.q.UserByPhone(ctx, phone)
	if errors.Is(err, pgx.ErrNoRows) {
		if purpose == "login" {
			return
		}
		err = nil
	}
	if err == nil {
		if u.Language != nil {
			language = *u.Language
		}
		if language == "" {
			language = "ar"
		}
		err = jobs.SendError(s.sender.SendCode(ctx, purpose, phone, language, code))
	}
	if err != nil {
		s.log.ErrorContext(ctx, "code not sent", "purpose", purpose, "error", err)
	}
}

var errWrongCode = fail(http.StatusUnauthorized, "wrong_code", "the code is wrong or too old")

// tryCode checks a code. Call it outside a transaction, so a wrong guess still counts.
// link is the guardian's request that a code to approve belongs to.
func (s *Server) tryCode(ctx context.Context, purpose, phone, code string, request uuid.UUID, link *uuid.UUID) (uuid.UUID, error) {
	row, err := s.q.TryCode(ctx, db.TryCodeParams{Phone: phone, RequestID: request, Purpose: purpose, GuardianRequestID: link})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.UUID{}, errWrongCode
	}
	if err != nil {
		return uuid.UUID{}, err
	}
	if subtle.ConstantTimeCompare(row.CodeHash, hashCode(phone, code)) != 1 {
		return uuid.UUID{}, errWrongCode
	}
	return row.ID, nil
}

// useCode makes sure a checked code works once.
func useCode(ctx context.Context, q *db.Queries, code uuid.UUID) error {
	used, err := q.ConsumeCode(ctx, code)
	if err == nil && used == 0 {
		return errWrongCode
	}
	return err
}

func (s *Server) login(ctx context.Context, _ db.User, in *LoginRequest) (*LoginResult, error) {
	code, err := s.tryCode(ctx, "login", in.Body.Phone, in.Body.Code, in.Body.RequestID, nil)
	if err != nil {
		return nil, err
	}
	me, err := s.q.UserByPhone(ctx, in.Body.Phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errWrongCode
	}
	if err != nil {
		return nil, err
	}
	res := &LoginResult{}
	err = s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if err := useCode(ctx, q, code); err != nil {
			return err
		}
		return s.startSession(ctx, q, me, in.Body.Client, res)
	})
	if err != nil {
		return nil, err
	}
	res.Body.Me, err = s.showMe(ctx, me)
	return res, err
}

// startSession signs me in and puts the token in the answer: a cookie for the website.
func (s *Server) startSession(ctx context.Context, q *db.Queries, me db.User, client string, res *LoginResult) error {
	lifetime := 90 * 24 * time.Hour
	if me.IsReviewer {
		lifetime = 12 * time.Hour
	}
	token, err := newSecret()
	if err != nil {
		return err
	}
	hash := sha256.Sum256([]byte(token))
	if err := q.InsertSession(ctx, db.InsertSessionParams{TokenHash: hash[:], UserID: me.ID, Client: client, ExpiresAt: time.Now().Add(lifetime)}); err != nil {
		return err
	}
	if client != "web" {
		res.Body.Token = token
		return nil
	}
	// A transaction that ran twice after a deadlock leaves only the last one.
	res.SetCookie = append(slices.DeleteFunc(res.SetCookie, func(c http.Cookie) bool { return c.Name == sessionCookie }), s.cookie(token, int(lifetime.Seconds())))
	return nil
}

func (s *Server) cookie(value string, maxAge int) http.Cookie {
	return http.Cookie{Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true, Secure: !s.cfg.Dev, SameSite: http.SameSiteLaxMode}
}

func (s *Server) logout(ctx context.Context, me db.User, in *LogoutRequest) (*SetCookie, error) {
	res := &SetCookie{SetCookie: []http.Cookie{s.cookie("", -1)}}
	if in.Body.Everywhere {
		return res, s.q.DeleteUserSessions(ctx, me.ID)
	}
	return res, s.q.DeleteSession(ctx, myToken(ctx))
}

func (s *Server) showMe(ctx context.Context, u db.User) (Me, error) {
	rows, err := s.q.MandatesOf(ctx, []uuid.UUID{u.ID})
	if err != nil {
		return Me{}, err
	}
	m := Me{ID: u.ID, Name: u.Name, IsReviewer: u.IsReviewer, Language: u.Language, Verified: u.VerifiedAt != nil, Mandates: each(rows, showMandate)}
	if u.Phone != nil {
		m.Phone = *u.Phone
	}
	state, err := s.q.AccountState(ctx, u.ID)
	if err != nil {
		return Me{}, err
	}
	if state != notPlayer {
		a, err := s.q.PlayerAccount(ctx, u.ID)
		if err != nil {
			return Me{}, err
		}
		m.AdultPlayer = a.GuardianID != nil && *a.GuardianID == u.ID
		// Apps of before all ages let whoever has a player_account only read.
		if !m.AdultPlayer || state != "open" {
			m.PlayerAccount = state
		}
	}
	if m.Cards, err = s.q.CardsAccess(ctx, db.CardsAccessParams{Viewer: u.ID, AdultsNeedCheck: s.cfg.AdultsNeedCheck}); err != nil {
		return Me{}, err
	}
	if s.cfg.TermsNeeded {
		if m.TermsNeeded, err = s.q.TermsWanted(ctx, u.ID); err != nil {
			return Me{}, err
		}
	}
	if u.IsReviewer {
		if m.ReviewerStep, err = s.reviewerStep(ctx, u); err != nil {
			return Me{}, err
		}
	}
	return m, nil
}

func showMandate(r db.MandatesOfRow) Mandate {
	return Mandate{r.ID, r.ClubID, r.ClubName, r.Kind, r.Title, r.ValidUntil, r.Active}
}

func (s *Server) deleteMe(ctx context.Context, me db.User, _ *Empty) (*Empty, error) {
	if me.IsReviewer && !actsAsReviewer(ctx, me) {
		return nil, errSecondStep // a stolen phone number must not remove the reviewer
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if isPlayer(ctx) {
			return s.erasePlayerAccount(ctx, tx, q, me.ID)
		}
		if me.IsReviewer {
			left, err := q.LockReviewers(ctx)
			if err != nil {
				return err
			}
			if len(left) < 2 {
				return conflict("last_reviewer", "add another reviewer first")
			}
		}
		return s.eraseAdult(ctx, tx, q, me.ID)
	})
}

// eraseAdult erases an account with its players and everything on them.
func (s *Server) eraseAdult(ctx context.Context, tx pgx.Tx, q *db.Queries, id uuid.UUID) error {
	// A player added at this moment waits for the lock, then finds the account erased.
	if _, err := q.LockUser(ctx, id); err != nil {
		return err
	}
	e := s.erasing(tx, q)
	if err := e.AccountsUnder(ctx, id); err != nil {
		return err
	}
	players, err := q.CardsMadeBy(ctx, id) // not those of players who turned 18 and are about to agree for themselves
	if err != nil {
		return err
	}
	for _, p := range players {
		if err := e.Player(ctx, p); err != nil {
			return err
		}
	}
	if err := q.RevokeUserMandates(ctx, id); err != nil {
		return err
	}
	if err := jobs.RecheckInvitations(ctx, q, nil); err != nil {
		return err
	}
	return e.User(ctx, id)
}

func (s *Server) erasing(tx pgx.Tx, q *db.Queries) jobs.Erasing {
	return jobs.Erasing{Tx: tx, Q: q, Queue: s.jobs, Rules: s.cfg.Guardian}
}

// erasePlayerAccount erases a player's own account and tells the guardian, if one answers for
// it. Before that, it cancels the request.
func (s *Server) erasePlayerAccount(ctx context.Context, tx pgx.Tx, q *db.Queries, id uuid.UUID) error {
	a, err := jobs.LockAccount(ctx, q, id)
	if err != nil {
		return err
	}
	birth, err := q.BirthOf(ctx, id)
	if err != nil {
		return err
	}
	if a.GuardianID != nil && ageToday(birth) < guardian.Adult {
		if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "player_account_erased"}); err != nil {
			return err
		}
	}
	return s.erasing(tx, q).Account(ctx, id)
}

func (s *Server) listNotifications(ctx context.Context, me db.User, _ *Empty) (*Out[[]Notification], error) {
	rows, err := s.q.ListNotifications(ctx, me.ID)
	return out(each(rows, func(n db.Notification) Notification {
		return Notification{n.ID, n.Kind, n.PlayerID, n.InvitationID, n.NeedID, n.ReadAt != nil, n.CreatedAt}
	})), err
}
