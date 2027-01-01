package api_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"scouting/internal/seed"
)

// From a new card to a family that said yes, then a change of place.
func TestWholeJourney(t *testing.T) {
	w := newWorld(t)
	guardian, coach := w.signIn(seed.Guardian), w.signIn(seed.Coach)
	officer, reviewer := w.signIn(seed.Officer), w.signIn(seed.Reviewer)

	var p struct{ ID, Status string }
	guardian.do("POST", "/players", with(card(), "governorate", "أسوان"), 200, &p)
	guardian.refused("POST", "/players/"+p.ID+"/submit", nil, 409, "consent_needed")
	guardian.refused("POST", "/players/"+p.ID+"/consents", obj{"kind": "show_profile", "version": 9}, 409, "consent_text_changed")
	guardian.do("POST", "/players/"+p.ID+"/consents", obj{"kind": "show_profile", "version": 1}, 200, nil)
	guardian.do("POST", "/players/"+p.ID+"/submit", nil, 204, nil)

	need := coach.need("center", nil)
	seen := func() bool {
		for _, c := range coach.candidates(need) {
			if c.ID == p.ID {
				return true
			}
		}
		return false
	}
	if seen() {
		t.Fatal("a card in review is shown to the coach")
	}
	reviewer.refused("POST", "/review/players/"+p.ID, obj{"revision": 1, "approve": false}, 422, "reason_needed")
	reviewer.do("POST", "/review/players/"+p.ID, obj{"revision": 1, "approve": true}, 204, nil)
	if !seen() {
		t.Fatal("the published card is not shown to the coach")
	}

	answer := "/needs/" + need + "/players/" + p.ID + "/response"
	coach.refused("PUT", answer, obj{"decision": "question"}, 422, "question_missing")
	coach.do("PUT", answer, obj{"decision": "question", "note": "عايز أشوف دفاعه"}, 200, nil)

	var i invitation
	invite := with(with(trial("الصالة المغطاة، بوابة ٢"), "need_id", need), "player_id", p.ID)
	coach.do("POST", "/invitations", invite, 200, &i)
	coach.refused("POST", "/invitations", invite, 409, "already_invited")
	for _, c := range coach.candidates(need) {
		if c.ID == p.ID && (c.Response.Decision != "trial" || c.Response.Note != "عايز أشوف دفاعه") {
			t.Fatalf("inviting should mark the answer as trial and keep the note: %+v", c.Response)
		}
	}
	at := "/invitations/" + i.ID
	guardian.refused("GET", at, nil, 404, "not_found") // the club has not confirmed anything yet
	coach.refused("POST", at+"/club-decision", obj{"revision": 1, "approve": true}, 403, "wrong_side")

	officer.do("POST", at+"/club-decision", obj{"revision": 1, "approve": true}, 200, &i)
	guardian.do("GET", at, nil, 200, &i)
	if i.As != "guardian" || i.State != "awaiting_guardian" || i.Details == nil || i.ConfirmedBy.Title != "إداري السلة" {
		t.Fatalf("guardian sees %+v", i)
	}
	officer.refused("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true}, 403, "wrong_side")
	guardian.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true, "share_phone": true}, 200, nil)
	officer.do("GET", at, nil, 200, &i)
	if i.State != "accepted" || i.GuardianPhone == nil || *i.GuardianPhone != seed.Guardian {
		t.Fatalf("officer sees %+v", i)
	}
	if body := coach.do("GET", at, nil, 200, nil); strings.Contains(body, seed.Guardian) {
		t.Fatal("the coach can see the guardian's phone")
	}

	// A new place voids both yeses and hides the place until the club confirms it.
	coach.do("PUT", at+"/details", trial("ملعب تاني"), 200, &i)
	if i.State != "awaiting_club" || i.Revision != 2 {
		t.Fatalf("after a change: %+v", i)
	}
	i = invitation{}
	guardian.do("GET", at, nil, 200, &i)
	if i.Details != nil || i.ConfirmedBy != nil {
		t.Fatalf("the guardian sees an unconfirmed place: %+v", i)
	}
	i = invitation{}
	officer.do("GET", at, nil, 200, &i)
	if i.GuardianPhone != nil {
		t.Fatal("the phone is still shared after the yes was voided")
	}
	officer.refused("POST", at+"/club-decision", obj{"revision": 1, "approve": true}, 409, "invitation_changed")
	officer.do("POST", at+"/club-decision", obj{"revision": 2, "approve": true}, 200, nil)
	guardian.refused("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true}, 409, "invitation_changed")
	guardian.do("POST", at+"/guardian-decision", obj{"revision": 2, "accept": true}, 200, &i)

	var notes []struct {
		Kind         string
		InvitationID *string `json:"invitation_id"`
	}
	guardian.do("GET", "/notifications", nil, 200, &notes)
	var kinds []string
	for _, n := range notes {
		kinds = append(kinds, n.Kind)
	}
	if got := strings.Join(kinds, " "); got != "invitation_confirmed_by_club invitation_changed invitation_confirmed_by_club player_published" {
		t.Fatalf("guardian was told: %s", got)
	}

	var history []struct {
		Action, State string
		ActorID       *string `json:"actor_id"`
	}
	reviewer.do("GET", "/review/history/"+i.ID, nil, 200, &history)
	if len(history) != 6 || history[0].State != "accepted" || *history[0].ActorID != guardian.me().ID {
		t.Fatalf("history: %+v", history)
	}
}

