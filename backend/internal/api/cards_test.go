package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"uuid"

	"scouting/internal/db"
	"scouting/internal/seed"
)

type cardPage struct {
	Cards []struct {
		ID        string
		FirstName string `json:"first_name"`
		HeightCm  *int   `json:"height_cm"`
		WeightKg  *int   `json:"weight_kg"`
		Age       int
		Clips     int
		ClipsMs   int `json:"clips_ms"`
	}
	Next string
}

func (d device) cards(query string) (ids []string) {
	d.w.t.Helper()
	var p cardPage
	d.do("GET", "/cards"+query, nil, 200, &p)
	for _, c := range p.Cards {
		ids = append(ids, c.ID)
	}
	return ids
}

func (d device) access() string {
	d.w.t.Helper()
	var m struct{ Cards string }
	d.do("GET", "/me", nil, 200, &m)
	return m.Cards
}

// seesCard checks that the list, the card, its clip and a report all say the same.
func (d device) seesCard(player, video string, want bool) {
	d.w.t.Helper()
	if got := slices.Contains(d.cards("?position=center"), player); got != want {
		d.w.t.Fatalf("in the list: %t", got)
	}
	status := map[bool]int{true: 200, false: 404}[want]
	d.do("GET", "/cards/"+player, nil, status, nil)
	d.do("GET", "/videos/"+video+"/link", nil, status, nil)
	if !want {
		d.refused("POST", "/reports", obj{"about": "player_card", "reason": "other", "player_id": player}, 404, "not_found")
	}
}

func allow(reviewer, d device, yes bool) {
	d.w.t.Helper()
	reviewer.do("PUT", "/review/people/"+d.me().ID+"/cards", obj{"allow": yes}, 204, nil)
}

// shownChild is a player under 18 with a published card that holds one clip.
func (w *world) shownChild(n int, guardian string) (p signedUp, g device, card, video string) {
	w.t.Helper()
	p = w.signUp(n, guardian)
	g = p.approve(nil)
	card = p.addCard()
	w.publish(p.device, g, card)
	return p, g, card, w.approvedClip(card)
}

