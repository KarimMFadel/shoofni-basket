package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"scouting/internal/jobs"
	"scouting/internal/seed"
)

// Phones of guardians who have no account yet. Egypt has no 019 numbers.
const (
	stranger1 = "+201900000201"
	stranger2 = "+201900000202"
	stranger3 = "+201900000203"
)

// signedUp is a player's device and what they typed.
type signedUp struct {
	device
	phone, guardian string
}

type mySignUp struct {
	State         string
	GuardianPhone string  `json:"guardian_phone"`
	ShareLink     string  `json:"share_link"`
	MessageSentAt *string `json:"message_sent_at"`
	OnItsWay      bool    `json:"message_on_its_way"`
	NextMessageAt *string `json:"next_message_at"`
	CanCorrect    bool    `json:"can_correct"`
	BirthDate     *string `json:"birth_date"`
}

const signUpName = "تجربةتسجيل" // in no other text of the database

func playerPhone(n int) string { return fmt.Sprintf("+2019000003%02d", n) }

type code struct {
	DevCode   string `json:"dev_code"`
	RequestID string `json:"request_id"`
}

// signUpBody asks for a code and fills in the form.
func (w *world) signUpBody(phone, guardian string) obj {
	w.t.Helper()
	var c code
	device{w: w}.do("POST", "/signup/code", obj{"phone": phone, "language": "ar"}, 200, &c)
	return obj{"phone": phone, "code": c.DevCode, "request_id": c.RequestID, "first_name": signUpName,
		"birth_date": bornToday(15).Format(time.DateOnly), "guardian_phone": guardian, "language": "ar", "client": "app"}
}

func (w *world) signUp(n int, guardian string) signedUp {
	w.t.Helper()
	d := signedUp{device{w: w}, playerPhone(n), guardian}
	var in struct{ Token string }
	d.do("POST", "/signup", w.signUpBody(d.phone, guardian), 200, &in)
	d.token = in.Token
	return d
}

func (d signedUp) signup() (s mySignUp) {
	d.w.t.Helper()
	d.do("GET", "/signup", nil, 200, &s)
	return s
}

// messaged says whether we wrote to the guardian, or are about to.
func (s mySignUp) messaged() bool { return s.MessageSentAt != nil || s.OnItsWay }

func secretOf(link string) string { return link[strings.Index(link, "#")+1:] }

// shared is the secret in the link the player shares.
func (d signedUp) shared() string { d.w.t.Helper(); return secretOf(d.signup().ShareLink) }

// sent is the secret in the newest message to the guardian.
func (d signedUp) sent() string {
	d.w.t.Helper()
	var last string
	eventually(d.w.t, "the guardian's message", func() bool {
		for _, m := range d.w.phones.texts(d.guardian) {
			if !strings.Contains(m, "#") {
				continue
			}
			// An older message to this phone may be about somebody else.
			if status, _ := d.try("POST", "/guardian-requests/open", obj{"token": secretOf(m)}); status == 200 {
				last = secretOf(m)
			}
		}
		return last != ""
	})
	return last
}

// approval asks for a code to the guardian's phone and fills in the page.
func (w *world) approval(secret string) obj {
	w.t.Helper()
	var c code
	device{w: w}.do("POST", "/guardian-requests/code", obj{"token": secret}, 200, &c)
	return obj{"token": secret, "code": c.DevCode, "request_id": c.RequestID, "name": "ولي أمر", "relation": "mother",
		"version": 1, "language": "ar", "client": "app"}
}

// approve returns the guardian's device.
func (d signedUp) approve(extra obj) device {
	d.w.t.Helper()
	body := d.w.approval(d.shared())
	for k, v := range extra {
		body[k] = v
	}
	var in struct{ Token string }
	device{w: d.w}.do("POST", "/guardian-requests/approve", body, 200, &in)
	return device{d.w, in.Token}
}

func ownCard() obj { return with(card(), "birth_date", bornToday(15).Format(time.DateOnly)) }

func (d device) addCard() (id string) {
	d.w.t.Helper()
	var p struct{ ID string }
	d.do("POST", "/players", ownCard(), 200, &p)
	return p.ID
}

// publish does all that is left after the player's card: the second yes, the call, the review.
func (w *world) publish(player, guardian device, id string) {
	w.t.Helper()
	guardian.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 1, "language": "ar"}, 200, nil)
	player.do("POST", "/players/"+id+"/submit", nil, 204, nil)
	reviewer := w.signIn(seed.Reviewer)
	reviewer.do("POST", "/review/players/"+id+"/guardian-called", obj{"revision": w.count("SELECT revision FROM players WHERE id = $1", id)}, 204, nil)
	reviewer.do("POST", "/review/players/"+id, obj{"approve": true, "revision": w.count("SELECT revision FROM players WHERE id = $1", id)}, 204, nil)
}

