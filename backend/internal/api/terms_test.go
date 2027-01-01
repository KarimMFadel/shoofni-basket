package api_test

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"scouting/internal/jobs"
	"scouting/internal/seed"
)

// The newest version in the migrations.
const liveTerms = 2

func (w *world) newTerms() {
	w.sql("INSERT INTO terms (version, text_ar, text_en) SELECT max(version) + 1, 'شروط', 'terms' FROM terms")
}

func TestNoAccountWithoutTheTerms(t *testing.T) {
	w := newWorld(t)
	adult := w.adultBody(playerPhone(1))
	for version, code := range map[any]string{nil: "terms_needed", 0: "terms_needed"} {
		delete(adult, "terms_version")
		if version != nil {
			adult["terms_version"] = version
		}
		device{w: w}.refused("POST", "/signup", adult, 422, code)
	}
	device{w: w}.refused("POST", "/signup", with(adult, "terms_version", liveTerms+1), 409, "terms_changed")
	p := w.signUp(2, stranger1)
	// A child's word is not taken for it.
	p.refused("POST", "/terms/accept", obj{"version": liveTerms, "language": "ar"}, 403, "guardian_only")
	page := w.approval(p.shared())
	delete(page, "terms_version")
	device{w: w}.refused("POST", "/guardian-requests/approve", page, 422, "terms_needed")
	if p.signup().State != "waiting" || w.count("SELECT count(*) FROM users WHERE phone = $1", stranger1) != 0 {
		t.Fatal("something was kept")
	}
	device{w: w}.do("POST", "/guardian-requests/approve", with(with(page, "terms_version", liveTerms), "language", "en"), 200, nil)
	if w.count("SELECT count(*) FROM terms_accepted t JOIN users u ON u.id = t.user_id WHERE u.phone = $1 AND t.version = $2 AND t.language = 'en'", stranger1, liveTerms) != 1 {
		t.Fatal("the guardian's acceptance wasn't kept as it was given")
	}
	if p.signup().State != "open" || w.count("SELECT count(*) FROM terms_accepted WHERE user_id = $1", p.me().ID) != 0 {
		t.Fatal("the player accepted something")
	}
	var live struct {
		Version int
		TextAr  string `json:"text_ar"`
	}
	device{w: w}.do("GET", "/terms", nil, 200, &live)
	if live.Version != liveTerms || !strings.Contains(live.TextAr, "التسويق") || !strings.Contains(device{w: w}.reads("/meta"), fmt.Sprintf(`"terms_version":%d`, liveTerms)) {
		t.Fatalf("version %d", live.Version)
	}
}

func TestNewTermsAreAskedForAndLetPeopleLeave(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	coach, reviewer := w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	w.newTerms()
	for _, d := range []device{g, coach} {
		if !strings.Contains(d.reads("/me"), `"terms_needed":true`) {
			t.Error("not asked")
		}
		d.refused("GET", "/cards", nil, 403, "terms_needed")
	}
	p.do("GET", "/players", nil, 200, nil) // the player under 18 isn't asked
	reviewer.do("GET", "/review/queue", nil, 200, nil)
	device{w: w}.do("GET", "/terms?version=1", nil, 200, nil)
	coach.refused("POST", "/terms/accept", obj{"version": liveTerms, "language": "ar"}, 409, "terms_changed")
	coach.do("POST", "/terms/accept", obj{"version": liveTerms + 1, "language": "ar"}, 204, nil)
	coach.do("GET", "/cards", nil, 200, nil)
	// The ways out.
	g.do("POST", "/reports", obj{"about": "general", "reason": "other", "note": "x"}, 200, nil)
	g.do("GET", "/players", nil, 200, nil)
	g.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	g.do("DELETE", "/player-accounts/"+p.me().ID, nil, 204, nil)
	g.do("POST", "/auth/logout", obj{"everywhere": false}, 204, nil)
	w.signIn(stranger1).do("DELETE", "/me", nil, 204, nil)
}

