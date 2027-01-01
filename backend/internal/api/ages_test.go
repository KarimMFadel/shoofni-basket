package api_test

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"scouting/internal/seed"
)

func day(t time.Time) string { return t.Format(time.DateOnly) }

// adultBody is the form of somebody of 20, without a guardian.
func (w *world) adultBody(phone string) obj {
	w.t.Helper()
	body := w.signUpBody(phone, "")
	delete(body, "guardian_phone")
	return with(with(body, "birth_date", day(bornToday(20))), "version", 2)
}

func (w *world) adult(n int) signedUp {
	w.t.Helper()
	d := signedUp{device{w: w}, playerPhone(n), ""}
	var in struct{ Token string }
	d.do("POST", "/signup", w.adultBody(d.phone), 200, &in)
	d.token = in.Token
	return d
}

func (d device) addCardAt(age int) (id string) {
	d.w.t.Helper()
	var p struct{ ID string }
	d.do("POST", "/players", with(card(), "birth_date", day(bornToday(age))), 200, &p)
	return p.ID
}

// born moves a player's birthday, wherever it is kept, as if the days had gone by.
func (w *world) born(player device, birth time.Time) {
	w.t.Helper()
	id := player.me().ID
	w.sql("UPDATE player_accounts SET birth_date = $2 WHERE id = $1 AND birth_date IS NOT NULL", id, birth)
	w.sql("UPDATE players SET birth_date = $2 WHERE player_user_id = $1", id, birth)
}

// showSelf is an adult's own way to a published card.
func (d signedUp) showSelf(id string) {
	d.w.t.Helper()
	d.do("POST", "/players/"+id+"/consents", obj{"kind": "show_own_profile", "version": 3, "language": "ar"}, 200, nil)
	d.do("POST", "/players/"+id+"/submit", nil, 204, nil)
	d.w.signIn(seed.Reviewer).do("POST", "/review/players/"+id, obj{"approve": true, "revision": d.w.revision(id)}, 204, nil)
}

var grownUps = obj{"min_age": 18, "max_age": 60}

func TestAnAdultNeedsNoGuardian(t *testing.T) {
	w := newWorld(t)
	p := w.adult(1)
	if s := p.signup(); s.State != "open" || !s.Adult || s.OwnYesNeeded || s.PhoneNeeded || s.ShareLink != "" || *s.BirthDate != day(bornToday(20)) {
		t.Fatalf("%+v", s)
	}
	// Apps of before this take whoever has a player_account for a child.
	if me := p.reads("/me"); strings.Contains(me, "player_account") || !strings.Contains(me, `"adult_player":true`) {
		t.Fatalf("me: %s", me)
	}
	if n := w.count("SELECT count(*) FROM guardian_requests") + w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian'"); n != 0 {
		t.Fatal("somebody was asked")
	}
	p.refused("POST", "/players", with(card(), "birth_date", day(bornToday(21))), 403, "reviewer_only")
	id := p.addCardAt(20)
	p.refused("POST", "/players", with(card(), "birth_date", day(bornToday(20))), 409, "card_exists")
	p.refused("POST", "/players", card(), 409, "card_exists")
	at := "/players/" + id
	p.refused("PUT", at, with(card(), "birth_date", day(bornToday(21))), 403, "reviewer_only")
	p.refused("PUT", at, with(card(), "birth_date", day(bornToday(15))), 403, "reviewer_only")
	p.refused("POST", at+"/consents", obj{"kind": "show_profile", "version": 3, "language": "ar"}, 422, "wrong_consent")
	p.refused("POST", at+"/submit", nil, 409, "consent_needed")
	p.do("POST", at+"/videos", obj{"size_bytes": 10, "duration_ms": 1000, "setting": "match"}, 200, nil)
	p.showSelf(id)
	p.refused("DELETE", at+"/consents/show_profile", nil, 422, "wrong_consent")

	coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
	need, children := coach.need("center", grownUps), coach.need("center", nil)
	if !sees(coach, need, id) || sees(coach, children, id) {
		t.Fatal("the coach should see the card for adults only")
	}
	if c := coach.reads("/needs/" + need + "/players"); !strings.Contains(c, `"adult":true`) {
		t.Fatalf("candidate: %s", c)
	}
	// Nobody hands over an adult.
	var i struct {
		invitation
		Adult   bool
		Details struct{ Handover *string }
	}
	body := with(with(trial("صالة ١"), "need_id", need), "player_id", id)
	coach.do("POST", "/invitations", body, 200, &i)
	if !i.Adult || i.Details.Handover == nil || *i.Details.Handover != "" {
		t.Fatalf("%+v", i)
	}
	later := trial("صالة ٢")
	delete(later, "handover")
	coach.do("PUT", "/invitations/"+i.ID+"/details", later, 200, nil)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 2, "approve": true}, 200, nil)
	p.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.As != "guardian" || !i.Adult {
		t.Fatalf("%+v", i)
	}
	p.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 2, "accept": true, "share_phone": true}, 200, nil)
	if got := officer.reads("/invitations/" + i.ID); !strings.Contains(got, p.phone) {
		t.Fatalf("the officer reads %s", got)
	}
	if n := w.count("SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = 'invitation_confirmed_by_club'", p.me().ID); n != 1 {
		t.Fatalf("told %d times", n)
	}
	p.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "club"}, 200, nil)
	if sees(coach, need, id) {
		t.Fatal("blocked, and still shown")
	}
	p.do("DELETE", "/me", nil, 204, nil)
	w.nothingLeft(p.phone)
}

