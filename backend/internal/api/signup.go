package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
)

// A player signs up, and the account opens only when the guardian approves it with
// a code sent to the guardian's own phone. The link alone can read a first name and
// an age, and decline. See account_state in the database for what an account may do.

type SignUpRequest struct {
	Body struct {
		Phone         string    `json:"phone" pattern:"^\\+201[0-9]{9}$" doc:"The player's own"`
		Code          string    `json:"code" pattern:"^[0-9]{6}$"`
		RequestID     uuid.UUID `json:"request_id" doc:"From the answer to /signup/code"`
		FirstName     string    `json:"first_name" minLength:"1" maxLength:"40" doc:"Letters, spaces, hyphens and apostrophes: it goes into a message"`
		BirthDate     string    `json:"birth_date" format:"date"`
		GuardianPhone string    `json:"guardian_phone" pattern:"^\\+201[0-9]{9}$"`
		Language      string    `json:"language" enum:"ar,en" doc:"Of the screen. The guardian's message uses it too"`
		Client        string    `json:"client" enum:"app,web" doc:"As in login"`
	}
}

type SignUpCodeRequest struct {
	Body struct {
		Phone    string `json:"phone" pattern:"^\\+201[0-9]{9}$" example:"+201900000100"`
		Language string `json:"language" enum:"ar,en"`
	}
}

// MySignUp is all a player sees until the account opens.
type MySignUp struct {
	State           string     `json:"state" enum:"waiting,held,open,closed" doc:"held: a reviewer looks at the approval first. closed: the guardian's agreement ended or an account was stopped"`
	GuardianPhone   string     `json:"guardian_phone,omitempty" doc:"Mostly hidden. This and the rest only while waiting"`
	ShareLink       string     `json:"share_link,omitempty" doc:"For the share button, so the player sends it from their own WhatsApp"`
	ExpiresAt       *time.Time `json:"expires_at,omitempty" doc:"Then the account is erased"`
	MessageSentAt   *time.Time `json:"message_sent_at,omitempty" doc:"When our last message to the guardian left. Left out if none did: share the link instead"`
	MessageOnItsWay bool       `json:"message_on_its_way,omitempty" doc:"A message waits to be sent. It may take a while"`
	NextMessageAt   *time.Time `json:"next_message_at,omitempty" doc:"When another message may be asked for. Left out if none are left"`
	BirthDate       *string    `json:"birth_date,omitempty" doc:"Only while open without a card: send exactly this with the card. The guardian may have corrected it"`
	CanCorrect      bool       `json:"can_correct" doc:"The guardian's phone can be corrected once"`
}

type CorrectPhoneRequest struct {
	Body struct {
		GuardianPhone string `json:"guardian_phone" pattern:"^\\+201[0-9]{9}$"`
	}
}

type LinkBody struct {
	Token string `json:"token" minLength:"43" maxLength:"43" doc:"What follows # in the link"`
}

type OpenLinkRequest struct{ Body LinkBody }

type DeclineRequest struct {
	Body struct {
		LinkBody
		NotMyChild bool `json:"not_my_child,omitempty" doc:"The guardian doesn't know this player"`
	}
}

type ApproveRequest struct {
	Body struct {
		LinkBody
		Code      string    `json:"code" pattern:"^[0-9]{6}$"`
		RequestID uuid.UUID `json:"request_id" doc:"From the answer to /guardian-requests/code"`
		Name      string    `json:"name" minLength:"1" maxLength:"80" doc:"The guardian's. Not used if the phone already has an account"`
		Relation  string    `json:"relation" enum:"father,mother,other"`
		Version   int32     `json:"version" doc:"The version of the open_account text that was read and agreed to"`
		Language  string    `json:"language" enum:"ar,en" doc:"The language of that text on the screen"`
		Client    string    `json:"client" enum:"app,web" doc:"As in login: approving also signs the guardian in"`
	}
}

// GuardianQuestion is what the link shows.
type GuardianQuestion struct {
	FirstName string      `json:"first_name"`
	Age       int         `json:"age"`
	ExpiresAt time.Time   `json:"expires_at"`
	Text      ConsentText `json:"text" doc:"What the guardian agrees to"`
}

