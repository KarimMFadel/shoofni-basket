package api_test

import (
	"strings"
	"testing"

	"scouting/internal/seed"
)

// From the review of 2027-01-01 (docs/reviews).

// Erasing the account and signing up again on the same phone is no way back to the cards.
func TestShutOutOutlivesTheAccount(t *testing.T) {
	for name, shut := range map[string]func(w *world, g device, card string, out signedUp){
		"by a reviewer": func(w *world, _ device, _ string, out signedUp) { allow(w.signIn(seed.Reviewer), out.device, false) },
		"by a family": func(w *world, g device, _ string, out signedUp) {
			w.sql("INSERT INTO blocks (guardian_id, coach_id) VALUES ($1, $2)", g.me().ID, out.me().ID)
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			_, g, card, video := w.shownChild(1, stranger1)
			q := w.signUp(2, stranger2)
			q.approve(nil)
			shut(w, g, card, q)
			q.seesCard(card, video, false)
			q.do("DELETE", "/me", nil, 204, nil)
			again := w.signUp(2, stranger2)
			again.approve(nil)
			again.seesCard(card, video, false)
			reviewer := w.signIn(seed.Reviewer)
			if person := reviewer.reads("/review/people/" + again.me().ID); !strings.Contains(person, `"shut_out_before":true`) || !strings.Contains(person, `"cards":"shut"`) {
				t.Fatal("the reviewer can't tell why: ", person)
			}
			allow(reviewer, again.device, true)
			again.seesCard(card, video, true)
			again.do("DELETE", "/me", nil, 204, nil)
			third := w.signUp(2, stranger2)
			third.approve(nil)
			third.seesCard(card, video, true) // the reviewer's yes ended it
		})
	}
}

func TestShutOutGuardianHasNoWayThroughAChild(t *testing.T) {
	w := newWorld(t)
	_, _, card, video := w.shownChild(1, stranger1)
	q := w.signUp(2, stranger2)
	g := q.approve(nil)
	allow(w.signIn(seed.Reviewer), g, false)
	n := w.signUp(3, stranger2)
	n.approve(nil)
	n.seesCard(card, video, false)
}

// A yes to the account before photos were named covers clips only.
func TestPhotoOnAnOldAccountYes(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.approve(nil)
	card := p.addCard()
	w.sql("UPDATE consents SET version = 1 WHERE kind = 'open_account'")
	if status, raw := p.sendPhoto(card, pngOf(t, 20, 20)); status != 409 || !strings.Contains(raw, "consent_needed") {
		t.Fatal(status, raw)
	}
}

func TestWeightStaysUnlessItIsSent(t *testing.T) {
	w := newWorld(t)
	p := w.signUp(1, stranger1)
	p.approve(nil)
	at := "/players/" + p.addCard()
	for _, step := range []struct {
		in   obj
		want int
	}{{with(ownCard(), "weight_kg", 71), 71}, {ownCard(), 71}, {with(ownCard(), "weight_kg", nil), 0}} {
		var got struct {
			Kg int `json:"weight_kg"`
		}
		p.do("PUT", at, step.in, 200, &got)
		if got.Kg != step.want {
			t.Fatalf("%v: got %d", step.in["weight_kg"], got.Kg)
		}
	}
}

func TestOneLiveInvitationFromACoach(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	coach, other := w.signIn(seed.Coach), w.signIn(seed.Coach2)
	first := coach.inviteIn(coach.need("center", nil), card)
	body := with(with(trial("الصالة"), "need_id", coach.need("center", nil)), "player_id", card)
	coach.refused("POST", "/invitations", body, 409, "already_invited")
	other.inviteIn(other.need("center", nil), card)
	g.do("POST", "/invitations/"+first.ID+"/guardian-decision", obj{"revision": 1, "accept": false}, 200, nil)
	coach.do("POST", "/invitations", body, 200, nil)
}

func (d device) inviteIn(need, player string) (i invitation) {
	d.w.t.Helper()
	d.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
	return i
}

