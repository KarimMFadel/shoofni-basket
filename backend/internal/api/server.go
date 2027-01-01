// Package api is the HTTP API used by the mobile app and the website.
package api

import (
	"context"
	"crypto/sha256"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
	"scouting/internal/storage"
)

type Config struct {
	Dev               bool // returns login codes in the response and allows cookies over http
	MaxClips          int
	MaxPlayerSeconds  int // all clips of one player together
	MaxUploadBytes    int64
	ReplyHours        int // how long a coach has to answer a need's players
	MinAppVersion     string
	CodesPerAddress   int // login codes in 15 minutes from one network address
	SignUpsPerAddress int // the same for codes to sign up and to approve
	Guardian          guardian.Rules
	AdultsNeedCheck   bool     // an adult who is no verified coach or officer sees cards after a reviewer's yes
	TermsNeeded       bool     // off only while the website has no page for it
	CardsPerDay       int      // other families' cards that one account may open
	BehindProxy       bool     // read the visitor's address from X-Forwarded-For
	WebDir            string   // the built website; empty serves only the API
	VideoOrigin       string   // where browsers reach the video store
	WebOrigins        []string // the website's addresses, on one host. Passkeys belong to that host
}

type Server struct {
	cfg    Config
	pool   *pgxpool.Pool
	q      *db.Queries
	store  *storage.S3
	jobs   *jobs.Client
	sender jobs.Sender
	log    *slog.Logger
	api    huma.API
	keys   *webauthn.WebAuthn
	codes  map[string]*addressLimit // by operation
	mux    http.Handler

	searches  addressLimit // by account
	photos    addressLimit // by account
	preparing chan struct{}
}

func New(cfg Config, pool *pgxpool.Pool, store *storage.S3, jobs *jobs.Client, sender jobs.Sender, log *slog.Logger) (*Server, error) {
	mux := http.NewServeMux()
	hc := huma.DefaultConfig("Basketball Scouting API", "1")
	hc.Components.SecuritySchemes = map[string]*huma.SecurityScheme{
		"bearer": {Type: "http", Scheme: "bearer", Description: "The app sends the token from login."},
		"cookie": {Type: "apiKey", In: "cookie", Name: sessionCookie, Description: "The website gets this at login."},
	}
	if !cfg.Dev {
		hc.DocsPath = ""
	}
	s := &Server{
		searches: addressLimit{most: searchesAtOnce}, photos: addressLimit{most: photosAtOnce}, preparing: make(chan struct{}, 1),
		cfg: cfg, pool: pool, q: db.New(pool), store: store, jobs: jobs, sender: sender, log: log,
		api: humago.New(mux, hc), codes: map[string]*addressLimit{
			"request-code": {most: cfg.CodesPerAddress}, "signup-code": {most: cfg.SignUpsPerAddress}, "guardian-code": {most: cfg.SignUpsPerAddress},
		},
	}
	if len(cfg.WebOrigins) > 0 {
		var err error
		if s.keys, err = passkeyRules(cfg.WebOrigins); err != nil {
			return nil, err
		}
	}
	s.api.UseMiddleware(s.authorize)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			http.Error(w, "database unavailable", http.StatusServiceUnavailable)
		}
	})
	s.authRoutes()
	s.termsRoutes()
	s.signUpRoutes()
	s.playerRoutes()
	s.videoRoutes()
	s.coachRoutes()
	s.cardRoutes()
	s.photoRoutes()
	s.invitationRoutes()
	s.reviewRoutes()
	s.passkeyRoutes()
	s.reportRoutes()
	s.sayOrNull("Invitation", "details", "confirmed_by", "player")
	s.sayOrNull("Candidate", "response")
	s.sayOrNull("Report", "reported", "invitation")

	// The website signs in with a cookie, so block changes sent from other sites.
	s.mux = http.NewCrossOriginProtection().Handler(secureHeaders(mux))
	if cfg.WebDir != "" {
		site, err := website(cfg.WebDir, cfg.VideoOrigin)
		if err != nil {
			return nil, err
		}
		mux.Handle("GET /", site)
	}
	return s, nil
}

// sayOrNull adds "or null" to fields that hold a named type. huma can't say it.
func (s *Server) sayOrNull(name string, fields ...string) {
	properties := s.api.OpenAPI().Components.Schemas.Map()[name].Properties
	for _, f := range fields {
		p := properties[f]
		properties[f] = &huma.Schema{Description: p.Description, AnyOf: []*huma.Schema{{Ref: p.Ref}, {Type: "null"}}}
	}
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.mux.ServeHTTP(w, r) }

