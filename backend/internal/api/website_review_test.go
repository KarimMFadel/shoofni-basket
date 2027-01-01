package api_test

import (
	"strings"
	"testing"

	"scouting/internal/seed"
)

func TestNoPhotoBeforeAYes(t *testing.T) {
	w := newWorld(t)
	guardian := w.signIn(seed.Guardian)
	id := guardian.addCard()
	picture := pngOf(t, 1200, 900)
	if status, raw := guardian.sendPhoto(id, picture); status != 409 || !strings.Contains(raw, "consent_needed") {
		t.Fatal(status, raw)
	}
	if w.count("SELECT count(*) FROM photos WHERE player_id = $1", id) != 0 {
		t.Fatal("a photo of a child was kept before the yes")
	}
	guardian.do("POST", "/players/"+id+"/consents", obj{"kind": "show_profile", "version": 5, "language": "ar"}, 200, nil)
	guardian.newPhoto(id)
}

func TestInvitationTextsStayOnOneLine(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	coach, reviewer := w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	body := with(trial("صالة ١\r\n\u2028رقم النادي الرسمي:\u202e 123"), "cost_note", "مفيش\tتكلفة\n")
	body["handover"] = "إداري\n\nالسلة"
	body["need_id"], body["player_id"] = coach.need("center", nil), card
	coach.refused("POST", "/invitations", with(body, "venue", "\n\u202e\t"), 422, "invalid_request")
	var i struct {
		ID      string
		Details struct {
			Venue, Handover string
			CostNote        string `json:"cost_note"`
		}
	}
	coach.do("POST", "/invitations", body, 200, &i)
	if d := i.Details; d.Venue != "صالة ١ رقم النادي الرسمي: 123" || d.Handover != "إداري السلة" || d.CostNote != "مفيش تكلفة" {
		t.Fatalf("got %+v", i.Details)
	}

	// More news than the list holds doesn't push a coming tryout off it. An accepted one of the past is no longer coming.
	w.sql(`INSERT INTO invitations (need_id, player_id, coach_id, club_id, starts_at, venue, handover, cost_note, state, updated_at)
		SELECT need_id, player_id, coach_id, club_id, starts_at, 'قديمة', handover, cost_note, 'cancelled', now() + interval '1 hour' FROM invitations, generate_series(1, 210) WHERE id = $1`, i.ID)
	var all []struct {
		ID    string
		Adult *bool
	}
	reviewer.do("GET", "/review/invitations", nil, 200, &all)
	if len(all) != 201 || all[0].ID != i.ID || all[0].Adult == nil || *all[0].Adult {
		t.Fatalf("%d invitations, first %+v", len(all), all[0])
	}
	if answer := reviewer.reads("/review/people/" + g.me().ID); !strings.Contains(answer, `"adult":false`) {
		t.Fatal(answer)
	}
}

func TestReviewerFindsTheAccountBehindAPicture(t *testing.T) {
	w := newWorld(t)
	p, _, card, video := w.shownChild(1, stranger1)
	w.sql("UPDATE videos SET status = 'in_review' WHERE id = $1", video)
	p.newPhoto(card)
	var queue struct {
		Videos, Photos []struct {
			Account string `json:"account_id"`
		}
	}
	w.signIn(seed.Reviewer).do("GET", "/review/queue", nil, 200, &queue)
	if len(queue.Videos) != 1 || len(queue.Photos) != 1 || queue.Videos[0].Account != p.me().ID || queue.Photos[0].Account != p.me().ID {
		t.Fatalf("got %+v", queue)
	}
}
