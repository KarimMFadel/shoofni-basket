package api_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/api"
	"scouting/internal/db"
	"scouting/internal/jobs"
	"scouting/internal/seed"
	"scouting/internal/storage"
)

// Each test here repeats an attack that once worked.

func (w *world) sql(query string, args ...any) {
	w.t.Helper()
	if _, err := w.pool.Exec(context.Background(), query, args...); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) count(query string, args ...any) (n int) {
	w.t.Helper()
	if err := w.pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		w.t.Fatal(err)
	}
	return n
}

// try is do for calls whose status is not known beforehand, also from other goroutines.
func (d device) try(method, path string, body any, headers ...string) (int, string) {
	b, _ := json.Marshal(body)
	req, err := http.NewRequest(method, d.w.url+"/v1"+path, bytes.NewReader(b))
	if err != nil {
		return 0, err.Error()
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+d.token)
	for i := 0; i < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err.Error()
	}
	defer res.Body.Close()
	answer, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(answer)
}

func (d device) reads(path string) string {
	d.w.t.Helper()
	return d.do("GET", path, nil, 200, nil)
}

func TestClubStopsReadingTheCard(t *testing.T) {
	secret := with(card(), "first_name", "كلام جديد")
	for name, leave := range map[string]func(g device, i invitation, player string){
		"withdrawal": func(g device, _ invitation, player string) {
			g.do("DELETE", "/players/"+player+"/consents/show_profile", nil, 204, nil)
		},
		"block": func(g device, i invitation, _ string) {
			g.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "coach"}, 200, nil)
		},
		"consent ran out": func(g device, _ invitation, _ string) { g.w.sql("UPDATE consents SET expires_at = now()") },
		"family suspended": func(g device, _ invitation, _ string) {
			g.w.sql("UPDATE users SET suspended_at = now() WHERE phone = $1", seed.Guardian2)
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
			i, _, player := confirmed(coach, officer)
			at := "/invitations/" + i.ID
			if !strings.Contains(coach.reads(at), "first_name") {
				t.Fatal("the coach should see the player of a live invitation")
			}
			if name != "family suspended" {
				leave(g, i, player)
				g.do("PUT", "/players/"+player, secret, 200, nil)
			} else {
				g.do("PUT", "/players/"+player, secret, 200, nil)
				leave(g, i, player)
			}
			for who, d := range map[string]device{"coach": coach, "officer": officer} {
				for _, path := range []string{at, "/invitations"} {
					if body := d.reads(path); strings.Contains(body, "first_name") || strings.Contains(body, "كلام جديد") {
						t.Errorf("the %s still reads %s", who, body)
					}
				}
			}
			if name != "family suspended" && !strings.Contains(g.reads(at), "كلام جديد") {
				t.Error("the guardian should still see their own player")
			}
		})
	}
}

// A card that is only back in review keeps its live invitation readable. After
// the invitation ended, what is typed later stays with the family.
func TestCardInReviewDuringAnInvitation(t *testing.T) {
	w := newWorld(t)
	coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, _, player := confirmed(coach, officer)
	at := "/invitations/" + i.ID
	g.do("PUT", "/players/"+player, card(), 200, nil)
	if !strings.Contains(officer.reads(at), "first_name") {
		t.Fatal("a small edit hid the player of a live invitation")
	}
	g.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": false}, 200, nil)
	if strings.Contains(officer.reads(at), "first_name") {
		t.Fatal("the club reads an unreviewed card after the invitation ended")
	}
}

func TestRightsAfterTheTrialTime(t *testing.T) {
	for _, how := range []string{"club block", "withdrawal"} {
		t.Run(how, func(t *testing.T) {
			w := newWorld(t)
			coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
			i, _, player := confirmed(coach, officer)
			at := "/invitations/" + i.ID
			g.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)
			w.sql("UPDATE invitations SET starts_at = now() - interval '1 hour'")
			if !strings.Contains(officer.reads(at), seed.Guardian2) {
				t.Fatal("someone who is late should still be reachable")
			}
			if how == "withdrawal" {
				g.do("DELETE", "/players/"+player+"/consents/show_profile", nil, 204, nil)
			} else {
				g.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "club"}, 200, nil)
			}
			if strings.Contains(officer.reads(at), seed.Guardian2) {
				t.Error("the club still has the guardian's phone")
			}
			told := g.kinds()
			coach.refused("PUT", at+"/details", trial("مكان المدرب المحظور"), 409, "invitation_changed")
			officer.refused("POST", at+"/club-decision", obj{"revision": 2, "approve": true}, 409, "invitation_changed")
			if g.kinds() != told {
				t.Error("the family was contacted again")
			}
		})
	}
}