func TestMessagesToOneFamilyInADay(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	a, b := w.signIn(seed.Coach), w.signIn(seed.Coach2)
	texts := func() []string { t.Helper(); w.textFamilies(); return w.invitationTexts(stranger1) }

	accepted := b.inviteIn(b.need("center", nil), card)
	g.do("POST", "/invitations/"+accepted.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	before := len(texts())
	noise := a.inviteIn(a.need("center", nil), card)
	for range 25 { // each minute's news is one message, and ten are the most
		a.do("PUT", "/invitations/"+noise.ID+"/details", trial("مكان"), 200, nil)
		w.sql("UPDATE notifications SET text_queued_at = now() - interval '1 minute' WHERE text_queued_at IS NOT NULL")
		w.textFamilies()
	}
	if n := len(w.invitationTexts(stranger1)) - before; n > 10 || n < 9 {
		t.Fatalf("%d messages in one day", n)
	}
	// Another coach's cancellation of what the family accepted gets through all the same.
	before = len(texts())
	b.do("POST", "/invitations/"+accepted.ID+"/cancel", obj{}, 200, nil)
	if got := texts(); len(got) != before+1 || !strings.Contains(got[before], accepted.ID) {
		t.Fatalf("not told of the cancellation: %v", got[before:])
	}
}

// The tryout falls away because a yes ran out: nobody in the family did that, so they are told.
func TestToldWhenTheYesRunsOut(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	coach := w.signIn(seed.Coach)
	i := coach.inviteIn(coach.need("center", nil), card)
	g.do("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 200, nil)
	w.textFamilies()
	before := len(w.invitationTexts(stranger1))
	w.sql("UPDATE consents SET expires_at = now() WHERE player_id = $1", card)
	w.cleanUp()
	w.textFamilies()
	if got := w.invitationTexts(stranger1)[before:]; len(got) != 1 {
		t.Fatalf("%d messages", len(got))
	}
}

// Taking something off, or a coach away, doesn't wait for a yes to new terms.
func TestWaysOutBeforeNewTerms(t *testing.T) {
	w := newWorld(t)
	_, g, card, video := w.shownChild(1, stranger1)
	coach := w.signIn(seed.Coach)
	i := coach.inviteIn(coach.need("center", nil), card)
	w.newTerms()
	if !strings.Contains(g.reads("/invitations"), i.ID) || !strings.Contains(g.reads("/invitations/"+i.ID), "الصالة") {
		t.Fatal("can't read what to call off")
	}
	g.refused("POST", "/invitations/"+i.ID+"/guardian-decision", obj{"revision": 1, "accept": true}, 403, "terms_needed")
	g.do("POST", "/invitations/"+i.ID+"/cancel", obj{}, 200, nil)
	g.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "coach"}, 200, nil)
	g.do("DELETE", "/videos/"+video, nil, 204, nil)
	g.do("DELETE", "/players/"+card+"/photo", nil, 204, nil)
	g.refused("PUT", "/players/"+card, ownCard(), 403, "terms_needed")
}

// Somebody has to arrange the tryout: without an officer the coach gets the phone, if the family shares it.
func TestSharedPhoneWithoutAnOfficer(t *testing.T) {
	w := newWorld(t)
	_, g, card, _ := w.shownChild(1, stranger1)
	coach := w.signIn(seed.Coach)
	i := coach.inviteIn(coach.need("center", nil), card)
	at := "/invitations/" + i.ID
	phone := func(want bool, when string) {
		t.Helper()
		if strings.Contains(coach.reads(at), stranger1) != want || strings.Contains(coach.reads("/invitations"), stranger1) != want {
			t.Errorf("%s: the coach sees the phone: %v", when, !want)
		}
	}
	answer := func(revision int, share bool) {
		t.Helper()
		g.do("POST", at+"/guardian-decision", obj{"revision": revision, "accept": true, "share_phone": share}, 200, nil)
	}
	answer(1, true)
	phone(false, "with an officer")
	w.sql("UPDATE mandates SET revoked_at = now() WHERE kind = 'officer'")
	phone(true, "without one")
	coach.do("PUT", at+"/details", trial("مكان تاني"), 200, nil)
	phone(false, "after a change")
	answer(2, false)
	phone(false, "not shared")
}