// The study's first test: a coach who loses the mandate stops on every device.
func TestRevokedMandateStopsEveryDevice(t *testing.T) {
	w := newWorld(t)
	phone, tablet := w.signIn(seed.Coach), w.signIn(seed.Coach)
	officer, guardian, reviewer := w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	need := phone.need("center", nil)
	player := phone.candidates(need)[0].ID
	var i invitation
	phone.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)

	reviewer.do("POST", "/review/mandates/"+phone.me().Mandates[0].ID+"/revoke", nil, 204, nil)

	for _, d := range []device{phone, tablet} {
		d.refused("GET", "/needs/"+need+"/players", nil, 403, "no_mandate")
		d.refused("GET", "/invitations/"+i.ID, nil, 404, "not_found")
		d.refused("PUT", "/invitations/"+i.ID+"/details", trial("ملعب تاني"), 404, "not_found")
	}
	guardian.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.State != "cancelled" || i.EndReason != "no_longer_allowed" {
		t.Fatalf("the family still has a live invitation: %+v", i)
	}
}

func TestSuspensionSignsOutEveryDevice(t *testing.T) {
	w := newWorld(t)
	phone, tablet, reviewer := w.signIn(seed.Coach), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	id := phone.me().ID
	reviewer.do("POST", "/review/people/"+id+"/suspend", nil, 204, nil)
	phone.refused("GET", "/me", nil, 401, "signed_out")
	tablet.refused("GET", "/me", nil, 401, "signed_out")
	reviewer.refused("POST", "/review/people/"+reviewer.me().ID+"/suspend", nil, 409, "own_account")
}