func TestATrialEnds(t *testing.T) {
	w := newWorld(t)
	coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, need, player := confirmed(coach, officer)
	at := "/invitations/" + i.ID
	g.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)
	w.sql("UPDATE invitations SET starts_at = now() - interval '1 hour'")
	for _, d := range []device{coach, officer, g} {
		d.refused("POST", at+"/cancel", obj{}, 409, "invitation_changed")
	}
	coach.refused("PUT", at+"/details", trial("الصالة"), 409, "invitation_changed")
	coach.do("POST", "/invitations", with(with(trial("تاني"), "need_id", need), "player_id", player), 200, nil)
	body := officer.reads(at)
	if strings.Contains(body, seed.Guardian2) || !strings.Contains(body, `"over":true`) {
		t.Fatalf("the old invitation is not over: %s", body)
	}

	// Without a new invitation, the hourly clean-up ends it after a day.
	w.sql("UPDATE invitations SET state = 'cancelled' WHERE id <> $1", i.ID)
	w.sql("UPDATE invitations SET over_at = NULL, share_phone = true, starts_at = now() - interval '25 hours' WHERE id = $1", i.ID)
	if err := db.New(w.pool).EndPastInvitations(context.Background()); err != nil {
		t.Fatal(err)
	}
	if w.count("SELECT count(*) FROM invitations WHERE id = $1 AND over_at IS NOT NULL AND NOT share_phone", i.ID) != 1 {
		t.Fatal("the clean-up left it open")
	}
}

func TestGuardianNeverReadsWhatTheClubDidNotConfirm(t *testing.T) {
	w := newWorld(t)
	coach, officer, g := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, _, _ := confirmed(coach, officer)
	at := "/invitations/" + i.ID
	coach.do("PUT", at+"/details", trial("مكان محدش أكده"), 200, nil)
	coach.do("POST", at+"/cancel", obj{"reason": "كلمني على ٠١٠"}, 200, nil)
	body := g.reads(at)
	if strings.Contains(body, "مكان محدش أكده") || strings.Contains(body, "كلمني") {
		t.Errorf("the guardian reads %s", body)
	}
	if !strings.Contains(body, `"ended_by":"coach"`) {
		t.Errorf("the guardian is not told who ended it: %s", body)
	}
	if !strings.Contains(officer.reads(at), "كلمني") {
		t.Error("the officer should read the coach's reason")
	}

	// A decline by the officer after an earlier yes: same rule.
	i, _, _ = confirmed(coach, officer)
	at = "/invitations/" + i.ID
	coach.do("PUT", at+"/details", trial("مكان اترفض"), 200, nil)
	officer.do("POST", at+"/club-decision", obj{"revision": 2, "approve": false, "reason": "كلام النادي"}, 200, nil)
	if body = g.reads(at); strings.Contains(body, "اترفض") || strings.Contains(body, "كلام النادي") || !strings.Contains(body, `"ended_by":"officer"`) {
		t.Errorf("after the officer's no: %s", body)
	}
	// Details the club did confirm stay readable after a cancellation.
	i, _, _ = confirmed(coach, officer)
	coach.do("POST", "/invitations/"+i.ID+"/cancel", obj{}, 200, nil)
	if !strings.Contains(g.reads("/invitations/"+i.ID), "الصالة") {
		t.Error("confirmed details disappeared")
	}
}

