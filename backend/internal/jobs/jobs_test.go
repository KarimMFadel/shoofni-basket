package jobs

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertest"
	"github.com/riverqueue/river/rivertype"

	"scouting/internal/db"
	"scouting/internal/storage"
)

func setting(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

type world struct {
	Deps
	t             *testing.T
	client        *Client
	player, video uuid.UUID
	broken        func(r *http.Request) bool // storage refuses the requests this picks
}

// newWorld has one clip, uploaded and waiting to be processed, that carries its place of filming.
func newWorld(t *testing.T, seconds string) *world {
	t.Helper()
	t.Parallel()
	return newWorldAlone(t, seconds)
}

func newWorldAlone(t *testing.T, seconds string) *world {
	t.Helper()
	ctx := context.Background()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	adminURL := setting("TEST_DATABASE_URL", "postgres://scouting:dev@localhost:5433/scouting")
	name := "scouting_jobs_" + strings.ReplaceAll(uuid.New().String(), "-", "")
	admin, err := pgx.Connect(ctx, adminURL)
	check(err)
	_, err = admin.Exec(ctx, "CREATE DATABASE "+name)
	check(err)
	t.Cleanup(func() {
		_, _ = admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)")
		admin.Close(ctx)
	})
	u, err := url.Parse(adminURL)
	check(err)
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	check(err)
	t.Cleanup(pool.Close)
	check(db.Migrate(ctx, pool))

	w := &world{t: t}
	target, err := url.Parse(setting("TEST_S3_ENDPOINT", "http://localhost:8333"))
	check(err)
	proxy := &httputil.ReverseProxy{Rewrite: func(r *httputil.ProxyRequest) { r.SetURL(target); r.Out.Host = r.In.Host }}
	front := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if w.broken != nil && w.broken(r) {
			http.Error(rw, "down", http.StatusBadRequest) // the S3 client doesn't try a 400 again
			return
		}
		proxy.ServeHTTP(rw, r)
	}))
	t.Cleanup(front.Close)
	store := storage.New(storage.Config{Endpoint: front.URL, Region: "auto", Bucket: strings.ReplaceAll(name, "_", "-"),
		AccessKey: setting("TEST_S3_ACCESS_KEY", "dev"), SecretKey: setting("TEST_S3_SECRET_KEY", "devsecret")})
	check(store.EnsureBucket(ctx))
	t.Cleanup(func() {
		w.broken = nil
		if err := store.DropBucket(ctx); err != nil {
			t.Error(err)
		}
	})
	w.Deps = Deps{Pool: pool, Store: store, Log: slog.New(slog.DiscardHandler), MaxPlayerTime: 2 * time.Minute, WorkDir: t.TempDir(), KeepLinksDays: 1}
	w.client, err = New(w.Deps)
	check(err)

	check(pool.QueryRow(ctx, `WITH u AS (INSERT INTO users (phone, name) VALUES ('+201900000009', 'x') RETURNING id),
		p AS (INSERT INTO players (guardian_id, first_name, birth_date, category, position, registration, governorate, source)
			SELECT id, 'x', '2012-01-01', 'boys', 'center', 'free', 'x', 'player' FROM u RETURNING id)
		INSERT INTO videos (player_id, status, upload_id, size_bytes, duration_ms, setting)
			SELECT id, 'processing', 'x', 1, 1, 'match' FROM p RETURNING player_id, id`).Scan(&w.player, &w.video))
	file := filepath.Join(t.TempDir(), "clip.mp4")
	out, err := exec.Command("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration="+seconds,
		"-c:v", "libx264", "-preset", "ultrafast", "-metadata", "location=+31.2001+029.9187/", file).CombinedOutput()
	if err != nil {
		t.Fatal(string(out))
	}
	check(store.Upload(ctx, OriginalKey(w.player, w.video), file, "video/mp4"))
	return w
}

// work runs one try of the video job here, without the queue.
func (w *world) work(ctx context.Context, attempt int) error {
	job := &river.Job[ProcessVideo]{
		JobRow: &rivertype.JobRow{Attempt: attempt, MaxAttempts: ProcessVideo{}.InsertOpts().MaxAttempts},
		Args:   ProcessVideo{PlayerID: w.player, VideoID: w.video},
	}
	return (&processVideo{Deps: w.Deps}).Work(rivertest.WorkContext(ctx, w.client), job)
}

func (w *world) status() (s string) {
	w.t.Helper()
	if err := w.Pool.QueryRow(context.Background(), "SELECT status FROM videos").Scan(&s); err != nil {
		w.t.Fatal(err)
	}
	return s
}

func (w *world) erasures() (prefixes []string) {
	w.t.Helper()
	rows, err := w.Pool.Query(context.Background(), "SELECT args->>'prefix' FROM river_job WHERE kind = 'erase_files' ORDER BY id")
	if err == nil {
		prefixes, err = pgx.CollectRows(rows, pgx.RowTo[string])
	}
	if err != nil {
		w.t.Fatal(err)
	}
	return prefixes
}

