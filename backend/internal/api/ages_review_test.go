package api_test

import (
	"io"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"scouting/internal/seed"
)

func (d signedUp) sendBack(age int) {
	d.w.t.Helper()
	d.w.signIn(seed.Reviewer).do("POST", "/review/people/"+d.me().ID+"/needs-guardian", obj{"birth_date": day(bornToday(age)), "note": "x"}, 204, nil)
}

// namesGuardian gives a phone after the account was sent back, and that person approves.
func (d signedUp) namesGuardian(phone string) device {
	d.w.t.Helper()
	d.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": phone}, 200, nil)
	d.guardian = phone
	return d.approve(nil)
}

func (d signedUp) release() {
	d.w.t.Helper()
	d.w.signIn(seed.Reviewer).do("POST", "/review/approvals/"+d.me().ID, obj{"approve": true}, 204, nil)
}

// ward is a player under 18 whom an adult player answers for.
func (w *world) ward(n int, adult signedUp) signedUp {
	w.t.Helper()
	c := w.signUp(n, adult.phone)
	c.approve(nil)
	c.release()
	return c
}

func TestAFalseAdultWhoApprovedAChildCanBeErased(t *testing.T) {
	for name, erase := range map[string]func(w *world, x signedUp){
		"their own word": func(_ *world, x signedUp) { x.do("DELETE", "/me", nil, 204, nil) },
		"a reviewer": func(w *world, x signedUp) {
			w.signIn(seed.Reviewer).do("DELETE", "/review/people/"+x.me().ID, nil, 204, nil)
		},
		"nobody named in time": func(w *world, _ signedUp) { w.sql("UPDATE guardian_requests SET expires_at = now()"); w.cleanUp() },
		"the new guardian's no": func(w *world, x signedUp) {
			x.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger1}, 200, nil)
			device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": x.shared()}, 204, nil)
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			x := w.adult(1)
			w.ward(2, x)
			x.sendBack(16)
			erase(w, x)
			w.nothingLeft(x.phone)
		})
	}
}

func TestAnAdultsOwnYesRunsOutAndTheChildStays(t *testing.T) {
	w := newWorld(t)
	x := w.adult(1)
	c := w.ward(2, x)
	card := c.addCard()
	w.publish(c.device, x.device, card)
	w.sql("UPDATE consents SET granted_at = now() - interval '456 days', expires_at = now() - interval '91 days' WHERE account_id = $1", x.me().ID)
	w.cleanUp()
	if s := c.signup().State; s != "open" || w.count("SELECT count(*) FROM player_accounts WHERE id = $1", x.me().ID) != 1 {
		t.Fatalf("the child's account is %s", s)
	}
	// They can still take back what they agreed to for the child, and nothing else.
	if !strings.Contains(x.reads("/players"), card) || !strings.Contains(x.reads("/player-accounts"), c.me().ID) {
		t.Error("the child isn't in their lists")
	}
	x.refused("GET", "/cards", nil, 403, "account_closed")
	x.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	x.do("DELETE", "/player-accounts/"+c.me().ID, nil, 204, nil)
	w.cleanUp() // nobody is left to answer for
	w.nothingLeft(x.phone, c.phone)
}

func TestAHeldGuardianTouchesNothing(t *testing.T) {
	for name, leave := range map[string]func(g device, account string){
		"takes it back": func(g device, account string) { g.do("DELETE", "/player-accounts/"+account, nil, 204, nil) },
		"goes":          func(g device, _ string) { g.do("DELETE", "/me", nil, 204, nil) },
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			p, id, trial := w.shownAdult(1)
			clip := w.approvedClip(id)
			p.sendBack(14)
			g := p.namesGuardian(seed.Guardian) // has other players, so held only by the mark below
			if p.signup().State == "open" {
				w.sql("UPDATE player_accounts SET held = '{refused_before}' WHERE id = $1", p.me().ID)
			}
			for _, path := range []string{"/players/" + id, "/invitations/" + trial, "/videos/" + clip + "/link?quality=480"} {
				g.refused("GET", path, nil, 404, "not_found")
			}
			g.refused("DELETE", "/videos/"+clip, nil, 404, "not_found")
			g.refused("DELETE", "/players/"+id, nil, 404, "not_found")
			g.refused("PUT", "/player-accounts/"+p.me().ID+"/birth-date", obj{"birth_date": day(bornToday(13))}, 409, "approval_held")
			g.refused("POST", "/player-accounts/"+p.me().ID+"/agree", obj{"version": 2, "language": "ar"}, 409, "approval_held")
			if got := g.reads("/player-accounts"); strings.Contains(got, id) || !strings.Contains(got, `"birth_date":null`) {
				t.Errorf("reads %s", got)
			}
			leave(g, p.me().ID)
			if s := p.signup(); s.State != "waiting" || !s.PhoneNeeded {
				t.Fatalf("%+v", s)
			}
			if w.count("SELECT count(*) FROM videos WHERE id = $1", clip) != 1 {
				t.Fatal("the clip went with a guardian nobody checked")
			}
		})
	}
}