func sees(coach device, need, player string) bool {
	coach.w.t.Helper()
	return slices.ContainsFunc(coach.candidates(need), func(c candidate) bool { return c.ID == player })
}

// cleanUp runs the hourly job and waits for it.
func (w *world) cleanUp() {
	w.t.Helper()
	res, err := w.work.Insert(context.Background(), jobs.CleanUp{}, nil)
	if err != nil {
		w.t.Fatal(err)
	}
	eventually(w.t, "the hourly job", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE id = $1 AND state = 'completed'", res.Job.ID) == 1
	})
}

// nothingLeft looks through every column of every table for a value.
func (w *world) nothingLeft(values ...string) {
	w.t.Helper()
	ctx := context.Background()
	rows, err := w.pool.Query(ctx, "SELECT quote_ident(tablename) FROM pg_tables WHERE schemaname = 'public'")
	if err != nil {
		w.t.Fatal(err)
	}
	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			w.t.Fatal(err)
		}
		tables = append(tables, name)
	}
	if len(tables) < 20 {
		w.t.Fatalf("only %d tables", len(tables))
	}
	for _, table := range tables {
		for _, v := range values {
			if n := w.count("SELECT count(*) FROM "+table+" t WHERE to_jsonb(t)::text LIKE '%' || $1 || '%'", v); n > 0 {
				w.t.Errorf("%s still holds %q in %d rows", table, v, n)
			}
		}
	}
}

