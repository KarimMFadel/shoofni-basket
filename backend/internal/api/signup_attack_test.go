package api_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"scouting/internal/db"
	"scouting/internal/jobs"
	"scouting/internal/seed"
)

// What the attack review of the sign-up found, each tried again.

// askForCodes asks as often as it is allowed to, with no wait between the tries.
func (w *world) askForCodes(path string, body obj) (sent int) {
	w.t.Helper()
	for range 30 {
		w.sql("UPDATE login_codes SET created_at = created_at - interval '16 minutes'")
		if status, _ := (device{w: w}).try("POST", path, body); status == 200 {
			sent++
		}
	}
	return sent
}

func TestCodeLimitsOutliveTheRequest(t *testing.T) {
	w := newWorld(t)
	sent := 0
	for i := range 8 {
		p := w.signUp(i, seed.Coach)
		sent += w.askForCodes("/guardian-requests/code", obj{"token": p.shared()})
		p.do("DELETE", "/me", nil, 204, nil)
	}
	if sent > 20 {
		t.Fatalf("%d codes to one stranger", sent)
	}
	// The same by correcting to and fro.
	sent = 0
	for i := range 4 {
		p := w.signUp(10+i, stranger1)
		sent += w.askForCodes("/guardian-requests/code", obj{"token": p.shared()})
		p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": fmt.Sprintf("+2019000006%02d", i)}, 200, nil)
	}
	if sent > 20 {
		t.Fatalf("%d codes to one stranger by correcting", sent)
	}
	// And to a phone that somebody only says is theirs.
	sent = w.askForCodes("/signup/code", obj{"phone": stranger2, "language": "ar"})
	w.sql("DELETE FROM login_codes")
	sent += w.askForCodes("/signup/code", obj{"phone": stranger2, "language": "ar"})
	if sent > 12 {
		t.Fatalf("%d sign-up codes in a day", sent)
	}
}

func TestCodesInAWeek(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	sent := 0
	for range 4 { // a day each
		sent += w.askForCodes("/guardian-requests/code", obj{"token": p.shared()})
		w.sql("UPDATE phone_marks SET created_at = created_at - interval '25 hours'")
	}
	if sent != 12 {
		t.Fatalf("%d codes in four days", sent)
	}
}

func TestAPhoneThatSaidNoGetsFewCodes(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": p.sent()}, 204, nil)
	sent := 0
	for i := range 6 {
		q := w.signUp(2+i, stranger1)
		n := w.askForCodes("/guardian-requests/code", obj{"token": q.shared()})
		if sent += n; n > 2 {
			t.Fatalf("%d codes for one player after a no", n)
		}
	}
	if sent != 8 { // a changed mind still works
		t.Fatalf("%d codes after a no", sent)
	}
}

// Somebody who uses up the codes of a phone doesn't shut out its owner.
func TestTheOwnersLinkKeepsItsOwnCodes(t *testing.T) {
	w := newWorld(t)
	p, other := w.signUp(1, stranger1), w.signUp(2, stranger1)
	secret := p.sent()
	w.askForCodes("/guardian-requests/code", obj{"token": other.shared()})
	device{w: w}.refused("POST", "/guardian-requests/code", obj{"token": other.shared()}, 429, "too_many_codes")
	device{w: w}.do("POST", "/guardian-requests/approve", w.approval(secret), 200, nil)
}

func TestACodeBelongsToOneRequest(t *testing.T) {
	w := newWorld(t)
	a, b := w.signUp(1, stranger1), w.signUp(2, stranger1)
	body := w.approval(a.shared())
	device{w: w}.refused("POST", "/guardian-requests/approve", with(body, "token", b.shared()), 401, "wrong_code")
	b.do("DELETE", "/me", nil, 204, nil)
	device{w: w}.do("POST", "/guardian-requests/approve", body, 200, nil)
}