func TestUnder18NeedsAGuardianWhateverIsSent(t *testing.T) {
	w := newWorld(t)
	eighteenTomorrow, seven := bornToday(18).AddDate(0, 0, 1), bornToday(7)
	for n, birth := range []time.Time{eighteenTomorrow, seven} {
		body := with(w.adultBody(playerPhone(n)), "birth_date", day(birth))
		device{w: w}.refused("POST", "/signup", body, 422, "guardian_phone_needed")
		device{w: w}.refused("POST", "/signup", with(body, "guardian_phone", ""), 422, "invalid_request")
		device{w: w}.do("POST", "/signup", with(body, "guardian_phone", stranger1), 200, nil)
	}
	if n := w.count("SELECT count(*) FROM consents WHERE kind = 'open_own_account' AND granted_by IN (SELECT id FROM users WHERE name = $1)", signUpName); n != 0 {
		t.Fatal("a child agreed alone")
	}
	// The yes of an adult is the current text, like a guardian's.
	device{w: w}.refused("POST", "/signup", with(w.adultBody(playerPhone(3)), "version", 0), 409, "consent_text_changed")
	// 6 and 18 by the date in Egypt.
	device{w: w}.do("POST", "/signup", with(with(w.adultBody(playerPhone(4)), "birth_date", day(bornToday(6))), "guardian_phone", stranger2), 200, nil)
	device{w: w}.do("POST", "/signup", with(w.adultBody(playerPhone(5)), "birth_date", day(bornToday(18))), 200, nil)
	// A guardian's phone that comes along is not asked.
	device{w: w}.do("POST", "/signup", with(w.adultBody(playerPhone(6)), "guardian_phone", stranger3), 200, nil)
	if n := w.count("SELECT count(*) FROM guardian_requests WHERE guardian_phone = $1", stranger3); n != 0 {
		t.Fatal("an adult's guardian was asked")
	}
	// A child can't agree for themselves later either.
	p := w.signUp(7, stranger2)
	p.refused("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 403, "guardian_only")
	p.approve(nil)
	p.refused("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 403, "guardian_only")
}

func TestAChildWhoThenSays18IsHeld(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	state := func(n int, extra obj) string {
		t.Helper()
		body := w.adultBody(playerPhone(n))
		for k, v := range extra {
			body[k] = v
		}
		var in struct {
			Me struct {
				PlayerAccount string `json:"player_account"`
			}
		}
		device{w: w}.do("POST", "/signup", body, 200, &in)
		return in.Me.PlayerAccount
	}
	// The same phone: after an account that was cancelled, and after a form that was only tried.
	w.signUp(1, stranger1).do("DELETE", "/me", nil, 204, nil)
	device{w: w}.refused("POST", "/signup", with(w.adultBody(playerPhone(2)), "birth_date", day(bornToday(12))), 422, "guardian_phone_needed")
	for _, n := range []int{1, 2} {
		if s := state(n, nil); s != "held" {
			t.Errorf("phone %d: %q", n, s)
		}
	}
	if s := state(3, obj{"under_18_before": true}); s != "held" {
		t.Errorf("the app's word: %q", s)
	}
	if s := state(4, nil); s != "" {
		t.Errorf("another phone: %q", s)
	}
	// The same browser with another phone.
	post := func(body obj, cookies []*http.Cookie) (string, []*http.Cookie) {
		t.Helper()
		req := w.request("POST", "/signup", with(body, "client", "web"))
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
		raw, _ := io.ReadAll(res.Body)
		if res.StatusCode != 200 {
			t.Fatalf("%d %s", res.StatusCode, raw)
		}
		return string(raw), res.Cookies()
	}
	_, cookies := post(w.signUpBody(playerPhone(5), stranger2), nil)
	if raw, _ := post(w.adultBody(playerPhone(6)), cookies); !strings.Contains(raw, `"player_account":"held"`) {
		t.Errorf("the same browser: %s", raw)
	}

	var list []struct {
		ID, GuardianPhone string
		Adult             bool
		Reasons           []string
	}
	reviewer.do("GET", "/review/approvals", nil, 200, &list)
	if len(list) != 4 || !list[0].Adult || !slices.Equal(list[0].Reasons, []string{"said_under_18"}) {
		t.Fatalf("%+v", list)
	}
	// An adult after all; a child, who goes on with a guardian; and neither.
	reviewer.do("POST", "/review/approvals/"+list[0].ID, obj{"approve": true}, 204, nil)
	if n := w.count("SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = 'account_opened'", list[0].ID); n != 1 {
		t.Errorf("told %d times", n)
	}
	reviewer.do("POST", "/review/people/"+list[1].ID+"/needs-guardian", obj{"birth_date": day(bornToday(12)), "note": "قال إنه ١٢"}, 204, nil)
	reviewer.do("POST", "/review/approvals/"+list[2].ID, obj{"approve": false}, 204, nil)
	for i, want := range []string{"open", "waiting", "not_player"} {
		if n := w.count("SELECT count(*) FROM (SELECT account_state($1)) s (state) WHERE state = $2", list[i].ID, want); n != 1 {
			t.Errorf("number %d isn't %s", i, want)
		}
	}
	if s := state(3, nil); s != "held" {
		t.Errorf("refused, and back at once: %q", s)
	}
	// Forgotten after 90 days.
	w.sql("UPDATE phone_marks SET created_at = now() - interval '91 days'")
	w.signIn(playerPhone(1)).do("DELETE", "/me", nil, 204, nil)
	if s := state(1, nil); s != "" {
		t.Errorf("after 90 days: %q", s)
	}
}

// shownAdult is an adult with a published card and an accepted trial.
func (w *world) shownAdult(n int) (p signedUp, id, trialID string) {
	w.t.Helper()
	p = w.adult(n)
	id = p.addCardAt(20)
	p.showSelf(id)
	coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", coach.need("center", grownUps)), "player_id", id), 200, &i)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	p.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)
	return p, id, i.ID
}

func TestLooksUnder18(t *testing.T) {
	w := newWorld(t)
	p, id, i := w.shownAdult(1)
	w.sql("INSERT INTO videos (id, player_id, upload_id, size_bytes, duration_ms, setting, status) VALUES (uuidv7(), $1, '', 1, 1, 'match', 'approved')", id)
	reviewer, coach, officer := w.signIn(seed.Reviewer), w.signIn(seed.Coach), w.signIn(seed.Officer)
	// This adult also answers for a child.
	child := w.signUp(2, p.phone)
	child.approve(nil)
	if s := child.signup(); s.State != "held" {
		t.Fatalf("an adult player as guardian: %+v", s)
	}
	reviewer.do("POST", "/review/approvals/"+child.me().ID, obj{"approve": true}, 204, nil)
	childCard := child.addCard()

	// A coach can say so, only about an adult.
	coach.do("POST", "/reports", obj{"about": "player_card", "player_id": id, "reason": "looks_under_18"}, 200, nil)
	officer.do("POST", "/reports", obj{"about": "guardian", "invitation_id": i, "reason": "looks_under_18"}, 200, nil)
	young := coach.candidates(coach.need("center", nil))[0].ID
	coach.refused("POST", "/reports", obj{"about": "player_card", "player_id": young, "reason": "looks_under_18"}, 422, "not_an_adult")
	coach.refused("POST", "/reports", obj{"about": "invitation", "invitation_id": i, "reason": "looks_under_18"}, 422, "not_an_adult")

	at := "/review/people/" + p.me().ID
	body := obj{"birth_date": day(bornToday(16)), "note": "شكله أصغر في الفيديو"}
	reviewer.refused("POST", at+"/needs-guardian", with(body, "birth_date", day(bornToday(18))), 422, "age_not_accepted")
	reviewer.refused("PUT", at+"/birth-date", body, 409, "needs_guardian")
	reviewer.refused("POST", "/review/people/"+coach.me().ID+"/needs-guardian", body, 404, "not_found")
	reviewer.do("POST", at+"/needs-guardian", body, 204, nil)
	reviewer.refused("POST", at+"/needs-guardian", body, 409, "already_waiting")

	// Everything is shut and hidden, and nothing is erased.
	p.refused("GET", "/players/"+id, nil, 403, "guardian_approval_needed")
	p.refused("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 403, "guardian_only")
	p.refused("POST", "/signup/resend", nil, 422, "guardian_phone_needed")
	if s := p.signup(); s.State != "waiting" || s.Adult || !s.PhoneNeeded || s.GuardianPhone != "" || s.ShareLink != "" || s.NextMessageAt != nil {
		t.Fatalf("%+v", s)
	}
	if me := p.reads("/me"); !strings.Contains(me, `"player_account":"waiting"`) || !strings.Contains(me, `"adult_player":false`) {
		t.Fatalf("me: %s", me)
	}
	if n := w.count("SELECT count(*) FROM players WHERE id = $1 AND status = 'draft' AND NOT player_is_visible(id)", id); n != 1 {
		t.Fatal("the card still shows")
	}
	var seen struct {
		State  string
		Player *obj
		Tel    *string `json:"guardian_phone"`
	}
	officer.do("GET", "/invitations/"+i, nil, 200, &seen)
	if seen.State != "cancelled" || seen.Player != nil || seen.Tel != nil {
		t.Fatalf("the officer reads %+v", seen)
	}
	if n := w.count("SELECT count(*) FROM videos WHERE player_id = $1", id); n != 1 {
		t.Fatal("the clips went")
	}
	// The child they answered for waits for somebody else, too.
	if s := child.signup(); s.State != "waiting" || !s.PhoneNeeded {
		t.Fatalf("the child: %+v", s)
	}
	if n := w.count("SELECT count(*) FROM players WHERE id = $1 AND guardian_id = player_user_id AND birth_date = $2", childCard, day(bornToday(15))); n != 1 {
		t.Fatal("the child's card")
	}
	if got := reviewer.reads(at); !strings.Contains(got, "شكله أصغر") || !strings.Contains(got, `"birth_date":"`+day(bornToday(16))) {
		t.Fatalf("the reviewer reads %s", got)
	}
	w.cleanUp() // reminds nobody

	// A guardian's phone, one correction, and the yes. Then the card needs its own yes and a review.
	p.refused("PUT", "/signup/guardian-phone", obj{"guardian_phone": p.phone}, 422, "same_phone")
	p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger2}, 200, nil)
	if s := p.signup(); !s.CanCorrect || s.PhoneNeeded || !s.messaged() {
		t.Fatalf("%+v", s)
	}
	p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger1}, 200, nil)
	p.refused("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger3}, 409, "already_corrected")
	p.guardian = stranger1
	if raw := p.do("POST", "/guardian-requests/open", obj{"token": p.sent()}, 200, nil); !strings.Contains(raw, `"age":16`) {
		t.Fatalf("the link shows %s", raw)
	}
	g := p.approve(nil)
	if s := p.signup(); s.State != "open" || s.Adult {
		t.Fatalf("%+v", s)
	}
	p.refused("POST", "/players/"+id+"/submit", nil, 409, "consent_needed")
	p.refused("POST", "/players/"+id+"/consents", obj{"kind": "show_own_profile", "version": 3, "language": "ar"}, 403, "guardian_only")
	g.refused("POST", "/players/"+id+"/consents", obj{"kind": "show_own_profile", "version": 3, "language": "ar"}, 422, "wrong_consent")
	w.publish(p.device, g, id)
	if !sees(coach, coach.need("center", nil), id) {
		t.Fatal("not shown with the guardian's yes")
	}
}