func TestReviewerPublishesOnlyWhatTheyRead(t *testing.T) {
	w := newWorld(t)
	g, reviewer, coach := w.signIn(seed.Guardian2), w.signIn(seed.Reviewer), w.signIn(seed.Coach)
	player := g.firstCenter()
	g.do("PUT", "/players/"+player, with(card(), "experience", "كلام اتقرا"), 200, nil)
	read := func() int {
		var queue struct {
			Players []struct{ Revision int }
		}
		reviewer.do("GET", "/review/queue", nil, 200, &queue)
		return queue.Players[0].Revision
	}
	seen := read()
	g.do("PUT", "/players/"+player, with(card(), "experience", "كلام محدش قراه"), 200, nil)
	at := "/review/players/" + player
	reviewer.refused("POST", at, obj{"revision": seen, "approve": true}, 409, "card_changed")
	reviewer.refused("POST", at, obj{"approve": true}, 422, "invalid_request")
	if strings.Contains(coach.reads("/needs/"+coach.need("center", nil)+"/players"), "محدش قراه") {
		t.Fatal("unread text was published")
	}
	reviewer.do("POST", at, obj{"revision": read(), "approve": true}, 204, nil)
}

func TestWithdrawalMeetsAnAnswer(t *testing.T) {
	w := newWorld(t)
	g, coach, officer := w.signIn(seed.Guardian2), w.signIn(seed.Coach), w.signIn(seed.Officer)
	player, need := g.firstCenter(), coach.need("center", nil)
	for n := range 60 {
		g.do("POST", "/players/"+player+"/consents", obj{"kind": "show_profile", "version": 3}, 200, nil)
		w.sql("UPDATE players SET status = 'published' WHERE id = $1", player)
		var i invitation
		coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
		var both sync.WaitGroup
		var answer, withdrawal int
		both.Go(func() {
			time.Sleep(time.Duration(n%12) * 500 * time.Microsecond)
			answer, _ = officer.try("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true})
		})
		both.Go(func() { withdrawal, _ = g.try("DELETE", "/players/"+player+"/consents/show_profile", nil) })
		both.Wait()
		if withdrawal != 204 || answer != 200 && answer != 409 {
			t.Fatalf("round %d: withdrawal %d, answer %d", n, withdrawal, answer)
		}
		if w.count("SELECT count(*) FROM invitations WHERE state <> 'cancelled'") != 0 {
			t.Fatal("the invitation survived the withdrawal")
		}
	}
}

func TestDeadlockIsTriedAgain(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	var ids []uuid.UUID
	rows, err := w.pool.Query(ctx, "SELECT id FROM players ORDER BY id LIMIT 2")
	if err == nil {
		ids, err = pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	}
	if err != nil {
		t.Fatal(err)
	}
	var both, ready sync.WaitGroup
	ready.Add(2)
	errs := make([]error, 2)
	for n := range 2 {
		both.Go(func() {
			first := true
			errs[n] = db.InTx(ctx, w.pool, uuid.Nil(), func(_ pgx.Tx, q *db.Queries) error {
				if _, err := q.LockPlayer(ctx, ids[n]); err != nil {
					return err
				}
				if first { // both hold one before either asks for the other
					first = false
					ready.Done()
					ready.Wait()
				}
				_, err := q.LockPlayer(ctx, ids[1-n])
				return err
			})
		})
	}
	both.Wait()
	if errs[0] != nil || errs[1] != nil {
		t.Fatalf("%v", errs)
	}
}

func TestInvitationSentDuringAWithdrawal(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	g, coach := w.signIn(seed.Guardian2), w.signIn(seed.Coach)
	player, need := g.firstCenter(), coach.need("center", nil)
	id := uuid.MustParse(player)
	tx, err := w.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx) // a withdrawal, slowed down
	if _, err := q.LockPlayer(ctx, id); err != nil {
		t.Fatal(err)
	}
	sent := make(chan int, 1)
	go func() {
		status, _ := coach.try("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player))
		sent <- status
	}()
	time.Sleep(300 * time.Millisecond)
	if _, err := q.WithdrawConsent(ctx, db.WithdrawConsentParams{PlayerID: id, Kind: "show_profile"}); err != nil {
		t.Fatal(err)
	}
	if err := jobs.RecheckInvitations(ctx, q, &id); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if status := <-sent; status != 404 {
		t.Errorf("the invitation got %d", status)
	}
	if n := w.count("SELECT count(*) FROM invitations"); n != 0 {
		t.Errorf("%d invitations after the withdrawal", n)
	}
}

func TestReviewerCannotBeErasedByPhoneAlone(t *testing.T) {
	w := newWorld(t)
	owner, thief := w.signIn(seed.Reviewer), w.signInWithCodeOnly(seed.Reviewer)
	thief.refused("DELETE", "/me", nil, 403, "second_step_needed")
	owner.refused("DELETE", "/me", nil, 409, "last_reviewer")
	owner.do("GET", "/review/queue", nil, 200, nil)

	ctx := context.Background()
	if err := api.NewReviewer(ctx, w.pool, seed.Coach, "مراجع"); err == nil {
		t.Fatal("turned a coach into a reviewer")
	}
	if err := api.NewReviewer(ctx, w.pool, "0100", "مراجع"); err == nil {
		t.Fatal("accepted a phone nobody can sign in with")
	}
	if err := api.NewReviewer(ctx, w.pool, "+201900000077", "مراجع تاني"); err != nil {
		t.Fatal(err)
	}
	if step := w.signInWithCodeOnly("+201900000077").step(); step != "enrol" {
		t.Fatalf("the new reviewer's step is %q", step)
	}
	owner.do("DELETE", "/me", nil, 204, nil)
}

func TestPlayerAddedWhileTheAccountIsErased(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	phone, tablet := w.signIn(seed.Guardian2), w.signIn(seed.Guardian2)
	slow, err := w.pool.Begin(ctx) // holds the erasure in the middle
	if err != nil {
		t.Fatal(err)
	}
	defer slow.Rollback(ctx)
	if _, err := slow.Exec(ctx, "SELECT 1 FROM sessions FOR UPDATE"); err != nil {
		t.Fatal(err)
	}
	erased, added := make(chan int, 1), make(chan int, 1)
	go func() { s, _ := phone.try("DELETE", "/me", nil); erased <- s }()
	time.Sleep(300 * time.Millisecond)
	go func() { s, _ := tablet.try("POST", "/players", card()); added <- s }()
	time.Sleep(300 * time.Millisecond)
	if err := slow.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if a, b := <-erased, <-added; a != 204 || b != 401 {
		t.Errorf("erasure %d, new player %d", a, b)
	}
	if n := w.count("SELECT count(*) FROM players p JOIN users u ON u.id = p.guardian_id WHERE u.erased_at IS NOT NULL"); n != 0 {
		t.Errorf("%d players left under the erased account", n)
	}
}

func TestWhoOpenedAClip(t *testing.T) {
	w := newWorld(t)
	g, coach, reviewer := w.signIn(seed.Guardian2), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	player := g.firstCenter()
	video := w.approvedClip(player)
	coach.need("center", nil)
	coach.do("GET", "/videos/"+video+"/link", nil, 200, nil)
	w.signIn(seed.Adult2).refused("GET", "/videos/"+video+"/link", nil, 404, "not_found")
	for _, id := range []string{video, player, coach.me().ID} {
		var history []struct {
			Action   string
			ActorID  string `json:"actor_id"`
			EntityID string `json:"entity_id"`
		}
		reviewer.do("GET", "/review/history/"+id, nil, 200, &history)
		watched := 0
		for _, h := range history {
			if h.Action == "watch" {
				watched++
				if h.ActorID != coach.me().ID || h.EntityID != video {
					t.Errorf("wrong row: %+v", h)
				}
			}
		}
		if watched != 1 {
			t.Errorf("history of %s shows %d links", id, watched)
		}
	}
	w.sql("UPDATE video_links SET at = now() - interval '366 days'")
	if err := db.New(w.pool).DeleteOldVideoLinks(context.Background(), 365); err != nil {
		t.Fatal(err)
	}
	if w.count("SELECT count(*) FROM video_links") != 0 {
		t.Error("old rows are kept for ever")
	}
}

// approvedClip adds a clip without its files.
func (w *world) approvedClip(player string) (id string) {
	w.t.Helper()
	if err := w.pool.QueryRow(context.Background(), `INSERT INTO videos (player_id, status, upload_id, size_bytes, duration_ms, setting)
		VALUES ($1, 'approved', '', 1, 1000, 'match') RETURNING id::text`, player).Scan(&id); err != nil {
		w.t.Fatal(err)
	}
	return id
}

func TestClipThatLiesAboutItsLength(t *testing.T) {
	w := newWorld(t) // 10 seconds
	g := w.signIn(seed.Guardian2)
	player := g.firstCenter()
	path := filepath.Join(t.TempDir(), "long.mkv")
	if out, err := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=40",
		"-c:v", "libx264", "-preset", "ultrafast", path).CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	file, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	at := bytes.Index(file, []byte{0x44, 0x89, 0x88}) // the length, in milliseconds
	if at < 0 {
		t.Fatal("no length in the file")
	}
	binary.BigEndian.PutUint64(file[at+3:], math.Float64bits(1000))
	u := g.start(player, file, 1000)
	g.send(file, u)
	g.do("POST", "/videos/"+u.VideoID+"/complete", nil, 200, nil)
	eventually(t, "processing", func() bool { return g.video(player, u.VideoID).Status != "processing" })
	if v := g.video(player, u.VideoID); v.Failure != "too_long" {
		t.Fatalf("%+v", v)
	}
}

