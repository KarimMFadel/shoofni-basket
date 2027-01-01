package api_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/seed"
)

// Attacks from the second review.

func (w *world) mandate(who device, kind string) {
	w.t.Helper()
	w.signIn(seed.Reviewer).do("POST", "/review/mandates", obj{"user_id": who.me().ID, "club_id": w.signIn(seed.Coach2).me().Mandates[0].ClubID,
		"kind": kind, "title": "x", "valid_until": time.Now().AddDate(0, 1, 0)}, 200, nil)
}

func TestBlockedCoachWhoIsAlsoAnOfficer(t *testing.T) {
	w := newWorld(t)
	a, b, g, officer := w.signIn(seed.Coach), w.signIn(seed.Coach2), w.signIn(seed.Guardian2), w.signIn(seed.Officer)
	w.mandate(a, "officer")
	need := b.need("center", nil)
	player := b.candidates(need)[0].ID
	// One that the blocked person already confirmed, and one sent after the block.
	var confirmedByA, later invitation
	b.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &confirmedByA)
	a.do("POST", "/invitations/"+confirmedByA.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	first, _, _ := confirmedFor(a, officer, player)
	g.do("POST", "/blocks", obj{"invitation_id": first.ID, "who": "coach"}, 200, nil)
	b.do("GET", "/invitations/"+confirmedByA.ID, nil, 200, &confirmedByA)
	if confirmedByA.State != "awaiting_club" {
		t.Errorf("the blocked person's yes still stands: %s", confirmedByA.State)
	}
	told := a.kinds()
	b.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", b.need("center", nil)), "player_id", player), 200, &later)
	if a.kinds() != told {
		t.Error("the blocked person was told about the new invitation")
	}
	for _, id := range []string{confirmedByA.ID, later.ID} {
		a.refused("GET", "/invitations/"+id, nil, 404, "not_found")
		a.refused("POST", "/invitations/"+id+"/club-decision", obj{"revision": 1, "approve": true}, 404, "not_found")
		if strings.Contains(a.reads("/invitations"), id) {
			t.Error("the blocked person finds it in the list")
		}
	}
	officer.do("POST", "/invitations/"+later.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
}

func confirmedFor(coach, officer device, player string) (i invitation, need, _ string) {
	coach.w.t.Helper()
	need = coach.need("center", nil)
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, &i)
	return i, need, player
}

func TestNobodyInTheClubCanAnswer(t *testing.T) {
	w := newWorld(t)
	w.sql("UPDATE mandates SET revoked_at = now() WHERE kind = 'officer'")
	coach := w.signIn(seed.Coach)
	need := coach.need("center", nil)
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", coach.candidates(need)[0].ID), 200, nil)
	if k := w.signIn(seed.Reviewer).kinds(); !strings.Contains(k, "invitation_without_officer") {
		t.Fatalf("the reviewer was told %q", k)
	}
}

func TestRefusedTextStaysWithTheReviewer(t *testing.T) {
	w := newWorld(t)
	coach, officer, g, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	i, _, player := confirmed(coach, officer)
	edit := func(name string) {
		t.Helper()
		g.do("PUT", "/players/"+player, with(card(), "first_name", name), 200, nil)
	}
	edit("اتصل بيا")
	reviewer.do("POST", "/review/players/"+player, obj{"approve": false, "reason": "x", "revision": 2}, 204, nil)
	edit("كلام بعد الرفض")
	for _, d := range []device{coach, officer} {
		if raw := d.reads("/invitations/" + i.ID); strings.Contains(raw, "first_name") || !strings.Contains(raw, "cancelled") {
			t.Errorf("reads %s", raw)
		}
	}
	// Taking down also works on a card that an edit sent back to review.
	j, _, other := confirmed(coach, officer)
	g.do("PUT", "/players/"+other, card(), 200, nil)
	reviewer.do("POST", "/review/players/"+other+"/hide", obj{"reason": "x"}, 204, nil)
	coach.do("GET", "/invitations/"+j.ID, nil, 200, &j)
	if j.State != "cancelled" {
		t.Errorf("after hiding: %s", j.State)
	}
}