func TestAFalseGuardianIsSentAway(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	id := p.addCard()
	w.publish(p.device, g, id)
	reviewer := w.signIn(seed.Reviewer)
	reviewer.do("POST", "/review/people/"+p.me().ID+"/needs-guardian", obj{"birth_date": day(bornToday(15)), "note": "صاحبه"}, 204, nil)
	g.refused("GET", "/me", nil, 401, "signed_out") // that approval made the account
	w.nothingLeft(stranger1)
	if s := p.signup(); s.State != "waiting" || !s.PhoneNeeded {
		t.Fatalf("%+v", s)
	}
	// Whoever comes next is looked at.
	p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger2}, 200, nil)
	h := p.approve(nil)
	if s := p.signup(); s.State != "held" {
		t.Fatalf("%+v", s)
	}
	reviewer.do("POST", "/review/approvals/"+p.me().ID, obj{"approve": true}, 204, nil)
	w.publish(p.device, h, id)

	// Sent back again, and nobody answers: everything goes.
	reviewer.do("POST", "/review/people/"+p.me().ID+"/needs-guardian", obj{"birth_date": day(bornToday(15)), "note": "تاني"}, 204, nil)
	w.sql("UPDATE guardian_requests SET expires_at = now()")
	w.cleanUp()
	p.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(p.phone, signUpName)
	if n := w.count("SELECT count(*) FROM players WHERE id = $1", id); n != 0 {
		t.Fatal("the card stays")
	}

	// Not by their own guardian, nor for themselves.
	q := w.signUp(2, seed.Reviewer)
	q.approve(nil)
	reviewer.refused("POST", "/review/people/"+q.me().ID+"/needs-guardian", obj{"birth_date": day(bornToday(15)), "note": "x"}, 403, "own_case")
	reviewer.refused("PUT", "/review/people/"+q.me().ID+"/birth-date", obj{"birth_date": day(bornToday(18)), "note": "x"}, 403, "own_case")
}