func TestLateErasureSparesNewClips(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian2)
	player := g.firstCenter()
	old := w.approvedClip(player)
	g.do("DELETE", "/players/"+player+"/consents/show_profile", nil, 204, nil)
	if n := w.count("SELECT count(*) FROM river_job WHERE kind = 'erase_files' AND args->>'prefix' = $1", "players/"+player+"/"); n != 0 {
		t.Fatal("a withdrawal erases the whole folder, so a late try would take clips added after a new yes")
	}
	if n := w.count("SELECT count(*) FROM river_job WHERE kind = 'erase_files' AND args->>'prefix' = $1", "players/"+player+"/"+old+"/"); n != 1 {
		t.Fatal("the withdrawn clip is not erased")
	}
	g.do("DELETE", "/players/"+player, nil, 204, nil)
	if n := w.count("SELECT count(*) FROM river_job WHERE kind = 'erase_files' AND args->>'prefix' = $1", "players/"+player+"/"); n != 1 {
		t.Fatal("deleting the player should erase the whole folder")
	}
}

func TestReviewerInTheInvitationDoesNotJudgeIt(t *testing.T) {
	w := newWorld(t)
	reviewer, officer, g := w.signIn(seed.Reviewer), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	reviewer.do("POST", "/review/mandates", obj{"user_id": reviewer.me().ID, "club_id": officer.me().Mandates[0].ClubID,
		"kind": "coach", "title": "مدرب", "valid_until": time.Now().AddDate(0, 1, 0)}, 200, nil)
	i, _, _ := confirmed(reviewer, officer)
	told := reviewer.kinds()
	var sent struct{ ID string }
	g.do("POST", "/reports", obj{"about": "invitation", "reason": "money", "note": "المدرب طلب فلوس", "invitation_id": i.ID}, 200, &sent)
	if body := reviewer.reads("/review/reports"); strings.Contains(body, "طلب فلوس") {
		t.Error("the coach reads the complaint about their own invitation")
	}
	if reviewer.kinds() != told {
		t.Error("the coach was told")
	}
	reviewer.refused("POST", "/review/reports/"+sent.ID+"/close", obj{"outcome": "no_action"}, 403, "own_report")
}