// PlayerAccount is what the guardian sees of an account they approved.
type PlayerAccount struct {
	ID          uuid.UUID   `json:"id"`
	FirstName   string      `json:"first_name"`
	BirthDate   *string     `json:"birth_date" doc:"null once there is a card, which holds it"`
	State       string      `json:"state" enum:"held,open,closed"`
	Relation    string      `json:"relation" enum:"father,mother,other"`
	AgreedUntil time.Time   `json:"agreed_until" doc:"Then the account closes, until the guardian agrees again"`
	PlayerID    *uuid.UUID  `json:"player_id" doc:"The card, once the player filled it in"`
	Agreed      ConsentText `json:"agreed" doc:"The text the guardian agreed to, which may be older than the current one"`
	AgreedIn    string      `json:"agreed_in" enum:"ar,en" doc:"The language it was read in"`
}

type AgreeAgainRequest struct {
	ByID
	Body struct {
		Version  int32  `json:"version" doc:"The version of the open_account text that was read"`
		Language string `json:"language" enum:"ar,en"`
	}
}

type BirthDateRequest struct {
	ByID
	Body struct {
		BirthDate string `json:"birth_date" format:"date"`
	}
}

type HeldApproval struct {
	ID            uuid.UUID `json:"id"`
	FirstName     string    `json:"first_name"`
	Age           int       `json:"age"`
	PlayerPhone   string    `json:"player_phone"`
	GuardianID    uuid.UUID `json:"guardian_id"`
	GuardianName  string    `json:"guardian_name"`
	GuardianPhone string    `json:"guardian_phone"`
	Relation      string    `json:"relation" enum:"father,mother,other"`
	Reasons       []string  `json:"reasons" enum:"club_or_reviewer,many_players,same_device,refused_before" doc:"refused_before: a reviewer refused an approval with one of these phones lately. club_or_reviewer: the guardian is a reviewer, or is or was a coach or officer. same_device: approved in a browser where a player signed up or is signed in"`
	ApprovedAt    time.Time `json:"approved_at"`
}

type HeldDecisionRequest struct {
	ByID
	Body struct {
		Approve bool `json:"approve" doc:"true records that you called the guardian about this player. false erases the player's account, and the guardian's if this approval made it"`
	}
}

// ApproveResult has no session when the approval came from where the player signed up:
// the guardian's account must not stay open on the child's phone.
type ApproveResult struct {
	SetCookie []http.Cookie `header:"Set-Cookie"`
	Body      struct {
		SignedIn bool   `json:"signed_in" doc:"false if this was a player's device: the session there stays the player's, and the guardian signs in on their own phone"`
		Token    string `json:"token,omitempty" doc:"Only for client=app"`
		Me       *Me    `json:"me,omitempty" doc:"Left out if not signed_in"`
	}
}

const signUpCodeLifetime = 15 * time.Minute // there is a form to fill in

var (
	errLinkOver     = fail(http.StatusNotFound, "link_over", "this request was answered, cancelled or is too old")
	errAwaiting     = fail(http.StatusForbidden, "guardian_approval_needed", "the guardian has not approved this account yet")
	errClosed       = fail(http.StatusForbidden, "account_closed", "the guardian's agreement ended, or the account was stopped")
	errGuardianOnly = fail(http.StatusForbidden, "guardian_only", "only the guardian can do this")
	errSamePhone    = invalid("same_phone", "the guardian's phone must not be the player's")
	errTextChanged  = conflict("consent_text_changed", "the text changed; read the current version first")
	errOwnCase      = fail(http.StatusForbidden, "own_case", "another reviewer has to decide about your own family")
	errAge          = invalid("age_not_accepted", "this age is not accepted")
)