func TestBlocksOfAFalseAdultStay(t *testing.T) {
	w := newWorld(t)
	p, id, trial := w.shownAdult(1)
	coach := w.signIn(seed.Coach)
	p.do("POST", "/blocks", obj{"invitation_id": trial, "who": "coach"}, 200, nil)
	p.sendBack(16)
	w.sql("DELETE FROM phone_marks") // nothing holds the first guardian
	g := p.namesGuardian(stranger1)
	w.publish(p.device, g, id)
	if sees(coach, coach.need("center", nil), id) || !strings.Contains(g.reads("/blocks"), `"who":"coach"`) {
		t.Fatal("the coach is back")
	}
	// What a false guardian blocked isn't carried, and the player's own is.
	w.sql("DELETE FROM login_codes") // the reviewer signs in often here
	w.sql("INSERT INTO blocks (guardian_id, club_id) SELECT $1, id FROM clubs LIMIT 1", g.me().ID)
	p.sendBack(15)
	w.sql("DELETE FROM phone_marks WHERE kind <> 'refused'")
	h := p.namesGuardian(stranger2)
	if got := h.reads("/blocks"); got != "[]" && strings.Contains(got, "who") {
		t.Fatalf("a held guardian reads %s", got)
	}
	p.release()
	if got := h.reads("/blocks"); !strings.Contains(got, `"who":"coach"`) || strings.Contains(got, `"who":"club"`) {
		t.Fatalf("the next guardian has %s", got)
	}
}

func TestEveryDateUnder18IsRemembered(t *testing.T) {
	w := newWorld(t)
	held := func(phone string) {
		t.Helper()
		var in struct {
			Me struct {
				PlayerAccount string `json:"player_account"`
			}
		}
		device{w: w}.do("POST", "/signup", w.adultBody(phone), 200, &in)
		if in.Me.PlayerAccount != "held" {
			t.Errorf("%s is %q", phone, in.Me.PlayerAccount)
		}
	}
	// Their own phone as the guardian's.
	device{w: w}.refused("POST", "/signup", w.signUpBody(playerPhone(1), playerPhone(1)), 422, "same_phone")
	held(playerPhone(1))
	// Held for the browser only, and then without it.
	c := signedUp{device{w: w}, playerPhone(2), ""}
	var in struct{ Token string }
	c.do("POST", "/signup", with(w.adultBody(c.phone), "under_18_before", true), 200, &in)
	c.token = in.Token
	c.do("DELETE", "/me", nil, 204, nil)
	held(c.phone)
	// An account of long ago that the guardian ends.
	d := w.signUp(3, stranger1)
	g := d.approve(nil)
	w.sql("DELETE FROM phone_marks")
	g.do("DELETE", "/player-accounts/"+d.me().ID, nil, 204, nil)
	held(d.phone)
	// The browser is remembered with an error as well.
	for _, body := range []obj{w.signUpBody(playerPhone(4), playerPhone(4)), with(w.adultBody(playerPhone(5)), "birth_date", day(bornToday(12)))} {
		res, err := http.DefaultClient.Do(w.request("POST", "/signup", with(body, "client", "web")))
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if c := res.Cookies(); res.StatusCode != 422 || len(c) != 1 || c[0].Name != "under_18" || !strings.Contains(string(raw), `"code"`) {
			t.Errorf("%d %s, cookies %v", res.StatusCode, raw, c)
		}
	}
}

func Test18TomorrowIsNoWayIn(t *testing.T) {
	w := newWorld(t)
	for n, before := range []bool{false, true} {
		phone := playerPhone(n)
		if before {
			device{w: w}.refused("POST", "/signup", with(w.adultBody(phone), "birth_date", day(bornToday(15))), 422, "guardian_phone_needed")
		}
		p := signedUp{device{w: w}, phone, ""}
		var in struct{ Token string }
		body := with(w.signUpBody(phone, stranger1), "birth_date", day(bornToday(18).AddDate(0, 0, 1)))
		p.do("POST", "/signup", body, 200, &in)
		p.token = in.Token
		w.born(p.device, bornToday(18))
		if s := p.signup(); !s.OwnYesNeeded || s.ExpiresAt == nil || time.Until(*s.ExpiresAt) < 80*24*time.Hour {
			t.Fatalf("%+v", s)
		}
		w.sql("UPDATE guardian_requests SET expires_at = now()") // the guardian's days are over, not the player's
		w.cleanUp()
		p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar", "terms_version": liveTerms}, 200, nil)
		if s, want := p.signup().State, map[bool]string{false: "open", true: "held"}[before]; s != want {
			t.Errorf("said 15 before %v: %s", before, s)
		}
		w.cleanUp()
		if w.count("SELECT count(*) FROM player_accounts WHERE id = $1", p.me().ID) != 1 {
			t.Fatal("erased with the old request")
		}
	}
}