func TestReviewerFindsAndTakesDown(t *testing.T) {
	w := newWorld(t)
	coach, officer, g, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	i, _, player := confirmed(coach, officer)
	video := w.approvedClip(player)
	for _, id := range []string{g.me().ID, coach.me().ID, officer.me().ID} {
		var p struct {
			Players, Invitations []struct{ ID string }
		}
		reviewer.do("GET", "/review/people/"+id, nil, 200, &p)
		if len(p.Invitations) != 1 || p.Invitations[0].ID != i.ID || (len(p.Players) > 0) != (id == g.me().ID) {
			t.Fatalf("%+v", p)
		}
	}
	reviewer.refused("POST", "/review/videos/"+video, obj{"approve": true}, 409, "not_in_review")
	reviewer.do("POST", "/review/videos/"+video, obj{"approve": false, "reason": "فيه رقم تليفون"}, 204, nil)
	coach.refused("GET", "/videos/"+video+"/link", nil, 404, "not_found")
	reviewer.do("POST", "/review/players/"+player+"/hide", obj{"reason": "راجع البطاقة"}, 204, nil)
	coach.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.State != "cancelled" {
		t.Fatalf("the hidden card's invitation is %s", i.State)
	}
	if strings.Contains(coach.reads("/invitations/"+i.ID), "first_name") {
		t.Fatal("the coach still reads the hidden card")
	}
}