func (s *Server) signUpRoutes() {
	handle(s, public, "sign-up", "signup-code", "POST", "/signup/code", "Player: send a code to a new phone. The answer doesn't tell if it has an account", s.signUpCode)
	handle(s, public, "sign-up", "signup", "POST", "/signup", "Player: open an account that waits for the guardian. Also signs in", s.signUp)
	handle(s, anyAccount, "sign-up", "get-my-signup", "GET", "/signup", "Player: where my account stands", s.mySignUp)
	handle(s, anyAccount, "sign-up", "correct-guardian-phone", "PUT", "/signup/guardian-phone", "Player: correct the guardian's phone, once. The earlier links stop working", s.correctPhone)
	handle(s, anyAccount, "sign-up", "resend-to-guardian", "POST", "/signup/resend", "Player: message the guardian again", s.resend)

	handle(s, public, "guardian link", "open-guardian-request", "POST", "/guardian-requests/open", "What the link asks. Changes nothing", s.openLink)
	handle(s, public, "guardian link", "decline-guardian-request", "POST", "/guardian-requests/decline", "Decline. The player's account is erased at once", s.declineLink)
	handle(s, public, "guardian link", "guardian-code", "POST", "/guardian-requests/code", "Send a code to the guardian's phone, for approving", s.approvalCode)
	handle(s, public, "guardian link", "approve-guardian-request", "POST", "/guardian-requests/approve", "Approve, with the code. Makes the guardian's account if the phone has none, and signs in unless this is a player's device", s.approve)

	handle(s, signedIn, "guardian", "list-player-accounts", "GET", "/player-accounts", "Accounts of players I approved", s.listAccounts)
	handle(s, signedIn, "guardian", "agree-again", "POST", "/player-accounts/{id}/agree", "Agree to open_account again, before or after it ran out", s.agreeAgain)
	handle(s, signedIn, "guardian", "set-birth-date", "PUT", "/player-accounts/{id}/birth-date", "Correct the birth date before there is a card. Later, change the card", s.setBirthDate)
	handle(s, signedIn, "guardian", "delete-player-account", "DELETE", "/player-accounts/{id}",
		"Withdraw the agreement. Closes the account and erases it with the card, videos and invitations", s.deleteAccount)

	handle(s, reviewer, "review", "list-held-approvals", "GET", "/review/approvals", "Approvals that need a reviewer before the account opens", s.listHeld)
	handle(s, reviewer, "review", "decide-held-approval", "POST", "/review/approvals/{id}", "After a call to the guardian: open the account, or erase it", s.decideHeld)
}

// accountOf says what kind of account is signed in, as it was when the request arrived.
func accountOf(ctx context.Context) string {
	state, _ := ctx.Value(accountKey{}).(string)
	return state
}

func isPlayer(ctx context.Context) bool { return accountOf(ctx) != "adult" }

func (s *Server) signUpCode(ctx context.Context, _ db.User, in *SignUpCodeRequest) (*Out[CodeSent], error) {
	return s.newCode(ctx, codeFor{purpose: "signup", phone: in.Body.Phone, language: in.Body.Language})
}

// plainName accepts what a first name is made of. A link or a sentence isn't one.
func plainName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	letters := false
	for _, r := range s {
		switch {
		case unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r): // letters that show nothing
			return "", false
		case unicode.IsLetter(r):
			letters = true
		case unicode.IsMark(r), r == ' ', r == '-', r == '\'', r == '’':
		default:
			return "", false
		}
	}
	return s, letters
}