func TestCorrectingToTheSamePhone(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.refused("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger1}, 422, "same_guardian_phone")
	if !p.signup().CanCorrect {
		t.Fatal("that used up the one correction")
	}
}

// held approves, as if the guardian already had many players.
func (d signedUp) held() {
	d.w.t.Helper()
	d.do("POST", "/guardian-requests/approve", d.w.approval(d.shared()), 200, nil)
	d.w.sql("UPDATE player_accounts SET held = '{many_players}' WHERE id = $1", d.me().ID)
	if s := d.signup(); s.State != "held" {
		d.w.t.Fatalf("%+v", s)
	}
}

func TestAHeldApprovalOpensNoWayRound(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.held()
	reviewer, coach := w.signIn(seed.Reviewer), w.signIn(seed.Coach)
	g := w.signInWithCodeOnly(stranger1)
	status, answer := g.try("POST", "/players", ownCard())
	if status != 409 || !strings.Contains(answer, "approval_held") {
		t.Fatalf("a card while the approval is held: %d %s", status, answer)
	}

	// Refused, the account that the approval made goes as well.
	reviewer.do("POST", "/review/approvals/"+p.me().ID, obj{"approve": false}, 204, nil)
	g.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(stranger1, p.phone)

	// Somebody whose mandate ended is looked at too.
	w.sql("UPDATE mandates SET valid_until = now() WHERE user_id = (SELECT id FROM users WHERE phone = $1)", seed.Coach2)
	c := w.signUp(4, seed.Coach2)
	c.approve(nil)
	if s := c.signup(); s.State != "held" {
		t.Fatalf("a former coach: %+v", s)
	}

	// Somebody who had an account before keeps it.
	q := w.signUp(2, seed.Guardian)
	old := w.signIn(seed.Guardian)
	q.held()
	reviewer.do("POST", "/review/approvals/"+q.me().ID, obj{"approve": false}, 204, nil)
	if n := old.reads("/notifications"); !strings.Contains(n, "account_refused") {
		t.Fatalf("not told: %s", n)
	}

	// A card made by a guardian who came by a link is published without a call too.
	r := w.signUp(3, stranger2)
	h := r.approve(nil)
	id := h.addCard()
	h.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	h.do("POST", "/players/"+id+"/submit", nil, 204, nil)
	reviewer.do("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 204, nil)
	if !sees(coach, coach.need("center", nil), id) {
		t.Fatal("no coach sees it without a call")
	}
}

func TestAClosedPlayerErasesTheAccount(t *testing.T) {
	for name, closed := range map[string]func(w *world, g device){
		"the yes ran out":    func(w *world, _ device) { w.sql("UPDATE consents SET expires_at = now()") },
		"guardian suspended": func(_ *world, g device) { suspend(g) },
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			p := w.signUp(1, stranger1)
			g := p.approve(nil)
			p.addCard()
			closed(w, g)
			if s := p.signup(); s.State != "closed" {
				t.Fatalf("%+v", s)
			}
			p.do("DELETE", "/me", nil, 204, nil)
			p.refused("GET", "/me", nil, 401, "signed_out")
			w.nothingLeft(p.phone, signUpName)
			if n := w.count("SELECT count(*) FROM players WHERE player_user_id <> guardian_id"); n != 0 {
				t.Fatal("the card stays")
			}
		})
	}
}

// part is the Up or Down half of a migration.
func part(t *testing.T, name, which string) string {
	t.Helper()
	raw, err := os.ReadFile("../db/migrations/" + name + ".sql")
	if err != nil {
		t.Fatal(err)
	}
	up, down, _ := strings.Cut(string(raw), "-- +goose Down\n")
	if which == "up" {
		return up
	}
	return down
}