func TestStorageThatHangs(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian2)
	player := g.firstCenter()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go io.Copy(io.Discard, c)
		}
	}()
	hung := storage.New(storage.Config{Endpoint: "http://" + l.Addr().String(), Region: "auto", Bucket: "b", AccessKey: "a", SecretKey: "b"})
	h, err := api.New(api.Config{Dev: true, MaxClips: 3, MaxPlayerSeconds: 10, MaxUploadBytes: 1 << 20, CodesPerAddress: 20, WebOrigins: []string{webOrigin}},
		w.pool, hung, nil, &phones{}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	d := device{w: &world{t: t, url: srv.URL}, token: g.token}
	var waiting sync.WaitGroup
	for range int(w.pool.Config().MaxConns) + 1 {
		waiting.Go(func() {
			if status, body := d.try("POST", "/players/"+player+"/videos", obj{"size_bytes": 10, "duration_ms": 100, "setting": "match"}); status != 500 {
				t.Errorf("got %d %s", status, body)
			}
		})
	}
	time.Sleep(time.Second)
	start := time.Now()
	res, err := (&http.Client{Timeout: 3 * time.Second}).Get(srv.URL + "/healthz")
	if err != nil {
		t.Fatal("the whole server waits for storage: ", err)
	}
	res.Body.Close()
	if res.StatusCode != 200 || time.Since(start) > time.Second {
		t.Fatalf("health check: %d after %v", res.StatusCode, time.Since(start))
	}
	waiting.Wait() // and nobody waits for ever
}

func TestPlayersForOneAccount(t *testing.T) {
	w := newWorld(t)
	g := w.signIn(seed.Guardian)
	for w.count("SELECT count(*) FROM players p JOIN users u ON u.id = p.guardian_id WHERE u.phone = $1", seed.Guardian) < 10 {
		g.do("POST", "/players", card(), 200, nil)
	}
	g.refused("POST", "/players", card(), 409, "too_many_players")
}

func TestClubBlockFollowsItsCoaches(t *testing.T) {
	w := newWorld(t)
	reviewer, coach, officer, g := w.signIn(seed.Reviewer), w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, _, _ := confirmed(coach, officer)
	var other struct{ ID string }
	reviewer.do("POST", "/review/clubs", obj{"name": "نادي تاني", "governorate": "الجيزة", "official_phone": "123"}, 200, &other)
	reviewer.do("POST", "/review/mandates", obj{"user_id": coach.me().ID, "club_id": other.ID, "kind": "coach", "title": "مدرب",
		"valid_until": time.Now().AddDate(0, 1, 0)}, 200, nil)
	need := coach.need("center", obj{"club_id": other.ID})
	if len(coach.candidates(need)) != 3 {
		t.Fatal("the coach should see the players before the block")
	}
	mandate := coach.me().Mandates[0].ID
	g.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "club"}, 200, nil)
	if n := len(coach.candidates(need)); n != 0 {
		t.Errorf("through the other club the coach sees %d players", n)
	}
	reviewer.do("POST", "/review/mandates/"+mandate+"/revoke", nil, 204, nil)
	if n := len(coach.candidates(need)); n != 0 {
		t.Errorf("after leaving the blocked club the coach sees %d players", n)
	}
}

