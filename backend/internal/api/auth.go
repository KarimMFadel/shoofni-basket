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
	"scouting/internal/jobs"
)

type Meta struct {
	MinAppVersion    string `json:"min_app_version" doc:"An older app must ask the user to update"`
	MaxClips         int    `json:"max_clips"`
	MaxPlayerSeconds int    `json:"max_player_seconds" doc:"All clips of one player together"`
	MaxUploadBytes   int64  `json:"max_upload_bytes"`
	MinSignUpAge     int    `json:"min_signup_age" doc:"Younger players are added by their guardian"`
}

type CodeRequest struct {
	Body struct {
		Phone string `json:"phone" pattern:"^\\+[1-9][0-9]{7,14}$" example:"+201000000001"`
	}
}

type CodeSent struct {
	RequestID        uuid.UUID `json:"request_id" doc:"Send it back with the code. Then codes that somebody else asks for with this phone can't get in the way"`
	ExpiresInSeconds int       `json:"expires_in_seconds"`
	DevCode          string    `json:"dev_code,omitempty" doc:"Only in development, instead of a message"`
}

type LoginRequest struct {
	Body struct {
		Phone     string    `json:"phone" pattern:"^\\+[1-9][0-9]{7,14}$"`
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
	PlayerAccount string    `json:"player_account,omitempty" enum:"waiting,held,open,closed" doc:"Only for a player who signed up. Until it is open, only /signup works"`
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

// Login codes for one phone. Those asked for from one address have the tighter
// limits, so a stranger can't use up the owner's.
const (
	codesHereNow   = 3 // in 15 minutes
	codesHereToday = 12
	codesLately    = 15 // in 2 hours, from everywhere
	// Past this many in a day, only codesSlowly in 2 hours: fewer paid messages and
	// guesses, without shutting the owner out.
	codesToday  = 40
	codesSlowly = 2
	// For signing up and approving, where the phone may belong to a stranger.
	strangerCodesHereToday = 6
	strangerCodesToday     = 10
)

func (s *Server) authRoutes() {
	handle(s, public, "account", "get-meta", "GET", "/meta", "Limits and versions the clients need",
		func(context.Context, db.User, *Empty) (*Out[Meta], error) {
			return out(Meta{s.cfg.MinAppVersion, s.cfg.MaxClips, s.cfg.MaxPlayerSeconds, s.cfg.MaxUploadBytes, s.cfg.Guardian.MinAge}), nil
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
	handle(s, anyAccount, "account", "delete-me", "DELETE", "/me", "Erase the account, its players and their videos. A player's own account goes with its card", s.deleteMe)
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
	return s.newCode(ctx, "login", in.Body.Phone, "")
}

// newCode sends a code to sign in (login), to open a player's account (signup) or to
// approve one (approve). language is for a phone without an account.
func (s *Server) newCode(ctx context.Context, purpose, phone, language string) (*Out[CodeSent], error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return nil, err
	}
	code, lifetime, stranger := fmt.Sprintf("%06d", n), codeLifetime, purpose != "login"
	if stranger {
		lifetime = signUpCodeLifetime
	}
	address, _ := ctx.Value(addressKey{}).(string)
	sent := CodeSent{ExpiresInSeconds: int(lifetime.Seconds())}
	err = s.tx(ctx, db.User{}, func(_ pgx.Tx, q *db.Queries) error {
		if err := q.LockPhone(ctx, phone); err != nil {
			return err
		}
		recent, err := q.CountCodes(ctx, db.CountCodesParams{Phone: phone, Address: address, Purpose: purpose})
		if err != nil {
			return err
		}
		lately := int32(codesLately)
		if recent.Today >= codesToday {
			lately = codesSlowly
			s.log.WarnContext(ctx, "one phone is asked for very many codes", "purpose", purpose)
		}
		if recent.HereNow >= codesHereNow || recent.HereToday >= codesHereToday || recent.Lately >= lately ||
			stranger && (recent.HereToday >= strangerCodesHereToday || recent.Today >= strangerCodesToday) {
			return errTooManyCodes
		}
		sent.RequestID, err = q.InsertCode(ctx, db.InsertCodeParams{
			Phone: phone, CodeHash: hashCode(phone, code), ExpiresAt: time.Now().Add(lifetime), Address: address, Purpose: purpose,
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
	go s.sendCode(context.WithoutCancel(ctx), purpose, phone, language, code)
	return out(sent), nil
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
		err = s.sender.SendCode(ctx, purpose, phone, language, code)
	}
	if err != nil {
		s.log.ErrorContext(ctx, "code not sent", "purpose", purpose, "error", err)
	}
}

var errWrongCode = fail(http.StatusUnauthorized, "wrong_code", "the code is wrong or too old")

// tryCode checks a code. Call it outside a transaction, so a wrong guess still counts.
func (s *Server) tryCode(ctx context.Context, purpose, phone, code string, request uuid.UUID) (uuid.UUID, error) {
	row, err := s.q.TryCode(ctx, db.TryCodeParams{Phone: phone, RequestID: request, Purpose: purpose})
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
	code, err := s.tryCode(ctx, "login", in.Body.Phone, in.Body.Code, in.Body.RequestID)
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
	if state != "adult" {
		m.PlayerAccount = state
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
	if accountOf(ctx) == "closed" {
		return nil, errClosed
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if isPlayer(ctx) {
			return s.deletePlayerMe(ctx, tx, q, me)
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
		// A player added at this moment waits for the lock, then finds the account erased.
		if _, err := q.LockUser(ctx, me.ID); err != nil {
			return err
		}
		accounts, err := q.AccountsOfGuardian(ctx, me.ID)
		if err != nil {
			return err
		}
		for _, a := range accounts {
			if err := s.eraseAccount(ctx, tx, q, a.ID); err != nil {
				return err
			}
		}
		players, err := q.PlayersOf(ctx, me.ID)
		if err != nil {
			return err
		}
		for _, p := range players {
			if err := s.erasePlayer(ctx, tx, q, p); err != nil {
				return err
			}
		}
		if err := q.RevokeUserMandates(ctx, me.ID); err != nil {
			return err
		}
		if err := jobs.RecheckInvitations(ctx, q, nil); err != nil {
			return err
		}
		return eraseUser(ctx, q, me.ID)
	})
}

// deletePlayerMe erases a player's own account. Before it opened, that cancels the request.
func (s *Server) deletePlayerMe(ctx context.Context, tx pgx.Tx, q *db.Queries, me db.User) error {
	a, err := q.LockPlayerAccount(ctx, me.ID)
	if err != nil {
		return err
	}
	if a.GuardianID == nil {
		return eraseUnopened(ctx, q, me.ID)
	}
	if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: *a.GuardianID, Kind: "player_account_erased"}); err != nil {
		return err
	}
	return s.eraseAccount(ctx, tx, q, me.ID)
}

// eraseUser forgets who a person was. Their players must be erased first.
func eraseUser(ctx context.Context, q *db.Queries, id uuid.UUID) error {
	users, err := q.UsersByID(ctx, []uuid.UUID{id})
	if err != nil {
		return err
	}
	if len(users) == 1 && users[0].Phone != nil {
		if err := q.ForgetCodes(ctx, *users[0].Phone); err != nil {
			return err
		}
	}
	for _, forget := range []func(context.Context, uuid.UUID) error{
		q.DeleteUserSessions, q.DeletePasskeysOf, q.DeletePasskeyCode, q.DeleteBlocksOf, q.ForgetReportNotes, q.EraseUser,
	} {
		if err := forget(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) listNotifications(ctx context.Context, me db.User, _ *Empty) (*Out[[]Notification], error) {
	rows, err := s.q.ListNotifications(ctx, me.ID)
	return out(each(rows, func(n db.Notification) Notification {
		return Notification{n.ID, n.Kind, n.PlayerID, n.InvitationID, n.NeedID, n.ReadAt != nil, n.CreatedAt}
	})), err
}
