package api_test

import (
	"context"
	"slices"
	"strings"
	"testing"

	"scouting/internal/seed"
)

type cardSeen struct {
	Position string
	Others   []string `json:"other_positions"`
	Second   *string  `json:"second_position"`
	Social   []struct{ Site, Handle, URL string }
	Shown    bool `json:"social_shown"`
	Status   string
}

func TestEveryPositionAPlayerPlays(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	viewer, coach, reviewer := w.signIn(seed.Adult), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	at := "/players/" + card
	change := func(d device, in obj) (seen cardSeen) {
		t.Helper()
		d.do("PUT", at, in, 200, &seen)
		return seen
	}
	list := func(position string, others ...string) obj {
		return with(with(ownCard(), "position", position), "other_positions", append([]string{}, others...))
	}

	for _, bad := range []obj{list("center", "goalkeeper"), list("center", "point_guard", "point_guard"),
		list("center", "point_guard", "shooting_guard", "small_forward", "power_forward", "center")} {
		p.refused("PUT", at, bad, 422, "invalid_request")
	}
	if s := change(p.device, list("center", "point_guard", "center", "small_forward")); !slices.Equal(s.Others, []string{"point_guard", "small_forward"}) || *s.Second != "point_guard" {
		t.Fatalf("got %+v", s)
	}
	reviewer.do("POST", "/review/players/"+card, obj{"approve": true, "revision": w.revision(card)}, 204, nil)

	// Every one of them finds the player, in a search and in a coach's need, and no other does.
	for _, position := range []string{"center", "point_guard", "small_forward", "power_forward", "shooting_guard"} {
		plays := position == "center" || position == "point_guard" || position == "small_forward"
		var page struct{ Cards []struct{ ID string } }
		viewer.do("GET", "/cards?position="+position, nil, 200, &page)
		if found := slices.ContainsFunc(page.Cards, func(c struct{ ID string }) bool { return c.ID == card }); found != plays {
			t.Errorf("search for %s: %v", position, found)
		}
		var candidates []struct{ ID string }
		coach.do("GET", "/needs/"+coach.need(position, nil)+"/players", nil, 200, &candidates)
		if found := slices.ContainsFunc(candidates, func(c struct{ ID string }) bool { return c.ID == card }); found != plays {
			t.Errorf("a need for %s: %v", position, found)
		}
	}
	var seen cardSeen
	viewer.do("GET", "/cards/"+card, nil, 200, &seen)
	if seen.Position != "center" || !slices.Equal(seen.Others, []string{"point_guard", "small_forward"}) {
		t.Fatalf("got %+v", seen)
	}

	// An app of before the list knows the first of it only, and leaves the rest alone.
	old := with(ownCard(), "position", "center")
	for _, c := range []struct {
		in   obj
		want []string
	}{
		{with(old, "second_position", "point_guard"), []string{"point_guard", "small_forward"}},
		{with(old, "second_position", "power_forward"), []string{"power_forward", "small_forward"}},
		{with(old, "second_position", "center"), []string{"small_forward"}},
		{old, nil},
	} {
		if s := change(g, c.in); !slices.Equal(s.Others, c.want) {
			t.Fatalf("%v: got %v, want %v", c.in["second_position"], s.Others, c.want)
		}
	}
	// The database refuses what the program would never write.
	for _, bad := range []string{"{center}", "{point_guard,point_guard}", "{goalkeeper}", "{NULL}"} {
		if _, err := w.pool.Exec(context.Background(), "UPDATE players SET position = 'center', other_positions = $2::text[] WHERE id = $1", card, bad); err == nil {
			t.Errorf("%s was stored", bad)
		}
	}
}

