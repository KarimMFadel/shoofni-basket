package api_test

import (
	"context"
	"log/slog"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"scouting/internal/api"
	"scouting/internal/jobs"
	"scouting/internal/seed"
)

// Rules that could be broken without any other test noticing.

func TestFirstPasskeyOutsideDevelopment(t *testing.T) {
	w := newWorld(t)
	d := w.signInWithCodeOnly(seed.Reviewer)
	h, err := api.New(api.Config{CodesPerAddress: 60, WebOrigins: []string{webOrigin}}, w.pool, w.store, nil, noSender{}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(h)
	defer srv.Close()
	d.w = &world{t: t, url: srv.URL}
	d.refused("POST", "/passkeys/enrol/options", obj{}, 403, "enrol_code_needed")
	code, err := api.NewPasskeyCode(context.Background(), w.pool, seed.Reviewer)
	if err != nil {
		t.Fatal(err)
	}
	w.sql("UPDATE passkey_codes SET expires_at = now()")
	d.refused("POST", "/passkeys/enrol/options", obj{"code": code}, 403, "enrol_code_needed")
	if code, err = api.NewPasskeyCode(context.Background(), w.pool, seed.Reviewer); err != nil {
		t.Fatal(err)
	}
	d.do("POST", "/passkeys/enrol/options", obj{"code": code}, 200, nil)
}

func TestMandateEndsByDate(t *testing.T) {
	w := newWorld(t)
	coach, officer, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Reviewer)
	i, need, _ := confirmed(coach, officer)
	give := func(until time.Time) obj {
		return obj{"user_id": coach.me().ID, "club_id": coach.me().Mandates[0].ClubID, "kind": "coach", "title": "مدرب", "valid_until": until}
	}
	reviewer.refused("POST", "/review/mandates", give(time.Now().Add(-time.Hour)), 422, "bad_mandate_end")
	reviewer.refused("POST", "/review/mandates", give(time.Now().AddDate(1, 1, 0)), 422, "bad_mandate_end")
	w.sql("UPDATE mandates SET valid_until = now()")
	coach.refused("GET", "/needs/"+need+"/players", nil, 403, "no_mandate")
	coach.refused("GET", "/invitations/"+i.ID, nil, 404, "not_found")
	officer.refused("GET", "/invitations/"+i.ID, nil, 404, "not_found")
}

func TestUnverifiedCoachSeesNobody(t *testing.T) {
	w := newWorld(t)
	coach := w.signIn(seed.Coach)
	need := coach.need("center", nil)
	player := coach.candidates(need)[0].ID
	video := w.approvedClip(player)
	w.sql("UPDATE users SET verified_at = NULL WHERE phone = $1", seed.Coach)
	coach.refused("GET", "/needs/"+need+"/players", nil, 403, "no_mandate")
	coach.refused("GET", "/videos/"+video+"/link", nil, 404, "not_found")
	coach.refused("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 403, "no_mandate")
}

func TestClipLinkLastsFiveMinutes(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian2)
	video := w.approvedClip(g.firstCenter())
	var link struct {
		URL       string
		ExpiresAt time.Time `json:"expires_at"`
	}
	g.do("GET", "/videos/"+video+"/link", nil, 200, &link)
	u, err := url.Parse(link.URL)
	if err != nil {
		t.Fatal(err)
	}
	if got := u.Query().Get("X-Amz-Expires"); got != "300" {
		t.Errorf("the link is signed for %s seconds", got)
	}
	if left := time.Until(link.ExpiresAt); left > 5*time.Minute || left < 4*time.Minute {
		t.Errorf("the answer says %v", left)
	}
}

func TestLoginCodeRunsOut(t *testing.T) {
	w := newWorld(t)
	d := device{w: w}
	var sent struct {
		DevCode string `json:"dev_code"`
		Seconds int    `json:"expires_in_seconds"`
	}
	d.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, &sent)
	if n := w.count("SELECT extract(epoch FROM expires_at - now())::int FROM login_codes"); sent.Seconds != 300 || n < 290 || n > 300 {
		t.Fatalf("the code lasts %d seconds, and the answer says %d", n, sent.Seconds)
	}
	w.sql("UPDATE login_codes SET expires_at = now()")
	d.refused("POST", "/auth/login", obj{"phone": seed.Coach, "code": sent.DevCode, "client": "app"}, 401, "wrong_code")
}

func TestHistoryHoldsNoValues(t *testing.T) {
	w := newWorld(t)
	g, reviewer := w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	player := g.firstCenter()
	g.do("PUT", "/players/"+player, with(with(card(), "first_name", "اسم سري"), "experience", "نادي سري"), 200, nil)
	body := reviewer.reads("/review/history/" + player)
	if !strings.Contains(body, "first_name") || strings.Contains(body, "سري") {
		t.Fatalf("history: %s", body)
	}
	if n := w.count("SELECT count(*) FROM audit_log a WHERE a::text LIKE '%سري%' OR a::text LIKE '%' || $1 || '%'", seed.Guardian2); n != 0 {
		t.Fatalf("%d history rows hold a value", n)
	}
}

func TestPhoneIsSharedOnlyWhenTheGuardianSaysSo(t *testing.T) {
	w := newWorld(t)
	coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, _, _ := confirmed(coach, officer)
	at := "/invitations/" + i.ID
	if strings.Contains(officer.reads(at), seed.Guardian2) {
		t.Fatal("shared before any answer")
	}
	g.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	if strings.Contains(officer.reads(at), seed.Guardian2) {
		t.Fatal("shared without asking")
	}
}

func TestTwoUploadsStartedTogether(t *testing.T) {
	w := newWorld(t) // 10 seconds together
	g := w.signIn(seed.Guardian2)
	player := g.firstCenter()
	var both sync.WaitGroup
	got := make([]int, 4)
	for n := range got {
		both.Go(func() {
			got[n], _ = g.try("POST", "/players/"+player+"/videos", obj{"size_bytes": 1000, "duration_ms": 6000, "setting": "match"})
		})
	}
	both.Wait()
	if n := w.count("SELECT count(*) FROM videos"); n != 1 {
		t.Fatalf("%d uploads of 6 seconds fit in 10: %v", n, got)
	}
}

func TestDeletedPlayerLeavesNothing(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, need, player := confirmed(coach, officer)
	video := w.approvedClip(player)
	pid := uuid.MustParse(player)
	file := t.TempDir() + "/x"
	if err := os.WriteFile(file, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	key := jobs.PlayableKey(pid, uuid.MustParse(video), "480")
	if err := w.store.Upload(ctx, key, file, "video/mp4"); err != nil {
		t.Fatal(err)
	}
	g.do("DELETE", "/players/"+player, nil, 204, nil)
	g.refused("GET", "/players/"+player, nil, 404, "not_found")
	coach.refused("GET", "/invitations/"+i.ID, nil, 404, "not_found")
	coach.refused("GET", "/videos/"+video+"/link", nil, 404, "not_found")
	if len(coach.candidates(need)) != 2 {
		t.Error("the coach still sees the player")
	}
	for _, table := range []string{"consents", "videos", "responses", "invitations"} {
		if n := w.count("SELECT count(*) FROM "+table+" WHERE player_id = $1", player); n != 0 {
			t.Errorf("%d rows left in %s", n, table)
		}
	}
	eventually(t, "files erased", func() bool {
		there, err := w.store.Exists(ctx, key)
		return err == nil && !there
	})
}