func TestTurning18(t *testing.T) {
	for name, hourly := range map[string]bool{"before the hourly job": false, "after it": true} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			p := w.signUp(1, stranger1)
			g := p.approve(nil)
			id := p.addCard()
			w.publish(p.device, g, id)
			coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
			need := coach.need("center", obj{"min_age": 14, "max_age": 30})
			var i invitation
			coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", need), "player_id", id), 200, &i)
			officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
			g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)

			told := func(d device, kind string) int {
				return w.count("SELECT count(*) FROM notifications n JOIN sessions s ON s.user_id = n.user_id WHERE s.token_hash = sha256($1::text::bytea) AND kind = $2", d.token, kind)
			}
			w.born(p.device, bornToday(18).AddDate(0, 0, 40))
			w.cleanUp()
			if told(g, "player_soon_18") != 0 {
				t.Fatal("40 days before is too early")
			}
			w.born(p.device, bornToday(18).AddDate(0, 0, 1))
			w.cleanUp()
			w.cleanUp()
			if told(g, "player_soon_18") != 1 || told(p.device, "player_soon_18") != 1 {
				t.Fatal("both are told once, a month before")
			}
			if !sees(coach, need, id) {
				t.Fatal("hidden a day early")
			}

			w.born(p.device, bornToday(18))
			if hourly {
				w.cleanUp()
				w.cleanUp()
				if told(g, "player_turned_18") != 1 {
					t.Fatal("the guardian isn't told")
				}
				if n := w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'cancelled' AND NOT share_phone", i.ID); n != 1 {
					t.Fatal("the trial is still on")
				}
			}
			if sees(coach, need, id) {
				t.Fatal("still shown on the guardian's yes")
			}
			if raw := officer.reads("/invitations/" + i.ID); strings.Contains(raw, stranger1) {
				t.Fatal("the officer still reads the guardian's phone")
			}
			// Neither side goes on.
			g.refused("GET", "/players/"+id, nil, 404, "not_found")
			g.refused("DELETE", "/players/"+id, nil, 404, "not_found")
			g.refused("DELETE", "/player-accounts/"+p.me().ID, nil, 404, "not_found")
			g.refused("POST", "/player-accounts/"+p.me().ID+"/agree", obj{"version": 2, "language": "ar"}, 404, "not_found")
			g.refused("GET", "/invitations/"+i.ID, nil, 404, "not_found")
			if raw := g.reads("/player-accounts"); raw != "[]\n" && raw != "[]" {
				t.Fatalf("the former guardian reads %s", raw)
			}
			p.refused("GET", "/players/"+id, nil, 403, "account_closed")
			if s := p.signup(); s.State != "closed" || !s.OwnYesNeeded || s.Adult {
				t.Fatalf("%+v", s)
			}

			p.refused("POST", "/signup/agree", obj{"version": 3, "language": "ar"}, 409, "consent_text_changed")
			p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 200, nil)
			if s := p.signup(); s.State != "open" || !s.Adult || s.OwnYesNeeded {
				t.Fatalf("%+v", s)
			}
			if sees(coach, need, id) {
				t.Fatal("shown before the second yes")
			}
			if told(g, "player_turned_18") != 1 || w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'cancelled'", i.ID) != 1 {
				t.Fatal("the former guardian's part didn't end")
			}
			p.do("POST", "/players/"+id+"/consents", obj{"kind": "show_own_profile", "version": 3, "language": "ar"}, 200, nil)
			if !sees(coach, need, id) {
				t.Fatal("not shown after both yeses")
			}
			g.do("DELETE", "/me", nil, 204, nil)
			if !sees(coach, need, id) || p.signup().State != "open" {
				t.Fatal("the former guardian took the card along")
			}

			// The own yes runs out and is given again.
			w.sql("UPDATE consents SET expires_at = now() WHERE kind = 'open_own_account'")
			if s := p.signup(); s.State != "closed" || !s.OwnYesNeeded || sees(coach, need, id) {
				t.Fatalf("%+v", s)
			}
			p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 200, nil)
			if !sees(coach, need, id) {
				t.Fatal("not shown after renewing")
			}
		})
	}
}