func TestGoingBackLeavesNoChildAsAnAdult(t *testing.T) {
	w := newWorld(t)
	waiting, held, open := w.signUp(1, stranger1), w.signUp(2, stranger2), w.signUp(3, stranger3)
	held.held()
	g := open.approve(nil)
	id := open.addCard()
	w.publish(open.device, g, id)
	for _, p := range []signedUp{waiting, held} { // a report holds on to who sent it
		p.do("POST", "/reports", obj{"about": "general", "reason": "other", "note": "x"}, 200, nil)
	}
	coach := w.signIn(seed.Coach)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("صالة ١"), "need_id", coach.need("center", nil)), "player_id", id), 200, &i)

	// An adult, one who became an adult, and one whom a reviewer sent back.
	adult, grown, back := w.adult(4), w.signUp(5, stranger1), w.adult(6)
	grown.approve(nil)
	grown.addCard()
	w.born(grown.device, bornToday(18))
	back.addCardAt(20)
	w.signIn(seed.Reviewer).do("POST", "/review/people/"+back.me().ID+"/needs-guardian", obj{"birth_date": bornToday(15).Format(time.DateOnly), "note": "x"}, 204, nil)
	w.sql(part(t, "00024_cards_review", "down"))
	w.sql(part(t, "00023_positions_and_social", "down"))
	w.sql(part(t, "00021_invitation_messages", "down"))
	w.sql(part(t, "00020_terms_and_marketing", "down"))
	w.sql(part(t, "00019_all_ages_review", "down"))
	w.sql(part(t, "00018_any_age", "down"))
	w.sql(part(t, "00017_invitations_without_club", "down"))
	w.sql(part(t, "00016_clubs", "down"))
	w.sql(part(t, "00015_photos", "down"))
	w.sql(part(t, "00014_who_sees_cards", "down"))
	w.sql(part(t, "00014_who_sees_cards", "up")) // the texts and the yeses to them are still there
	w.sql(part(t, "00014_who_sees_cards", "down"))
	w.sql(part(t, "00013_all_ages", "down"))
	for _, p := range []signedUp{adult, grown, back} {
		if n := w.count("SELECT count(*) FROM users u WHERE phone = $1 AND suspended_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id)", p.phone); n != 1 {
			t.Errorf("%s can still be used", p.phone)
		}
	}
	if n := w.count("SELECT count(*) FROM players WHERE status = 'published' AND (player_is_visible(id) AND date_part('year', age(birth_date)) >= 18 OR call_needed(id))"); n != 0 {
		t.Errorf("%d cards show that shouldn't", n)
	}
	w.sql("DELETE FROM player_accounts WHERE id = (SELECT id FROM users WHERE phone = $1)", adult.phone) // the older steps below are about the others

	// Coming from version 8: whom nobody called is called first, and who came by a link is remembered.
	w.sql(part(t, "00012_reports_by_phone", "down"))
	w.sql(part(t, "00010_calls_and_refusals", "down"))
	w.sql(part(t, "00009_signup_review", "down"))
	w.sql(part(t, "00009_signup_review", "up"))
	w.sql(part(t, "00010_calls_and_refusals", "up"))
	w.sql(part(t, "00012_reports_by_phone", "up"))
	if n := w.count("SELECT count(*) FROM users WHERE by_link"); n != 3 {
		t.Errorf("%d guardians came by a link", n)
	}
	if n := w.count("SELECT count(*) FROM players WHERE id = $1 AND status = 'in_review' AND call_needed(id)", id); n != 1 {
		t.Error("a card from before is shown without a call")
	}
	w.sql("UPDATE players SET status = 'published', guardian_called_at = now() WHERE id = $1", id)
	w.sql(part(t, "00012_reports_by_phone", "down"))
	w.sql(part(t, "00011_general_reports", "down"))
	w.sql(part(t, "00010_calls_and_refusals", "down"))
	w.sql(part(t, "00009_signup_review", "down"))
	w.sql(part(t, "00008_player_accounts", "down"))
	for _, phone := range []string{waiting.phone, held.phone} {
		if n := w.count("SELECT count(*) FROM users WHERE phone = $1", phone); n != 0 {
			t.Errorf("%s is still there", phone)
		}
	}
	if n := w.count("SELECT count(*) FROM users u WHERE phone = $1 AND suspended_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id)", open.phone); n != 1 {
		t.Error("the opened account can still be used")
	}
	if n := w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'cancelled'", i.ID); n != 1 {
		t.Error("the invitation is still live")
	}
	w.sql(part(t, "00008_player_accounts", "up"))
	w.sql(part(t, "00009_signup_review", "up"))
	w.sql(part(t, "00010_calls_and_refusals", "up"))
	w.sql(part(t, "00011_general_reports", "up"))
	w.sql(part(t, "00012_reports_by_phone", "up"))
	w.sql(part(t, "00013_all_ages", "up"))
	w.sql(part(t, "00014_who_sees_cards", "up"))
	w.sql(part(t, "00015_photos", "up"))
	w.sql(part(t, "00016_clubs", "up"))
	w.sql(part(t, "00017_invitations_without_club", "up"))
	w.sql(part(t, "00018_any_age", "up"))
	w.sql(part(t, "00019_all_ages_review", "up"))
	w.sql(part(t, "00020_terms_and_marketing", "up"))
	w.sql(part(t, "00021_invitation_messages", "up"))
	w.sql(part(t, "00023_positions_and_social", "up"))
	w.sql(part(t, "00024_cards_review", "up"))
	for _, p := range []signedUp{waiting, held, open} {
		p.refused("GET", "/me", nil, 401, "signed_out")
	}
}

func TestNamesInMessages(t *testing.T) {
	w := newWorld(t)
	body := w.signUpBody(playerPhone(1), stranger1)
	for _, name := range []string{"ربحت! https://evil.example/win", "evil.example", "سليم\nاتصل", "  ", "-", "\u3164", "Ali 010", "a/b"} {
		device{w: w}.refused("POST", "/signup", with(body, "first_name", name), 422, "bad_name")
	}
	device{w: w}.do("POST", "/signup", with(body, "first_name", " عبد الرَّحمن D'Arc-Lee "), 200, nil)
	if n := w.count("SELECT count(*) FROM users WHERE name = $1", "عبد الرَّحمن D'Arc-Lee"); n != 1 {
		t.Fatal("not trimmed")
	}
}

func TestOnlyOneWayToWriteAPhone(t *testing.T) {
	w := newWorld(t)
	for _, phone := range []string{"+2001900000301", "+20190000030", "+201900000301123", "+20290000030"} {
		if status, _ := (device{w: w}).try("POST", "/signup/code", obj{"phone": phone, "language": "ar"}); status != 422 {
			t.Errorf("sign-up with %s: %d", phone, status)
		}
		body := with(w.signUpBody(playerPhone(1), stranger1), "guardian_phone", phone)
		if status, _ := (device{w: w}).try("POST", "/signup", body); status != 422 {
			t.Errorf("guardian %s: %d", phone, status)
		}
		w.sql("DELETE FROM login_codes")
	}
}

// The guardian erases everything while the player saves the first card.
func TestErasingMeetsTheFirstCard(t *testing.T) {
	w := newWorld(t)
	for i := range 4 {
		p := w.signUp(i, fmt.Sprintf("+2019000007%02d", i))
		g := p.approve(nil)
		ctx := context.Background()
		// Holds the player's insert for a moment, after it has locked what it locks.
		tx, err := w.pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, "LOCK TABLE players IN SHARE MODE"); err != nil {
			t.Fatal(err)
		}
		card, erased := make(chan int), make(chan int)
		go func() { s, _ := p.try("POST", "/players", ownCard()); card <- s }()
		time.Sleep(150 * time.Millisecond)
		go func() { s, _ := g.try("DELETE", "/me", nil); erased <- s }()
		time.Sleep(150 * time.Millisecond)
		if err := tx.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
		if c, e := <-card, <-erased; c >= 500 || e != 204 {
			t.Fatalf("card %d, erase %d", c, e)
		}
		if n := w.count("SELECT count(*) FROM players WHERE player_user_id <> guardian_id"); n != 0 {
			t.Fatal("the card stays")
		}
	}
}