func TestSocialNames(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	viewer, coach, reviewer := w.signIn(seed.Adult), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	at := "/players/" + card
	names := func(pairs ...string) obj {
		all := []obj{}
		for i := 0; i < len(pairs); i += 2 {
			all = append(all, obj{"site": pairs[i], "handle": pairs[i+1]})
		}
		return with(ownCard(), "social", all)
	}
	for _, bad := range []obj{
		names("instagram", "@seif"), names("instagram", "https://evil.example/x"), names("instagram", "a/b"), names("instagram", "a?b=c"),
		names("facebook", "profile.php"), names("x", "a.b"), names("tiktok", "سيف"), names("youtube", "a b c"), names("youtube", "../"), names("instagram", ".."),
		names("instagram", "one", "instagram", "two"),
		names("instagram", "01012345678"), names("x", "010_1234_5678"), names("youtube", "٠١٠١٢٣٤٥٦٧٨"), names("facebook", "201012345678"), names("youtube", "\u3164\u3164\u3164"),
	} {
		p.refused("PUT", at, bad, 422, "bad_social")
	}
	p.refused("PUT", at, names("telegram", "seif"), 422, "invalid_request")
	p.refused("PUT", at, names("instagram", ""), 422, "invalid_request")

	told := func() int {
		return w.count("SELECT count(*) FROM notifications WHERE kind = 'player_social_changed' AND user_id = $1", g.me().ID)
	}
	p.do("PUT", at, names("instagram", "made.up_player", "youtube", "سيف-باسكت"), 200, nil)
	if told() != 1 || w.count("SELECT count(*) FROM notifications WHERE kind = 'player_social_changed'") != 1 {
		t.Fatal("only the guardian is told of a new name, once")
	}
	viewer.refused("GET", "/cards/"+card, nil, 404, "not_found") // back to the reviewer, who reads them
	if body := reviewer.reads("/review/queue"); !strings.Contains(body, "made.up_player") {
		t.Fatal("the reviewer doesn't see the names")
	}
	approve := func() {
		t.Helper()
		reviewer.do("POST", "/review/players/"+card, obj{"approve": true, "revision": w.revision(card)}, 204, nil)
	}
	approve()
	look := func(d device, path string) (s cardSeen) {
		t.Helper()
		d.do("GET", path, nil, 200, &s)
		return s
	}
	got := look(viewer, "/cards/"+card).Social
	if len(got) != 2 || got[0].URL != "https://www.instagram.com/made.up_player" ||
		got[1].URL != "https://www.youtube.com/@%D8%B3%D9%8A%D9%81-%D8%A8%D8%A7%D8%B3%D9%83%D8%AA" {
		t.Fatalf("got %+v", got)
	}
	if !look(p.device, at).Shown {
		t.Fatal("the family isn't told that they are shown")
	}
	// Never in a list: not in a search, nor among the players of a need.
	need := coach.need("center", nil)
	for path, d := range map[string]device{"/cards": viewer, "/needs/" + need + "/players": coach} {
		if body := d.reads(path); !strings.Contains(body, card) || strings.Contains(body, "made.up_player") || strings.Contains(body, `"social"`) {
			t.Errorf("%s: %s", path, body)
		}
	}

	// A change that leaves them out, or sends the same ones, keeps them and tells nobody.
	p.do("PUT", at, ownCard(), 200, nil)
	p.do("PUT", at, names("instagram", "made.up_player", "youtube", "سيف-باسكت"), 200, nil)
	if n := len(look(p.device, at).Social); n != 2 || told() != 1 {
		t.Fatalf("%d names, told %d times", n, told())
	}
	approve()

	// The guardian takes one off alone, and the card stays published.
	viewer.refused("DELETE", at+"/social/youtube", nil, 404, "not_found")
	g.do("DELETE", at+"/social/youtube", nil, 204, nil)
	if s := look(g, at); s.Status != "published" || len(s.Social) != 1 || len(look(viewer, "/cards/"+card).Social) != 1 {
		t.Fatalf("got %+v", s)
	}

	// A yes to the text before it covers all but the names.
	w.sql("UPDATE consents SET version = 4 WHERE player_id = $1", card)
	if s := look(viewer, "/cards/"+card); len(s.Social) != 0 {
		t.Fatalf("shown without a yes that names them: %+v", s)
	}
	if s := look(g, at); s.Shown || len(s.Social) != 1 {
		t.Fatalf("the family sees %+v", s)
	}
	g.do("POST", at+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	if len(look(viewer, "/cards/"+card).Social) != 1 {
		t.Fatal("not shown after the new yes")
	}
}

func TestTextsThatNameSocialAccounts(t *testing.T) {
	w := newWorld(t)
	for kind, words := range map[string][]string{
		"show_profile":     {"ولا النادي الحالي ولا حسابات السوشيال ميديا.", "من غير ما يعدّي عليّ. ومفيهاش رقم تليفون", "current club or social media names.", "without going through me. It doesn't show"},
		"show_own_profile": {"ولا تاريخ الميلاد ولا حسابات السوشيال ميديا.", "بره الموقع. ومفيهاش رقم تليفون", "birth date or social media names.", "outside the site. It doesn't show"},
	} {
		for _, part := range words {
			if w.count("SELECT count(*) FROM consent_texts WHERE kind = $1 AND version = 5 AND social AND marketing AND everyone AND strpos(body_ar || body_en, $2) > 0", kind, part) != 1 {
				t.Errorf("%s doesn't say %q", kind, part)
			}
		}
	}
	if w.count("SELECT count(*) FROM consent_texts WHERE social") != 2 {
		t.Error("an older text counts for social accounts")
	}
}