// Before the player agreed, the former guardian's account goes without the adult's.
func TestAFormerGuardianLeaves(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	id := p.addCard()
	w.born(p.device, bornToday(18))
	g.do("DELETE", "/me", nil, 204, nil)
	w.cleanUp()
	p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 200, nil)
	p.do("GET", "/players/"+id, nil, 200, nil)

	// 18 while nobody had answered yet.
	q := w.signUp(2, stranger2)
	link := q.shared()
	w.born(q.device, bornToday(18))
	device{w: w}.refused("POST", "/guardian-requests/open", obj{"token": link}, 404, "link_over")
	if s := q.signup(); s.State != "waiting" || !s.OwnYesNeeded || s.ShareLink != "" {
		t.Fatalf("%+v", s)
	}
	q.do("POST", "/signup/agree", obj{"version": 2, "language": "ar"}, 200, nil)
	if s := q.signup(); s.State != "open" || !s.Adult {
		t.Fatalf("%+v", s)
	}
	// Nobody agrees for 90 days.
	r := w.signUp(3, stranger3)
	r.approve(nil)
	w.born(r.device, bornToday(18))
	w.cleanUp()
	w.sql("UPDATE consents SET expires_at = expires_at - interval '91 days' WHERE account_id = $1", r.me().ID)
	w.cleanUp()
	r.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(r.phone)
}