func TestOfficerRemovedAfterConfirming(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	need := coach.need("center", nil)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", coach.candidates(need)[0].ID), 200, &i)
	at := "/invitations/" + i.ID
	officer.do("POST", at+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	guardian.do("POST", at+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	reviewer.do("POST", "/review/mandates/"+officer.me().Mandates[0].ID+"/revoke", nil, 204, nil)
	coach.do("GET", at, nil, 200, &i)
	if i.State != "awaiting_club" || i.Revision != 2 {
		t.Fatalf("a removed officer's yes still counts: %+v", i)
	}
	officer.refused("GET", at, nil, 404, "not_found")
}

func TestWithdrawnConsentHidesPlayerAndCancels(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	need := coach.need("center", nil)
	before := coach.candidates(need)
	player := before[0].ID
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)
	guardian.do("DELETE", "/players/"+player+"/consents/show_profile", nil, 204, nil)
	if after := coach.candidates(need); len(after) != len(before)-1 {
		t.Fatalf("coach still sees %d players, had %d", len(after), len(before))
	}
	coach.refused("PUT", "/needs/"+need+"/players/"+player+"/response", obj{"decision": "save"}, 404, "not_found")
	coach.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.State != "cancelled" {
		t.Fatalf("invitation is %s", i.State)
	}
	var p struct {
		Consents []struct {
			WithdrawnAt *time.Time `json:"withdrawn_at"`
		}
	}
	guardian.do("GET", "/players/"+player, nil, 200, &p)
	if len(p.Consents) != 1 || p.Consents[0].WithdrawnAt == nil {
		t.Fatal("the withdrawal is not on record")
	}
}

func TestExpiredConsentHidesPlayer(t *testing.T) {
	w := newWorld(t)
	coach := w.signIn(seed.Coach)
	need := coach.need("center", nil)
	if len(coach.candidates(need)) != 3 {
		t.Fatal("the seed has three centers")
	}
	if _, err := w.pool.Exec(context.Background(), "UPDATE consents SET expires_at = now()"); err != nil {
		t.Fatal(err)
	}
	if n := len(coach.candidates(need)); n != 0 {
		t.Fatalf("%d players shown after consent ran out", n)
	}
}

func TestNeedFilters(t *testing.T) {
	w := newWorld(t)
	coach := w.signIn(seed.Coach)
	for _, c := range []struct {
		name, position string
		extra          obj
		want           int
	}{
		{"position", "point_guard", nil, 2},
		{"height", "center", obj{"min_height_cm": 192}, 2},
		{"unknown height is kept", "small_forward", obj{"min_height_cm": 200}, 1},
		{"age", "center", obj{"max_age": 14}, 1},
		{"category", "center", obj{"category": "girls"}, 0},
	} {
		if got := len(coach.candidates(coach.need(c.position, c.extra))); got != c.want {
			t.Errorf("%s: %d players, want %d", c.name, got, c.want)
		}
	}
	need := coach.need("center", nil)
	coach.do("POST", "/needs/"+need+"/close", nil, 204, nil)
	if len(coach.candidates(need)) != 0 {
		t.Error("a closed need still shows players")
	}
}

func TestEditedCardGoesBackToReview(t *testing.T) {
	w := newWorld(t)
	guardian, coach := w.signIn(seed.Guardian2), w.signIn(seed.Coach)
	need := coach.need("center", nil)
	id := coach.candidates(need)[0].ID
	var p struct{ Status string }
	guardian.do("PUT", "/players/"+id, card(), 200, &p)
	if p.Status != "in_review" || len(coach.candidates(need)) != 2 {
		t.Fatalf("an unreviewed edit is shown, status %s", p.Status)
	}
}

func TestOnlyUnder18(t *testing.T) {
	w := newWorld(t)
	guardian := w.signIn(seed.Guardian)
	guardian.refused("POST", "/players", with(card(), "birth_date", bornToday(18).Format(time.DateOnly)), 422, "age_not_accepted")
	guardian.do("POST", "/players", with(card(), "birth_date", bornToday(18).AddDate(0, 0, 1).Format(time.DateOnly)), 200, nil)
	guardian.do("POST", "/players", with(card(), "height_cm", nil), 200, nil) // not known is an answer
	noHeight := card()
	delete(noHeight, "height_cm")
	guardian.refused("POST", "/players", noHeight, 422, "invalid_request") // saying nothing isn't
}

func TestDatabaseRefusesRealPlayers(t *testing.T) {
	w := newWorld(t)
	_, err := w.pool.Exec(context.Background(), "UPDATE players SET synthetic = false")
	if err == nil || !strings.Contains(err.Error(), "made_up_players_only") {
		t.Fatalf("got %v", err)
	}
}

func TestDeletedAccountLeavesNothingPersonal(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	need := coach.need("center", nil)
	var i invitation
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", coach.candidates(need)[0].ID), 200, &i)
	officer.do("POST", "/invitations/"+i.ID+"/club-decision", obj{"revision": 1, "approve": true}, 200, nil)

	guardian.do("DELETE", "/me", nil, 204, nil)
	guardian.refused("GET", "/me", nil, 401, "signed_out")
	var players, phones, invitations int
	if err := w.pool.QueryRow(context.Background(), `SELECT
		(SELECT count(*) FROM players WHERE governorate = 'كفر الشيخ'),
		(SELECT count(*) FROM users WHERE phone = $1 OR name = 'ولي أمر تجريبي ٢'),
		(SELECT count(*) FROM invitations)`, seed.Guardian2).Scan(&players, &phones, &invitations); err != nil {
		t.Fatal(err)
	}
	if players+phones+invitations != 0 {
		t.Fatalf("left behind: %d players, %d accounts, %d invitations", players, phones, invitations)
	}
	var notes []struct{ Kind string }
	coach.do("GET", "/notifications", nil, 200, &notes)
	if len(notes) == 0 || notes[0].Kind != "invitation_cancelled" {
		t.Fatalf("the coach was not told: %+v", notes)
	}
}

// Between midnight in Egypt and midnight UTC, the two dates differ.
func TestBirthdayCountsFromMidnightInEgypt(t *testing.T) {
	w := newWorld(t)
	guardian, coach, reviewer := w.signIn(seed.Guardian), w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	var p struct{ ID string }
	guardian.do("POST", "/players", with(card(), "birth_date", bornToday(16).Format(time.DateOnly)), 200, &p)
	guardian.do("POST", "/players/"+p.ID+"/consents", obj{"kind": "show_profile", "version": 1}, 200, nil)
	guardian.do("POST", "/players/"+p.ID+"/submit", nil, 204, nil)
	reviewer.do("POST", "/review/players/"+p.ID, obj{"revision": 1, "approve": true}, 204, nil)

	need := coach.need("center", obj{"min_age": 16, "max_age": 16})
	age := 0
	for _, c := range coach.candidates(need) {
		if c.ID == p.ID {
			age = c.Age
		}
	}
	if age != 16 {
		t.Fatalf("the coach sees age %d on the 16th birthday (0 means not shown)", age)
	}
	var i struct{ Player struct{ Age int } }
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", p.ID), 200, &i)
	if i.Player.Age != 16 {
		t.Fatalf("the invitation says %d", i.Player.Age)
	}
}