func TestWhoSeesCards(t *testing.T) {
	w := newWorld(t)
	_, g, card, video := w.shownChild(1, stranger1)

	// Another player under 18, with a guardian's yes.
	q := w.signUp(2, stranger2)
	nothing := func(d device, code string) {
		t.Helper()
		for _, path := range []string{"/cards", "/cards/" + card, "/videos/" + video + "/link"} {
			var p struct{ Code string }
			d.do("GET", path, nil, map[bool]int{true: 401, false: 403}[code == "signed_out"], &p)
			if p.Code != code {
				t.Fatalf("%s: %s", path, p.Code)
			}
		}
	}
	nothing(device{w: w}, "signed_out")
	nothing(q.device, "guardian_approval_needed")
	g2 := q.approve(nil)
	q.seesCard(card, video, true)
	w.sql("UPDATE player_accounts SET held = '{many_players}' WHERE id = $1", q.me().ID)
	nothing(q.device, "guardian_approval_needed")
	w.sql("UPDATE player_accounts SET held = '{}' WHERE id = $1", q.me().ID)
	w.sql("UPDATE consents SET expires_at = now() WHERE account_id = $1", q.me().ID)
	nothing(q.device, "account_closed")
	w.sql("UPDATE consents SET expires_at = now() + interval '1 day' WHERE account_id = $1", q.me().ID)
	q.seesCard(card, video, true)

	// Adults wait for a reviewer, and see their own family's cards meanwhile.
	g2.seesCard(card, video, false)
	if g2.access() != "needs_check" || q.access() != "open" {
		t.Fatal("/me says something else")
	}
	g.seesCard(card, video, true)
	if got := g.cards(""); len(got) != 1 {
		t.Fatalf("an unchecked guardian sees %v", got)
	}
	a := w.adult(3)
	a.seesCard(card, video, false)
	reviewer := w.signIn(seed.Reviewer)
	var queue struct {
		Adults []struct{ ID, Cards string } `json:"adults_to_check"`
	}
	waits := func(d device) bool {
		reviewer.do("GET", "/review/queue", nil, 200, &queue)
		return slices.ContainsFunc(queue.Adults, func(p struct{ ID, Cards string }) bool { return p.ID == d.me().ID && p.Cards == "needs_check" })
	}
	if !waits(a.device) || !waits(g2) || waits(q.device) {
		t.Fatalf("%+v", queue.Adults)
	}
	allow(reviewer, a.device, true)
	a.seesCard(card, video, true)
	if waits(a.device) || w.count("SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = 'cards_opened'", a.me().ID) != 1 {
		t.Fatal("after the yes")
	}
	allow(reviewer, a.device, false)
	a.seesCard(card, video, false)
	if a.access() != "shut" || waits(a.device) {
		t.Fatal("after the no")
	}
	allow(reviewer, q.device, false)
	q.seesCard(card, video, false)
	allow(reviewer, q.device, true)
	q.seesCard(card, video, true)
	reviewer.refused("PUT", "/review/people/"+reviewer.me().ID+"/cards", obj{"allow": true}, 409, "own_account")

	// Verified coaches and officers need no yes, while they have a mandate.
	officer := w.signIn(seed.Officer)
	officer.seesCard(card, video, true)
	w.sql("UPDATE mandates SET revoked_at = now() WHERE user_id = $1", officer.me().ID)
	officer.seesCard(card, video, false)

	suspend(q.device)
	nothing(q.device, "signed_out")
	// A yes for a child doesn't last beyond the birthday.
	r := w.signUp(4, "+201900000244")
	r.approve(nil)
	allow(reviewer, r.device, true)
	w.born(r.device, bornToday(18))
	nothing(r.device, "account_closed")
	r.do("POST", "/signup/agree", obj{"version": 2, "language": "ar", "terms_version": liveTerms}, 200, nil)
	r.seesCard(card, video, false)
	// And an adult's yes doesn't last when they turn out to be a child.
	allow(reviewer, r.device, true)
	r.seesCard(card, video, true)
	reviewer.do("POST", "/review/people/"+r.me().ID+"/needs-guardian", obj{"birth_date": day(bornToday(15)), "note": "قال سنه"}, 204, nil)
	if w.count("SELECT count(*) FROM users WHERE id = $1 AND may_see_cards IS NULL", r.me().ID) != 1 {
		t.Fatal("the yes stayed")
	}
}