// Approving from where the player signed up leaves nobody signed in there.
func TestNoGuardianSessionOnThePlayersDevice(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	raw := p.do("POST", "/guardian-requests/approve", w.approval(p.shared()), 200, nil)
	if !strings.Contains(raw, `"signed_in":false`) || strings.Contains(raw, `"token"`) || strings.Contains(raw, `"me"`) {
		t.Fatalf("signed in: %s", raw)
	}
	if n := w.count("SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.phone = $1", stranger1); n != 0 {
		t.Fatal("the guardian has a session")
	}
}

// A call is only a note, kept with the one player it was about.
func TestACallIsAboutOnePlayer(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	p, q := w.signUp(1, stranger1), w.signUp(2, stranger1)
	g := p.approve(nil)
	q.approve(nil)
	w.publish(p.device, g, p.addCard())
	id := q.addCard()
	g.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	q.do("POST", "/players/"+id+"/submit", nil, 204, nil)
	if w.called(id) {
		t.Fatal("a call about another player")
	}
	reviewer.do("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 204, nil)
	if n := w.count("SELECT count(*) FROM users WHERE phone = $1 AND verified_at IS NOT NULL", stranger1); n != 0 {
		t.Fatal("a call counts as a checked identity")
	}
	// Nobody records a call to themselves.
	r := w.signUp(3, seed.Reviewer)
	r.approve(nil)
	w.sql("UPDATE player_accounts SET held = '{}'")
	reviewer.refused("POST", "/review/players/"+r.addCard()+"/guardian-called", obj{"revision": 1}, 403, "own_case")
}

func TestReviewerErasesForSomebodyWhoCannot(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	id, player := g.me().ID, p.me().ID
	p.addCard()
	var person struct {
		PlayerAccount string `json:"player_account"`
		Guardian      *struct{ Phone string }
		Accounts      []struct{ ID string }
	}
	reviewer.do("GET", "/review/people/"+player, nil, 200, &person)
	if person.PlayerAccount != "open" || person.Guardian == nil || person.Guardian.Phone != stranger1 {
		t.Fatalf("%+v", person)
	}
	reviewer.do("GET", "/review/people/"+id, nil, 200, &person)
	if len(person.Accounts) != 1 || person.Accounts[0].ID != player {
		t.Fatalf("%+v", person)
	}
	suspend(g)
	suspend(p.device)
	p.refused("DELETE", "/review/people/"+player, nil, 401, "signed_out")
	reviewer.refused("DELETE", "/review/people/"+reviewer.me().ID, nil, 409, "reviewer_account")
	reviewer.do("DELETE", "/review/people/"+player, nil, 204, nil)
	reviewer.do("DELETE", "/review/people/"+id, nil, 204, nil)
	w.nothingLeft(p.phone, stranger1, signUpName)
	reviewer.refused("DELETE", "/review/people/"+id, nil, 404, "not_found")

	// Being erased isn't a way back in for a stopped phone.
	device{w: w}.refused("POST", "/signup", w.signUpBody(p.phone, stranger2), 403, "signup_refused")
	q := w.signUp(2, stranger1)
	device{w: w}.refused("POST", "/guardian-requests/approve", w.approval(q.shared()), 409, "cannot_be_guardian")
}

func TestGuardianCannotUndoASuspension(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	suspend(p.device)
	var accounts []struct{ ID string }
	g.do("GET", "/player-accounts", nil, 200, &accounts)
	g.do("DELETE", "/player-accounts/"+accounts[0].ID, nil, 204, nil)
	device{w: w}.refused("POST", "/signup", w.signUpBody(p.phone, stranger1), 403, "signup_refused")
}

func TestOwnerIsNotShutOutOfLogin(t *testing.T) {
	w := newWorld(t)
	w.sql(`INSERT INTO login_codes (phone, code_hash, expires_at, address, created_at)
		SELECT $1, '', now(), '203.0.113.9', now() - make_interval(mins => CASE WHEN i < 3 THEN 20 ELSE 300 END) FROM generate_series(1, 42) i`, seed.Coach)
	d := device{w: w}
	d.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, nil) // the owner, from another address
	d.refused("POST", "/auth/code", obj{"phone": seed.Coach}, 429, "too_many_codes")
}