func (w *world) stored(key string) bool {
	w.t.Helper()
	there, err := w.Store.Exists(context.Background(), key)
	if err != nil {
		w.t.Fatal(err)
	}
	return there
}

func (w *world) nothingOnDisk() {
	w.t.Helper()
	if left, _ := os.ReadDir(w.WorkDir); len(left) != 0 {
		w.t.Errorf("left on the server's disk: %v", left)
	}
}

func TestEncodingThatNeverFinishes(t *testing.T) {
	w := newWorld(t, "20")
	w.limits = &limits{transfer: time.Minute, encode: 300 * time.Millisecond}
	for attempt := 1; attempt < clipTries; attempt++ {
		if err := w.work(context.Background(), attempt); err == nil {
			t.Fatalf("gave up at try %d", attempt)
		}
	}
	if err := w.work(context.Background(), clipTries); err != nil {
		t.Fatalf("the clip was not given up: %v", err)
	}
	if s := w.status(); s != "failed" {
		t.Errorf("the clip is %s", s)
	}
	if e := w.erasures(); len(e) != 1 || e[0] != VideoPrefix(w.player, w.video) {
		t.Errorf("erasures: %v", e)
	}
	w.nothingOnDisk()
}

func TestStorageThatHangsIsNotTheClipsFault(t *testing.T) {
	w := newWorld(t, "1")
	w.limits = &limits{transfer: 200 * time.Millisecond, encode: time.Minute}
	w.broken = func(r *http.Request) bool { <-r.Context().Done(); return true }
	for attempt := 1; attempt <= clipTries+2; attempt++ {
		if err := w.work(context.Background(), attempt); err == nil {
			t.Fatalf("gave up at try %d", attempt)
		}
	}
	// Nor is the whole job running out of time.
	w.limits = nil
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	if err := w.work(ctx, clipTries); err == nil {
		t.Fatal("gave up")
	}
	if s := w.status(); s != "processing" || len(w.erasures()) != 0 {
		t.Fatalf("the family's clip is lost: %s", s)
	}
}

// killed puts a program that a signal kills in place of the real one.
func killed(t *testing.T, program string) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, program), []byte("#!/bin/sh\nkill -KILL $$\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	old := os.Getenv("PATH")
	if err := os.Setenv("PATH", dir+":"+old); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Setenv("PATH", old) })
}

// Not parallel with the others, because it changes PATH.
func TestKilledProgramsAreCountedApart(t *testing.T) {
	for _, program := range []string{"ffmpeg", "ffprobe"} {
		t.Run(program, func(t *testing.T) {
			w := newWorldAlone(t, "1")
			w.broken = func(*http.Request) bool { return true }
			for attempt := 1; attempt <= 4; attempt++ {
				if w.work(context.Background(), attempt) == nil {
					t.Fatal("no error without storage")
				}
			}
			w.broken = nil
			killed(t, program)
			for n := 1; n < clipTries; n++ {
				if err := w.work(context.Background(), 4+n); err == nil {
					t.Fatalf("given up after storage trouble and %d failures of %s: %s", n, program, w.status())
				}
			}
			if err := w.work(context.Background(), 4+clipTries); err != nil || w.status() != "failed" {
				t.Fatalf("never given up: %v, %s", err, w.status())
			}
		})
	}
}

func TestStoppingTheServerIsNotTheClipsFault(t *testing.T) {
	w := newWorld(t, "20")
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(300*time.Millisecond, cancel)
	err := w.work(ctx, ProcessVideo{}.InsertOpts().MaxAttempts)
	if _, ok := errors.AsType[*river.JobSnoozeError](err); !ok {
		t.Fatalf("got %v", err)
	}
	if s := w.status(); s != "processing" || len(w.erasures()) != 0 {
		t.Errorf("the clip is %s", s)
	}
	w.nothingOnDisk()
}

func TestStorageIsDownForAWhile(t *testing.T) {
	w := newWorld(t, "1")
	w.broken = func(*http.Request) bool { return true }
	for attempt := 1; attempt <= 24; attempt++ {
		if err := w.work(context.Background(), attempt); err == nil {
			t.Fatalf("gave up at try %d", attempt)
		}
	}
	w.broken = nil
	if s := w.status(); s != "processing" || !w.stored(OriginalKey(w.player, w.video)) {
		t.Fatalf("the family's clip is lost: %s", s)
	}
	var wait time.Duration
	for attempt := 1; attempt < 25; attempt++ {
		wait += waitAfter(attempt)
	}
	if wait < 7*24*time.Hour {
		t.Errorf("gives up after %v", wait)
	}
	if err := w.work(context.Background(), 25); err != nil {
		t.Fatal(err)
	}
	if s := w.status(); s != "in_review" {
		t.Errorf("after storage came back the clip is %s", s)
	}
	// The original goes by its own job, saved together with the result.
	if e := w.erasures(); len(e) != 1 || e[0] != OriginalKey(w.player, w.video) {
		t.Errorf("erasures: %v", e)
	}
}