func TestDaysAfter18CountFromTheBirthday(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	w.sql("UPDATE consents SET granted_at = now() - interval '454 days', expires_at = now() - interval '89 days' WHERE account_id = $1", p.me().ID)
	w.born(p.device, bornToday(18))
	w.sql("UPDATE consents SET expires_at = expires_at - interval '5 days' WHERE account_id = $1", p.me().ID)
	w.cleanUp()
	p.signup() // still there
	w.born(p.device, bornToday(18).AddDate(0, 0, -91))
	before := g.kinds()
	w.cleanUp()
	w.nothingLeft(p.phone)
	if strings.Count(g.kinds(), "player_account_erased") != strings.Count(before, "player_account_erased") {
		t.Error("the former guardian was told what an adult's account did")
	}
}

func TestACardThatTurned18(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian2)
	id := g.firstCenter()
	w.sql("UPDATE players SET birth_date = $2 WHERE id = $1", id, bornToday(18))
	g.refused("PUT", "/players/"+id, with(card(), "birth_date", day(bornToday(17))), 422, "age_not_accepted")
	w.cleanUp()
	w.sql("UPDATE players SET birth_date = $2 WHERE id = $1", id, bornToday(18).AddDate(0, 0, -91))
	w.cleanUp()
	if w.count("SELECT count(*) FROM players WHERE id = $1", id) != 0 {
		t.Fatal("kept for ever")
	}
}

func TestAReportNamesWhoAnsweredThen(t *testing.T) {
	w := newWorld(t)
	p, g, id, _ := w.shownChild(1, stranger1)
	coach := w.signIn(seed.Coach)
	i, _, _ := confirmedFor(coach, w.signIn(seed.Officer), id)
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": false}, 200, nil)
	w.born(p.device, bornToday(18))
	p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar", "terms_version": liveTerms}, 200, nil)
	coach.do("POST", "/reports", obj{"about": "guardian", "invitation_id": i.ID, "reason": "behaviour"}, 200, nil)
	if w.count("SELECT count(*) FROM reports WHERE about_id = $1", g.me().ID) != 1 {
		t.Fatal("the player of 18 was reported")
	}
}

func TestBecomingAnAdultEndsTheRequest(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger2)
	w.born(p.device, bornToday(18))
	p.do("POST", "/signup/agree", obj{"version": 2, "language": "ar", "terms_version": liveTerms}, 200, nil)
	if w.count("SELECT count(*) FROM guardian_requests") != 0 {
		t.Fatal("the request would erase the account later")
	}
}

func TestAnAdultWithdrawsAndErases(t *testing.T) {
	w := newWorld(t)
	p, id, trial := w.shownAdult(1)
	w.approvedClip(id)
	p.do("DELETE", "/players/"+id+"/consents/show_own_profile", nil, 204, nil)
	if w.count("SELECT count(*) FROM videos WHERE player_id = $1", id) != 0 || w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'cancelled'", trial) != 1 {
		t.Error("the clips or the trial stay")
	}
	x := w.adult(2)
	c := w.ward(3, x)
	x.do("DELETE", "/me", nil, 204, nil)
	w.nothingLeft(x.phone, c.phone)
}

func TestTheNextGuardianAgreesAnew(t *testing.T) {
	w := newWorld(t)
	p, _, id, _ := w.shownChild(1, stranger1)
	p.sendBack(15)
	p.namesGuardian(stranger1)
	p.release()
	p.refused("POST", "/players/"+id+"/submit", nil, 409, "consent_needed")
}

// Going back to the program before sign-up, with somebody who once agreed for another player.
func TestGoingBackKeepsWhoAgreed(t *testing.T) {
	w := newWorld(t)
	x := w.adult(1)
	w.ward(2, x)
	x.sendBack(16)
	w.sql("DELETE FROM guardian_requests WHERE account_id = $1", x.me().ID)
	id := x.me().ID
	w.sql(part(t, "00019_all_ages_review", "down"))
	w.sql(part(t, "00019_all_ages_review", "up"))
	if s := x.signup(); s.State != "waiting" || !s.PhoneNeeded {
		t.Fatalf("%+v", s)
	}
	files, err := filepath.Glob("../db/migrations/*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range slices.Backward(files) {
		if name := strings.TrimSuffix(filepath.Base(f), ".sql"); name >= "00008" {
			w.sql(part(t, name, "down"))
		}
	}
	if w.count("SELECT count(*) FROM users WHERE id = $1", id) != 1 {
		t.Fatal("the yes lost who gave it")
	}
}