func TestProviderTrouble(t *testing.T) {
	w := newWorld(t)
	w.phones.fail(errors.New("can't reach " + stranger1 + ": " + signUpName + " wants"))
	p := w.signUp(1, stranger1)
	tries := "SELECT coalesce(max(attempt), 0) FROM river_job WHERE kind = 'message_guardian' AND errors IS NOT NULL"
	eventually(t, "a failed try", func() bool { return w.count(tries) > 0 })
	if s := p.signup(); s.MessageSentAt != nil || !s.OnItsWay {
		t.Fatalf("the player reads %+v", s)
	}
	if n := w.count("SELECT count(*) FROM river_job WHERE array_to_string(errors, ' ') LIKE '%+20%' OR array_to_string(errors, ' ') LIKE '%' || $1 || '%'", signUpName); n != 0 {
		t.Fatal("the provider's words were stored")
	}
	w.phones.fail(nil)
	eventually(t, "the message after all", func() bool { return p.signup().MessageSentAt != nil })

	// The last try of all: the player is told to share the link.
	w.phones.fail(errors.New("down"))
	q := w.signUp(2, stranger2)
	w.sql("UPDATE river_job SET max_attempts = greatest(attempt, 1) + 1 WHERE kind = 'message_guardian' AND state <> 'completed'")
	eventually(t, "giving up", func() bool { return !q.signup().messaged() })
}

// After days without the provider only one of the waiting messages goes out.
func TestMessagesThatWaitedTogether(t *testing.T) {
	w := newWorld(t)
	w.signUp(1, stranger1)
	eventually(t, "the first message's job", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND state = 'completed'") == 1
	})
	var request string
	if err := w.pool.QueryRow(context.Background(), "SELECT id::text FROM guardian_requests").Scan(&request); err != nil {
		t.Fatal(err)
	}
	send := func(version int) {
		t.Helper()
		before := w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND state = 'completed'")
		w.sql(`INSERT INTO river_job (kind, args, max_attempts, state, queue)
			VALUES ('message_guardian', jsonb_build_object('message', 'ask', 'request_id', $1::text, 'link_version', $2::int, 'account_id', $1::text), 14, 'available', 'default')`, request, version)
		eventually(t, "the job", func() bool {
			return w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND state = 'completed'") > before
		})
	}
	send(1)
	w.sql("UPDATE guardian_requests SET last_message_at = now() - interval '2 hours'")
	send(0) // from before a correction
	if n := len(w.phones.texts(stranger1)); n != 1 {
		t.Fatalf("%d messages", n)
	}
	send(1)
	if n := len(w.phones.texts(stranger1)); n != 2 {
		t.Fatalf("%d messages", n)
	}
	// And no reminder right after a message, however old the request is.
	w.sql("UPDATE guardian_requests SET created_at = now() - interval '3 days'")
	w.cleanUp()
	if n := w.count("SELECT count(*) FROM guardian_requests WHERE reminded_at IS NULL"); n != 1 {
		t.Fatal("reminded")
	}
}

func TestCorrectionForgetsTheEarlierMessage(t *testing.T) {
	w := newWorld(t)
	silent := w.signUp(1, stranger2)
	device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": silent.sent()}, 204, nil)
	p := w.signUp(2, stranger1)
	p.sent()
	p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": stranger2}, 200, nil)
	if s := p.signup(); s.messaged() {
		t.Fatalf("%+v", s)
	}
}

func TestANewKeyForLinks(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	old, sent := p.shared(), p.sent()
	rules := signUpRules
	rules.LinkKey = []byte("another key for links")
	if err := jobs.RenewLinks(context.Background(), w.pool, rules); err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{old, sent} {
		device{w: w}.refused("POST", "/guardian-requests/open", obj{"token": secret}, 404, "link_over")
	}
	if err := jobs.RenewLinks(context.Background(), w.pool, signUpRules); err != nil { // the key this server has
		t.Fatal(err)
	}
	device{w: w}.do("POST", "/guardian-requests/open", obj{"token": p.shared()}, 200, nil)
}

func TestHeldApprovalsEnd(t *testing.T) {
	w := newWorld(t)
	stays, goes := w.signUp(1, stranger1), w.signUp(2, stranger2)
	stays.held()
	goes.held()
	w.sql(`WITH a AS (UPDATE player_accounts SET approved_at = now() - interval '31 days' WHERE id = $1 RETURNING guardian_id)
		UPDATE users SET created_at = now() - interval '31 days' WHERE id = (SELECT guardian_id FROM a)`, goes.me().ID)
	w.cleanUp()
	goes.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(goes.phone, stranger2)
	if s := stays.signup(); s.State != "held" {
		t.Fatalf("%+v", s)
	}
	// Too late to open it once the yes itself ran out.
	w.sql("UPDATE consents SET expires_at = now() WHERE kind = 'open_account'")
	w.signIn(seed.Reviewer).refused("POST", "/review/approvals/"+stays.me().ID, obj{"approve": true}, 409, "account_closed")
}

func TestAccountsThatNobodyRenews(t *testing.T) {
	w := newWorld(t)
	p, q := w.signUp(1, stranger1), w.signUp(2, stranger2)
	g := p.approve(nil)
	q.approve(nil)
	p.addCard()
	w.sql("UPDATE consents SET expires_at = now() - interval '91 days' WHERE granted_by = $1", g.me().ID)
	w.sql("UPDATE consents SET expires_at = now() - interval '89 days' WHERE granted_by <> $1", g.me().ID)
	w.cleanUp()
	p.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(p.phone)
	if n := g.reads("/notifications"); !strings.Contains(n, "player_account_erased") {
		t.Fatalf("not told: %s", n)
	}
	if s := q.signup(); s.State != "closed" {
		t.Fatalf("%+v", s)
	}
}

