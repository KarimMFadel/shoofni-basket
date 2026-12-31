package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"math/big"
	"net/http"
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
		Phone string `json:"phone" pattern:"^\\+[1-9][0-9]{7,14}$"`
		Code  string `json:"code" pattern:"^[0-9]{6}$"`
		// Apps from before this field try the newest code.
		RequestID *uuid.UUID `json:"request_id,omitempty" doc:"From the answer to /auth/code. Always send it"`
		Client    string     `json:"client" enum:"app,web" doc:"app gets a token to keep safely; web gets a cookie scripts can't read"`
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
	ReviewerStep string    `json:"reviewer_step,omitempty" enum:"enrol,verify,done" doc:"Only for reviewers: what is left before the review pages open"`
	Verified     bool      `json:"verified" doc:"A reviewer checked this person's identity"`
	Mandates     []Mandate `json:"mandates" doc:"The clubs this person may act for now"`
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
	codesToday     = 40
)

func (s *Server) authRoutes() {
	handle(s, public, "account", "get-meta", "GET", "/meta", "Limits and versions the clients need",
		func(context.Context, db.User, *Empty) (*Out[Meta], error) {
			return out(Meta{s.cfg.MinAppVersion, s.cfg.MaxClips, s.cfg.MaxPlayerSeconds, s.cfg.MaxUploadBytes}), nil
		})
	handle(s, public, "account", "request-code", "POST", "/auth/code", "Send a login code", s.requestCode)
	handle(s, public, "account", "login", "POST", "/auth/login", "Sign in with a code", s.login)
	handle(s, signedIn, "account", "logout", "POST", "/auth/logout", "Sign out", s.logout)
	handle(s, signedIn, "account", "get-me", "GET", "/me", "The signed-in person and what they may do",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[Me], error) {
			m, err := s.showMe(ctx, me)
			return out(m), err
		})
	handle(s, signedIn, "account", "set-language", "PUT", "/me/language", "Remember the person's language on every device",
		func(ctx context.Context, me db.User, in *LanguageRequest) (*Empty, error) {
			return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
				return q.SetLanguage(ctx, db.SetLanguageParams{ID: me.ID, Language: in.Body.Language})
			})
		})
	handle(s, signedIn, "account", "delete-me", "DELETE", "/me", "Erase the account, its players and their videos", s.deleteMe)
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
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return nil, err
	}
	phone, code := in.Body.Phone, fmt.Sprintf("%06d", n)
	address, _ := ctx.Value(addressKey{}).(string)
	sent := CodeSent{ExpiresInSeconds: int(codeLifetime.Seconds())}
	err = s.tx(ctx, db.User{}, func(_ pgx.Tx, q *db.Queries) error {
		if err := q.LockPhone(ctx, phone); err != nil {
			return err
		}
		recent, err := q.CountCodes(ctx, db.CountCodesParams{Phone: phone, Address: address})
		if err != nil {
			return err
		}
		if recent.HereNow >= codesHereNow || recent.HereToday >= codesHereToday || recent.Today >= codesToday {
			return errTooManyCodes
		}
		sent.RequestID, err = q.InsertCode(ctx, db.InsertCodeParams{
			Phone: phone, CodeHash: hashCode(phone, code), ExpiresAt: time.Now().Add(codeLifetime), Address: address,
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
	go s.sendCode(context.WithoutCancel(ctx), phone, code)
	return out(sent), nil
}

func (s *Server) sendCode(ctx context.Context, phone, code string) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	u, err := s.q.UserByPhone(ctx, phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return
	}
	if err == nil {
		language := "ar"
		if u.Language != nil {
			language = *u.Language
		}
		err = s.sender.SendCode(ctx, phone, language, code)
	}
	if err != nil {
		s.log.ErrorContext(ctx, "login code not sent", "error", err)
	}
}

func (s *Server) login(ctx context.Context, _ db.User, in *LoginRequest) (*LoginResult, error) {
	wrong := fail(http.StatusUnauthorized, "wrong_code", "the code is wrong or too old")
	// Outside the transaction below, so a wrong guess still counts.
	code, err := s.q.TryCode(ctx, db.TryCodeParams{Phone: in.Body.Phone, RequestID: in.Body.RequestID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, wrong
	}
	if err != nil {
		return nil, err
	}
	if subtle.ConstantTimeCompare(code.CodeHash, hashCode(in.Body.Phone, in.Body.Code)) != 1 {
		return nil, wrong
	}
	me, err := s.q.UserByPhone(ctx, in.Body.Phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, wrong
	}
	if err != nil {
		return nil, err
	}

	lifetime := 90 * 24 * time.Hour
	if me.IsReviewer {
		lifetime = 12 * time.Hour
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	hash := sha256.Sum256([]byte(token))
	err = s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		used, err := q.ConsumeCode(ctx, code.ID)
		if err != nil {
			return err
		}
		if used == 0 {
			return wrong
		}
		return q.InsertSession(ctx, db.InsertSessionParams{TokenHash: hash[:], UserID: me.ID, Client: in.Body.Client, ExpiresAt: time.Now().Add(lifetime)})
	})
	if err != nil {
		return nil, err
	}
	res := &LoginResult{}
	if res.Body.Me, err = s.showMe(ctx, me); err != nil {
		return nil, err
	}
	if in.Body.Client == "web" {
		res.SetCookie = []http.Cookie{s.cookie(token, int(lifetime.Seconds()))}
	} else {
		res.Body.Token = token
	}
	return res, nil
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
		players, err := q.PlayersOfGuardian(ctx, me.ID)
		if err != nil {
			return err
		}
		for _, p := range players {
			if err := s.erasePlayer(ctx, tx, q, p); err != nil {
				return err
			}
		}
		if err := q.DeleteUserSessions(ctx, me.ID); err != nil {
			return err
		}
		if err := q.RevokeUserMandates(ctx, me.ID); err != nil {
			return err
		}
		if err := jobs.RecheckInvitations(ctx, q, nil); err != nil {
			return err
		}
		for _, forget := range []func(context.Context, uuid.UUID) error{
			q.DeletePasskeysOf, q.DeletePasskeyCode, q.DeleteBlocksOf, q.ForgetReportNotes, q.EraseUser,
		} {
			if err := forget(ctx, me.ID); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Server) listNotifications(ctx context.Context, me db.User, _ *Empty) (*Out[[]Notification], error) {
	rows, err := s.q.ListNotifications(ctx, me.ID)
	return out(each(rows, func(n db.Notification) Notification {
		return Notification{n.ID, n.Kind, n.PlayerID, n.InvitationID, n.NeedID, n.ReadAt != nil, n.CreatedAt}
	})), err
}