func TestReviewerWhoOnceConfirmedDoesNotJudge(t *testing.T) {
	w := newWorld(t)
	reviewer, coach, g := w.signIn(seed.Reviewer), w.signIn(seed.Coach), w.signIn(seed.Guardian2)
	w.mandate(reviewer, "officer")
	i, _, _ := confirmed(coach, reviewer)
	coach.do("PUT", "/invitations/"+i.ID+"/details", trial("مكان تاني"), 200, nil) // clears who confirmed
	var sent struct{ ID string }
	g.do("POST", "/reports", obj{"about": "invitation", "reason": "money", "note": "سر", "invitation_id": i.ID}, 200, &sent)
	if strings.Contains(reviewer.reads("/review/reports"), sent.ID) {
		t.Error("reads the complaint")
	}
	reviewer.refused("POST", "/review/reports/"+sent.ID+"/close", obj{"outcome": "no_action"}, 403, "own_report")
}

// A mandate is removed while somebody uses it: whoever comes second sees the first.
func TestMandateRemovedDuringAnAnswer(t *testing.T) {
	for name, act := range map[string]func(coach, officer device, i invitation, need, other string) (int, string){
		"invite": func(coach, _ device, _ invitation, need, other string) (int, string) {
			return coach.try("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", other))
		},
		"club's yes": func(_, officer device, i invitation, _, _ string) (int, string) {
			return officer.try("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true})
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			coach, officer := w.signIn(seed.Coach), w.signIn(seed.Officer)
			need := coach.need("center", nil)
			c := coach.candidates(need)
			var i invitation
			coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", c[0].ID), 200, &i)
			ctx := context.Background()
			tx, err := w.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err := tx.Exec(ctx, "UPDATE mandates SET revoked_at = now()"); err != nil {
				t.Fatal(err)
			}
			done := make(chan int)
			go func() { status, _ := act(coach, officer, i, need, c[1].ID); done <- status }()
			time.Sleep(300 * time.Millisecond) // it has to wait for the removal
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			if status := <-done; status < 400 {
				t.Fatalf("went through with %d", status)
			}
		})
	}
}

func TestKeyStandsForOneRequest(t *testing.T) {
	w := newWorld(t)
	g, key := w.signIn(seed.Guardian2), uuid.New().String()
	status, first := g.try("POST", "/players", card(), "Idempotency-Key", key)
	if status != 200 {
		t.Fatal(first)
	}
	if status, body := g.try("POST", "/players", with(card(), "first_name", "تاني"), "Idempotency-Key", key); status != 409 || !strings.Contains(body, "key_reused") {
		t.Errorf("other content: %d %s", status, body)
	}
	var a, b struct{ ID string }
	_, again := g.try("POST", "/players", card(), "Idempotency-Key", key)
	if json.Unmarshal([]byte(first), &a) != nil || json.Unmarshal([]byte(again), &b) != nil || a.ID != b.ID {
		t.Errorf("the same content: %s", again)
	}
	// The path counts too: a clip for another player.
	video, second := obj{"size_bytes": 1000, "duration_ms": 1000, "setting": "match"}, uuid.New().String()
	var mine []struct {
		ID       string
		Consents []any
	}
	g.do("GET", "/players", nil, 200, &mine)
	if status, body := g.try("POST", "/players/"+mine[0].ID+"/videos", video, "Idempotency-Key", second); status != 200 {
		t.Fatal(body)
	}
	if status, _ := g.try("POST", "/players/"+mine[1].ID+"/videos", video, "Idempotency-Key", second); status != 409 {
		t.Errorf("another player: %d", status)
	}
}

func TestBehindInTheQueuesOwnTables(t *testing.T) {
	w := newWorld(t)
	if _, err := w.pool.Exec(context.Background(), "DELETE FROM river_migration WHERE version = (SELECT max(version) FROM river_migration)"); err != nil && err != pgx.ErrNoRows {
		t.Fatal(err)
	}
	if behind, err := behind(w); err != nil || !behind {
		t.Fatalf("%v %v", behind, err)
	}
}

func behind(w *world) (bool, error) { return db.Behind(context.Background(), w.pool) }