func TestACardGoesAtOnce(t *testing.T) {
	w := newWorld(t)
	p, g, card, video := w.shownChild(1, stranger1)
	viewer, coach := w.signIn(seed.Adult), w.signIn(seed.Coach)
	need := coach.need("center", nil)
	viewer.seesCard(card, video, true)

	shown := func(d device) string {
		t.Helper()
		var p struct {
			ShownTo string `json:"shown_to"`
		}
		d.do("GET", "/players/"+card, nil, 200, &p)
		return p.ShownTo
	}
	// A yes to the old text is for coaches only.
	w.sql("UPDATE consents SET version = 1 WHERE player_id = $1", card)
	viewer.seesCard(card, video, false)
	w.signIn(seed.Coach2).seesCard(card, video, false) // has no need that shows it
	if !sees(coach, need, card) || shown(g) != "coaches" {
		t.Fatal("coaches keep the card by the old rule")
	}
	coach.do("GET", "/videos/"+video+"/link", nil, 200, nil)
	coach.do("GET", "/cards/"+card, nil, 200, nil)
	g.do("POST", "/players/"+card+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	viewer.seesCard(card, video, true)
	if shown(p.device) != "everyone" {
		t.Fatal(shown(p.device))
	}

	// A block holds for any account, also for the person's child.
	child := w.signUp(2, stranger2)
	parent := child.approve(nil)
	child.seesCard(card, video, true)
	w.sql("INSERT INTO blocks (guardian_id, coach_id) VALUES ($1, $2), ($1, $3)", g.me().ID, viewer.me().ID, parent.me().ID)
	viewer.seesCard(card, video, false)
	child.seesCard(card, video, false)
	w.sql("DELETE FROM blocks")
	officer := w.signIn(seed.Officer)
	officer.seesCard(card, video, true)
	w.sql("INSERT INTO blocks (guardian_id, club_id) SELECT $1, club_id FROM mandates WHERE user_id = $2", g.me().ID, officer.me().ID)
	officer.seesCard(card, video, false)
	w.sql("DELETE FROM blocks")

	// An edit, a clip that isn't approved, and the 18th birthday.
	w.sql("UPDATE videos SET status = 'in_review' WHERE id = $1", video)
	viewer.refused("GET", "/videos/"+video+"/link", nil, 404, "not_found")
	w.sql("UPDATE videos SET status = 'approved' WHERE id = $1", video)
	w.sql("UPDATE players SET status = 'in_review' WHERE id = $1", card)
	viewer.seesCard(card, video, false)
	w.sql("UPDATE players SET status = 'published' WHERE id = $1", card)
	birth := bornToday(15)
	w.born(p.device, bornToday(18))
	viewer.seesCard(card, video, false)
	w.born(p.device, birth)
	viewer.seesCard(card, video, true)
	suspend(g)
	viewer.seesCard(card, video, false)
	w.sql("UPDATE users SET suspended_at = NULL")
	viewer.seesCard(card, video, true)
	g = w.signIn(stranger1)
	g.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	if slices.Contains(viewer.cards(""), card) {
		t.Fatal("still in the list")
	}
	viewer.refused("GET", "/cards/"+card, nil, 404, "not_found")
}

func TestWhatACardSays(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	g := p.approve(nil)
	secret := "سرلايظهر"
	body := ownCard()
	for k, v := range (obj{"first_name": "أنس", "weight_kg": 71, "height_measured_on": "2026-11-09", "dominant_hand": "left", "strengths": []string{"تمرير"},
		"travel": secret, "training_days": []string{"sat"}, "improving": secret, "stats": secret}) {
		body[k] = v
	}
	var made struct{ ID string }
	p.do("POST", "/players", body, 200, &made)
	w.publish(p.device, g, made.ID)
	video := w.approvedClip(made.ID)
	w.sql("UPDATE videos SET recorded_on = '2026-10-10', failure = $2 WHERE id = $1", video, secret)
	viewer, coach := w.signIn(seed.Adult), w.signIn(seed.Coach)

	birth, _ := body["birth_date"].(string)
	for _, raw := range []string{viewer.reads("/cards"), viewer.reads("/cards/" + made.ID), coach.reads("/cards/" + made.ID)} {
		for _, never := range []string{secret, birth, p.phone, stranger1, g.me().ID, p.me().ID, "birth", "guardian", "training_days", "travel", "review", "revision",
			"consent", "account", "2026-11-09", "2026-10-10", "invit", "total"} {
			if strings.Contains(raw, never) {
				t.Fatalf("%q is in %s", never, raw)
			}
		}
	}
	var got map[string]any
	if err := json.Unmarshal([]byte(viewer.reads("/cards/"+made.ID)), &got); err != nil {
		t.Fatal(err)
	}
	if got["weight_kg"] != 71.0 || got["height_measured_in"] != "2026-11" || got["clips"] != 1.0 || got["clips_ms"] != 1000.0 || got["mine"] != false || got["age"] != 15.0 {
		t.Fatalf("%v", got)
	}
	// Where and when is for a coach whose need fits.
	coach.need("center", nil)
	if raw := coach.reads("/cards/" + made.ID); !strings.Contains(raw, secret) || !strings.Contains(raw, `"sat"`) {
		t.Fatal(raw)
	}
	if raw := viewer.reads("/cards/" + made.ID); strings.Contains(raw, secret) {
		t.Fatal(raw)
	}
	// Nothing keeps a copy, and no search engine lists it.
	req, err := http.NewRequest("GET", w.url+"/v1/cards/"+made.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+viewer.token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.Header.Get("Cache-Control") != "no-store" || !strings.Contains(res.Header.Get("X-Robots-Tag"), "noindex") {
		t.Fatalf("%v", res.Header)
	}
	p.refused("PUT", "/players/"+made.ID, with(body, "weight_kg", 900), 422, "invalid_request")
}

func TestSearchingCards(t *testing.T) {
	w := newWorld(t)
	viewer := w.signIn(seed.Adult)
	count := func(query string, want int) {
		t.Helper()
		if got := viewer.cards(query); len(got) != want {
			t.Fatalf("%s: %d, want %d", query, len(got), want)
		}
	}
	count("", 12) // the seed's players
	count("?position=center", 4)
	count("?position=center&min_age=18", 1)
	count("?max_age=14", 2)
	count("?min_height_cm=190", 5) // with the one whose height isn't known, as in a need
	count("?category=girls", 0)
	count("?governorate="+url.QueryEscape("إسكندرية"), 6)
	count("?name="+url.QueryEscape("ادم"), 1) // typed without the hamza
	count("?name="+url.QueryEscape("%"), 0)
	w.sql("UPDATE players SET other_positions = '{center}', dominant_hand = 'left' WHERE first_name = 'سيف'")
	count("?position=center", 5)
	count("?dominant_hand=left", 1)

	// Pages, newest first, without a word on how many there are.
	w.sql(`INSERT INTO players (guardian_id, first_name, birth_date, category, position, experience, registration, governorate, travel, training_days, strengths, improving, stats, source, status)
		SELECT guardian_id, 'عدد' || n, birth_date, category, position, experience, registration, governorate, travel, training_days, strengths, improving, stats, source, 'published'
		FROM players, generate_series(1, 15) n WHERE first_name = 'سيف'`)
	w.sql(`INSERT INTO consents (player_id, kind, version, granted_by, expires_at, language)
		SELECT id, 'show_profile', 3, guardian_id, now() + interval '1 day', 'ar' FROM players WHERE first_name LIKE 'عدد%'`)
	var first, second cardPage
	viewer.do("GET", "/cards", nil, 200, &first)
	viewer.do("GET", "/cards?before="+first.Next, nil, 200, &second)
	if len(first.Cards) != 20 || len(second.Cards) != 7 || second.Next != "" || first.Cards[19].ID <= second.Cards[0].ID {
		t.Fatalf("%d and %d", len(first.Cards), len(second.Cards))
	}
	viewer.refused("GET", "/cards?before=x", nil, 422, "invalid_request")
	for range 150 {
		if status, _ := viewer.try("GET", "/cards?position=center", nil); status == 429 {
			w.signIn(seed.Coach).cards("") // the others go on
			return
		}
	}
	t.Fatal("a program can walk through everybody")
}

func TestCardsInOneDay(t *testing.T) {
	w := newWorld(t) // 5 a day
	viewer, reviewer := w.signIn(seed.Adult), w.signIn(seed.Reviewer)
	var own string
	if err := w.pool.QueryRow(context.Background(), "SELECT id::text FROM players WHERE player_user_id = $1", viewer.me().ID).Scan(&own); err != nil {
		t.Fatal(err)
	}
	ids := slices.DeleteFunc(viewer.cards(""), func(id string) bool { return id == own })
	done := make(chan int)
	for _, id := range ids { // at the same moment
		go func() { s, _ := viewer.try("GET", "/cards/"+id, nil); done <- s }()
	}
	opened := 0
	for range ids {
		if s := <-done; s == 200 {
			opened++
		} else if s != 429 {
			t.Errorf("status %d", s)
		}
	}
	if opened != 5 {
		t.Fatalf("opened %d", opened)
	}
	viewer.do("GET", "/cards/"+own, nil, 200, nil) // one's own doesn't count
	again := ""
	if err := w.pool.QueryRow(context.Background(), "SELECT player_id::text FROM card_views LIMIT 1").Scan(&again); err != nil {
		t.Fatal(err)
	}
	viewer.do("GET", "/cards/"+again, nil, 200, nil)
	if n := w.count("SELECT count(*) FROM card_views"); n != 5 {
		t.Fatalf("%d rows", n)
	}
	for _, id := range []string{again, viewer.me().ID} {
		if raw := reviewer.reads("/review/history/" + id); !strings.Contains(raw, `"action":"open"`) || !strings.Contains(raw, again) {
			t.Fatal(raw)
		}
	}
	w.sql("UPDATE card_views SET day = day - 1, at = at - interval '1 day'")
	viewer.do("GET", "/cards/"+ids[0], nil, 200, nil)
	w.sql("UPDATE card_views SET at = now() - interval '366 days'")
	if err := db.New(w.pool).DeleteOldCardViews(context.Background(), 365); err != nil || w.count("SELECT count(*) FROM card_views") != 0 {
		t.Fatal("old rows are kept for ever", err)
	}
}

func TestWithoutTheCheckOfAdults(t *testing.T) {
	w := newWorld(t)
	a := w.adult(1)
	for check, want := range map[bool]string{true: "needs_check", false: "open"} {
		got, err := db.New(w.pool).CardsAccess(context.Background(), db.CardsAccessParams{Viewer: uuid.MustParse(a.me().ID), AdultsNeedCheck: check})
		if err != nil || got != want {
			t.Fatalf("check %t: %s %v", check, got, err)
		}
	}
}

func TestClubsPlayedFor(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	viewer, coach, reviewer := w.signIn(seed.Adult), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	need := coach.need("center", nil)
	club := func(name string, from, to any) obj {
		c := obj{"name": name, "from_year": from, "team": "تحت ١٤", "achievements": "بطولة المنطقة"}
		if to != nil {
			c["to_year"] = to
		}
		return c
	}
	change := func(clubs ...obj) obj { return with(ownCard(), "clubs", append([]obj{}, clubs...)) }
	for _, bad := range []obj{club("نادي", 2024, 2023), club("نادي", 2099, nil), club("نادي", 2020, 2099), club("  ", 2020, nil)} {
		p.refused("PUT", "/players/"+card, change(bad), 422, "bad_clubs")
	}
	many := make([]obj, 11)
	for i := range many {
		many[i] = club("نادي", 2020, nil)
	}
	p.refused("PUT", "/players/"+card, change(many...), 422, "invalid_request")
	p.do("PUT", "/players/"+card, change(club("نادي سابق", 2020, 2023), club("نادي حالي", 2023, nil)), 200, nil)
	viewer.refused("GET", "/cards/"+card, nil, 404, "not_found") // back to the reviewer
	reviewer.do("POST", "/review/players/"+card, obj{"approve": true, "revision": w.revision(card)}, 204, nil)

	var got struct {
		Clubs []struct {
			Name string
			To   *int `json:"to_year"`
		}
	}
	viewer.do("GET", "/cards/"+card, nil, 200, &got)
	if len(got.Clubs) != 2 || *got.Clubs[0].To != 2023 || got.Clubs[1].To != nil {
		t.Fatalf("%+v", got)
	}
	if strings.Contains(viewer.reads("/cards"), "نادي سابق") {
		t.Fatal("not in the list")
	}
	if !strings.Contains(coach.reads("/needs/"+need+"/players"), "نادي سابق") {
		t.Fatal("the coach should see it")
	}
	// Only a yes to the text that names them covers them, and an edit by an older app keeps them.
	w.sql("UPDATE consents SET version = 2 WHERE player_id = $1", card)
	viewer.refused("GET", "/cards/"+card, nil, 404, "not_found")
	for _, path := range []string{"/needs/" + need + "/players", "/cards/" + card} {
		if raw := coach.reads(path); !strings.Contains(raw, card) || strings.Contains(raw, "نادي سابق") {
			t.Fatal(raw)
		}
	}
	g.do("PUT", "/players/"+card, ownCard(), 200, nil)
	if !strings.Contains(g.reads("/players/"+card), "نادي سابق") {
		t.Fatal("lost")
	}
	g.do("PUT", "/players/"+card, change(), 200, nil)
	if strings.Contains(g.reads("/players/"+card), "نادي سابق") {
		t.Fatal("not emptied")
	}
}
