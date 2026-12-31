package api_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"uuid"

	"scouting/internal/jobs"
	"scouting/internal/seed"
)

// clip makes a phone-like video that carries the place where it was filmed.
func clip(t *testing.T, seconds string, extra ...string) []byte {
	t.Helper()
	path := filepath.Join(t.TempDir(), "clip.mp4")
	args := []string{"-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=" + seconds,
		"-f", "lavfi", "-i", "sine=duration=" + seconds, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
		"-metadata", "location=+31.2001+029.9187/", "-metadata", "comment=secret-phone-model", "-movflags", "use_metadata_tags"}
	args = append(append(args, extra...), path)
	if out, err := exec.Command("ffmpeg", args...).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

type upload struct {
	VideoID string `json:"video_id"`
	Missing []struct {
		Number       int
		Offset, Size int64
		URL          string
	}
}

func (d device) start(player string, file []byte, ms int) (u upload) {
	d.w.t.Helper()
	d.do("POST", "/players/"+player+"/videos", obj{"size_bytes": len(file), "duration_ms": ms, "setting": "match",
		"moments": []obj{{"kind": "shooting", "at_ms": 500}}}, 200, &u)
	return u
}

func put(t *testing.T, url string, body []byte) int {
	t.Helper()
	req, err := http.NewRequest("PUT", url, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	return res.StatusCode
}

func (d device) send(file []byte, u upload) {
	d.w.t.Helper()
	for _, p := range u.Missing {
		if got := put(d.w.t, p.URL, file[p.Offset:p.Offset+p.Size]); got != 200 {
			d.w.t.Fatalf("part %d: %d", p.Number, got)
		}
	}
}

type video struct {
	ID, Status, Failure string
	DurationMs          int `json:"duration_ms"`
}

func (d device) video(player, id string) video {
	d.w.t.Helper()
	var p struct{ Videos []video }
	d.do("GET", "/players/"+player, nil, 200, &p)
	for _, v := range p.Videos {
		if v.ID == id {
			return v
		}
	}
	d.w.t.Fatal("video not found")
	return video{}
}

func (d device) firstCenter() string {
	d.w.t.Helper()
	var players []struct{ ID, Position string }
	d.do("GET", "/players", nil, 200, &players)
	for _, p := range players {
		if p.Position == "center" {
			return p.ID
		}
	}
	d.w.t.Fatal("no center")
	return ""
}

func TestVideoFromPhoneToCoach(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	guardian, coach, reviewer := w.signIn(seed.Guardian2), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	player := guardian.firstCenter()
	file := clip(t, "3", "-b:v", "30M", "-minrate", "30M", "-maxrate", "30M", "-bufsize", "30M", "-x264-params", "nal-hrd=cbr")
	if len(file) < 6<<20 {
		t.Fatalf("the clip needs more than one part, got %d bytes", len(file))
	}
	u := guardian.start(player, file, 3000)
	at := "/videos/" + u.VideoID

	// The connection drops after the first part; the app comes back and carries on.
	if put(t, u.Missing[0].URL, file[:100]) == 200 {
		t.Error("storage accepted a part of another size")
	}
	if got := put(t, u.Missing[0].URL, file[:u.Missing[0].Size]); got != 200 {
		t.Fatalf("part 1: %d", got)
	}
	guardian.refused("POST", at+"/complete", nil, 409, "parts_missing")
	parts := len(u.Missing)
	u = upload{}
	guardian.do("GET", at+"/upload", nil, 200, &u)
	if len(u.Missing) != parts-1 || u.Missing[0].Number != 2 {
		t.Fatalf("resume asks for %+v", u.Missing)
	}
	guardian.send(file, u)
	guardian.do("POST", at+"/complete", nil, 200, nil)
	guardian.do("POST", at+"/complete", nil, 200, nil) // a repeated call is harmless

	eventually(t, "processing", func() bool { return guardian.video(player, u.VideoID).Status != "processing" })
	if v := guardian.video(player, u.VideoID); v.Status != "in_review" || v.DurationMs < 2900 || v.DurationMs > 3200 {
		t.Fatalf("after processing: %+v", v)
	}
	pid, vid := uuid.MustParse(player), uuid.MustParse(u.VideoID)
	eventually(t, "original erased", func() bool {
		there, err := w.store.Exists(ctx, jobs.OriginalKey(pid, vid))
		return err == nil && !there
	})

	need := coach.need("center", nil)
	coach.refused("GET", at+"/link", nil, 404, "not_found") // not reviewed yet
	reviewer.do("POST", "/review/videos/"+u.VideoID, obj{"approve": true}, 204, nil)
	var link struct{ URL string }
	coach.do("GET", at+"/link?quality=720", nil, 200, &link)
	res, err := http.Get(link.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	got, _ := io.ReadAll(res.Body)
	if res.StatusCode != 200 {
		t.Fatalf("link: %d %s", res.StatusCode, got)
	}
	watch := filepath.Join(t.TempDir(), "watch.mp4")
	if err := os.WriteFile(watch, got, 0o600); err != nil {
		t.Fatal(err)
	}
	info, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format_tags:stream=width,height,codec_name", "-of", "json", watch).Output()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(info), `"height": 720`) || strings.Contains(string(info), "31.2001") || strings.Contains(string(info), "secret-phone") {
		t.Fatalf("prepared copy: %s", info)
	}
	if res, err := http.Get(strings.Split(link.URL, "?")[0]); err != nil || res.StatusCode != 403 {
		t.Fatalf("the file opens without a signed link: %v %v", res, err)
	}
	w.signIn(seed.Coach2).refused("GET", at+"/link", nil, 404, "not_found") // has no need that shows this player
	w.signIn(seed.Officer).refused("GET", at+"/link", nil, 404, "not_found")
	if len(coach.candidates(need)[0].Videos)+len(coach.candidates(need)[1].Videos)+len(coach.candidates(need)[2].Videos) != 1 {
		t.Fatal("the clip is missing from the coach's list")
	}

	guardian.do("DELETE", "/players/"+player+"/consents/show_profile", nil, 204, nil)
	coach.refused("GET", at+"/link", nil, 404, "not_found")
	eventually(t, "files erased after the consent was withdrawn", func() bool {
		a, err1 := w.store.Exists(ctx, jobs.PlayableKey(pid, vid, "720"))
		b, err2 := w.store.Exists(ctx, jobs.PlayableKey(pid, vid, "480"))
		return err1 == nil && err2 == nil && !a && !b
	})
}

func TestVideoLimits(t *testing.T) {
	w := newWorld(t) // 3 clips, 10 seconds together
	guardian := w.signIn(seed.Guardian2)
	player := guardian.firstCenter()
	body := func(ms int) obj { return obj{"size_bytes": 1000, "duration_ms": ms, "setting": "training"} }
	at := "/players/" + player + "/videos"
	guardian.refused("POST", at, with(body(1000), "size_bytes", 60<<20), 422, "file_too_big")
	guardian.refused("POST", at, body(12000), 409, "too_long")
	guardian.do("POST", at, body(6000), 200, nil)
	guardian.refused("POST", at, body(6000), 409, "too_long")
	guardian.do("POST", at, body(1000), 200, nil)
	var u upload
	guardian.do("POST", at, body(1000), 200, &u)
	guardian.refused("POST", at, body(1000), 409, "too_many_clips")
	guardian.do("DELETE", "/videos/"+u.VideoID, nil, 204, nil)
	guardian.do("POST", at, body(1000), 200, nil)
}

func TestBadVideosAreRefused(t *testing.T) {
	w := newWorld(t)
	guardian := w.signIn(seed.Guardian2)
	player := guardian.firstCenter()
	for _, c := range []struct {
		name, failure string
		file          []byte
	}{
		{"longer than declared", "too_long", clip(t, "12", "-vf", "scale=320:180")},
		{"not a video", "unreadable", []byte("hello")},
		{"playlist pointing at a server file", "unreadable", []byte("#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n")},
	} {
		u := guardian.start(player, c.file, 1000)
		guardian.send(c.file, u)
		guardian.do("POST", "/videos/"+u.VideoID+"/complete", nil, 200, nil)
		eventually(t, c.name, func() bool { return guardian.video(player, u.VideoID).Status != "processing" })
		if v := guardian.video(player, u.VideoID); v.Status != "failed" || v.Failure != c.failure {
			t.Errorf("%s: %+v", c.name, v)
		}
	}
}