func TestPlayerSignsUpAndGuardianApproves(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	s := p.signup()
	if s.State != "waiting" || s.GuardianPhone != "+20*******201" || !s.CanCorrect || !s.messaged() {
		t.Fatalf("%+v", s)
	}
	if !strings.HasPrefix(s.ShareLink, webOrigin+"/approve#") {
		t.Fatalf("link: %s", s.ShareLink)
	}
	sent := p.sent()
	if text := w.phones.texts(stranger1)[0]; !strings.Contains(text, signUpName) || strings.Contains(text, p.phone) {
		t.Fatalf("message: %s", text)
	}
	raw := device{w: w}.do("POST", "/guardian-requests/open", obj{"token": sent}, 200, nil)
	if !strings.Contains(raw, signUpName) || !strings.Contains(raw, `"age":15`) || strings.Contains(raw, "+20") || strings.Contains(raw, "birth_date") {
		t.Fatalf("the link shows %s", raw)
	}

	g := p.approve(nil)
	if s := p.signup(); s.State != "open" || s.ShareLink != "" {
		t.Fatalf("after the yes: %+v", s)
	}
	eventually(t, "the confirmation", func() bool { return len(w.phones.texts(stranger1)) == 2 })
	var accounts []struct {
		ID, State, Relation string
		PlayerID            *string `json:"player_id"`
		Agreed              struct{ Version int }
		AgreedIn            string `json:"agreed_in"`
	}
	g.do("GET", "/player-accounts", nil, 200, &accounts)
	if a := accounts[0]; a.Agreed.Version != 1 || a.AgreedIn != "ar" {
		t.Fatalf("%+v", a)
	}
	if len(accounts) != 1 || accounts[0].State != "open" || accounts[0].Relation != "mother" || accounts[0].PlayerID != nil {
		t.Fatalf("%+v", accounts)
	}

	need := w.signIn(seed.Coach).need("center", nil)
	id := p.addCard()
	coach := w.signIn(seed.Coach)
	hidden := func(when string) {
		t.Helper()
		if sees(coach, need, id) {
			t.Fatalf("a coach sees the card %s", when)
		}
	}
	hidden("before the second yes")
	p.refused("POST", "/players/"+id+"/submit", nil, 409, "consent_needed")
	g.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 1, "language": "ar"}, 200, nil)
	p.do("POST", "/players/"+id+"/submit", nil, 204, nil)
	reviewer := w.signIn(seed.Reviewer)
	var queue struct {
		Players []struct {
			ID         string
			OwnAccount bool `json:"own_account"`
			Guardian   struct {
				ID, Phone  string
				CallNeeded bool `json:"call_needed"`
			}
		}
	}
	reviewer.do("GET", "/review/queue", nil, 200, &queue)
	if q := queue.Players; len(q) != 1 || !q[0].OwnAccount || q[0].Guardian.Phone != stranger1 || !q[0].Guardian.CallNeeded {
		t.Fatalf("queue: %+v", q)
	}
	reviewer.refused("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 409, "guardian_not_checked")
	w.sql("UPDATE players SET status = 'published' WHERE id = $1", id) // whatever published it
	hidden("before the call")
	w.sql("UPDATE players SET status = 'in_review' WHERE id = $1", id)
	reviewer.do("POST", "/review/people/"+queue.Players[0].Guardian.ID+"/verify", nil, 204, nil)
	reviewer.refused("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 409, "guardian_not_checked") // an identity isn't a call
	reviewer.do("POST", "/review/players/"+id+"/guardian-called", obj{"revision": w.count("SELECT revision FROM players WHERE id = $1", id)}, 204, nil)
	reviewer.do("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 204, nil)
	if !sees(coach, need, id) {
		t.Fatal("the coach doesn't see the card after both yeses and the call")
	}

	// Either yes running out hides it.
	for _, kind := range []string{"open_account", "show_profile"} {
		w.sql("UPDATE consents SET expires_at = now() WHERE kind = $1 AND granted_by = $2", kind, g.me().ID)
		hidden("without " + kind)
		w.sql("UPDATE consents SET expires_at = now() + interval '1 day' WHERE granted_by = $1", g.me().ID)
	}

	// A change by the player sends it back to review and tells the guardian.
	p.do("PUT", "/players/"+id, with(ownCard(), "experience", "نادي"), 200, nil)
	hidden("after the player changed it")
	if n := g.do("GET", "/notifications", nil, 200, nil); !strings.Contains(n, "player_changed_card") {
		t.Fatalf("notifications: %s", n)
	}
}

func TestPlayerCannotApproveWithTheLink(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	body := w.approval(p.shared())
	right := body["code"].(string)
	wrong := "000000"
	if right == wrong {
		wrong = "000001"
	}
	// Codes the player can get are for their own phone, or for something else.
	var own, login, elsewhere code
	p.do("POST", "/auth/code", obj{"phone": p.phone}, 200, &own)
	p.do("POST", "/auth/code", obj{"phone": stranger1}, 200, &login)
	p.do("POST", "/signup/code", obj{"phone": stranger1, "language": "ar"}, 200, &elsewhere)
	for _, c := range []code{{wrong, body["request_id"].(string)}, own, login, elsewhere} {
		b := with(with(body, "code", c.DevCode), "request_id", c.RequestID)
		p.refused("POST", "/guardian-requests/approve", b, 401, "wrong_code")
	}
	// And a code for approving signs nobody in.
	p.refused("POST", "/auth/login", obj{"phone": stranger1, "code": right, "request_id": body["request_id"], "client": "app"}, 401, "wrong_code")
	if p.signup().State != "waiting" {
		t.Fatal("opened")
	}
}

func TestApprovalFromThePlayersOwnDeviceIsHeld(t *testing.T) {
	w := newWorld(t)
	// The app's session, sent along with the approval.
	p := w.signUp(1, stranger1)
	p.do("POST", "/guardian-requests/approve", w.approval(p.shared()), 200, nil)
	if s := p.signup(); s.State != "held" {
		t.Fatalf("app: %+v", s)
	}

	// The browser, also after signing out.
	post := func(path string, body obj, cookies []*http.Cookie) []*http.Cookie {
		t.Helper()
		req := w.request("POST", path, body)
		for _, c := range cookies {
			if strings.HasPrefix(req.URL.Path, c.Path) {
				req.AddCookie(c)
			}
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if raw, _ := io.ReadAll(res.Body); res.StatusCode != 200 {
			t.Fatalf("%s: %d %s", path, res.StatusCode, raw)
		}
		return res.Cookies()
	}
	var link string
	cookies := post("/signup", with(w.signUpBody(playerPhone(2), stranger2), "client", "web"), nil)
	eventually(t, "the message", func() bool {
		if m := w.phones.texts(stranger2); len(m) > 0 {
			link = secretOf(m[0])
		}
		return link != ""
	})
	cookies = slices.DeleteFunc(cookies, func(c *http.Cookie) bool { return c.Name == "session" })
	if len(cookies) != 1 || !cookies[0].HttpOnly {
		t.Fatalf("cookies: %v", cookies)
	}
	post("/guardian-requests/approve", w.approval(link), cookies)
	if n := w.count("SELECT count(*) FROM player_accounts WHERE held = '{same_device}'"); n != 2 {
		t.Fatalf("%d held", n)
	}
	reviewer := w.signIn(seed.Reviewer)
	var list []struct {
		ID, GuardianPhone string
		Reasons           []string
	}
	reviewer.do("GET", "/review/approvals", nil, 200, &list)
	if len(list) != 2 {
		t.Fatalf("%+v", list)
	}
	reviewer.do("POST", "/review/approvals/"+list[0].ID, obj{"approve": true}, 204, nil)
	if s := p.signup(); s.State != "open" {
		t.Fatalf("released: %+v", s)
	}
	reviewer.refused("POST", "/review/approvals/"+list[0].ID, obj{"approve": true}, 409, "not_in_review")
	reviewer.do("POST", "/review/approvals/"+list[1].ID, obj{"approve": false}, 204, nil)
	if n := w.count("SELECT count(*) FROM users WHERE phone = $1", playerPhone(2)); n != 0 {
		t.Fatal("a refused account is still there")
	}

	// A brother's session, and the browser a brother signed up in.
	stranger5, stranger6 := "+201900000205", "+201900000206"
	p.do("POST", "/guardian-requests/approve", w.approval(w.signUp(3, stranger5).shared()), 200, nil)
	post("/guardian-requests/approve", w.approval(w.signUp(4, stranger6).shared()), cookies)
	if n := w.count("SELECT count(*) FROM player_accounts WHERE held = '{same_device}'"); n != 2 {
		t.Fatalf("%d held with the brothers", n)
	}
}

func TestWhoIsHeld(t *testing.T) {
	w := newWorld(t)
	for i, guardian := range []string{seed.Coach, seed.Officer, seed.Reviewer} {
		p := w.signUp(i, guardian)
		p.approve(nil)
		if s := p.signup(); s.State != "held" {
			t.Fatalf("%s: %+v", guardian, s)
		}
	}
	// The reviewer's own family waits for another reviewer.
	reviewer := w.signIn(seed.Reviewer)
	var id string
	if err := w.pool.QueryRow(context.Background(), "SELECT id::text FROM player_accounts WHERE guardian_id = $1", reviewer.me().ID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	reviewer.refused("POST", "/review/approvals/"+id, obj{"approve": true}, 403, "own_case")

	for i := range 5 { // more than 4 under one phone
		p, want := w.signUp(10+i, stranger1), "open"
		if i == 4 {
			want = "held"
		}
		p.approve(nil)
		w.sql("DELETE FROM login_codes") // no waiting between children here
		if s := p.signup(); s.State != want {
			t.Fatalf("player %d: %+v", i+1, s)
		}
	}
}

func TestCannotBeAGuardian(t *testing.T) {
	w := newWorld(t)
	friend := w.signUp(1, stranger1)
	friend.approve(nil)
	p := w.signUp(2, friend.phone)
	device{w: w}.refused("POST", "/guardian-requests/approve", w.approval(p.shared()), 409, "cannot_be_guardian")
	w.sql("UPDATE users SET suspended_at = now() WHERE phone = $1", seed.Guardian)
	q := w.signUp(3, seed.Guardian)
	device{w: w}.refused("POST", "/guardian-requests/approve", w.approval(q.shared()), 409, "cannot_be_guardian")
	reviewer := w.signIn(seed.Reviewer)
	reviewer.refused("POST", "/review/mandates", obj{"user_id": friend.me().ID, "club_id": w.signIn(seed.Coach).me().Mandates[0].ClubID,
		"kind": "coach", "title": "x", "valid_until": time.Now().AddDate(0, 1, 0)}, 409, "player_account")
}

func TestOldLinksDoNothing(t *testing.T) {
	w := newWorld(t)
	over := func(secret string) {
		t.Helper()
		for path, body := range map[string]obj{
			"open": {"token": secret}, "code": {"token": secret}, "decline": {"token": secret},
			"approve": {"token": secret, "code": "123456", "request_id": "00000000-0000-0000-0000-000000000000", "name": "x",
				"relation": "father", "version": 1, "language": "ar", "client": "app"},
		} {
			device{w: w}.refused("POST", "/guardian-requests/"+path, body, 404, "link_over")
		}
	}
	over(strings.Repeat("x", 43))

	used := w.signUp(1, stranger1)
	a, b := used.shared(), used.sent()
	used.approve(nil)
	over(a)
	over(b)
	if used.signup().State != "open" {
		t.Fatal("an old link changed something")
	}

	declined := w.signUp(2, stranger2)
	a, b = declined.shared(), declined.sent()
	device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": b}, 204, nil)
	over(a)
	over(b)

	expired := w.signUp(3, stranger3)
	a, b = expired.shared(), expired.sent()
	w.sql("UPDATE guardian_requests SET expires_at = now()")
	over(a)
	over(b)

	corrected := w.signUp(4, stranger3)
	a, b = corrected.shared(), corrected.sent()
	corrected.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": "+201900000204"}, 200, nil)
	over(a)
	over(b)
	corrected.refused("PUT", "/signup/guardian-phone", obj{"guardian_phone": "+201900000205"}, 409, "already_corrected")
	corrected.approve(nil)
	if n := w.count("SELECT count(*) FROM users WHERE phone = '+201900000204'"); n != 1 {
		t.Fatal("the corrected phone has no account")
	}

	cancelled := w.signUp(5, "+201900000206")
	a = cancelled.shared()
	cancelled.do("DELETE", "/me", nil, 204, nil)
	over(a)
	cancelled.refused("GET", "/signup", nil, 401, "signed_out")
}

// WhatsApp opens links to make a preview. The secret stays after #, and nothing answers a GET.
func TestPreviewsChangeNothing(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	secret := p.shared()
	for _, path := range []string{"open", "code", "decline", "approve"} {
		for _, method := range []string{"GET", "HEAD"} {
			res, err := http.DefaultClient.Do(w.request(method, "/guardian-requests/"+path+"?token="+secret, nil))
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if res.StatusCode < 400 {
				t.Fatalf("%s %s: %d", method, path, res.StatusCode)
			}
		}
	}
	for range 3 { // reading twice is the same as once
		device{w: w}.do("POST", "/guardian-requests/open", obj{"token": secret}, 200, nil)
	}
	if p.signup().State != "waiting" {
		t.Fatal("changed")
	}
}

func TestWhatOnlyTheGuardianMayDo(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	p.refused("POST", "/players", with(ownCard(), "birth_date", bornToday(16).Format(time.DateOnly)), 403, "guardian_only")
	p.refused("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": bornToday(16).Format(time.DateOnly)}, 404, "not_found")
	g.do("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": bornToday(15).Format(time.DateOnly)}, 204, nil)
	// The player reads the date to send, also after the guardian corrected it.
	corrected := bornToday(16).Format(time.DateOnly)
	g.do("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": corrected}, 204, nil)
	if s := p.signup(); s.BirthDate == nil || *s.BirthDate != corrected {
		t.Fatalf("%+v", s)
	}
	g.do("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": bornToday(15).Format(time.DateOnly)}, 204, nil)
	id := p.addCard()
	if s := p.signup(); s.BirthDate != nil {
		t.Fatalf("the card holds it now: %+v", s)
	}
	p.refused("POST", "/players", ownCard(), 409, "card_exists")
	g.refused("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": bornToday(16).Format(time.DateOnly)}, 409, "card_exists")
	at := "/players/" + id
	older := with(ownCard(), "birth_date", bornToday(16).Format(time.DateOnly))
	p.refused("PUT", at, older, 403, "guardian_only")
	p.refused("POST", at+"/consents", obj{"kind": "show_profile", "version": 1, "language": "ar"}, 403, "guardian_only")
	p.refused("POST", "/player-accounts/"+p.me().ID+"/agree", obj{"version": 1, "language": "ar"}, 404, "not_found")
	p.refused("DELETE", "/player-accounts/"+p.me().ID, nil, 404, "not_found")

	// open_account covers keeping clips, before the second yes.
	p.do("POST", at+"/videos", obj{"size_bytes": 10, "duration_ms": 1000, "setting": "match"}, 200, nil)
	w.publish(p.device, g, id)
	p.refused("DELETE", at+"/consents/show_profile", nil, 403, "guardian_only")

	coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
	need := coach.need("center", nil)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", need), "player_id", id), 200, &i)
	inv := "/invitations/" + i.ID
	p.refused("GET", inv, nil, 404, "not_found") // the guardian doesn't see it yet either
	g.refused("GET", inv, nil, 404, "not_found")
	officer.do("POST", inv+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	raw := p.do("GET", inv, nil, 200, &i)
	if i.As != "player" || i.Details == nil || strings.Contains(raw, "+20") {
		t.Fatalf("the player reads %s", raw)
	}
	p.refused("POST", inv+"/guardian-decision", obj{"revision": 1, "accept": true}, 403, "wrong_side")
	p.refused("POST", inv+"/cancel", obj{}, 403, "wrong_side")
	p.refused("POST", "/blocks", obj{"invitation_id": i.ID, "who": "coach"}, 403, "wrong_side")
	p.refused("POST", "/reports", obj{"about": "coach", "invitation_id": i.ID, "reason": "money", "block": "coach"}, 403, "wrong_side")
	p.do("POST", "/reports", obj{"about": "coach", "invitation_id": i.ID, "reason": "money"}, 200, nil)
	g.do("POST", inv+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)
	if raw := p.reads(inv); strings.Contains(raw, "+20") {
		t.Fatalf("the player reads a phone: %s", raw)
	}
	if n := p.reads("/notifications"); !strings.Contains(n, "invitation_accepted") {
		t.Fatalf("the player wasn't told: %s", n)
	}
	g.do("PUT", at, older, 200, nil)
	g.refused("PUT", at, with(ownCard(), "birth_date", bornToday(12).Format(time.DateOnly)), 422, "age_not_accepted")

	// Another player reads nothing of this one.
	other := w.signUp(2, stranger2)
	other.approve(nil)
	other.refused("GET", at, nil, 404, "not_found")
	other.refused("PUT", at, ownCard(), 404, "not_found")
	other.refused("GET", inv, nil, 404, "not_found")
}