// OpenAPI is the description the app and the website generate their clients from.
func (s *Server) OpenAPI() ([]byte, error) { return s.api.OpenAPI().YAML() }

func secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if belongsToAPI(r.URL.Path) {
			w.Header().Set("X-Robots-Tag", "noindex, nofollow")
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

// access says who may call an operation at all. Whether they may touch one
// particular player or invitation is decided by the query that loads it.
type access int

const (
	public     access = iota + 1
	anyAccount        // also a player whose account isn't open
	evenClosed        // ways out: also before accepting new terms, and for an adult player whose own yes ran out and who still answers for a child
	signedIn
	reviewer          // an account marked as reviewer that passed the second step
	reviewerFirstStep // the same account before it, to set up and use passkeys
)

type Out[T any] struct{ Body T }

func out[T any](body T) *Out[T] { return &Out[T]{Body: body} }

type Empty struct{}

type ByID struct {
	ID uuid.UUID `path:"id"`
}

// handle adds one operation. An operation that isn't added through it has no
// access level, and authorize refuses it.
func handle[I, O any](s *Server, who access, tag, id, method, path, summary string,
	fn func(ctx context.Context, me db.User, in *I) (*O, error), more ...func(*huma.Operation)) {
	op := huma.Operation{
		OperationID: id, Method: method, Path: "/v1" + path, Summary: summary, Tags: []string{tag},
		Metadata: map[string]any{"access": who},
	}
	if who != public {
		op.Security = []map[string][]string{{"bearer": {}}, {"cookie": {}}}
	}
	for _, change := range more {
		change(&op)
	}
	huma.Register(s.api, op, func(ctx context.Context, in *I) (*O, error) {
		me, _ := ctx.Value(userKey{}).(db.User)
		o, err := fn(ctx, me, in)
		if err == nil {
			return o, nil
		}
		if known, ok := errors.AsType[huma.StatusError](err); ok {
			if extra, ok := errors.AsType[huma.HeadersError](err); ok {
				return nil, huma.ErrorWithHeaders(known, extra.GetHeaders())
			}
			return nil, known
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errNotFound
		}
		s.log.ErrorContext(ctx, "request failed", "operation", id, "error", err)
		return nil, fail(http.StatusInternalServerError, "internal", "something went wrong")
	})
}

type userKey struct{}
type tokenKey struct{}
type secondStepKey struct{}
type addressKey struct{}
type accountKey struct{}

// actsAsReviewer is false until the second step, so test this and not me.IsReviewer.
func actsAsReviewer(ctx context.Context, me db.User) bool {
	passed, _ := ctx.Value(secondStepKey{}).(bool)
	return me.IsReviewer && passed
}

const sessionCookie = "session"

func (s *Server) authorize(ctx huma.Context, next func(huma.Context)) {
	who, ok := ctx.Operation().Metadata["access"].(access)
	if !ok {
		s.deny(ctx, fail(http.StatusForbidden, "forbidden", "not allowed"))
		return
	}
	if limit := s.codes[ctx.Operation().OperationID]; limit != nil {
		address := callerAddress(ctx, s.cfg.BehindProxy)
		if !limit.allow(address, time.Now()) {
			s.deny(ctx, errTooManyCodes)
			return
		}
		ctx = huma.WithValue(ctx, addressKey{}, address)
	}
	if who == public {
		if id := ctx.Operation().OperationID; id == "approve-guardian-request" || id == "signup" {
			ctx = huma.WithValue(ctx, cameFromKey{}, cameFrom{sessionToken(ctx), readCookie(ctx, deviceCookie), readCookie(ctx, minorCookie) != ""})
		}
		next(ctx)
		return
	}
	hash := sha256.Sum256([]byte(sessionToken(ctx)))
	session, err := s.q.SessionUser(ctx.Context(), hash[:])
	me := session.User
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		s.deny(ctx, errSignedOut)
		return
	case err != nil:
		s.log.ErrorContext(ctx.Context(), "session lookup failed", "error", err)
		s.deny(ctx, fail(http.StatusInternalServerError, "internal", "something went wrong"))
		return
	case (who == reviewer || who == reviewerFirstStep) && !me.IsReviewer:
		s.deny(ctx, fail(http.StatusForbidden, "forbidden", "not allowed"))
		return
	case who != anyAccount && (session.Account == "waiting" || session.Account == "held"):
		s.deny(ctx, errAwaiting)
		return
	case who != anyAccount && session.Account == "closed" && !(who == evenClosed && s.answersForOthers(ctx.Context(), me.ID)):
		s.deny(ctx, errClosed)
		return
	case who == signedIn && s.cfg.TermsNeeded && session.TermsWanted:
		s.deny(ctx, errTermsNeeded)
		return
	case who == reviewer && !session.SecondStep:
		s.deny(ctx, errSecondStep)
		return
	}
	ctx = huma.WithValue(huma.WithValue(ctx, userKey{}, me), tokenKey{}, hash[:])
	ctx = huma.WithValue(ctx, accountKey{}, session.Account)
	next(huma.WithValue(ctx, secondStepKey{}, session.SecondStep))
}