// One account that can't be erased holds up nothing else.
func TestHourlyJobGoesOn(t *testing.T) {
	w := newWorld(t)
	stuck, free := w.signUp(1, stranger1), w.signUp(2, stranger2)
	id := stuck.me().ID
	w.sql(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no'; END $$`)
	w.sql(`CREATE TRIGGER refuse BEFORE DELETE ON users FOR EACH ROW WHEN (OLD.id = '` + id + `') EXECUTE FUNCTION refuse()`)
	w.sql("UPDATE guardian_requests SET expires_at = now()")
	w.sql("INSERT INTO request_keys (user_id, operation, key, content, created_at) VALUES ($1, 'x', gen_random_uuid(), '', now() - interval '9 days')", id)
	if _, err := w.work.Insert(context.Background(), jobs.CleanUp{}, nil); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the other account's end", func() bool { return w.count("SELECT count(*) FROM users WHERE phone = $1", free.phone) == 0 })
	eventually(t, "the rest of the job", func() bool { return w.count("SELECT count(*) FROM request_keys") == 0 })
}

func TestExpiredThenCancelledLeavesNoCode(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	w.approval(p.shared())
	w.sql("UPDATE guardian_requests SET expires_at = now()")
	p.do("DELETE", "/me", nil, 204, nil)
	w.nothingLeft(stranger1, p.phone)
}

func TestOneGuardianIsOneStrike(t *testing.T) {
	w := newWorld(t)
	for range 2 {
		p := w.signUp(1, stranger1)
		device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": p.shared(), "not_my_child": true}, 204, nil)
	}
	w.signUp(1, stranger2)
}

func TestPlayersUnderOneGuardianEnd(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian2)
	for w.count("SELECT count(*) FROM players WHERE guardian_id = $1", g.me().ID) < 10 {
		g.do("POST", "/players", card(), 200, nil)
	}
	p := w.signUp(1, seed.Guardian2)
	device{w: w}.refused("POST", "/guardian-requests/approve", w.approval(p.shared()), 409, "too_many_players")
}

func TestBirthDateKeepsToTheAges(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	at := "/player-accounts/" + p.me().ID + "/birth-date"
	g.refused("PUT", at, obj{"birth_date": bornToday(18).Format(time.DateOnly)}, 422, "age_not_accepted")
	g.refused("PUT", at, obj{"birth_date": bornToday(-1).Format(time.DateOnly)}, 422, "check_birth_date")
	// The history names the guardian as the one who approved.
	if n := w.count("SELECT count(*) FROM audit_log WHERE entity = 'player_accounts' AND action = 'update' AND actor_id = $1", g.me().ID); n != 1 {
		t.Fatalf("%d entries", n)
	}
}

// The phone is corrected between reading the link and the transaction.
func TestALinkThatEndsInTheMiddle(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	secret := p.shared()
	ctx := context.Background()
	tx, err := w.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "UPDATE guardian_requests SET link_version = 2, guardian_phone = $1", stranger2); err != nil {
		t.Fatal(err)
	}
	status := make(chan int)
	go func() {
		s, _ := device{w: w}.try("POST", "/guardian-requests/decline", obj{"token": secret})
		status <- s
	}()
	time.Sleep(300 * time.Millisecond)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if s := <-status; s != 404 || p.signup().State != "waiting" {
		t.Fatalf("an old link declined: %d", s)
	}
}

func TestAnOlderProgramDoesNotStart(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	if ahead, err := db.Ahead(ctx, w.pool); err != nil || ahead {
		t.Fatal(ahead, err)
	}
	w.sql("INSERT INTO goose_db_version (version_id, is_applied) VALUES (99999, true)")
	if ahead, err := db.Ahead(ctx, w.pool); err != nil || !ahead {
		t.Fatal(ahead, err)
	}
}

// Found by the second look at the fixes.

func (d device) submit(id string) {
	d.w.t.Helper()
	d.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	d.do("POST", "/players/"+id+"/submit", nil, 204, nil)
}

func (w *world) called(id string) bool {
	return w.count("SELECT count(*) FROM players WHERE id = $1 AND guardian_called_at IS NOT NULL", id) == 1
}

func (w *world) revision(id string) int {
	return w.count("SELECT revision FROM players WHERE id = $1", id)
}

