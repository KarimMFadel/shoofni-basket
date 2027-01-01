package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/api"
	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
	"scouting/internal/seed"
	"scouting/internal/storage"
)

// The tests run against the real PostgreSQL and S3 store from compose.yaml.
func setting(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

var adminURL = setting("TEST_DATABASE_URL", "postgres://scouting:dev@localhost:5433/scouting")

func databaseURL(name string) string {
	u, err := url.Parse(adminURL)
	if err != nil {
		panic(err)
	}
	u.Path = "/" + name
	return u.String()
}

const webOrigin = "http://site.example"

const template = "scouting_test_template"

// prepare builds one migrated and seeded database that every test copies.
var prepare = sync.OnceValue(func() error {
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		return fmt.Errorf("start the test services with `make services`: %w", err)
	}
	defer admin.Close(ctx)
	for _, sql := range []string{"DROP DATABASE IF EXISTS " + template + " WITH (FORCE)", "CREATE DATABASE " + template} {
		if _, err := admin.Exec(ctx, sql); err != nil {
			return err
		}
	}
	pool, err := pgxpool.New(ctx, databaseURL(template))
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return err
	}
	return seed.Run(ctx, pool, io.Discard)
})

type world struct {
	t      *testing.T
	url    string
	pool   *pgxpool.Pool
	store  *storage.S3
	key    *securityKey // the seeded reviewer's
	phones *phones
	work   *jobs.Client
}

// phones keeps what was sent, instead of sending it.
type phones struct {
	mu   sync.Mutex
	sent []message
	down error // the provider's answer, while it takes nothing
	slow time.Duration
}

func (p *phones) fail(err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.down = err
}

type message struct{ phone, text string }

func (p *phones) SendCode(_ context.Context, purpose, phone, language, _ string) error {
	return p.SendText(context.Background(), phone, "code:"+purpose+":"+language)
}

func (p *phones) slowly(by time.Duration) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.slow = by
}

func (p *phones) SendText(_ context.Context, phone, text string) error {
	p.mu.Lock()
	slow := p.slow
	p.mu.Unlock()
	time.Sleep(slow)
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.down != nil {
		return p.down
	}
	p.sent = append(p.sent, message{phone, text})
	return nil
}

// texts are the messages, without codes, that reached one phone.
func (p *phones) texts(phone string) (list []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, m := range p.sent {
		if m.phone == phone && !strings.HasPrefix(m.text, "code:") {
			list = append(list, m.text)
		}
	}
	return list
}

var signUpRules = guardian.Rules{
	MinAge: 6, MaxAge: 60, WaitDays: 7, DeclinedDays: 90, PlayersEach: 4, PerRequest: 3, PerPhone: 3, PerPlayer: 6, NotMyChildMax: 2,
	ResendAfter: time.Hour, HeldDays: 30, EndedDays: 90, LinkKey: []byte("a key for links"), PhoneKey: []byte("a key for phones"), Site: webOrigin,
}

var createDatabase sync.Mutex // PostgreSQL copies a template for one caller at a time

func newWorld(t *testing.T) *world {
	t.Helper()
	t.Parallel()
	ctx := context.Background()
	if err := prepare(); err != nil {
		t.Fatal(err)
	}
	name := "scouting_test_" + strings.ReplaceAll(uuid.New().String(), "-", "")
	exec := func(sql string) error {
		admin, err := pgx.Connect(ctx, adminURL)
		if err != nil {
			return err
		}
		defer admin.Close(ctx)
		_, err = admin.Exec(ctx, sql)
		return err
	}
	createDatabase.Lock()
	err := exec("CREATE DATABASE " + name + " TEMPLATE " + template)
	createDatabase.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = exec("DROP DATABASE " + name + " WITH (FORCE)") })

	pool, err := pgxpool.New(ctx, databaseURL(name))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	// Its own bucket too: copied databases share player ids, so in one bucket
	// erasing a player in one test would erase another test's files.
	store := storage.New(storage.Config{
		Endpoint: setting("TEST_S3_ENDPOINT", "http://localhost:8333"), Region: "auto", Bucket: strings.ReplaceAll(name, "_", "-"),
		AccessKey: setting("TEST_S3_ACCESS_KEY", "dev"), SecretKey: setting("TEST_S3_SECRET_KEY", "devsecret"),
	})
	if err := store.EnsureBucket(ctx, webOrigin); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.DropBucket(ctx); err != nil {
			t.Error(err)
		}
	})
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	sent := &phones{}
	work, err := jobs.New(jobs.Deps{Sender: sent, Guardian: signUpRules, Pool: pool, Store: store, Log: log, MaxPlayerTime: 10 * time.Second, WorkDir: t.TempDir(), KeepLinksDays: 365})
	if err != nil {
		t.Fatal(err)
	}
	if err := work.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = work.StopAndCancel(ctx) })
	handler, err := api.New(api.Config{
		Dev: true, MinAppVersion: "0.1.0", MaxClips: 3, MaxPlayerSeconds: 10, MaxUploadBytes: 50 << 20, ReplyHours: 72, AdultsNeedCheck: true, CardsPerDay: 5, CodesPerAddress: 20, SignUpsPerAddress: 200, Guardian: signUpRules, WebOrigins: []string{webOrigin},
	}, pool, store, work, sent, log)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return &world{t, srv.URL, pool, store, newSecurityKey(), sent, work}
}

