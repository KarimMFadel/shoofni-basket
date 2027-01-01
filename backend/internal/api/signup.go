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

// A player signs up. Under 18, the account opens only when the guardian approves it with
// a code sent to the guardian's own phone; from 18 on the player agrees alone and is their own
// guardian in the database. The link alone can read a first name and
// an age, and decline. See account_state in the database for what an account may do.

type SignUpRequest struct {
	Body struct {
		Phone         string    `json:"phone" pattern:"^\\+201[0-9]{9}$" doc:"The player's own"`
		Code          string    `json:"code" pattern:"^[0-9]{6}$"`
		RequestID     uuid.UUID `json:"request_id" doc:"From the answer to /signup/code"`
		FirstName     string    `json:"first_name" minLength:"1" maxLength:"40" doc:"Letters, spaces, hyphens and apostrophes: it goes into a message"`
		BirthDate     string    `json:"birth_date" format:"date"`
		GuardianPhone string    `json:"guardian_phone,omitempty" pattern:"^\\+201[0-9]{9}$" doc:"Needed under 18, by the date in Egypt: guardian_phone_needed without it. Not used from 18 on"`
		Version       int32     `json:"version,omitempty" doc:"Needed from 18 on: the version of the open_own_account text that the player read and agreed to"`
		TermsVersion  int32     `json:"terms_version,omitempty" doc:"Needed from 18 on: the version of the terms that was accepted. Not used under 18, as the guardian accepts"`
		Under18Before bool      `json:"under_18_before,omitempty" doc:"A birth date under 18 was typed on this device in the last 90 days. An adult's sign-up then waits for a reviewer"`
		Language      string    `json:"language" enum:"ar,en" doc:"Of the screen, and of the text that was read. The guardian's message uses it too"`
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
	State           string     `json:"state" enum:"waiting,held,open,closed" doc:"held: a reviewer looks at the approval, or at an adult's sign-up, first. closed: the agreement ended or an account was stopped"`
	Adult           bool       `json:"adult" doc:"The player answers for themselves, and no guardian has a part in it"`
	OwnYesNeeded    bool       `json:"own_yes_needed" doc:"The player is 18 or older and has to agree to open_own_account, with /signup/agree: they turned 18 under a guardian, or their own yes ran out. Until then the account stays shut"`
	PhoneNeeded     bool       `json:"guardian_phone_needed" doc:"Waiting after a reviewer's decision, and nobody was asked yet: give the guardian's phone with /signup/guardian-phone"`
	GuardianPhone   string     `json:"guardian_phone,omitempty" doc:"Mostly hidden. This and the rest only while waiting. Left out if guardian_phone_needed, with everything about links and messages"`
	ShareLink       string     `json:"share_link,omitempty" doc:"For the share button, so the player sends it from their own WhatsApp"`
	ExpiresAt       *time.Time `json:"expires_at,omitempty" doc:"Then the account is erased"`
	MessageSentAt   *time.Time `json:"message_sent_at,omitempty" doc:"When our last message to the guardian left. Left out if none did: share the link instead"`
	MessageOnItsWay bool       `json:"message_on_its_way,omitempty" doc:"A message waits to be sent. It may take a while"`
	NextMessageAt   *time.Time `json:"next_message_at,omitempty" doc:"When another message may be asked for. Left out if none are left"`
	BirthDate       *string    `json:"birth_date,omitempty" doc:"Only while open without a card: send exactly this with the card. The guardian or a reviewer may have corrected it"`
	CanCorrect      bool       `json:"can_correct" doc:"The guardian's phone can be corrected once"`
}

type AgreeMyselfRequest struct {
	Body struct {
		Version      int32  `json:"version" doc:"The version of the open_own_account text that was read"`
		TermsVersion int32  `json:"terms_version,omitempty" doc:"Needed: the version of the terms that was accepted"`
		Language     string `json:"language" enum:"ar,en"`
	}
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
		Code         string    `json:"code" pattern:"^[0-9]{6}$"`
		RequestID    uuid.UUID `json:"request_id" doc:"From the answer to /guardian-requests/code"`
		Name         string    `json:"name" minLength:"1" maxLength:"80" doc:"The guardian's. Not used if the phone already has an account"`
		Relation     string    `json:"relation" enum:"father,mother,other"`
		Version      int32     `json:"version" doc:"The version of the open_account text that was read and agreed to"`
		TermsVersion int32     `json:"terms_version,omitempty" doc:"Needed: the version of the terms that the guardian accepted"`
		Language     string    `json:"language" enum:"ar,en" doc:"The language of that text on the screen"`
		Client       string    `json:"client" enum:"app,web" doc:"As in login: approving also signs the guardian in"`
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
	BirthDate   *string     `json:"birth_date" doc:"null once there is a card, which holds it, and while held"`
	State       string      `json:"state" enum:"held,open,closed"`
	Relation    string      `json:"relation" enum:"father,mother,other"`
	AgreedUntil time.Time   `json:"agreed_until" doc:"Then the account closes, until the guardian agrees again"`
	PlayerID    *uuid.UUID  `json:"player_id" doc:"The card, once the player filled it in. null while held"`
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
	Adult         bool      `json:"adult" doc:"Signed up as 18 or older, without a guardian. The guardian's fields are empty then"`
	GuardianID    uuid.UUID `json:"guardian_id" doc:"The player's own id for an adult"`
	GuardianName  string    `json:"guardian_name"`
	GuardianPhone string    `json:"guardian_phone"`
	Relation      string    `json:"relation,omitempty" enum:"father,mother,other"`
	Reasons       []string  `json:"reasons" enum:"club_or_reviewer,many_players,refused_before,adult_player,said_under_18" doc:"refused_before: a reviewer refused an approval or a sign-up with one of these phones lately. club_or_reviewer: the guardian is a reviewer, or is or was a coach or officer. adult_player: the guardian has a player's account of their own. said_under_18: this adult's phone, browser or device gave a birth date under 18 lately"`
	SameDevice    bool      `json:"same_device" doc:"Only a note: approved in a browser where a player signed up or is signed in. Families share phones"`
	ApprovedAt    time.Time `json:"approved_at"`
}

type HeldDecisionRequest struct {
	ByID
	Body struct {
		Approve bool `json:"approve" doc:"false erases the player's account, and the guardian's if this approval made it"`
		Called  bool `json:"called,omitempty" doc:"You called the guardian about this player first. Not needed; it is shown with the card later"`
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

type NeedsGuardianRequest struct {
	ByID
	Body struct {
		BirthDate string `json:"birth_date" format:"date" doc:"The right one, under 18. The player can't change it"`
		Note      string `json:"note" minLength:"1" maxLength:"300" doc:"Why. Only reviewers read it, and it goes with the account"`
	}
}

type CorrectBirthDateRequest struct {
	ByID
	Body struct {
		BirthDate string `json:"birth_date" format:"date"`
		Note      string `json:"note" minLength:"1" maxLength:"300" doc:"Why. Only reviewers read it, and it goes with the account"`
	}
}

// notPlayer is the account state of everyone who isn't a player.
const notPlayer = "not_player"

const signUpCodeLifetime = 15 * time.Minute // there is a form to fill in

var (
	errLinkOver     = fail(http.StatusNotFound, "link_over", "this request was answered, cancelled or is too old")
	errAwaiting     = fail(http.StatusForbidden, "guardian_approval_needed", "the guardian has not approved this account yet")
	errClosed       = fail(http.StatusForbidden, "account_closed", "the guardian's agreement ended, or the account was stopped")
	errGuardianOnly = fail(http.StatusForbidden, "guardian_only", "only the guardian can do this")
	errSamePhone    = invalid("same_phone", "the guardian's phone must not be the player's")
	errTextChanged  = conflict("consent_text_changed", "the text changed; read the current version first")
	errOwnCase      = fail(http.StatusForbidden, "own_case", "another reviewer has to decide about your own family")
	errPhoneNeeded  = invalid("guardian_phone_needed", "under 18, a guardian has to approve: add their phone")
	errApprovalHeld = conflict("approval_held", "a reviewer decides first whether this approval counts")
	errReviewerOnly = fail(http.StatusForbidden, "reviewer_only", "only a reviewer can change the birth date of a player's own account")
	errAge          = invalid("age_not_accepted", "a guardian answers for players under 18; from 18 on they sign up themselves")
)

func (s *Server) signUpRoutes() {
	handle(s, public, "sign-up", "signup-code", "POST", "/signup/code", "Player: send a code to a new phone. The answer doesn't tell if it has an account", s.signUpCode)
	handle(s, public, "sign-up", "signup", "POST", "/signup", "Player: open an account. Under 18 it waits for the guardian; an adult agrees to open_own_account here. Also signs in", s.signUp)
	handle(s, anyAccount, "sign-up", "get-my-signup", "GET", "/signup", "Player: where my account stands", s.mySignUp)
	handle(s, anyAccount, "sign-up", "agree-myself", "POST", "/signup/agree", "Player of 18 or older: agree to open_own_account, after turning 18 or when the last yes ran out. The former guardian has no part in the account from then on", s.agreeMyself)
	handle(s, anyAccount, "sign-up", "correct-guardian-phone", "PUT", "/signup/guardian-phone", "Player: give the guardian's phone if guardian_phone_needed, or correct it, once. The earlier links stop working", s.correctPhone)
	handle(s, anyAccount, "sign-up", "resend-to-guardian", "POST", "/signup/resend", "Player: message the guardian again", s.resend)

	handle(s, public, "guardian link", "open-guardian-request", "POST", "/guardian-requests/open", "What the link asks. Changes nothing", s.openLink)
	handle(s, public, "guardian link", "decline-guardian-request", "POST", "/guardian-requests/decline", "Decline. The player's account is erased at once", s.declineLink)
	handle(s, public, "guardian link", "guardian-code", "POST", "/guardian-requests/code", "Send a code to the guardian's phone, for approving", s.approvalCode)
	handle(s, public, "guardian link", "approve-guardian-request", "POST", "/guardian-requests/approve", "Approve, with the code. Makes the guardian's account if the phone has none, and signs in unless this is a player's device", s.approve)

	handle(s, evenClosed, "guardian", "list-player-accounts", "GET", "/player-accounts", "Accounts of players I approved", s.listAccounts)
	handle(s, signedIn, "guardian", "agree-again", "POST", "/player-accounts/{id}/agree", "Agree to open_account again, before or after it ran out", s.agreeAgain)
	handle(s, signedIn, "guardian", "set-birth-date", "PUT", "/player-accounts/{id}/birth-date", "Correct the birth date before there is a card. Later, change the card", s.setBirthDate)
	handle(s, evenClosed, "guardian", "delete-player-account", "DELETE", "/player-accounts/{id}",
		"Withdraw the agreement. Closes the account and erases it with the card, videos and invitations", s.deleteAccount)

	handle(s, reviewer, "review", "list-held-approvals", "GET", "/review/approvals", "Approvals that need a reviewer before the account opens", s.listHeld)
	handle(s, reviewer, "review", "decide-held-approval", "POST", "/review/approvals/{id}", "Open the account, or erase it", s.decideHeld)
	handle(s, reviewer, "review", "needs-guardian", "POST", "/review/people/{id}/needs-guardian",
		"A player's account that looks under 18, or has a false guardian: hide the card, cancel its invitations, and wait until a guardian approves", s.needsGuardian)
	handle(s, reviewer, "review", "correct-birth-date", "PUT", "/review/people/{id}/birth-date",
		"Correct the birth date of a player's own account. An adult that is under 18 goes through needs-guardian instead", s.correctBirthDate)
}

// accountOf says what kind of account is signed in, as it was when the request arrived.
func accountOf(ctx context.Context) string {
	state, _ := ctx.Value(accountKey{}).(string)
	return state
}

func isPlayer(ctx context.Context) bool { return accountOf(ctx) != notPlayer }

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
	birth, err := parseBirthDate(b.BirthDate)
	if err != nil {
		return nil, err
	}
	adult := ageToday(birth) >= guardian.Adult
	code, err := s.tryCode(ctx, "signup", b.Phone, b.Code, b.RequestID, nil)
	if err != nil {
		return nil, err
	}
	// From here the caller has proved that the phone is theirs, so it may be told about it.
	// What the browser or device said before is kept apart from the rest, or an error below would undo
	// it and the next try would pass without the browser.
	if from, _ := ctx.Value(cameFromKey{}).(cameFrom); b.Under18Before || from.minor {
		if err := s.q.Mark(ctx, db.MarkParams{Kind: "minor", PhoneHash: rules.HidePhone(b.Phone)}); err != nil {
			return nil, err
		}
	}
	if !adult { // kept whatever happens next: trying again as an adult waits for a reviewer
		if err := s.q.Mark(ctx, rules.SaidUnder18(b.Phone, birth)); err != nil {
			return nil, err
		}
		if b.GuardianPhone == "" {
			return nil, s.saidUnder18(b.Client, errPhoneNeeded)
		}
		if b.Phone == b.GuardianPhone {
			return nil, s.saidUnder18(b.Client, errSamePhone)
		}
	}
	res := &LoginResult{}
	if b.Client == "web" {
		c := s.cookie("player", 365*24*3600)
		c.Name, c.Path = deviceCookie, "/v1/guardian-requests"
		res.SetCookie = append(res.SetCookie, c)
		if !adult {
			res.SetCookie = append(res.SetCookie, s.minorCookie())
		}
	}
	phones := []string{b.Phone}
	if !adult {
		phones = append(phones, b.GuardianPhone)
	}
	var me db.User
	err = s.tx(ctx, db.User{}, func(tx pgx.Tx, q *db.Queries) error {
		if err := lockPhones(ctx, q, phones...); err != nil {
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
		if me, err = s.newUser(ctx, q, db.InsertUserParams{Phone: b.Phone, Name: name}); err != nil {
			return err
		}
		if err := q.SetLanguage(ctx, db.SetLanguageParams{ID: me.ID, Language: b.Language}); err != nil {
			return err
		}
		me.Language = &b.Language
		if err := q.InsertPlayerAccount(ctx, db.InsertPlayerAccountParams{ID: me.ID, BirthDate: &birth}); err != nil {
			return err
		}
		if adult {
			if err := s.acceptTerms(ctx, q, me.ID, b.TermsVersion, b.Language); err != nil {
				return err
			}
			if err := s.openAdult(ctx, q, me, b.Version, b.Language); err != nil {
				return err
			}
			return s.startSession(ctx, q, me, b.Client, res)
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
	if err != nil && !adult {
		return nil, s.saidUnder18(b.Client, err)
	}
	if err != nil {
		return nil, err
	}
	res.Body.Me, err = s.showMe(ctx, me)
	return res, err
}

// minorCookie remembers the browser as the mark does the phone.
func (s *Server) minorCookie() http.Cookie {
	c := s.cookie("yes", s.cfg.Guardian.DeclinedDays*24*3600)
	c.Name, c.Path = minorCookie, "/v1/signup"
	return c
}

// saidUnder18 sets that cookie with an error, too.
func (s *Server) saidUnder18(client string, err error) error {
	if client != "web" {
		return err
	}
	c := s.minorCookie()
	return huma.ErrorWithHeaders(err, http.Header{"Set-Cookie": {c.String()}})
}

// openAdult makes a new account its own guardian, with the yes the player just gave. A phone,
// browser or device that lately said under 18, or that a reviewer refused, waits for a reviewer.
func (s *Server) openAdult(ctx context.Context, q *db.Queries, me db.User, version int32, language string) error {
	rules, held := s.cfg.Guardian, []string{}
	for _, m := range []struct {
		kind, reason string
	}{{"minor", "said_under_18"}, {"refused", "refused_before"}} {
		n, err := q.CountMarks(ctx, db.CountMarksParams{Kind: m.kind, PhoneHash: rules.HidePhone(*me.Phone), Days: int32(rules.DeclinedDays)})
		if err != nil {
			return err
		}
		if n > 0 {
			held = append(held, m.reason)
		}
	}
	if err := q.ApproveAccount(ctx, db.ApproveAccountParams{ID: me.ID, GuardianID: me.ID, Held: held}); err != nil {
		return err
	}
	if err := agree(ctx, q, "open_own_account", me.ID, me.ID, version, language); err != nil || len(held) == 0 {
		return err
	}
	return s.tellHeld(ctx, q, me.ID, me.ID)
}

// tellHeld tells the reviewers that an account waits for them.
func (s *Server) tellHeld(ctx context.Context, q *db.Queries, account, guardian uuid.UUID) error {
	told, err := q.NotifyReviewers(ctx, db.NotifyReviewersParams{Kind: "approval_held", ExceptIds: []uuid.UUID{guardian}})
	if err == nil && told == 0 { // the hourly job says it again
		s.log.ErrorContext(ctx, "nobody can decide this approval: the only reviewer is the guardian. Add a reviewer", "account", account)
	}
	return err
}

// agreeMyself is the yes of a player of 18 or older, whoever answered for them before.
func (s *Server) agreeMyself(ctx context.Context, me db.User, in *AgreeMyselfRequest) (*Out[MySignUp], error) {
	err := s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		a, err := jobs.LockAccount(ctx, q, me.ID)
		if err != nil {
			return err
		}
		held := []string{}
		if birth, err := q.BirthOf(ctx, me.ID); err != nil || ageToday(birth) < guardian.Adult {
			return errors.Join(err, errGuardianOnly)
		}
		if a.GuardianID != nil && *a.GuardianID == me.ID {
			if len(a.Held) > 0 {
				return errAwaiting
			}
		} else {
			if held, err = s.saidAnotherAge(ctx, q, me, a); err != nil {
				return err
			}
			if err := becomeAdult(ctx, s.erasing(tx, q), a, held); err != nil {
				return err
			}
		}
		if err := s.acceptTerms(ctx, q, me.ID, in.Body.TermsVersion, in.Body.Language); err != nil {
			return err
		}
		if err := q.WithdrawOpenAccount(ctx, me.ID); err != nil { // the new yes replaces it
			return err
		}
		if err := agree(ctx, q, "open_own_account", me.ID, me.ID, in.Body.Version, in.Body.Language); err != nil || len(held) == 0 {
			return err
		}
		return s.tellHeld(ctx, q, me.ID, me.ID)
	})
	if err != nil {
		return nil, err
	}
	return s.mySignUp(ctx, me, nil)
}

// saidAnotherAge is a reason to hold somebody who turns 18 before any guardian answered, if their
// phone also gave another birth date under 18 lately. Otherwise "18 tomorrow" would be a way in.
func (s *Server) saidAnotherAge(ctx context.Context, q *db.Queries, me db.User, a db.PlayerAccount) ([]string, error) {
	if a.GuardianID != nil && len(a.Held) == 0 {
		return []string{}, nil
	}
	rules := s.cfg.Guardian
	ages, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "minor", PhoneHash: rules.HidePhone(*me.Phone), Days: int32(rules.DeclinedDays)})
	if err != nil || ages < 2 {
		return []string{}, err
	}
	return []string{"said_under_18"}, nil
}

// becomeAdult makes a player who turned 18 their own guardian. The card stays hidden until
// they agree to show it, too.
func becomeAdult(ctx context.Context, e jobs.Erasing, a db.PlayerAccount, held []string) error {
	if err := e.Turned18(ctx, a); err != nil {
		return err
	}
	if err := e.Q.DeleteRequestOf(ctx, a.ID); err != nil {
		return err
	}
	if err := e.Q.ApproveAccount(ctx, db.ApproveAccountParams{ID: a.ID, GuardianID: a.ID, Held: held}); err != nil {
		return err
	}
	card, err := e.Q.CardOfAccount(ctx, a.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := e.Q.WithdrawCardConsents(ctx, card.ID); err != nil {
		return err
	}
	if err := e.Q.ForgetGuardiansWords(ctx, card.ID); err != nil {
		return err
	}
	return e.Q.GiveCardTo(ctx, db.GiveCardToParams{AccountID: a.ID, GuardianID: a.ID})
}

func (s *Server) mySignUp(ctx context.Context, me db.User, _ *Empty) (*Out[MySignUp], error) {
	state, err := s.q.AccountState(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	if state == notPlayer {
		return nil, errNotFound
	}
	a, err := s.q.PlayerAccount(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	birth, err := s.q.BirthOf(ctx, me.ID)
	if err != nil {
		return nil, err
	}
	v := MySignUp{State: state, Adult: a.GuardianID != nil && *a.GuardianID == me.ID}
	v.OwnYesNeeded = ageToday(birth) >= guardian.Adult && state != "open" && !(v.Adult && state == "held")
	if state == "open" {
		v.BirthDate = showDate(a.BirthDate)
	}
	if state == "waiting" && v.OwnYesNeeded {
		until, err := s.q.WaitsUntil(ctx, db.WaitsUntilParams{Days: int32(s.cfg.Guardian.EndedDays), AccountID: me.ID})
		if err != nil {
			return nil, err
		}
		v.ExpiresAt = &until
	}
	if state != "waiting" || v.OwnYesNeeded {
		return out(v), nil
	}
	r, err := s.q.RequestOfAccount(ctx, me.ID)
	if err != nil {
		return nil, err // too old, and about to be erased
	}
	v.ExpiresAt, v.CanCorrect = &r.ExpiresAt, r.CorrectedAt == nil
	if v.PhoneNeeded = r.GuardianPhone == ""; v.PhoneNeeded {
		return out(v), nil
	}
	rules := s.cfg.Guardian
	_, shared := rules.Links(r.ID, r.LinkVersion)
	v.GuardianPhone, v.ShareLink, v.MessageSentAt = maskPhone(r.GuardianPhone), rules.URL(shared), r.LastMessageAt
	v.MessageOnItsWay = r.QueuedAt != nil && (r.LastMessageAt == nil || r.LastMessageAt.Before(*r.QueuedAt))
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
		if r.GuardianPhone == "" {
			return errPhoneNeeded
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
	v := GuardianQuestion{FirstName: r.Name, Age: ageToday(r.Birth), ExpiresAt: r.GuardianRequest.ExpiresAt}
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
		return s.erasing(tx, q).Account(ctx, r.AccountID)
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
	phone, account := r.GuardianRequest.GuardianPhone, r.AccountID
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
			if me, err = s.newUser(ctx, q, db.InsertUserParams{Phone: phone, Name: b.Name, ByLink: true}); err != nil {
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
		if err := s.acceptTerms(ctx, q, me.ID, b.TermsVersion, b.Language); err != nil {
			return err
		}
		held, err := s.holdReasons(ctx, q, me, r.PlayerPhone)
		if err != nil {
			return err
		}
		if err := q.ApproveAccount(ctx, db.ApproveAccountParams{ID: account, GuardianID: me.ID, Relation: b.Relation, Held: held, SameDevice: sameDevice}); err != nil {
			return err
		}
		// Only if a reviewer sent it back to wait.
		if err := q.GiveCardTo(ctx, db.GiveCardToParams{AccountID: account, GuardianID: me.ID}); err != nil {
			return err
		}
		if err := q.KeepFromGuardian(ctx, account); err != nil {
			return err
		}
		if err := agree(ctx, q, "open_account", account, me.ID, b.Version, b.Language); err != nil {
			return err
		}
		if err := q.DeleteRequest(ctx, r.GuardianRequest.ID); err != nil {
			return err
		}
		kind := "account_opened"
		if len(held) == 0 {
			if err := s.erasing(tx, q).CarryBlocks(ctx, account, me.ID); err != nil {
				return err
			}
		} else {
			kind = "account_held"
			if err := s.tellHeld(ctx, q, account, me.ID); err != nil {
				return err
			}
		}
		if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: account, Kind: kind}); err != nil {
			return err
		}
		if _, err := s.jobs.InsertTx(ctx, tx, jobs.MessageGuardian{Message: guardian.Confirmed, AccountID: account}, nil); err != nil {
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
// signed in. Any player counts, since it may be a brother or sister. The reviewer sees it as a
// note, and the guardian isn't signed in there.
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
func (s *Server) holdReasons(ctx context.Context, q *db.Queries, g db.User, playerPhone string) ([]string, error) {
	state, err := q.AccountState(ctx, g.ID)
	if err != nil {
		return nil, err
	}
	stopped, err := q.CountMarks(ctx, db.CountMarksParams{Kind: "suspended", PhoneHash: s.cfg.Guardian.HidePhone(*g.Phone), Days: int32(s.cfg.Guardian.DeclinedDays)})
	if err != nil {
		return nil, err
	}
	adult := false
	if state == "open" {
		a, err := q.PlayerAccount(ctx, g.ID)
		if err != nil {
			return nil, err
		}
		adult = a.GuardianID != nil && *a.GuardianID == g.ID
	}
	if state != notPlayer && !adult || g.SuspendedAt != nil || stopped > 0 {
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
	if adult {
		held = append(held, "adult_player")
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

func agree(ctx context.Context, q *db.Queries, kind string, account, guardian uuid.UUID, version int32, language string) error {
	_, err := q.GrantOpenAccount(ctx, db.GrantOpenAccountParams{Kind: kind, AccountID: account, GrantedBy: guardian, Version: version, Language: language})
	if errors.Is(err, pgx.ErrNoRows) {
		return errTextChanged
	}
	return err
}

func (s *Server) listAccounts(ctx context.Context, me db.User, _ *Empty) (*Out[[]PlayerAccount], error) {
	rows, err := s.q.AccountsOfGuardian(ctx, me.ID)
	return out(each(rows, func(a db.AccountsOfGuardianRow) PlayerAccount {
		v := PlayerAccount{a.ID, a.FirstName, showDate(a.BirthDate), a.State, a.Relation, a.Consent.ExpiresAt, a.PlayerID, showText(a.ConsentText), a.Consent.Language}
		if a.State == "held" { // no more than the link showed
			v.FirstName, v.BirthDate, v.PlayerID = a.Name, nil, nil
		}
		return v
	})), err
}

// myAccount locks an account I approved, of a player who is still under 18. A player isn't
// the guardian of their own here.
func myAccount(ctx context.Context, q *db.Queries, me db.User, id uuid.UUID) (db.PlayerAccount, error) {
	a, err := jobs.LockAccount(ctx, q, id)
	if err != nil {
		return a, err
	}
	if a.GuardianID == nil || *a.GuardianID != me.ID || id == me.ID {
		return a, errNotFound
	}
	birth, err := q.BirthOf(ctx, id)
	if err == nil && ageToday(birth) >= guardian.Adult {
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
		if len(a.Held) > 0 {
			return errApprovalHeld
		}
		if err := q.WithdrawOpenAccount(ctx, a.ID); err != nil { // the new yes replaces it
			return err
		}
		return agree(ctx, q, "open_account", a.ID, me.ID, in.Body.Version, in.Body.Language)
	})
}

func (s *Server) setBirthDate(ctx context.Context, me db.User, in *BirthDateRequest) (*Empty, error) {
	birth, err := parseBirthDate(in.Body.BirthDate)
	if err != nil {
		return nil, err
	}
	if ageToday(birth) >= guardian.Adult {
		return nil, errAge
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		if a, err := myAccount(ctx, q, me, in.ID); err != nil {
			return err
		} else if len(a.Held) > 0 {
			return errApprovalHeld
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
		return s.erasing(tx, q).EndApproval(ctx, in.ID)
	})
}

func (s *Server) listHeld(ctx context.Context, _ db.User, _ *Empty) (*Out[[]HeldApproval], error) {
	rows, err := s.q.HeldAccounts(ctx)
	return out(each(rows, func(a db.HeldAccountsRow) HeldApproval {
		v := HeldApproval{a.ID, a.Name, ageToday(a.Birth), a.Phone, false, *a.GuardianID, a.GuardianName, a.GuardianPhone, a.Relation, a.Held, a.SameDevice, *a.ApprovedAt}
		if v.GuardianID == a.ID {
			v.Adult, v.GuardianName, v.GuardianPhone = true, "", ""
		}
		return v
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
			if err := q.ReleaseAccount(ctx, db.ReleaseAccountParams{ID: a.ID, Called: in.Body.Called && *a.GuardianID != a.ID}); err != nil {
				return err
			}
			if state, err := q.AccountState(ctx, a.ID); err != nil || state != "open" {
				return errors.Join(err, conflict("account_closed", "the guardian's agreement ended, or an account was stopped"))
			}
			if err := s.erasing(tx, q).CarryBlocks(ctx, a.ID, *a.GuardianID); err != nil {
				return err
			}
			for _, who := range slices.Compact([]uuid.UUID{a.ID, *a.GuardianID}) { // once for an adult
				if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: who, Kind: "account_opened"}); err != nil {
					return err
				}
			}
			return nil
		}
		return s.erasing(tx, q).Refuse(ctx, a)
	})
}

// lockForReview locks a player's account for a reviewer who isn't part of it.
func lockForReview(ctx context.Context, q *db.Queries, me db.User, id uuid.UUID) (db.PlayerAccount, error) {
	a, err := jobs.LockAccount(ctx, q, id)
	if err == nil && (id == me.ID || a.GuardianID != nil && *a.GuardianID == me.ID) {
		return a, errOwnCase
	}
	return a, err
}

func (s *Server) needsGuardian(ctx context.Context, me db.User, in *NeedsGuardianRequest) (*Empty, error) {
	birth, err := parseBirthDate(in.Body.BirthDate)
	if err != nil {
		return nil, err
	}
	if ageToday(birth) >= guardian.Adult {
		return nil, errAge
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		a, err := lockForReview(ctx, q, me, in.ID)
		if err != nil {
			return err
		}
		if a.GuardianID == nil {
			return conflict("already_waiting", "this account already waits for a guardian")
		}
		return s.erasing(tx, q).BackToWaiting(ctx, a, birth, in.Body.Note)
	})
}

func (s *Server) correctBirthDate(ctx context.Context, me db.User, in *CorrectBirthDateRequest) (*Empty, error) {
	birth, err := parseBirthDate(in.Body.BirthDate)
	if err != nil {
		return nil, err
	}
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		a, err := lockForReview(ctx, q, me, in.ID)
		if err != nil {
			return err
		}
		if a.GuardianID != nil && *a.GuardianID == a.ID && ageToday(birth) < guardian.Adult {
			return conflict("needs_guardian", "under 18 the account has to wait for a guardian: use needs-guardian")
		}
		if err := q.CorrectBirthDate(ctx, db.CorrectBirthDateParams{ID: a.ID, BirthDate: birth, Note: in.Body.Note}); err != nil {
			return err
		}
		card, err := q.CardOfAccount(ctx, a.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := q.CorrectCardBirthDate(ctx, db.CorrectCardBirthDateParams{AccountID: a.ID, BirthDate: birth}); err != nil {
			return err
		}
		return jobs.RecheckInvitations(ctx, q, &card.ID) // the guardian's yes covers nobody of 18
	})
}

const (
	deviceCookie = "device"
	minorCookie  = "under_18"
)

type cameFromKey struct{}

// cameFrom is what the browser carries over from an earlier sign-up.
type cameFrom struct {
	session, device string
	minor           bool // a birth date under 18 was given in this browser
}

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
