package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"uuid"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/db"
)

// A reviewer sees every child's card, so a phone code is not enough for them.
// After it they use a passkey, which a fake login page can't collect.

type PasskeyOptions struct {
	PublicKey map[string]any `json:"publicKey" doc:"For navigator.credentials. Binary fields are base64url"`
}

type EnrolOptionsRequest struct {
	Body struct {
		Code string `json:"code,omitempty" maxLength:"40" doc:"From the server command: scouting enrol PHONE"`
	}
}

type EnrolRequest struct {
	Body struct {
		Name       string         `json:"name" minLength:"1" maxLength:"60" doc:"To tell passkeys apart, such as the device's name"`
		Credential map[string]any `json:"credential" doc:"The browser's answer, with binary fields in base64url"`
	}
}

type VerifyRequest struct {
	Body struct {
		Credential map[string]any `json:"credential" doc:"The browser's answer, with binary fields in base64url"`
	}
}

type Passkey struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	CreatedAt  time.Time `json:"created_at"`
	LastUsedAt time.Time `json:"last_used_at"`
}

func (s *Server) passkeyRoutes() {
	handle(s, reviewerFirstStep, "passkey", "enrol-options", "POST", "/passkeys/enrol/options",
		"Start adding a passkey. Needs a passed second step, or a code from the server", s.enrolOptions)
	handle(s, reviewerFirstStep, "passkey", "enrol", "POST", "/passkeys/enrol", "Add the passkey. This device then passes the second step", s.enrol)
	handle(s, reviewerFirstStep, "passkey", "verify-options", "POST", "/passkeys/verify/options", "Start the second step", s.verifyOptions)
	handle(s, reviewerFirstStep, "passkey", "verify", "POST", "/passkeys/verify", "Finish the second step", s.verify)
	handle(s, reviewer, "passkey", "list-passkeys", "GET", "/passkeys", "My passkeys",
		func(ctx context.Context, me db.User, _ *Empty) (*Out[[]Passkey], error) {
			rows, err := s.q.PasskeysOf(ctx, me.ID)
			return out(each(rows, showPasskey)), err
		})
	handle(s, reviewer, "passkey", "delete-passkey", "DELETE", "/passkeys/{id}", "Remove a passkey and sign out my other devices", s.deletePasskey)
}

func passkeyRules(origins []string) (*webauthn.WebAuthn, error) {
	host := ""
	for _, o := range origins {
		u, err := url.Parse(o)
		if err != nil || u.Hostname() == "" || host != "" && u.Hostname() != host {
			return nil, fmt.Errorf("the website's addresses must be full and share one host, got %q", origins)
		}
		host = u.Hostname()
	}
	return webauthn.New(&webauthn.Config{RPID: host, RPDisplayName: host, RPOrigins: origins})
}

// keyHolder is a reviewer in the form the WebAuthn library asks for.
type keyHolder struct {
	user db.User
	keys []webauthn.Credential
}

func (k keyHolder) WebAuthnID() []byte                         { return k.user.ID[:] }
func (k keyHolder) WebAuthnName() string                       { return k.user.Name }
func (k keyHolder) WebAuthnDisplayName() string                { return k.user.Name }
func (k keyHolder) WebAuthnCredentials() []webauthn.Credential { return k.keys }

func holder(ctx context.Context, q *db.Queries, me db.User) (keyHolder, error) {
	k := keyHolder{user: me}
	rows, err := q.PasskeysOf(ctx, me.ID)
	for _, r := range rows {
		var c webauthn.Credential
		if err := json.Unmarshal(r.Credential, &c); err != nil {
			return k, err
		}
		k.keys = append(k.keys, c)
	}
	return k, err
}

func (s *Server) reviewerStep(ctx context.Context, me db.User) (string, error) {
	if actsAsReviewer(ctx, me) {
		return "done", nil
	}
	rows, err := s.q.PasskeysOf(ctx, me.ID)
	if len(rows) == 0 {
		return "enrol", err
	}
	return "verify", err
}

func codeHash(code string) []byte {
	h := sha256.Sum256([]byte(strings.ToUpper(strings.TrimSpace(code))))
	return h[:]
}