func TestEndingClosesEverything(t *testing.T) {
	for name, end := range map[string]func(p signedUp, g device, card string){
		"withdrawn":          func(p signedUp, g device, _ string) { g.do("DELETE", "/player-accounts/"+p.me().ID, nil, 204, nil) },
		"card deleted":       func(_ signedUp, g device, card string) { g.do("DELETE", "/players/"+card, nil, 204, nil) },
		"guardian erased":    func(_ signedUp, g device, _ string) { g.do("DELETE", "/me", nil, 204, nil) },
		"player erased":      func(p signedUp, _ device, _ string) { p.do("DELETE", "/me", nil, 204, nil) },
		"player's own card":  func(p signedUp, _ device, card string) { p.do("DELETE", "/players/"+card, nil, 204, nil) },
		"guardian suspended": func(_ signedUp, g device, _ string) { suspend(g) },
		"player suspended":   func(p signedUp, _ device, _ string) { suspend(p.device) },
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			p := w.signUp(1, stranger1)
			g := p.approve(nil)
			id := p.addCard()
			w.publish(p.device, g, id)
			coach := w.signIn(seed.Coach)
			need := coach.need("center", nil)
			var i invitation
			coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", need), "player_id", id), 200, &i)

			end(p, g, id)
			if sees(coach, need, id) {
				t.Fatal("a coach still sees the card")
			}
			if n := w.count("SELECT count(*) FROM invitations WHERE player_id = $1 AND state NOT IN ('cancelled')", id); n != 0 {
				t.Fatal("an invitation is still live")
			}
			if strings.HasSuffix(name, "suspended") {
				status, _ := p.try("GET", "/players", nil)
				if status != 401 && status != 403 {
					t.Fatalf("the player still gets in: %d", status)
				}
				return
			}
			p.refused("GET", "/players", nil, 401, "signed_out")
			w.nothingLeft(p.phone, signUpName, bornToday(15).Format(time.DateOnly))
			if name == "player erased" || name == "player's own card" {
				if n := g.reads("/notifications"); !strings.Contains(n, "player_account_erased") {
					t.Fatalf("the guardian wasn't told: %s", n)
				}
			}
		})
	}
}