func (s *Server) answersForOthers(ctx context.Context, who uuid.UUID) bool {
	under, err := s.q.AccountsOfGuardian(ctx, who)
	return err == nil && len(under) > 0
}

func sessionToken(ctx huma.Context) string {
	if token, ok := strings.CutPrefix(ctx.Header("Authorization"), "Bearer "); ok {
		return token
	}
	return readCookie(ctx, sessionCookie)
}

func (s *Server) deny(ctx huma.Context, p *Problem) {
	if err := huma.WriteErr(s.api, ctx, p.Status, p.Detail, p); err != nil {
		s.log.Error("could not write error", "error", err)
	}
}

func (s *Server) tx(ctx context.Context, me db.User, fn func(tx pgx.Tx, q *db.Queries) error) error {
	return db.InTx(ctx, s.pool, me.ID, fn)
}

// Problem is every error the API returns. Clients show text by code.
type Problem struct {
	huma.ErrorModel
	Code string `json:"code" doc:"Stable name of the error, for choosing the text to show" example:"signed_out"`
}

func fail(status int, code, detail string) *Problem {
	return &Problem{ErrorModel: huma.ErrorModel{Status: status, Title: http.StatusText(status), Detail: detail}, Code: code}
}

var (
	errNotFound     = fail(http.StatusNotFound, "not_found", "not found")
	errSignedOut    = fail(http.StatusUnauthorized, "signed_out", "sign in again")
	errSecondStep   = fail(http.StatusForbidden, "second_step_needed", "use your passkey first")
	errTooManyCodes = fail(http.StatusTooManyRequests, "too_many_codes", "wait 15 minutes before asking for another code")
)

func conflict(code, detail string) *Problem { return fail(http.StatusConflict, code, detail) }

func invalid(code, detail string) *Problem {
	return fail(http.StatusUnprocessableEntity, code, detail)
}

func init() {
	base := huma.NewError
	huma.NewError = func(status int, msg string, errs ...error) huma.StatusError {
		if len(errs) == 1 {
			if p, ok := errs[0].(*Problem); ok {
				return p
			}
		}
		p := fail(status, "invalid_request", msg)
		if m, ok := base(status, msg, errs...).(*huma.ErrorModel); ok {
			p.Errors = m.Errors
		}
		return p
	}
}

const dateLayout = time.DateOnly

func parseDate(s string) (time.Time, error) {
	t, err := time.Parse(dateLayout, s)
	if err != nil {
		return t, invalid("bad_date", "dates look like 2011-05-30")
	}
	return t, nil
}

// oldest is no limit of ours on who may sign up: an older birth date is a typing mistake.
const oldest = 100

func parseBirthDate(s string) (time.Time, error) {
	t, err := parseDate(s)
	if err == nil && (ageToday(t) < 0 || t.Before(time.Now().In(guardian.Egypt).AddDate(-oldest, 0, -1))) {
		err = invalid("check_birth_date", "check the birth date")
	}
	return t, err
}

func parseOptionalDate(s *string) (*time.Time, error) {
	if s == nil {
		return nil, nil
	}
	t, err := parseDate(*s)
	return &t, err
}

func showDate(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.Format(dateLayout)
	return &s
}

// each never returns nil, so an empty list is [] in JSON.
func each[A, B any](in []A, f func(A) B) []B {
	list := make([]B, len(in))
	for i, a := range in {
		list[i] = f(a)
	}
	return list
}