func (s *Server) signUp(ctx context.Context, _ db.User, in *SignUpRequest) (*LoginResult, error) {
	b, rules := in.Body, s.cfg.Guardian
	name, ok := plainName(b.FirstName)
	if !ok {
		return nil, invalid("bad_name", "a first name has letters only")
	}
	birth, err := parseDate(b.BirthDate)
	if err != nil {
		return nil, err
	}
	switch age := ageToday(birth); {
	case age > 17 || age < 0:
		return nil, errAge
	case age < rules.MinAge:
		return nil, invalid("guardian_must_start", "at this age the guardian opens the account and adds the player")
	case b.Phone == b.GuardianPhone:
		return nil, errSamePhone
	}
	code, err := s.tryCode(ctx, "signup", b.Phone, b.Code, b.RequestID, nil)
	if err != nil {
		return nil, err
	}
	// From here the caller has proved that the phone is theirs, so it may be told about it.
	res := &LoginResult{}
	if b.Client == "web" {
		c := s.cookie("player", 365*24*3600)
		c.Name, c.Path = deviceCookie, "/v1/guardian-requests"
		res.SetCookie = append(res.SetCookie, c)
	}
	var me db.User
	err = s.tx(ctx, db.User{}, func(tx pgx.Tx, q *db.Queries) error {
		if err := lockPhones(ctx, q, b.Phone, b.GuardianPhone); err != nil {
			return err
		}
		if err := useCode(ctx, q, code); err != nil {
			return err
		}
		if _, err := q.AnyUserByPhone(ctx, b.Phone); err == nil {
			return conflict("phone_taken", "this phone already has an account; sign in")
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		for kind, most := range map[string]int{"not_my_child": rules.NotMyChildMax, "suspended": 1} {
			strikes, err := q.CountMarks(ctx, db.CountMarksParams{Kind: kind, PhoneHash: rules.HidePhone(b.Phone), Days: int32(rules.DeclinedDays)})
			if err != nil {
				return err
			}
			if int(strikes) >= most {
				return fail(http.StatusForbidden, "signup_refused", "this phone can't open an account now")
			}
		}
		if me, err = q.InsertUser(ctx, db.InsertUserParams{Phone: b.Phone, Name: name}); err != nil {
			return err
		}
		if err := q.SetLanguage(ctx, db.SetLanguageParams{ID: me.ID, Language: b.Language}); err != nil {
			return err
		}
		me.Language = &b.Language
		if err := q.InsertPlayerAccount(ctx, db.InsertPlayerAccountParams{ID: me.ID, BirthDate: &birth}); err != nil {
			return err
		}
		id := uuid.NewV7()
		sent, shared := rules.Links(id, 1)
		r, err := q.InsertGuardianRequest(ctx, db.InsertGuardianRequestParams{
			ID: id, AccountID: me.ID, GuardianPhone: b.GuardianPhone, Language: b.Language,
			SentHash: guardian.HashLink(sent), SharedHash: guardian.HashLink(shared), ExpiresAt: time.Now().AddDate(0, 0, rules.WaitDays),
		})
		if err != nil {
			return err
		}
		if _, err := jobs.AskGuardian(ctx, tx, q, s.jobs, rules, r, b.Phone, guardian.Ask); err != nil {
			return err
		}
		return s.startSession(ctx, q, me, b.Client, res)
	})
	if err != nil {
		return nil, err
	}
	res.Body.Me, err = s.showMe(ctx, me)
	return res, err
}

func (s *Server) mySignUp(ctx context.Context, me db.User, _ *Empty) (*Out[MySignUp], error) {
	state, err := s.q.AccountState(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	switch state {
	case "adult":
		return nil, errNotFound
	case "waiting":
	case "open":
		a, err := s.q.PlayerAccount(ctx, me.ID)
		return out(MySignUp{State: state, BirthDate: showDate(a.BirthDate)}), err
	default:
		return out(MySignUp{State: state}), nil
	}
	r, err := s.q.RequestOfAccount(ctx, me.ID)
	if err != nil {
		return nil, err // too old, and about to be erased
	}
	rules := s.cfg.Guardian
	_, shared := rules.Links(r.ID, r.LinkVersion)
	v := MySignUp{
		State: state, GuardianPhone: maskPhone(r.GuardianPhone), ShareLink: rules.URL(shared), ExpiresAt: &r.ExpiresAt,
		MessageSentAt: r.LastMessageAt, CanCorrect: r.CorrectedAt == nil,
		MessageOnItsWay: r.QueuedAt != nil && (r.LastMessageAt == nil || r.LastMessageAt.Before(*r.QueuedAt)),
	}
	if int(r.Messages) < rules.PerRequest {
		next := time.Now()
		if r.QueuedAt != nil {
			next = r.QueuedAt.Add(rules.ResendAfter)
		}
		v.NextMessageAt = &next
	}
	return out(v), nil
}

// maskPhone leaves enough to notice a typing mistake at the end.
func maskPhone(phone string) string {
	stars := []byte(phone)
	for i := 3; i < len(stars)-3; i++ {
		stars[i] = '*'
	}
	return string(stars)
}

// lockPhones takes several in one order, before anything else a change locks.
func lockPhones(ctx context.Context, q *db.Queries, phones ...string) error {
	slices.Sort(phones)
	for _, p := range phones {
		if err := q.LockPhone(ctx, p); err != nil {
			return err
		}
	}
	return nil
}

// waitingRequest locks my open request.
func waitingRequest(ctx context.Context, q *db.Queries, me db.User) (db.GuardianRequest, error) {
	r, err := q.LockRequestOfAccount(ctx, me.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, conflict("not_waiting", "this account is not waiting for a guardian")
	}
	return r, err
}

func (s *Server) correctPhone(ctx context.Context, me db.User, in *CorrectPhoneRequest) (*Out[MySignUp], error) {
	rules := s.cfg.Guardian
	err := s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if err := q.LockPhone(ctx, in.Body.GuardianPhone); err != nil {
			return err
		}
		r, err := waitingRequest(ctx, q, me)
		if err != nil {
			return err
		}
		switch in.Body.GuardianPhone {
		case *me.Phone:
			return errSamePhone
		case r.GuardianPhone:
			return invalid("same_guardian_phone", "this is the phone that is there already")
		}
		if r.CorrectedAt != nil {
			return conflict("already_corrected", "the phone can be corrected once; cancel and start again")
		}
		if err := q.ForgetCodesOfRequest(ctx, r.ID); err != nil {
			return err
		}
		sent, shared := rules.Links(r.ID, r.LinkVersion+1)
		r, err = q.CorrectGuardianPhone(ctx, db.CorrectGuardianPhoneParams{
			ID: r.ID, GuardianPhone: in.Body.GuardianPhone, SentHash: guardian.HashLink(sent), SharedHash: guardian.HashLink(shared),
		})
		if err != nil {
			return err
		}
		if err := q.KeepFromGuardian(ctx, me.ID); err != nil {
			return err
		}
		_, err = jobs.AskGuardian(ctx, tx, q, s.jobs, rules, r, *me.Phone, guardian.Ask)
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.mySignUp(ctx, me, nil)
}

func (s *Server) resend(ctx context.Context, me db.User, _ *Empty) (*Out[MySignUp], error) {
	err := s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if r, err := q.RequestOfAccount(ctx, me.ID); err == nil {
			if err := q.LockPhone(ctx, r.GuardianPhone); err != nil {
				return err
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		r, err := waitingRequest(ctx, q, me)
		if err != nil {
			return err
		}
		if r.QueuedAt != nil && time.Since(*r.QueuedAt) < s.cfg.Guardian.ResendAfter {
			return fail(http.StatusTooManyRequests, "too_soon", "wait until next_message_at")
		}
		sent, err := jobs.AskGuardian(ctx, tx, q, s.jobs, s.cfg.Guardian, r, *me.Phone, guardian.Ask)
		if err == nil && !sent { // it doesn't say which limit, or that the phone declined before
			return fail(http.StatusTooManyRequests, "share_link_instead", "we can't message this phone now; share the link")
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.mySignUp(ctx, me, nil)
}

func (s *Server) byLink(ctx context.Context, token string) (db.RequestByLinkRow, error) {
	r, err := s.q.RequestByLink(ctx, guardian.HashLink(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return r, errLinkOver
	}
	return r, err
}

// lockLink makes sure the link found before the transaction still is the current one.
func lockLink(ctx context.Context, q *db.Queries, r db.GuardianRequest) error {
	_, err := q.LockRequest(ctx, db.LockRequestParams{ID: r.ID, LinkVersion: r.LinkVersion})
	if errors.Is(err, pgx.ErrNoRows) {
		return errLinkOver
	}
	return err
}

func (s *Server) openLink(ctx context.Context, _ db.User, in *OpenLinkRequest) (*Out[GuardianQuestion], error) {
	r, err := s.byLink(ctx, in.Body.Token)
	if err != nil {
		return nil, err
	}
	texts, err := s.q.CurrentConsentTexts(ctx)
	if err != nil {
		return nil, err
	}
	v := GuardianQuestion{FirstName: r.Name, Age: ageToday(*r.PlayerAccount.BirthDate), ExpiresAt: r.GuardianRequest.ExpiresAt}
	for _, t := range texts {
		if t.Kind == "open_account" {
			v.Text = showText(t)
		}
	}
	return out(v), nil
}

func (s *Server) declineLink(ctx context.Context, _ db.User, in *DeclineRequest) (*Empty, error) {
	r, err := s.byLink(ctx, in.Body.Token)
	if err != nil {
		return nil, err
	}
	rules, to := s.cfg.Guardian, r.GuardianRequest.GuardianPhone
	return nil, s.tx(ctx, db.User{}, func(tx pgx.Tx, q *db.Queries) error {
		if err := lockLink(ctx, q, r.GuardianRequest); err != nil {
			return err
		}
		// The player can open the link they share, so a no through it must not
		// shut out a phone for everybody.
		mark := db.MarkParams{Kind: "declined_pair", PhoneHash: rules.HidePair(r.PlayerPhone, to)}
		if r.FromMessage {
			mark = db.MarkParams{Kind: "declined", PhoneHash: rules.HidePhone(to)}
		}
		if err := q.Mark(ctx, mark); err != nil {
			return err
		}
		if in.Body.NotMyChild {
			if err := q.Mark(ctx, db.MarkParams{Kind: "not_my_child", PhoneHash: rules.HidePhone(r.PlayerPhone), OtherHash: rules.HidePhone(to)}); err != nil {
				return err
			}
		}
		return s.erasing(tx, q).Account(ctx, r.PlayerAccount.ID)
	})
}

func (s *Server) approvalCode(ctx context.Context, _ db.User, in *OpenLinkRequest) (*Out[CodeSent], error) {
	r, err := s.byLink(ctx, in.Body.Token)
	if err != nil {
		return nil, err
	}
	return s.newCode(ctx, codeFor{purpose: "approve", phone: r.GuardianRequest.GuardianPhone, language: r.GuardianRequest.Language, request: &r})
}

func (s *Server) approve(ctx context.Context, _ db.User, in *ApproveRequest) (*ApproveResult, error) {
	b := in.Body
	r, err := s.byLink(ctx, b.Token)
	if err != nil {
		return nil, err
	}
	phone, account := r.GuardianRequest.GuardianPhone, r.PlayerAccount
	code, err := s.tryCode(ctx, "approve", phone, b.Code, b.RequestID, &r.GuardianRequest.ID)
	if err != nil {
		return nil, err
	}
	sameDevice, err := s.sameDevice(ctx)
	if err != nil {
		return nil, err
	}
	var me db.User
	signedIn := &LoginResult{}
	err = s.tx(ctx, db.User{}, func(tx pgx.Tx, q *db.Queries) error {
		if err := q.LockPhone(ctx, phone); err != nil {
			return err
		}
		if err := lockLink(ctx, q, r.GuardianRequest); err != nil {
			return err
		}
		if err := useCode(ctx, q, code); err != nil {
			return err
		}
		me, err = q.AnyUserByPhone(ctx, phone)
		if errors.Is(err, pgx.ErrNoRows) {
			if me, err = q.InsertUser(ctx, db.InsertUserParams{Phone: phone, Name: b.Name, ByLink: true}); err != nil {
				return err
			}
			if err := q.SetLanguage(ctx, db.SetLanguageParams{ID: me.ID, Language: b.Language}); err != nil {
				return err
			}
			me.Language = &b.Language
		} else if err != nil {
			return err
		}
		// The guardian is the one acting, which wasn't known when the transaction began.
		if err := q.SetActor(ctx, me.ID.String()); err != nil {
			return err
		}
		if _, err := q.LockUser(ctx, me.ID); err != nil {
			return err
		}
		held, err := s.holdReasons(ctx, q, me, r.PlayerPhone, sameDevice)
		if err != nil {
			return err
		}
		if err := q.ApproveAccount(ctx, db.ApproveAccountParams{ID: account.ID, GuardianID: me.ID, Relation: b.Relation, Held: held}); err != nil {
			return err
		}
		if err := q.KeepFromGuardian(ctx, account.ID); err != nil {
			return err
		}
		if err := agree(ctx, q, account.ID, me.ID, b.Version, b.Language); err != nil {
			return err
		}
		if err := q.DeleteRequest(ctx, r.GuardianRequest.ID); err != nil {
			return err
		}
		kind := "account_opened"
		if len(held) > 0 {
			kind = "account_held"
			told, err := q.NotifyReviewers(ctx, db.NotifyReviewersParams{Kind: "approval_held", ExceptIds: []uuid.UUID{me.ID}})
			if err != nil {
				return err
			}
			if told == 0 { // the hourly job says it again
				s.log.ErrorContext(ctx, "nobody can decide this approval: the only reviewer is the guardian. Add a reviewer", "account", account.ID)
			}
		}
		if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: account.ID, Kind: kind}); err != nil {
			return err
		}
		if _, err := s.jobs.InsertTx(ctx, tx, jobs.MessageGuardian{Message: guardian.Confirmed, AccountID: account.ID}, nil); err != nil {
			return err
		}
		if sameDevice {
			return nil
		}
		return s.startSession(ctx, q, me, b.Client, signedIn)
	})
	if err != nil || sameDevice {
		return &ApproveResult{}, err
	}
	res := &ApproveResult{SetCookie: signedIn.SetCookie}
	res.Body.SignedIn, res.Body.Token = true, signedIn.Body.Token
	m, err := s.showMe(ctx, me)
	res.Body.Me = &m
	return res, err
}

// sameDevice says whether the approval comes from a browser where a player signed up or is
// signed in. Any player counts, since it may be a brother or sister. An
// approval in another browser on the same phone can't be told apart; the code to the
// guardian's phone and the reviewer's call are for that.
func (s *Server) sameDevice(ctx context.Context) (bool, error) {
	from, _ := ctx.Value(cameFromKey{}).(cameFrom)
	if from.device != "" {
		return true, nil
	}
	hash := sha256.Sum256([]byte(from.session))
	session, err := s.q.SessionUser(ctx, hash[:])
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, err = s.q.PlayerAccount(ctx, session.User.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// holdReasons also refuses people who can't be a guardian at all.
func (s *Server) holdReasons(ctx context.Context, q *db.Queries, g db.User, playerPhone string, sameDevice bool) ([]string, error) {
	state, err := q.AccountState(ctx, g.ID)
	if err != nil {
		return nil, err
	}
	stopped, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "suspended", PhoneHash: s.cfg.Guardian.HidePhone(*g.Phone), Days: int32(s.cfg.Guardian.DeclinedDays)})
	if err != nil {
		return nil, err
	}
	if state != "adult" || g.SuspendedAt != nil || stopped > 0 {
		return nil, conflict("cannot_be_guardian", "this phone's account can't approve a player")
	}
	others, err := q.PlayersUnderGuardian(ctx, g.ID)
	if err != nil {
		return nil, err
	}
	if others >= maxPlayers {
		return nil, errTooManyPlayers
	}
	club, err := q.ActsForClub(ctx, g.ID)
	if err != nil {
		return nil, err
	}
	held := []string{}
	if club || g.IsReviewer {
		held = append(held, "club_or_reviewer")
	}
	if int(others) >= s.cfg.Guardian.PlayersEach {
		held = append(held, "many_players")
	}
	if sameDevice {
		held = append(held, "same_device")
	}
	rules := s.cfg.Guardian
	for _, phone := range []string{*g.Phone, playerPhone} {
		n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "refused", PhoneHash: rules.HidePhone(phone), Days: int32(rules.DeclinedDays)})
		if err != nil {
			return nil, err
		}
		if n > 0 {
			held = append(held, "refused_before")
			break
		}
	}
	return held, nil
}

func agree(ctx context.Context, q *db.Queries, account, guardian uuid.UUID, version int32, language string) error {
	_, err := q.GrantOpenAccount(ctx, db.GrantOpenAccountParams{AccountID: account, GrantedBy: guardian, Version: version, Language: language})
	if errors.Is(err, pgx.ErrNoRows) {
		return errTextChanged
	}
	return err
}

func (s *Server) listAccounts(ctx context.Context, me db.User, _ *Empty) (*Out[[]PlayerAccount], error) {
	rows, err := s.q.AccountsOfGuardian(ctx, me.ID)
	return out(each(rows, func(a db.AccountsOfGuardianRow) PlayerAccount {
		return PlayerAccount{a.ID, a.FirstName, showDate(a.BirthDate), a.State, a.Relation, a.Consent.ExpiresAt, a.PlayerID, showText(a.ConsentText), a.Consent.Language}
	})), err
}

// myAccount locks an account I approved. A player isn't the guardian of their own.
func myAccount(ctx context.Context, q *db.Queries, me db.User, id uuid.UUID) (db.PlayerAccount, error) {
	a, err := jobs.LockAccount(ctx, q, id)
	if err == nil && (a.GuardianID == nil || *a.GuardianID != me.ID) {
		return a, errNotFound
	}
	return a, err
}

func (s *Server) agreeAgain(ctx context.Context, me db.User, in *AgreeAgainRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		a, err := myAccount(ctx, q, me, in.ID)
		if err != nil {
			return err
		}
		if err := q.WithdrawOpenAccount(ctx, a.ID); err != nil { // the new yes replaces it
			return err
		}
		return agree(ctx, q, a.ID, me.ID, in.Body.Version, in.Body.Language)
	})
}