func suspend(d device) {
	d.w.t.Helper()
	d.w.signIn(seed.Reviewer).do("POST", "/review/people/"+d.me().ID+"/suspend", nil, 204, nil)
}

func TestDeclineAndExpiryLeaveNothing(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.do("POST", "/auth/code", obj{"phone": p.phone}, 200, nil)
	w.approval(p.shared())
	device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": p.sent(), "not_my_child": true}, 204, nil)
	p.refused("GET", "/signup", nil, 401, "signed_out")
	w.nothingLeft(p.phone, stranger1, signUpName, bornToday(15).Format(time.DateOnly))

	q := w.signUp(2, stranger2)
	w.approval(q.shared())
	w.sql("UPDATE guardian_requests SET expires_at = now()")
	w.cleanUp()
	q.refused("GET", "/signup", nil, 401, "signed_out")
	w.nothingLeft(q.phone, stranger2, signUpName, bornToday(15).Format(time.DateOnly))

	// The marks go too, in time.
	w.sql("UPDATE phone_marks SET created_at = now() - interval '91 days'")
	w.cleanUp()
	if n := w.count("SELECT count(*) FROM phone_marks"); n != 0 {
		t.Fatalf("%d marks left", n)
	}
}

func TestReminder(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.sent()
	w.cleanUp()
	w.sql("UPDATE guardian_requests SET created_at = now() - interval '25 hours', queued_at = now() - interval '25 hours', last_message_at = now() - interval '25 hours'")
	w.cleanUp()
	eventually(t, "the reminder", func() bool { return len(w.phones.texts(stranger1)) == 2 })
	w.cleanUp()
	time.Sleep(200 * time.Millisecond)
	if texts := w.phones.texts(stranger1); len(texts) != 2 || !strings.Contains(texts[1], "تذكير") {
		t.Fatalf("messages: %q", texts)
	}
}

