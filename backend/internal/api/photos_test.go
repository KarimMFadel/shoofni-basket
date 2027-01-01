package api_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"scouting/internal/seed"
)

func pngOf(t *testing.T, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewGray(image.Rect(0, 0, w, h))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

type ownPhoto struct {
	ID, Status, Reason string
	Photo              *struct{ Small, Large string }
}

// sendPhoto answers the status and what came back.
func (d device) sendPhoto(player string, body []byte) (int, string) {
	d.w.t.Helper()
	req, err := http.NewRequest("PUT", d.w.url+"/v1/players/"+player+"/photo", bytes.NewReader(body))
	if err != nil {
		d.w.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "image/png")
	req.Header.Set("Authorization", "Bearer "+d.token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		d.w.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		d.w.t.Fatal(err)
	}
	return res.StatusCode, string(raw)
}

func (d device) newPhoto(player string) (p ownPhoto) {
	d.w.t.Helper()
	status, raw := d.sendPhoto(player, pngOf(d.w.t, 1200, 900))
	if err := json.Unmarshal([]byte(raw), &p); err != nil || status != 200 {
		d.w.t.Fatal(status, raw, err)
	}
	return p
}

func (d device) photosOf(player string) (states []string) {
	d.w.t.Helper()
	var p struct{ Photos []ownPhoto }
	d.do("GET", "/players/"+player, nil, 200, &p)
	for _, f := range p.Photos {
		states = append(states, f.Status)
	}
	slices.Sort(states)
	return states
}

func (d device) cardPhoto(player string) string {
	d.w.t.Helper()
	var c struct{ Photo *struct{ Large string } }
	d.do("GET", "/cards/"+player, nil, 200, &c)
	if c.Photo == nil {
		return ""
	}
	return c.Photo.Large
}

func opens(t *testing.T, link string) int {
	t.Helper()
	res, err := http.Get(link)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode == 200 && res.Header.Get("Content-Type") != "image/jpeg" {
		t.Fatalf("type %s", res.Header.Get("Content-Type"))
	}
	return res.StatusCode
}

func TestAPhotoFromPhoneToCard(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	viewer, coach, reviewer := w.signIn(seed.Adult), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	need := coach.need("center", nil)

	first := p.newPhoto(card)
	if first.Status != "in_review" || opens(t, first.Photo.Small) != 200 || opens(t, first.Photo.Large) != 200 {
		t.Fatalf("%+v", first)
	}
	if opens(t, strings.Split(first.Photo.Large, "?")[0]) != 403 {
		t.Fatal("opens without a signed link")
	}
	if viewer.cardPhoto(card) != "" || strings.Contains(viewer.reads("/cards"), "photo-") || strings.Contains(coach.reads("/needs/"+need+"/players"), "photo-") {
		t.Fatal("shown before the review")
	}
	var queue struct {
		Photos []struct {
			ownPhoto
			PlayerID string `json:"player_id"`
		}
	}
	reviewer.do("GET", "/review/queue", nil, 200, &queue)
	if len(queue.Photos) != 1 || queue.Photos[0].PlayerID != card || opens(t, queue.Photos[0].Photo.Large) != 200 {
		t.Fatalf("%+v", queue)
	}
	p.refused("POST", "/review/photos/"+first.ID, obj{"approve": true}, 403, "forbidden")
	reviewer.refused("POST", "/review/photos/"+first.ID, obj{"approve": false}, 422, "reason_needed")
	reviewer.do("POST", "/review/photos/"+first.ID, obj{"approve": true}, 204, nil)
	reviewer.refused("POST", "/review/photos/"+first.ID, obj{"approve": true}, 409, "not_in_review")
	if opens(t, viewer.cardPhoto(card)) != 200 || !strings.Contains(coach.reads("/needs/"+need+"/players"), first.ID) || p.cardPhoto(card) == "" {
		t.Fatal("not shown")
	}
	w.sql("DELETE FROM card_views")
	if !strings.Contains(viewer.reads("/cards"), first.ID) || w.count("SELECT count(*) FROM card_views WHERE viewer_id = $1 AND player_id = $2 AND NOT opened", viewer.me().ID, card) != 1 {
		t.Fatal("the list must show it and keep it on record")
	}
	if !strings.Contains(reviewer.reads("/review/history/"+card), `"action":"photo"`) {
		t.Fatal("not in the history")
	}

	// An older yes doesn't cover the photo.
	w.sql("UPDATE consents SET version = 1 WHERE player_id = $1", card)
	if strings.Contains(coach.reads("/needs/"+need+"/players"), "photo-") || coach.cardPhoto(card) != "" {
		t.Fatal("shown on an older yes")
	}
	w.sql("UPDATE consents SET version = (SELECT max(version) FROM consent_texts WHERE kind = 'show_profile') WHERE player_id = $1", card)

	// A newer one waits, twice, and the approved one stays. A refusal erases only the new one.
	second := g.newPhoto(card)
	third := g.newPhoto(card)
	reviewer.refused("POST", "/review/photos/"+second.ID, obj{"approve": true}, 404, "not_found")
	if !strings.Contains(viewer.cardPhoto(card), first.ID) || !slices.Equal(p.photosOf(card), []string{"approved", "in_review"}) {
		t.Fatal(p.photosOf(card))
	}
	reviewer.do("POST", "/review/photos/"+third.ID, obj{"approve": false, "reason": "فيها حد تاني"}, 204, nil)
	eventually(t, "the refused files to go", func() bool { return opens(t, third.Photo.Large) == 404 && opens(t, second.Photo.Small) == 404 })
	if !slices.Equal(g.photosOf(card), []string{"approved", "rejected"}) || w.count("SELECT count(*) FROM notifications WHERE kind = 'photo_rejected'") != 2 {
		t.Fatal(g.photosOf(card))
	}
	fourth := p.newPhoto(card)
	reviewer.do("POST", "/review/photos/"+fourth.ID, obj{"approve": true}, 204, nil)
	eventually(t, "the replaced files to go", func() bool { return opens(t, first.Photo.Large) == 404 })
	if !strings.Contains(viewer.cardPhoto(card), fourth.ID) || !slices.Equal(p.photosOf(card), []string{"approved"}) {
		t.Fatal(p.photosOf(card))
	}

	// The guardian removes it alone, and a withdrawn yes takes the next one along.
	g.do("DELETE", "/players/"+card+"/photo", nil, 204, nil)
	if viewer.cardPhoto(card) != "" || len(p.photosOf(card)) != 0 {
		t.Fatal("still there")
	}
	fifth := p.newPhoto(card)
	g.do("DELETE", "/players/"+card+"/consents/show_profile", nil, 204, nil)
	eventually(t, "every file to go", func() bool { return opens(t, fifth.Photo.Large) == 404 && opens(t, fourth.Photo.Large) == 404 })
	if w.count("SELECT count(*) FROM photos") != 0 {
		t.Fatal("rows left")
	}
}

func TestPhotosThatAreRefused(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	refused := func(d device, body []byte, status int, code string) {
		t.Helper()
		if s, raw := d.sendPhoto(card, body); s != status || !strings.Contains(raw, code) {
			t.Fatalf("%d %s", s, raw)
		}
	}
	refused(w.signIn(seed.Adult), pngOf(t, 9, 9), 404, "not_found")
	refused(device{w: w}, pngOf(t, 9, 9), 401, "signed_out")
	refused(w.signUp(2, stranger2).device, pngOf(t, 9, 9), 403, "guardian_approval_needed")
	refused(p.device, []byte("<svg/>"), 422, "unreadable_photo")
	refused(p.device, pngOf(t, 6000, 5000), 422, "photo_too_big")
	refused(p.device, make([]byte, 6<<20), 413, "")
	if w.count("SELECT count(*) FROM photos") != 0 {
		t.Fatal("something stayed")
	}
	// The server stopped in the middle of an upload.
	w.sql("INSERT INTO photos (player_id, status, created_at) VALUES ($1, 'uploading', now() - interval '2 hours')", card)
	if len(p.photosOf(card)) != 0 {
		t.Fatal("half a photo is shown")
	}
	w.cleanUp()
	if w.count("SELECT count(*) FROM photos") != 0 || w.count("SELECT count(*) FROM river_job WHERE kind = 'erase_files' AND args->>'prefix' LIKE '%photo-%'") != 1 {
		t.Fatal("left behind")
	}
	for range photosTried {
		if s, _ := g.sendPhoto(card, []byte("x")); s == 429 {
			return
		}
	}
	t.Fatal("one account can keep the server busy")
}

const photosTried = 30

// The store may still be writing a copy when the first look finds nothing.
func TestAFailedPhotoIsErasedTwice(t *testing.T) {
	w := newWorld(t)
	p, _, card, _ := w.shownChild(1, stranger1)
	w.sql("ALTER TABLE photos ADD CONSTRAINT never_arrives CHECK (status = 'uploading')")
	if status, raw := p.sendPhoto(card, pngOf(t, 9, 9)); status != 500 {
		t.Fatalf("%d %s", status, raw)
	}
	const erasing = "SELECT count(*) FROM river_job WHERE kind = 'erase_files' AND args->>'prefix' LIKE '%photo-%'"
	if all, later := w.count(erasing), w.count(erasing+" AND scheduled_at > now() + interval '30 seconds'"); all != 2 || later != 1 {
		t.Fatalf("%d, %d of them later", all, later)
	}
}