func TestWhenMarketingIsAllowed(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	may := func(why string, want int) {
		t.Helper()
		if got := w.count("SELECT may_use_in_marketing($1)::int", card); got != want {
			t.Errorf("%s: %d", why, got)
		}
	}
	// undo runs one change, asks, and takes it back.
	undo := func(why, change, back string) {
		t.Helper()
		w.sql(change, card)
		may(why, 0)
		w.sql(back, card)
		may("after "+why, 1)
	}
	may("all agreed", 1)
	undo("an older yes", "UPDATE consents SET version = 3 WHERE player_id = $1", "UPDATE consents SET version = 4 WHERE player_id = $1")
	undo("a yes that ran out", "UPDATE consents SET expires_at = expires_at - interval '200 days', granted_at = granted_at - interval '200 days' WHERE player_id = $1", "UPDATE consents SET expires_at = expires_at + interval '200 days', granted_at = granted_at + interval '200 days' WHERE player_id = $1")
	undo("a card in review", "UPDATE players SET status = 'in_review' WHERE id = $1", "UPDATE players SET status = 'published' WHERE id = $1")
	undo("the birthday at 18", "UPDATE players SET birth_date = birth_date - interval '4 years' WHERE id = $1", "UPDATE players SET birth_date = birth_date + interval '4 years' WHERE id = $1")

	reviewer, at := w.signIn(seed.Reviewer), "/review/players/"+card+"/marketing"
	reviewer.do("PUT", at, obj{"allowed": false}, 204, nil)
	may("they asked for none", 0)
	if got := g.reads("/players/" + card); !strings.Contains(got, `"no_marketing":true`) || !strings.Contains(got, `"shown_to":"everyone"`) {
		t.Errorf("the card: %s", got)
	}
	// An edit can't turn it back on.
	g.do("PUT", "/players/"+card, ownCard(), 200, nil)
	w.sql("UPDATE players SET status = 'published' WHERE id = $1", card)
	may("after an edit", 0)
	g.refused("PUT", at, obj{"allowed": true}, 403, "forbidden")
	reviewer.do("PUT", at, obj{"allowed": true}, 204, nil)
	if !strings.Contains(reviewer.reads(at), `"may_use":true`) {
		t.Error("taken back")
	}
	w.newTerms()
	may("old terms", 0)
	g.do("POST", "/terms/accept", obj{"version": liveTerms + 1, "language": "ar"}, 204, nil)
	may("new terms", 1)
	g.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	may("withdrawn", 0)
}

// textFamilies runs the job of each minute, and waits for what it sends.
func (w *world) textFamilies() {
	w.t.Helper()
	res, err := w.work.Insert(context.Background(), jobs.TextFamilies{}, nil)
	if err != nil {
		w.t.Fatal(err)
	}
	eventually(w.t, "the messages", func() bool {
		return w.count("SELECT count(*) FROM river_job WHERE id = $1 AND state = 'completed'", res.Job.ID) == 1 &&
			w.count("SELECT count(*) FROM river_job WHERE kind = 'text_family' AND state <> 'completed'") == 0
	})
}

func TestTheFamilyGetsAMessageAboutAnInvitation(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	coach := w.signIn(seed.Coach)
	before := len(w.invitationTexts(stranger1))
	messages := func(want int, words string) {
		t.Helper()
		w.textFamilies()
		got := w.invitationTexts(stranger1)[before:]
		if len(got) != want || want > 0 && !strings.Contains(got[want-1], words) {
			t.Fatalf("%d messages: %v", len(got), got)
		}
		for _, text := range got {
			for _, secret := range []string{signUpName, "الصالة", "مكان", "نادي المثال", "مدرب"} {
				if strings.Contains(strings.ReplaceAll(text, "ميعاد أو مكان", ""), secret) {
					t.Errorf("%q names %s", text, secret)
				}
			}
		}
	}
	i, need, _ := confirmedFor(coach, w.signIn(seed.Officer), card)
	messages(1, webOrigin+"/invitations/"+i.ID)
	messages(1, "") // once
	for _, place := range []string{"مكان ٢", "مكان ٣"} {
		coach.do("PUT", "/invitations/"+i.ID+"/details", trial(place), 200, nil)
	}
	messages(2, "اتغيّر")
	coach.do("POST", "/invitations/"+i.ID+"/cancel", obj{}, 200, nil)
	messages(3, "اتلغت")
	if len(w.phones.texts(p.phone)) != 0 {
		t.Error("the child got one")
	}
	// Not for what the guardian did, read already, or for what is over before the message leaves.
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", card), 200, &i)
	g.do("POST", "/notifications/read", nil, 204, nil)
	messages(3, "")
	g.do("POST", "/invitations/"+i.ID+"/cancel", obj{}, 200, nil)
	messages(3, "")
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", card), 200, &i)
	g.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	messages(3, "")
}

// invitationTexts leaves out the messages about the account, which may still be on their way.
func (w *world) invitationTexts(phone string) (list []string) {
	for _, text := range w.phones.texts(phone) {
		if strings.Contains(text, "/invitations/") {
			list = append(list, text)
		}
	}
	return list
}