func TestMessageLimits(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.refused("POST", "/signup/resend", nil, 429, "too_soon")
	later := func() {
		w.sql("UPDATE guardian_requests SET queued_at = now() - interval '2 hours', last_message_at = now() - interval '2 hours'")
	}
	for range 2 {
		later()
		p.do("POST", "/signup/resend", nil, 200, nil)
	}
	later()
	p.refused("POST", "/signup/resend", nil, 429, "share_link_instead")
	if s := p.signup(); s.NextMessageAt != nil {
		t.Fatalf("%+v", s)
	}

	// Many players name one stranger at once: three messages, and everyone still has a link.
	var wait sync.WaitGroup
	bodies := make([]obj, 8)
	for i := range bodies {
		bodies[i] = w.signUpBody(playerPhone(10+i), stranger2)
	}
	for _, b := range bodies {
		wait.Go(func() { device{w: w}.try("POST", "/signup", b) })
	}
	wait.Wait()
	if n := w.count("SELECT count(*) FROM guardian_requests WHERE guardian_phone = $1", stranger2); n != 8 {
		t.Fatalf("%d of 8 signed up", n)
	}
	if n := w.count("SELECT sum(messages) FROM guardian_requests WHERE guardian_phone = $1", stranger2); n != 3 {
		t.Fatalf("%d messages to one phone", n)
	}

	// One player who starts over with new numbers: six in a week.
	for i := range 8 {
		w.sql("DELETE FROM phone_marks WHERE kind = 'code_signup'") // the limit on codes comes sooner
		q := w.signUp(30, fmt.Sprintf("+2019000004%02d", i))
		q.do("DELETE", "/me", nil, 204, nil)
	}
	if n := w.count("SELECT count(*) FROM phone_marks WHERE kind = 'asked_by'"); n != 3+3+6 {
		t.Fatalf("%d marks", n)
	}
}