// NewPasskeyCode lets a reviewer add a first passkey, or a new one after losing the old.
func NewPasskeyCode(ctx context.Context, pool *pgxpool.Pool, phone string) (string, error) {
	q := db.New(pool)
	u, err := q.UserByPhone(ctx, phone)
	if err != nil || !u.IsReviewer {
		return "", errors.Join(errors.New("no reviewer has this phone"), err)
	}
	code := rand.Text()[:16]
	return code, q.SavePasskeyCode(ctx, db.SavePasskeyCodeParams{UserID: u.ID, CodeHash: codeHash(code)})
}

// NewReviewer makes the first reviewer, or another one.
func NewReviewer(ctx context.Context, pool *pgxpool.Pool, phone, name string) error {
	if !phonePattern.MatchString(phone) || strings.TrimSpace(name) == "" {
		return errors.New("the phone looks like +201234567890, and the name can't be empty")
	}
	_, err := db.New(pool).InsertUser(ctx, db.InsertUserParams{Phone: phone, Name: name, IsReviewer: true, Verified: true})
	if e, ok := errors.AsType[*pgconn.PgError](err); ok && e.Code == "23505" {
		return errors.New("this phone already has an account")
	}
	return err
}

var phonePattern = regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`)

// mayEnrol stops someone who only stole the phone number from adding their own passkey.
func (s *Server) mayEnrol(ctx context.Context, me db.User, code string, hasKeys bool) error {
	if actsAsReviewer(ctx, me) || s.cfg.Dev && code == "" && !hasKeys {
		return nil
	}
	ok, err := s.q.PasskeyCodeFits(ctx, db.PasskeyCodeFitsParams{UserID: me.ID, CodeHash: codeHash(code)})
	if err == nil && !ok {
		return fail(http.StatusForbidden, "enrol_code_needed", "ask for a code from the server")
	}
	return err
}

func (s *Server) enrolOptions(ctx context.Context, me db.User, in *EnrolOptionsRequest) (*Out[PasskeyOptions], error) {
	k, err := holder(ctx, s.q, me)
	if err != nil {
		return nil, err
	}
	if err := s.mayEnrol(ctx, me, in.Body.Code, len(k.keys) > 0); err != nil {
		return nil, err
	}
	options, challenge, err := s.keys.BeginRegistration(k,
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			ResidentKey: protocol.ResidentKeyRequirementPreferred, UserVerification: protocol.VerificationRequired,
		}),
		webauthn.WithExclusions(webauthn.Credentials(k.keys).CredentialDescriptors()))
	if err != nil {
		return nil, err
	}
	return s.ask(ctx, "enrol", options.Response, challenge)
}

func (s *Server) verifyOptions(ctx context.Context, me db.User, _ *Empty) (*Out[PasskeyOptions], error) {
	k, err := holder(ctx, s.q, me)
	if err != nil {
		return nil, err
	}
	if len(k.keys) == 0 {
		return nil, conflict("no_passkey", "add a passkey first")
	}
	options, challenge, err := s.keys.BeginLogin(k, webauthn.WithUserVerification(protocol.VerificationRequired))
	if err != nil {
		return nil, err
	}
	return s.ask(ctx, "verify", options.Response, challenge)
}

// ask remembers the question for this device and turns the options into plain JSON.
func (s *Server) ask(ctx context.Context, kind string, options any, challenge *webauthn.SessionData) (*Out[PasskeyOptions], error) {
	data, err := json.Marshal(challenge)
	if err != nil {
		return nil, err
	}
	if err := s.q.SaveChallenge(ctx, db.SaveChallengeParams{TokenHash: myToken(ctx), Kind: kind, Data: data}); err != nil {
		return nil, err
	}
	raw, err := json.Marshal(options)
	if err != nil {
		return nil, err
	}
	var o PasskeyOptions
	if err := json.Unmarshal(raw, &o.PublicKey); err != nil {
		return nil, err
	}
	return out(o), nil
}

func myToken(ctx context.Context) []byte { return ctx.Value(tokenKey{}).([]byte) }

// answered loads the question this device was asked. It can be answered once.
func (s *Server) answered(ctx context.Context, kind string, credential map[string]any) (challenge webauthn.SessionData, raw []byte, err error) {
	data, err := s.q.TakeChallenge(ctx, db.TakeChallengeParams{TokenHash: myToken(ctx), Kind: kind})
	if errors.Is(err, pgx.ErrNoRows) {
		return challenge, nil, errPasskeyFailed
	}
	if err != nil {
		return challenge, nil, err
	}
	if err := json.Unmarshal(data, &challenge); err != nil {
		return challenge, nil, err
	}
	raw, err = json.Marshal(credential)
	return challenge, raw, err
}

var errPasskeyFailed = fail(http.StatusForbidden, "passkey_failed", "the passkey was not accepted; try again")

func (s *Server) refusePasskey(ctx context.Context, me db.User, err error) error {
	s.log.WarnContext(ctx, "passkey refused", "user", me.ID, "error", err)
	return errPasskeyFailed
}

func (s *Server) enrol(ctx context.Context, me db.User, in *EnrolRequest) (*Out[Passkey], error) {
	challenge, raw, err := s.answered(ctx, "enrol", in.Body.Credential)
	if err != nil {
		return nil, err
	}
	answer, err := protocol.ParseCredentialCreationResponseBytes(raw)
	if err != nil {
		return nil, s.refusePasskey(ctx, me, err)
	}
	key, err := s.keys.CreateCredential(keyHolder{user: me}, challenge, answer)
	if err != nil {
		return nil, s.refusePasskey(ctx, me, err)
	}
	stored, err := json.Marshal(key)
	if err != nil {
		return nil, err
	}
	var p db.Passkey
	err = s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		var err error
		if p, err = q.InsertPasskey(ctx, db.InsertPasskeyParams{UserID: me.ID, Name: in.Body.Name, CredentialID: key.ID, Credential: stored}); err != nil {
			return err
		}
		if err := q.DeletePasskeyCode(ctx, me.ID); err != nil {
			return err
		}
		return q.PassSecondStep(ctx, myToken(ctx))
	})
	if err != nil {
		return nil, err
	}
	return out(showPasskey(p)), nil
}

func (s *Server) verify(ctx context.Context, me db.User, in *VerifyRequest) (*Empty, error) {
	challenge, raw, err := s.answered(ctx, "verify", in.Body.Credential)
	if err != nil {
		return nil, err
	}
	answer, err := protocol.ParseCredentialRequestResponseBytes(raw)
	if err != nil {
		return nil, s.refusePasskey(ctx, me, err)
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		k, err := holder(ctx, q, me)
		if err != nil {
			return err
		}
		key, err := s.keys.ValidateLogin(k, challenge, answer)
		if err != nil {
			return s.refusePasskey(ctx, me, err)
		}
		if key.Authenticator.CloneWarning {
			return s.refusePasskey(ctx, me, errors.New("the counter went back, so the key may be a copy"))
		}
		stored, err := json.Marshal(key)
		if err != nil {
			return err
		}
		if err := q.UsePasskey(ctx, db.UsePasskeyParams{UserID: me.ID, CredentialID: key.ID, Credential: stored}); err != nil {
			return err
		}
		return q.PassSecondStep(ctx, myToken(ctx))
	})
}

func (s *Server) deletePasskey(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.LockUser(ctx, me.ID); err != nil { // so two removals can't leave none
			return err
		}
		if err := found(q.DeletePasskey(ctx, db.DeletePasskeyParams{ID: in.ID, UserID: me.ID})); err != nil {
			return err
		}
		left, err := q.PasskeysOf(ctx, me.ID)
		if err != nil {
			return err
		}
		if len(left) == 0 {
			return conflict("last_passkey", "add another passkey before removing this one")
		}
		return q.DeleteOtherSessions(ctx, db.DeleteOtherSessionsParams{UserID: me.ID, TokenHash: myToken(ctx)})
	})
}

func showPasskey(p db.Passkey) Passkey { return Passkey{p.ID, p.Name, p.CreatedAt, p.LastUsedAt} }
