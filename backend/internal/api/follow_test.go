package api_test

import (
	"strings"
	"testing"

	"scouting/internal/seed"
)

func TestReviewersFollowEveryInvitation(t *testing.T) {
	w := newWorld(t)
	p, g, card, _ := w.shownChild(1, stranger1)
	coach, reviewer := w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	w.sql("DELETE FROM notifications")
	need := coach.need("center", nil)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("الصالة، بوابة ٢"), "need_id", need), "player_id", card), 200, &i)
	if i.State != "awaiting_guardian" {
		t.Fatalf("%+v", i)
	}
	for name, d := range map[string]device{"guardian": g, "player": p.device, "reviewer": reviewer, "officer": w.signIn(seed.Officer)} {
		if d.kinds() != "invitation_received" {
			t.Errorf("the %s was told %q", name, d.kinds())
		}
	}
	if coach.kinds() != "" {
		t.Error("the coach knows")
	}
	p.refused("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 403, "wrong_side")

	type followed struct {
		State, Venue string
		Revision     int
		Adult        bool
		PlayerName   string  `json:"player_name"`
		ClubName     string  `json:"club_name"`
		CoachName    string  `json:"coach_name"`
		StartsAt     string  `json:"starts_at"`
		AnsweredAt   *string `json:"answered_at"`
	}
	read := func() (f followed) {
		t.Helper()
		reviewer.do("GET", "/review/invitations/"+i.ID, nil, 200, &f)
		return f
	}
	if f := read(); f.State != "awaiting_guardian" || f.Venue == "" || f.PlayerName == "" || f.ClubName == "" || f.CoachName == "" || f.StartsAt == "" || f.AnsweredAt != nil || f.Adult {
		t.Fatalf("%+v", f)
	}
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	if f := read(); f.State != "accepted" || f.AnsweredAt == nil {
		t.Fatalf("%+v", f)
	}
	coach.do("PUT", "/invitations/"+i.ID+"/details", trial("مكان تاني"), 200, nil)
	if f := read(); f.State != "awaiting_guardian" || f.Revision != 2 || f.Venue != "مكان تاني" || f.AnsweredAt != nil {
		t.Fatalf("%+v", f)
	}
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 2, "accept": false}, 200, nil)
	if got := reviewer.kinds(); got != "invitation_guardian_declined invitation_changed invitation_accepted invitation_received" {
		t.Fatalf("the reviewer was told %q", got)
	}
	if !strings.Contains(reviewer.reads("/review/invitations"), i.ID) {
		t.Fatal("not in the list")
	}
	for _, d := range []device{coach, g, w.signInWithCodeOnly(seed.Reviewer)} {
		for _, path := range []string{"/review/invitations", "/review/invitations/" + i.ID} {
			if status, _ := d.try("GET", path, nil); status != 403 {
				t.Errorf("%s: %d", path, status)
			}
		}
	}
}

// Invitations that waited for a club go to the family when the program is renewed, and back again.
func TestInvitationsThatWaitedForAClub(t *testing.T) {
	w := newWorld(t)
	coach, g := w.signIn(seed.Coach), w.signIn(seed.Guardian2)
	waiting, _, _ := confirmed(coach, w.signIn(seed.Officer))
	w.sql("UPDATE invitations SET club_decided_by = NULL, club_decided_at = NULL, deciders = '{}'")
	w.sql(part(t, "00017_invitations_without_club", "down"))
	if n := w.count("SELECT count(*) FROM invitations WHERE state = 'awaiting_club'"); n != 1 {
		t.Fatal("the older program must ask the club")
	}
	w.sql("UPDATE invitations SET shown_to_guardian = false")
	w.sql("DELETE FROM notifications")
	w.sql(part(t, "00017_invitations_without_club", "up"))
	var i invitation
	g.do("GET", "/invitations/"+waiting.ID, nil, 200, &i)
	if i.State != "awaiting_guardian" || i.Details == nil || g.kinds() != "invitation_received" {
		t.Fatalf("%+v, told %q", i, g.kinds())
	}
	g.do("POST", "/invitations/"+waiting.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
}