func (s *Server) setBirthDate(ctx context.Context, me db.User, in *BirthDateRequest) (*Empty, error) {
	birth, err := parseDate(in.Body.BirthDate)
	if err != nil {
		return nil, err
	}
	if age := ageToday(birth); age < s.cfg.Guardian.MinAge || age > 17 {
		return nil, errAge
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if _, err := myAccount(ctx, q, me, in.ID); err != nil {
			return err
		}
		n, err := q.SetBirthDate(ctx, db.SetBirthDateParams{ID: in.ID, BirthDate: birth})
		if err == nil && n == 0 {
			return conflict("card_exists", "change the birth date on the card")
		}
		return err
	})
}

func (s *Server) deleteAccount(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if _, err := myAccount(ctx, q, me, in.ID); err != nil {
			return err
		}
		return s.erasing(tx, q).Account(ctx, in.ID)
	})
}

func (s *Server) listHeld(ctx context.Context, _ db.User, _ *Empty) (*Out[[]HeldApproval], error) {
	rows, err := s.q.HeldAccounts(ctx)
	return out(each(rows, func(a db.HeldAccountsRow) HeldApproval {
		return HeldApproval{a.ID, a.Name, ageToday(*a.BirthDate), a.Phone, *a.GuardianID, a.GuardianName, a.GuardianPhone, a.Relation, a.Held, *a.ApprovedAt}
	})), err
}