// device is one signed-in phone.
type device struct {
	w     *world
	token string
}

func (w *world) signIn(phone string) device {
	w.t.Helper()
	d := w.signInWithCodeOnly(phone)
	if phone == seed.Reviewer {
		w.key.pass(d)
	}
	return d
}

func (w *world) signInWithCodeOnly(phone string) device {
	w.t.Helper()
	var sent loginCode
	d := device{w: w}
	d.do("POST", "/auth/code", obj{"phone": phone}, 200, &sent)
	var in struct{ Token string }
	d.do("POST", "/auth/login", sent.login(phone), 200, &in)
	d.token = in.Token
	return d
}

type obj = map[string]any

type loginCode struct {
	DevCode   string `json:"dev_code"`
	RequestID string `json:"request_id"`
}

func (c loginCode) login(phone string) obj {
	return obj{"phone": phone, "code": c.DevCode, "request_id": c.RequestID, "client": "app"}
}

// do calls the API, checks the status and decodes the answer into result.
func (d device) do(method, path string, body any, status int, result any) string {
	d.w.t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			d.w.t.Fatal(err)
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, d.w.url+"/v1"+path, r)
	if err != nil {
		d.w.t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if d.token != "" {
		req.Header.Set("Authorization", "Bearer "+d.token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		d.w.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		d.w.t.Fatal(err)
	}
	if res.StatusCode != status {
		d.w.t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.StatusCode, status, raw)
	}
	if result != nil {
		if err := json.Unmarshal(raw, result); err != nil {
			d.w.t.Fatalf("%s %s: %v: %s", method, path, err, raw)
		}
	}
	return string(raw)
}

// refused checks both the status and the stable error code.
func (d device) refused(method, path string, body any, status int, code string) {
	d.w.t.Helper()
	var p struct{ Code string }
	d.do(method, path, body, status, &p)
	if p.Code != code {
		d.w.t.Fatalf("%s %s: got code %q, want %q", method, path, p.Code, code)
	}
}

type me struct {
	ID       string
	Mandates []struct {
		ID     string
		ClubID string `json:"club_id"`
		Active bool
	}
}

func (d device) me() (m me) {
	d.w.t.Helper()
	d.do("GET", "/me", nil, 200, &m)
	return m
}

type candidate struct {
	ID        string
	Age       int
	FirstName string `json:"first_name"`
	HeightCm  *int   `json:"height_cm"`
	Videos    []struct{ ID string }
	Response  *struct{ Decision, Note string }
}

func (d device) need(position string, extra obj) (id string) {
	d.w.t.Helper()
	body := obj{"club_id": d.me().Mandates[0].ClubID, "category": "boys", "position": position, "min_age": 14, "max_age": 17}
	for k, v := range extra {
		body[k] = v
	}
	var n struct{ ID string }
	d.do("POST", "/needs", body, 200, &n)
	return n.ID
}

func (d device) candidates(need string) (c []candidate) {
	d.w.t.Helper()
	d.do("GET", "/needs/"+need+"/players", nil, 200, &c)
	return c
}

type invitation struct {
	ID            string
	State         string
	Revision      int
	As            string
	Details       *struct{ Venue string }
	EndReason     string                        `json:"end_reason"`
	GuardianPhone *string                       `json:"guardian_phone"`
	ConfirmedBy   *struct{ Name, Title string } `json:"confirmed_by"`
}

func trial(venue string) obj {
	return obj{"starts_at": time.Now().Add(72 * time.Hour), "venue": venue, "handover": "إداري السلة", "cost_note": "مفيش تكلفة"}
}

func with(a obj, k string, v any) obj {
	b := obj{k: v}
	for k, v := range a {
		if _, set := b[k]; !set {
			b[k] = v
		}
	}
	return b
}

// bornToday turns this many years old today, by the date in Egypt.
func bornToday(years int) time.Time {
	cairo, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		panic(err)
	}
	return time.Now().In(cairo).AddDate(-years, 0, 0)
}

// card is a valid new player.
func card() obj {
	return obj{
		"first_name": "تجربة", "birth_date": time.Now().AddDate(-15, 0, -10).Format(time.DateOnly), "category": "boys",
		"position": "center", "height_cm": 195, "experience": "مدرسة", "registration": "free", "governorate": "القاهرة",
		"information_source": "player",
	}
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(30 * time.Second); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatal("timed out waiting: " + what)
}