func TestStrangerCannotUseUpMyCodes(t *testing.T) {
	w := newWorld(t)
	var mine loginCode
	d := device{w: w}
	// The stranger is somewhere else, and asks first and last.
	w.sql("INSERT INTO login_codes (phone, code_hash, expires_at, address) SELECT $1, '', now() + interval '5 minutes', '203.0.113.9' FROM generate_series(1, 12)", seed.Coach)
	d.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, &mine)
	w.sql("INSERT INTO login_codes (phone, code_hash, expires_at, created_at, address) VALUES ($1, '', now() + interval '5 minutes', now() + interval '1 second', '203.0.113.9')", seed.Coach)
	for range 6 { // guesses need the id of the request, which only its owner has
		d.refused("POST", "/auth/login", obj{"phone": seed.Coach, "code": "000000", "client": "app"}, 422, "invalid_request")
		d.refused("POST", "/auth/login", loginCode{"000000", uuid.New().String()}.login(seed.Coach), 401, "wrong_code")
	}
	d.do("POST", "/auth/login", mine.login(seed.Coach), 200, nil)
	// The id alone is worth nothing with another phone.
	d.refused("POST", "/auth/login", mine.login(seed.Coach2), 401, "wrong_code")
	// One phone still can't receive messages without end, and its owner isn't shut out for long.
	w.sql("INSERT INTO login_codes (phone, code_hash, expires_at, address) SELECT $1, '', now(), i::text FROM generate_series(1, 15) i", seed.Officer)
	d.refused("POST", "/auth/code", obj{"phone": seed.Officer}, 429, "too_many_codes")
	w.sql("UPDATE login_codes SET created_at = now() - interval '121 minutes' WHERE phone = $1", seed.Officer)
	d.do("POST", "/auth/code", obj{"phone": seed.Officer}, 200, nil)
	// After 40 in a day it goes slowly: two in two hours.
	w.sql("INSERT INTO login_codes (phone, code_hash, expires_at, address, created_at) SELECT $1, '', now(), i::text, now() - interval '5 hours' FROM generate_series(1, 40) i", seed.Coach2)
	d.do("POST", "/auth/code", obj{"phone": seed.Coach2}, 200, nil)
	d.do("POST", "/auth/code", obj{"phone": seed.Coach2}, 200, nil)
	d.refused("POST", "/auth/code", obj{"phone": seed.Coach2}, 429, "too_many_codes")
}

type slowSender struct{ sent chan string }

func (s slowSender) SendCode(_ context.Context, _, phone, _, _ string) error {
	time.Sleep(500 * time.Millisecond)
	s.sent <- phone
	return nil
}

func (s slowSender) SendText(context.Context, string, string) error { return nil }

func TestAnswerTimeDoesNotTellWhoHasAnAccount(t *testing.T) {
	w := newWorld(t)
	sender := slowSender{make(chan string, 1)}
	h, err := api.New(api.Config{CodesPerAddress: 60, WebOrigins: []string{webOrigin}}, w.pool, w.store, nil, sender, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(h)
	defer srv.Close()
	d := device{w: &world{t: t, url: srv.URL}}
	start := time.Now()
	if body := d.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, nil); strings.Contains(body, "dev_code") {
		t.Error("the code is in the answer outside development")
	}
	if took := time.Since(start); took > 400*time.Millisecond {
		t.Errorf("the answer waited %v for the message", took)
	}
	if phone := <-sender.sent; phone != seed.Coach {
		t.Errorf("sent to %s", phone)
	}
}

func TestInvitationTooFarAhead(t *testing.T) {
	w := newWorld(t)
	coach := w.signIn(seed.Coach)
	need := coach.need("center", nil)
	body := with(with(trial("الصالة"), "need_id", need), "player_id", coach.candidates(need)[0].ID)
	coach.refused("POST", "/invitations", with(body, "starts_at", "9999-01-01T00:00:00Z"), 422, "time_too_far")
	coach.refused("POST", "/invitations", with(body, "starts_at", "2020-01-01T00:00:00Z"), 422, "time_has_passed")
}

func TestUploadJoinedButAnswerLost(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	g := w.signIn(seed.Guardian2)
	player := g.firstCenter()
	file := clip(t, "1", "-vf", "scale=320:180")
	u := g.start(player, file, 1000)
	g.send(file, u)
	key := jobs.OriginalKey(uuid.MustParse(player), uuid.MustParse(u.VideoID))
	var upload string
	if err := w.pool.QueryRow(ctx, "SELECT upload_id FROM videos WHERE id = $1", u.VideoID).Scan(&upload); err != nil {
		t.Fatal(err)
	}
	parts, err := w.store.Parts(ctx, key, upload)
	if err == nil {
		err = w.store.FinishUpload(ctx, key, upload, parts)
	}
	if err != nil {
		t.Fatal(err)
	}
	u = getUpload(g, u.VideoID)
	if len(u.Missing) != 0 {
		t.Fatalf("asks again for %d parts", len(u.Missing))
	}
	g.do("POST", "/videos/"+u.VideoID+"/complete", nil, 200, nil)
	eventually(t, "processing", func() bool { return g.video(player, u.VideoID).Status == "in_review" })
}

func getUpload(d device, video string) (u upload) {
	d.w.t.Helper()
	d.do("GET", "/videos/"+video+"/upload", nil, 200, &u)
	return u
}