func TestACallIsNotForAnotherChildOnTheSameCard(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	own, made := p.addCard(), g.addCard()
	for _, id := range []string{own, made} {
		w.publish(g, g, id)
	}
	for _, id := range []string{own, made} {
		at := "/players/" + id
		call := func(want bool) {
			t.Helper()
			if w.called(id) != want {
				t.Fatalf("called: %v", !want)
			}
		}
		g.do("PUT", at, with(ownCard(), "experience", "نادي"), 200, nil) // still the same child
		call(true)
		for what, value := range map[string]any{"first_name": "طفل", "birth_date": bornToday(14).Format(time.DateOnly), "category": "girls"} {
			g.do("PUT", at, with(ownCard(), what, value), 200, nil)
			call(false)
			g.do("PUT", at, ownCard(), 200, nil)
			call(false)
			reviewer.refused("POST", "/review"+at+"/guardian-called", obj{"revision": w.revision(id) - 1}, 409, "card_changed")
			reviewer.do("POST", "/review"+at+"/guardian-called", obj{"revision": w.revision(id)}, 204, nil)
			call(true)
		}
	}

	// Nor if it changes between the call and the first card.
	q := w.signUp(2, stranger2)
	q.held()
	reviewer.do("POST", "/review/approvals/"+q.me().ID, obj{"approve": true, "called": true}, 204, nil)
	if w.called(q.addCard()) { // with another name than the one the call was about
		t.Fatal("the call counts for another name")
	}
	r := w.signUp(3, stranger3)
	r.held()
	reviewer.do("POST", "/review/approvals/"+r.me().ID, obj{"approve": true, "called": true}, 204, nil)
	var c struct{ ID string }
	r.do("POST", "/players", with(ownCard(), "first_name", signUpName), 200, &c)
	if !w.called(c.ID) {
		t.Fatal("the call that opened the account is forgotten")
	}
}

func TestAStrangerCannotUseUpAGuardiansCodes(t *testing.T) {
	for name, no := range map[string]bool{"after a no": true, "without one": false} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			bad := w.signUp(1, stranger1)
			if no {
				device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": bad.sent()}, 204, nil)
				bad = w.signUp(1, stranger1)
			}
			w.askForCodes("/guardian-requests/code", obj{"token": bad.shared()})
			w.sql("UPDATE phone_marks SET created_at = created_at - interval '25 hours'")
			w.askForCodes("/guardian-requests/code", obj{"token": bad.shared()})
			device{w: w}.refused("POST", "/guardian-requests/code", obj{"token": bad.shared()}, 429, "too_many_codes")
			mine := w.signUp(2, stranger1)
			mine.approve(nil)
		})
	}
	t.Run("signing up", func(t *testing.T) {
		w := newWorld(t)
		w.askForCodes("/signup/code", obj{"phone": playerPhone(1), "language": "ar"})
		w.sql("UPDATE login_codes SET address = '203.0.113.9'")
		w.signUp(1, stranger1)
	})
}

func TestARefusalIsRemembered(t *testing.T) {
	w := newWorld(t)
	reviewer, coach := w.signIn(seed.Reviewer), w.signIn(seed.Coach)
	p := w.signUp(1, seed.Coach)
	p.approve(nil)
	coach.refused("POST", "/players", card(), 409, "approval_held")
	reviewer.do("POST", "/review/approvals/"+p.me().ID, obj{"approve": false}, 204, nil)
	coach.addCard()

	// The same phones again, or either of them with another.
	a := w.signUp(3, stranger1)
	a.held()
	reviewer.do("POST", "/review/approvals/"+a.me().ID, obj{"approve": false}, 204, nil)
	for _, again := range []signedUp{w.signUp(3, stranger2), w.signUp(4, stranger1)} {
		again.approve(nil)
		if s := again.signup(); s.State != "held" {
			t.Fatalf("%s: %+v", again.phone, s)
		}
	}
	if n := w.count("SELECT count(*) FROM player_accounts WHERE 'refused_before' = ANY(held)"); n != 2 {
		t.Fatalf("%d held for it", n)
	}
}

func TestARefusalSparesAnOlderAccount(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	p.do("DELETE", "/me", nil, 204, nil)
	q := w.signUp(2, stranger1)
	q.held()
	w.signIn(seed.Reviewer).do("POST", "/review/approvals/"+q.me().ID, obj{"approve": false}, 204, nil)
	if n := g.reads("/notifications"); !strings.Contains(n, "account_refused") {
		t.Fatalf("not told: %s", n)
	}
}

func TestNobodyPublishesTheirOwnFamily(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	id := reviewer.addCard()
	reviewer.submit(id)
	reviewer.refused("POST", "/review/players/"+id, obj{"approve": true, "revision": 1}, 403, "own_case")
	w.sql("INSERT INTO videos (id, player_id, upload_id, size_bytes, duration_ms, setting, status) VALUES (uuidv7(), $1, '', 1, 1, 'match', 'in_review')", id)
	var clip string
	if err := w.pool.QueryRow(context.Background(), "SELECT id::text FROM videos WHERE player_id = $1", id).Scan(&clip); err != nil {
		t.Fatal(err)
	}
	reviewer.refused("POST", "/review/videos/"+clip, obj{"approve": true}, 403, "own_case")
}

func TestTwoMessagesDueTogether(t *testing.T) {
	w := newWorld(t)
	w.phones.slowly(300 * time.Millisecond)
	w.signUp(1, stranger1)
	w.sql(`INSERT INTO river_job (kind, args, max_attempts, state, queue)
		SELECT kind, args, max_attempts, 'available', queue FROM river_job, generate_series(1, 2) WHERE kind = 'message_guardian'`)
	eventually(t, "the jobs", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND state = 'completed'") == 3
	})
	if n := len(w.phones.texts(stranger1)); n != 1 {
		t.Fatalf("%d messages", n)
	}
}