func TestACardOfAGuardianEndsAt18(t *testing.T) {
	w := newWorld(t)
	g, coach := w.signIn(seed.Guardian2), w.signIn(seed.Coach)
	need := coach.need("center", obj{"min_age": 14, "max_age": 30})
	id := coach.candidates(need)[0].ID
	w.sql("UPDATE players SET birth_date = $2 WHERE id = $1", id, bornToday(18))
	if sees(coach, need, id) {
		t.Fatal("shown on the guardian's yes")
	}
	w.cleanUp()
	w.cleanUp()
	if n := w.count("SELECT count(*) FROM notifications WHERE player_id = $1 AND kind = 'card_turned_18'", id); n != 1 {
		t.Fatalf("told %d times", n)
	}
	g.refused("PUT", "/players/"+id, with(card(), "birth_date", day(bornToday(18))), 422, "age_not_accepted")
	g.do("DELETE", "/players/"+id, nil, 204, nil)
}

func TestAReviewerCorrectsABirthDate(t *testing.T) {
	w := newWorld(t)
	p, id, i := w.shownAdult(1)
	reviewer := w.signIn(seed.Reviewer)
	at := "/review/people/" + p.me().ID + "/birth-date"
	reviewer.do("PUT", at, obj{"birth_date": day(bornToday(25)), "note": "غلطة كتابة"}, 204, nil)
	if n := w.count("SELECT count(*) FROM players p, invitations i WHERE p.id = $1 AND i.id = $2 AND i.state = 'accepted' AND player_is_visible(p.id) AND age_today(p.birth_date) = 25", id, i); n != 1 {
		t.Fatal("the trial or the card didn't stay")
	}
	if h := reviewer.reads("/review/history/" + id); !strings.Contains(h, "birth_date") || strings.Contains(h, "غلطة") {
		t.Fatalf("history: %s", h)
	}
	// Under a guardian, and then 18 after all.
	q := w.signUp(2, stranger1)
	q.approve(nil)
	at = "/review/people/" + q.me().ID + "/birth-date"
	reviewer.do("PUT", at, obj{"birth_date": day(bornToday(8)), "note": "x"}, 204, nil)
	if s := q.signup(); s.State != "open" || *s.BirthDate != day(bornToday(8)) {
		t.Fatalf("%+v", s)
	}
	reviewer.do("PUT", at, obj{"birth_date": day(bornToday(19)), "note": "x"}, 204, nil)
	if s := q.signup(); s.State != "closed" || !s.OwnYesNeeded {
		t.Fatalf("%+v", s)
	}
}