func TestDeclinedPhoneGetsNoMoreMessages(t *testing.T) {
	w := newWorld(t)
	decline := func(secret string, notMine bool) {
		t.Helper()
		device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": secret, "not_my_child": notMine}, 204, nil)
	}
	// Through the link the player shares, only that pair is quiet: the player may have opened it.
	p := w.signUp(1, stranger1)
	decline(p.shared(), false)
	if s := w.signUp(1, stranger1).signup(); s.State != "waiting" || s.messaged() || s.ShareLink == "" {
		t.Fatalf("same pair again: %+v", s)
	}
	q := w.signUp(2, stranger1)
	if !q.signup().messaged() {
		t.Fatal("somebody else's no, through a shared link, silenced this phone")
	}
	// Through the link we sent, everybody is.
	decline(q.sent(), false)
	r := w.signUp(3, stranger1)
	if r.signup().messaged() {
		t.Fatal("a phone that declined was messaged again")
	}
	r.approve(nil) // a changed mind still works
	if r.signup().State != "open" {
		t.Fatal("not open")
	}

	// Two guardians who don't know the player, and that phone is out.
	for _, g := range []string{stranger2, stranger3} {
		decline(w.signUp(4, g).shared(), true)
	}
	w.sql("DELETE FROM login_codes")
	device{w: w}.refused("POST", "/signup", w.signUpBody(playerPhone(4), "+201900000209"), 403, "signup_refused")
}