// A lost answer on a weak line, and the client sends the same request again.
func TestRepeatedRequestMakesOneThing(t *testing.T) {
	w := newWorld(t)
	g, coach, officer := w.signIn(seed.Guardian2), w.signIn(seed.Coach), w.signIn(seed.Officer)
	need := coach.need("center", nil)
	player := g.firstCenter()
	i, _, _ := confirmed(w.signIn(seed.Coach2), officer)
	idOf := func(body string) string {
		var v struct {
			ID      string
			VideoID string `json:"video_id"`
		}
		if err := json.Unmarshal([]byte(body), &v); err != nil {
			t.Fatal(err)
		}
		return v.ID + v.VideoID
	}
	for _, c := range []struct {
		who         device
		path, table string
		body        obj
	}{
		{g, "/players", "players", card()},
		{g, "/players/" + player + "/videos", "videos", obj{"size_bytes": 1000, "duration_ms": 1000, "setting": "match"}},
		{coach, "/needs", "needs", obj{"club_id": coach.me().Mandates[0].ClubID, "category": "boys", "position": "center", "min_age": 14, "max_age": 17}},
		{coach, "/invitations", "invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player)},
		{g, "/reports", "reports", obj{"about": "coach", "reason": "other", "invitation_id": i.ID}},
	} {
		before := w.count("SELECT count(*) FROM " + c.table)
		key := uuid.New().String()
		var calls sync.WaitGroup
		answers := make([]string, 4)
		for n := range answers { // together, as a client that gave up waiting would
			calls.Go(func() {
				status, body := c.who.try("POST", c.path, c.body, "Idempotency-Key", key)
				if status != 200 {
					t.Errorf("%s: %d %s", c.path, status, body)
				}
				answers[n] = body
			})
		}
		calls.Wait()
		for _, a := range answers {
			if idOf(a) == "" || idOf(a) != idOf(answers[0]) {
				t.Errorf("%s: different answers", c.path)
			}
		}
		if n := w.count("SELECT count(*) FROM " + c.table); n != before+1 {
			t.Errorf("%s made %d things", c.path, n-before)
		}
	}
	// Somebody else's key means nothing.
	key := uuid.New().String()
	_, a := g.try("POST", "/players", card(), "Idempotency-Key", key)
	_, b := w.signIn(seed.Guardian).try("POST", "/players", card(), "Idempotency-Key", key)
	if idOf(a) == idOf(b) {
		t.Error("another account got my player")
	}
	if status, _ := g.try("POST", "/players", card(), "Idempotency-Key", "not-a-uuid"); status != 422 {
		t.Errorf("a bad key got %d", status)
	}
}

func TestBehind(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	if behind, err := db.Behind(ctx, w.pool); err != nil || behind {
		t.Fatal(behind, err)
	}
	w.sql("DELETE FROM goose_db_version WHERE version_id = (SELECT max(version_id) FROM goose_db_version)")
	if behind, err := db.Behind(ctx, w.pool); err != nil || !behind {
		t.Fatal(behind, err)
	}
}

func TestTrialNumbersWithManyPlayers(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	w.sql(`INSERT INTO players (guardian_id, first_name, birth_date, category, position, registration, governorate, source, status)
		SELECT p.guardian_id, 'x', p.birth_date, p.category, p.position, 'free', 'x', 'player', 'published' FROM players p, generate_series(1, 100)`)
	w.sql(`INSERT INTO consents (player_id, kind, version, language, granted_by, expires_at)
		SELECT id, 'show_profile', 1, 'ar', guardian_id, now() + interval '1 day' FROM players WHERE first_name = 'x'`)
	w.sql(`INSERT INTO needs (coach_id, club_id, category, position, min_age, max_age, reply_by)
		SELECT m.user_id, m.club_id, 'boys', x, 6, 17, now() + interval '1 day' FROM mandates m,
		unnest(ARRAY['center', 'point_guard', 'small_forward', 'power_forward', 'shooting_guard']) x, generate_series(1, 20) WHERE m.kind = 'coach'`)
	start := time.Now()
	reviewer.do("GET", "/review/trial", nil, 200, nil)
	took := time.Since(start)
	t.Log(fmt.Sprintf("1,000 players and 200 needs: %v", took))
	if took > 8*time.Second {
		t.Fatalf("took %v", took)
	}
}
