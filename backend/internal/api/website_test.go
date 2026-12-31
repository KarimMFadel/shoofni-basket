package api_test

import (
	"compress/gzip"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"scouting/internal/api"
	"scouting/internal/seed"
)

func TestWebsite(t *testing.T) {
	dir := t.TempDir()
	secret := filepath.Join(t.TempDir(), "secret")
	for name, body := range map[string]string{
		filepath.Join(dir, "index.html"):            "<p>the site",
		filepath.Join(dir, "robots.txt"):            "robots",
		filepath.Join(dir, "assets", "app-1a2b.js"): "run()",
		secret: "server file",
	} {
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(secret, filepath.Join(dir, "link.txt")); err != nil {
		t.Fatal(err)
	}
	site, err := api.New(api.Config{WebDir: dir, VideoOrigin: "https://video.example"}, nil, nil, nil, nil, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		path   string
		status int
		body   string
		cache  string
	}{
		{"/", 200, "<p>the site", "no-cache"},
		{"/players/123", 200, "<p>the site", "no-cache"},
		{"/assets", 200, "<p>the site", "no-cache"},
		{"/robots.txt", 200, "robots", "no-cache"},
		{"/link.txt", 200, "<p>the site", "no-cache"},
		{"/assets/app-1a2b.js", 200, "run()", "public, max-age=31536000, immutable"},
		{"/assets/old.js", 404, "", "no-store"},
		{"/v1/nothing", 404, "", "no-store"},
		{"/docs", 404, "", "no-store"}, // only in development
		{"/openapi.json", 200, "", "no-store"},
	} {
		res := httptest.NewRecorder()
		site.ServeHTTP(res, httptest.NewRequest("GET", c.path, nil))
		if res.Code != c.status || res.Header().Get("Cache-Control") != c.cache || c.body != "" && res.Body.String() != c.body {
			t.Errorf("%s: %d, cache %q, %.40q", c.path, res.Code, res.Header().Get("Cache-Control"), res.Body)
		}
		csp := res.Header().Get("Content-Security-Policy")
		if c.body != "" && (!strings.Contains(csp, "connect-src 'self' https://video.example;") || !strings.Contains(csp, "frame-ancestors 'none'")) {
			t.Errorf("%s: policy %q", c.path, csp)
		}
	}
	get := func(path string, headers ...string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path, nil)
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		res := httptest.NewRecorder()
		site.ServeHTTP(res, req)
		return res
	}
	res := get("/assets/app-1a2b.js", "Accept-Encoding", "gzip, br", "Range", "bytes=0-1")
	zr, err := gzip.NewReader(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if body, err := io.ReadAll(zr); err != nil || string(body) != "run()" || res.Code != 200 ||
		res.Header().Get("Content-Encoding") != "gzip" || res.Header().Get("Content-Length") != "" || res.Header().Get("Vary") != "Accept-Encoding" {
		t.Errorf("compressed: %d %v %q %v", res.Code, res.Header(), body, err)
	}
	again := get("/", "Accept-Encoding", "gzip", "If-Modified-Since", res.Header().Get("Last-Modified"))
	if again.Code != 304 || again.Body.Len() != 0 || again.Header().Get("Content-Encoding") != "" {
		t.Errorf("unchanged page: %d %v", again.Code, again.Header())
	}
	if _, err := api.New(api.Config{WebDir: t.TempDir()}, nil, nil, nil, nil, slog.New(slog.DiscardHandler)); err == nil {
		t.Error("started without an index.html")
	}
}

func TestBrowserMayUploadOnlyFromTheSite(t *testing.T) {
	w := newWorld(t)
	guardian := w.signIn(seed.Guardian2)
	u := guardian.start(guardian.firstCenter(), []byte("hello"), 1000)
	ask := func(origin, method string) string {
		req, _ := http.NewRequest("OPTIONS", u.Missing[0].URL, nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Access-Control-Request-Method", method)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.Header.Get("Access-Control-Allow-Origin")
	}
	if got := ask(webOrigin, "PUT"); got != webOrigin {
		t.Errorf("the site can't upload: %q", got)
	}
	if got := ask("http://other.example", "PUT"); got != "" {
		t.Errorf("another site may upload: %q", got)
	}
	req, _ := http.NewRequest("PUT", u.Missing[0].URL, strings.NewReader("hello"))
	req.Header.Set("Origin", webOrigin)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if body, _ := io.ReadAll(res.Body); res.StatusCode != 200 || res.Header.Get("Access-Control-Allow-Origin") != webOrigin {
		t.Errorf("upload: %d %v %s", res.StatusCode, res.Header, body)
	}
}

func TestReviewerSeesMandatesAndWhoseClipItIs(t *testing.T) {
	w := newWorld(t)
	reviewer, guardian := w.signIn(seed.Reviewer), w.signIn(seed.Guardian2)
	people := func() map[string][]struct{ ID, Kind, ClubName string } {
		var list []struct {
			Phone    string
			Mandates []struct{ ID, Kind, ClubName string }
		}
		reviewer.do("GET", "/review/people", nil, 200, &list)
		m := map[string][]struct{ ID, Kind, ClubName string }{}
		for _, p := range list {
			if p.Mandates == nil {
				t.Fatalf("%s has null mandates", p.Phone)
			}
			m[p.Phone] = p.Mandates
		}
		return m
	}
	before := people()
	if len(before[seed.Coach]) != 1 || before[seed.Coach][0].Kind != "coach" || before[seed.Officer][0].Kind != "officer" || len(before[seed.Guardian]) != 0 {
		t.Fatalf("people: %+v", before)
	}
	reviewer.do("POST", "/review/mandates/"+before[seed.Coach][0].ID+"/revoke", nil, 204, nil)
	if left := people()[seed.Coach]; len(left) != 0 {
		t.Fatalf("a revoked mandate is still listed: %+v", left)
	}

	player := guardian.firstCenter()
	file := clip(t, "1", "-vf", "scale=320:180")
	u := guardian.start(player, file, 1000)
	guardian.send(file, u)
	guardian.do("POST", "/videos/"+u.VideoID+"/complete", nil, 200, nil)
	eventually(t, "processing", func() bool { return guardian.video(player, u.VideoID).Status == "in_review" })
	var queue struct {
		Videos []struct {
			ID, Status string
			FirstName  string `json:"first_name"`
			Age        int
		}
	}
	reviewer.do("GET", "/review/queue", nil, 200, &queue)
	if len(queue.Videos) != 1 || queue.Videos[0].ID != u.VideoID || queue.Videos[0].FirstName != "آدم" || queue.Videos[0].Age != 15 {
		t.Fatalf("queue: %+v", queue)
	}
}