func TestSignUpRefusals(t *testing.T) {
	w := newWorld(t)
	d := device{w: w}
	body := w.signUpBody(playerPhone(1), stranger1)
	d.refused("POST", "/signup", with(body, "birth_date", bornToday(12).Format(time.DateOnly)), 422, "guardian_must_start")
	d.refused("POST", "/signup", with(body, "birth_date", bornToday(18).Format(time.DateOnly)), 422, "age_not_accepted")
	d.refused("POST", "/signup", with(body, "guardian_phone", playerPhone(1)), 422, "same_phone")
	if n := w.count("SELECT count(*) FROM player_accounts"); n != 0 {
		t.Fatal("something was stored")
	}
	d.do("POST", "/signup", body, 200, nil)
	d.refused("POST", "/signup", body, 401, "wrong_code") // the code is used

	// The answer to a code request is the same for a phone with an account; the owner learns it.
	d.refused("POST", "/signup", w.signUpBody(seed.Guardian, stranger1), 409, "phone_taken")
	// A guardian with an account and one without look the same to the player.
	a, b := w.signUp(2, seed.Guardian).signup(), w.signUp(3, stranger2).signup()
	if a.State != b.State || a.messaged() != b.messaged() || a.CanCorrect != b.CanCorrect {
		t.Fatalf("%+v and %+v", a, b)
	}
	// Stranger's phones get fewer codes than a login.
	for range 2 {
		d.do("POST", "/signup/code", obj{"phone": stranger3, "language": "ar"}, 200, nil)
	}
	d.do("POST", "/signup/code", obj{"phone": stranger3, "language": "ar"}, 200, nil)
	d.refused("POST", "/signup/code", obj{"phone": stranger3, "language": "ar"}, 429, "too_many_codes")
	d.do("POST", "/auth/code", obj{"phone": stranger3}, 200, nil) // which don't use up the owner's
}

func TestGuardianWithAnAccountKeepsIt(t *testing.T) {
	w := newWorld(t)
	w.sql("DELETE FROM players WHERE first_name IN ('مازن', 'عمر')") // four or fewer, or a reviewer looks first
	p := w.signUp(1, seed.Guardian)
	g := p.approve(nil)
	if g.me().ID != w.signIn(seed.Guardian).me().ID {
		t.Fatal("a second account")
	}
	id := p.addCard()
	var mine, theirs []struct{ ID string }
	g.do("GET", "/players", nil, 200, &mine)
	p.do("GET", "/players", nil, 200, &theirs)
	if len(mine) != 4 || len(theirs) != 1 || theirs[0].ID != id {
		t.Fatalf("%d and %d", len(mine), len(theirs))
	}
}

// Nobody approves a player and then sees them for their own club.
func TestGuardiansClubDoesNotSeeThePlayer(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	id := p.addCard()
	w.publish(p.device, g, id)
	coach := w.signIn(seed.Coach)
	need := coach.need("center", nil)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", need), "player_id", id), 200, &i)
	w.signIn(seed.Reviewer).do("POST", "/review/mandates", obj{"user_id": g.me().ID, "club_id": coach.me().Mandates[0].ClubID,
		"kind": "officer", "title": "x", "valid_until": time.Now().AddDate(0, 1, 0)}, 200, nil)
	if sees(coach, need, id) {
		t.Fatal("the guardian's own club sees the player")
	}
	if n := w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'cancelled'", i.ID); n != 1 {
		t.Fatal("their invitation is still live")
	}
}

func TestAgreementRunsOutAndIsRenewed(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	w.sql("UPDATE consents SET expires_at = now() WHERE kind = 'open_account'")
	p.refused("GET", "/players", nil, 403, "account_closed")
	g.refused("POST", "/player-accounts/"+p.me().ID+"/agree", obj{"version": 9, "language": "ar"}, 409, "consent_text_changed")
	g.do("POST", "/player-accounts/"+p.me().ID+"/agree", obj{"version": 1, "language": "en"}, 204, nil)
	p.addCard()
}

// The answer and the player's own cancelling at the same moment: one of them wins.
func TestApprovalMeetsACancel(t *testing.T) {
	w := newWorld(t)
	for i := range 6 {
		p := w.signUp(i, fmt.Sprintf("+2019000005%02d", i))
		body := w.approval(p.shared())
		var wait sync.WaitGroup
		var approved, cancelled int
		wait.Go(func() { approved, _ = device{w: w}.try("POST", "/guardian-requests/approve", body) })
		wait.Go(func() { cancelled, _ = p.try("DELETE", "/me", nil) })
		wait.Wait()
		if approved >= 500 || cancelled >= 500 {
			t.Fatalf("approve %d, cancel %d", approved, cancelled)
		}
		if cancelled == 204 {
			p.refused("GET", "/signup", nil, 401, "signed_out")
		}
	}
	if n := w.count("SELECT count(*) FROM player_accounts a WHERE account_state(a.id) NOT IN ('open')"); n != 0 {
		t.Fatalf("%d accounts are half open", n)
	}
}

func (w *world) request(method, path string, body obj) *http.Request {
	w.t.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		w.t.Fatal(err)
	}
	req, err := http.NewRequest(method, w.url+"/v1"+path, bytes.NewReader(b))
	if err != nil {
		w.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	return req
}