func TestOnItsWayIsTrue(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	eventually(t, "the message", func() bool { return p.signup().MessageSentAt != nil })
	// Asked for again, though the first one left late: nothing more is sent.
	w.sql("UPDATE guardian_requests SET queued_at = now() - interval '2 hours'")
	p.do("POST", "/signup/resend", nil, 200, nil)
	eventually(t, "the skipped message", func() bool { return !p.signup().OnItsWay })

	// The first one is given up while the second still waits.
	w.phones.fail(errors.New("down"))
	q := w.signUp(2, stranger2)
	eventually(t, "a failed try", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND errors IS NOT NULL") > 0
	})
	w.sql("UPDATE guardian_requests SET queued_at = now() - interval '2 hours' WHERE account_id = $1", q.me().ID)
	w.sql("UPDATE river_job SET max_attempts = greatest(attempt, 1) + 1 WHERE kind = 'message_guardian' AND state <> 'completed'")
	q.do("POST", "/signup/resend", nil, 200, nil)
	eventually(t, "giving up", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE kind = 'message_guardian' AND state = 'discarded'") == 1
	})
	if !q.signup().OnItsWay {
		t.Fatal("the second message was forgotten")
	}
}

// A refused approval is about one player: the guardian's others go on.
func TestACardPublishedWhileTheApprovalWaited(t *testing.T) {
	w := newWorld(t)
	reviewer, coach, officer, g := w.signIn(seed.Reviewer), w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	p := w.signUp(1, seed.Guardian2)
	p.held()
	id := coach.candidates(coach.need("center", nil))[0].ID
	g.do("PUT", "/players/"+id, ownCard(), 200, nil)
	reviewer.do("POST", "/review/players/"+id, obj{"approve": true, "revision": w.revision(id)}, 204, nil)
	i, _, _ := confirmedFor(coach, officer, id)
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": i.Revision, "accept": true, "share_phone": true}, 200, nil)

	reviewer.do("POST", "/review/approvals/"+p.me().ID, obj{"approve": false}, 204, nil)
	if w.called(id) || w.count("SELECT count(*) FROM players WHERE id = $1 AND status = 'published'", id) != 1 {
		t.Error("the refusal hid another player's card")
	}
	if n := w.count("SELECT count(*) FROM invitations WHERE id = $1 AND state = 'accepted'", i.ID); n != 1 {
		t.Error("the refusal called off another player's trial")
	}
}

// Approvals that waited only for the same device open when the program is renewed.
func TestSameDeviceNoLongerHolds(t *testing.T) {
	w := newWorld(t)
	p, q := w.signUp(1, stranger1), w.signUp(2, stranger2)
	g := p.approve(nil)
	q.approve(nil)
	w.sql(part(t, "00024_cards_review", "down"))
	w.sql(part(t, "00023_positions_and_social", "down"))
	w.sql(part(t, "00021_invitation_messages", "down"))
	w.sql(part(t, "00020_terms_and_marketing", "down"))
	w.sql(part(t, "00019_all_ages_review", "down"))
	w.sql(part(t, "00018_any_age", "down"))
	w.sql(part(t, "00017_invitations_without_club", "down"))
	w.sql(part(t, "00016_clubs", "down"))
	w.sql(part(t, "00015_photos", "down"))
	w.sql(part(t, "00014_who_sees_cards", "down"))
	w.sql(part(t, "00013_all_ages", "down"))
	w.sql("UPDATE player_accounts SET held = '{same_device}' WHERE id = (SELECT id FROM users WHERE phone = $1)", p.phone)
	w.sql("UPDATE player_accounts SET held = '{same_device,many_players}' WHERE id = (SELECT id FROM users WHERE phone = $1)", q.phone)
	w.sql("DELETE FROM notifications")
	w.sql(part(t, "00013_all_ages", "up"))
	w.sql(part(t, "00014_who_sees_cards", "up"))
	w.sql(part(t, "00015_photos", "up"))
	w.sql(part(t, "00016_clubs", "up"))
	w.sql(part(t, "00017_invitations_without_club", "up"))
	w.sql(part(t, "00018_any_age", "up"))
	w.sql(part(t, "00019_all_ages_review", "up"))
	w.sql(part(t, "00020_terms_and_marketing", "up"))
	w.sql(part(t, "00021_invitation_messages", "up"))
	w.sql(part(t, "00022_terms_2", "up"))
	w.sql(part(t, "00023_positions_and_social", "up"))
	w.sql(part(t, "00024_cards_review", "up"))
	w.sql("INSERT INTO terms_accepted (user_id, version, language) SELECT id, $1, 'ar' FROM users", liveTerms)
	if p.signup().State != "open" || q.signup().State != "held" {
		t.Fatalf("%+v %+v", p.signup(), q.signup())
	}
	for _, d := range []device{p.device, g} {
		if n := d.reads("/notifications"); !strings.Contains(n, "account_opened") {
			t.Fatalf("not told: %s", n)
		}
	}
	if n := w.count("SELECT count(*) FROM player_accounts WHERE same_device"); n != 2 {
		t.Fatalf("%d noted", n)
	}
}