func TestWithdrawnWhileCopiesAreStored(t *testing.T) {
	w := newWorld(t, "1")
	ctx := context.Background()
	w.broken = func(r *http.Request) bool {
		if r.Method == "PUT" && strings.HasSuffix(r.URL.Path, "480.mp4") {
			_, _ = w.Pool.Exec(ctx, "DELETE FROM videos") // the first copy is already there
			return true
		}
		return false
	}
	if err := w.work(ctx, 1); err == nil {
		t.Fatal("the second copy should have failed")
	}
	w.broken = nil
	if !w.stored(PlayableKey(w.player, w.video, "720")) {
		t.Fatal("the test needs a copy that was left behind")
	}
	if err := w.work(ctx, 2); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{PlayableKey(w.player, w.video, "720"), OriginalKey(w.player, w.video)} {
		if w.stored(key) {
			t.Errorf("%s stays for ever", key)
		}
	}
}

func TestCleanUpFindsAClipWithoutAJob(t *testing.T) {
	w := newWorld(t, "1")
	ctx := context.Background()
	clean := func() (jobs int) {
		if err := (&cleanUp{Deps: w.Deps}).Work(rivertest.WorkContext(ctx, w.client), &river.Job[CleanUp]{}); err != nil {
			t.Fatal(err)
		}
		if err := w.Pool.QueryRow(ctx, "SELECT count(*) FROM river_job WHERE kind = 'process_video'").Scan(&jobs); err != nil {
			t.Fatal(err)
		}
		return jobs
	}
	if n := clean(); n != 0 {
		t.Fatalf("%d jobs for a clip that just arrived", n)
	}
	if _, err := w.Pool.Exec(ctx, "UPDATE videos SET created_at = now() - interval '2 hours'"); err != nil {
		t.Fatal(err)
	}
	if n := clean(); n != 1 {
		t.Fatalf("%d jobs for the lost clip", n)
	}
	if n := clean(); n != 1 {
		t.Fatalf("a clip that has its job got another: %d", n)
	}
}

func TestErasureNeverGivesUpAndIsNoticed(t *testing.T) {
	w := newWorld(t, "1")
	ctx := context.Background()
	var log strings.Builder
	w.Log = slog.New(slog.NewTextHandler(&log, nil))
	if _, err := w.client.Insert(ctx, EraseFiles{Prefix: "x"}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Pool.Exec(ctx, "UPDATE river_job SET created_at = now() - interval '2 days'"); err != nil {
		t.Fatal(err)
	}
	if err := (&cleanUp{Deps: w.Deps}).Work(rivertest.WorkContext(ctx, w.client), &river.Job[CleanUp]{}); err != nil {
		t.Fatal(err)
	}
	errorLog{w.Log}.HandleError(ctx, &rivertype.JobRow{Kind: "erase_files"}, errors.New("no storage"))
	if strings.Count(log.String(), "level=ERROR") != 2 {
		t.Errorf("log: %s", log.String())
	}
	next := (&eraseFiles{}).NextRetry(&river.Job[EraseFiles]{JobRow: &rivertype.JobRow{Attempt: 500}})
	if wait := time.Until(next); wait > 6*time.Hour || wait < 5*time.Hour {
		t.Errorf("waits %v", wait)
	}
}

func TestEmptyWorkDirTakesOnlyOurs(t *testing.T) {
	dir := t.TempDir()
	for _, d := range []string{workPrefix + "1", "somebody-else"} {
		if err := os.MkdirAll(filepath.Join(dir, d, "x"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := EmptyWorkDir(dir); err != nil {
		t.Fatal(err)
	}
	if left, _ := os.ReadDir(dir); len(left) != 1 || left[0].Name() != "somebody-else" {
		t.Fatalf("%v", left)
	}
}

// Two tries of one clip: the slow one must not erase what the other finished.
func TestLateFailureSparesAFinishedClip(t *testing.T) {
	w := newWorld(t, "1")
	ctx := context.Background()
	v, err := db.New(w.Pool).Video(ctx, w.video)
	if err != nil {
		t.Fatal(err)
	}
	if err := w.work(ctx, 1); err != nil {
		t.Fatal(err)
	}
	before := len(w.erasures())
	if err := (&processVideo{Deps: w.Deps}).fail(rivertest.WorkContext(ctx, w.client), v, "processing_error"); err != nil {
		t.Fatal(err)
	}
	if w.status() != "in_review" || len(w.erasures()) != before {
		t.Fatalf("%s, erasures %v", w.status(), w.erasures())
	}
}