func (s *Server) decideHeld(ctx context.Context, me db.User, in *HeldDecisionRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		a, err := jobs.LockAccount(ctx, q, in.ID)
		if err != nil {
			return err
		}
		if len(a.Held) == 0 || a.GuardianID == nil {
			return errNotWaiting
		}
		if *a.GuardianID == me.ID {
			return errOwnCase
		}
		if in.Body.Approve {
			if err := q.ReleaseAccount(ctx, a.ID); err != nil {
				return err
			}
			if state, err := q.AccountState(ctx, a.ID); err != nil || state != "open" {
				return errors.Join(err, conflict("account_closed", "the guardian's agreement ended, or an account was stopped"))
			}
			for _, who := range []uuid.UUID{a.ID, *a.GuardianID} {
				if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: who, Kind: "account_opened"}); err != nil {
					return err
				}
			}
			return nil
		}
		return s.erasing(tx, q).Refuse(ctx, a)
	})
}

const deviceCookie = "device"

type cameFromKey struct{}

// cameFrom is what the guardian's page can carry over from a player's sign-up.
type cameFrom struct{ session, device string }

func newSecret() (string, error) {
	raw := make([]byte, 32)
	_, err := rand.Read(raw)
	return base64.RawURLEncoding.EncodeToString(raw), err
}

func readCookie(ctx huma.Context, name string) string {
	if c, err := huma.ReadCookie(ctx, name); err == nil {
		return c.Value
	}
	return ""
}