// A child's invitation still says who receives them, and an edit no longer calls off a trial.
func TestAChildsTrial(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	id := p.addCard()
	w.publish(p.device, g, id)
	coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
	body := with(with(trial("صالة ١"), "need_id", coach.need("center", nil)), "player_id", id)
	coach.refused("POST", "/invitations", with(body, "handover", " "), 422, "handover_needed")
	delete(body, "handover")
	coach.refused("POST", "/invitations", body, 422, "handover_needed")
	var i invitation
	coach.do("POST", "/invitations", with(body, "handover", "الإداري"), 200, &i)
	coach.refused("PUT", "/invitations/"+i.ID+"/details", with(trial("صالة ٢"), "handover", ""), 422, "handover_needed")
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	g.do("PUT", "/players/"+id, with(with(ownCard(), "first_name", "اسم"), "birth_date", day(bornToday(16))), 200, nil)
	if n := w.count("SELECT count(*) FROM invitations i JOIN players p ON p.id = i.player_id WHERE i.id = $1 AND i.state = 'accepted' AND p.status = 'in_review'", i.ID); n != 1 {
		t.Fatal("the trial was called off, or the card skips the reviewer")
	}
}

func TestAgesInMeta(t *testing.T) {
	w := newWorld(t)
	var meta map[string]any
	if err := json.Unmarshal([]byte(device{w: w}.do("GET", "/meta", nil, 200, nil)), &meta); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]float64{"min_signup_age": 6, "max_signup_age": 60, "adult_age": 18, "min_need_age": 6, "max_need_age": 60} {
		if meta[name] != want {
			t.Errorf("%s is %v", name, meta[name])
		}
	}
	coach := w.signIn(seed.Coach)
	coach.need("center", obj{"min_age": 6, "max_age": 60})
	coach.refused("POST", "/needs", obj{"club_id": coach.me().Mandates[0].ClubID, "category": "boys", "position": "center", "min_age": 6, "max_age": 61}, 422, "invalid_request")
}
