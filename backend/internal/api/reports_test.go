package api_test

import (
	"context"
	"strings"
	"testing"

	"scouting/internal/seed"
)

type report struct {
	ID, About, Status, Note string
	Reporter                struct{ Phone string }
	Reported                *struct {
		ID, Phone string
		Mandates  []struct{ ID string }
	}
	ReportedName string `json:"reported_name"`
	Invitation   *struct {
		Venue     string
		CoachName string `json:"coach_name"`
	}
	InvitationID *string `json:"invitation_id"`
	Outcome      *string
}

// confirmed returns an invitation the guardian can see, with its need and player.
func confirmed(coach, officer device) (i invitation, need, player string) {
	coach.w.t.Helper()
	need = coach.need("center", nil)
	player = coach.candidates(need)[0].ID
	coach.do("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 200, &i)
	// As in one from before clubs stopped confirming.
	coach.w.sql("UPDATE invitations SET club_decided_by = $2, club_decided_at = now(), deciders = ARRAY[$2::uuid] WHERE id = $1", i.ID, officer.me().ID)
	return i, need, player
}

func (d device) kinds() string {
	d.w.t.Helper()
	var notes []struct{ Kind string }
	d.do("GET", "/notifications", nil, 200, &notes)
	var all []string
	for _, n := range notes {
		all = append(all, n.Kind)
	}
	return strings.Join(all, " ")
}

func TestReportReachesTheReviewer(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	i, _, player := confirmed(coach, officer)

	body := obj{"about": "coach", "reason": "money", "note": "طلب فلوس", "invitation_id": i.ID}
	w.signIn(seed.Guardian).refused("POST", "/reports", body, 404, "not_found") // not part of it
	coach.refused("POST", "/reports", body, 422, "own_side")
	guardian.refused("POST", "/reports", with(body, "about", "player_card"), 422, "wrong_target")
	guardian.refused("POST", "/reports", obj{"about": "coach", "reason": "money"}, 422, "wrong_target")
	officer.refused("POST", "/reports", with(body, "block", "coach"), 403, "wrong_side")
	coachHeard := coach.kinds()
	answer := guardian.do("POST", "/reports", body, 200, nil)
	if strings.Contains(answer, coach.me().ID) {
		t.Fatal("the reporter received the coach's id")
	}
	if coach.kinds() != coachHeard {
		t.Fatal("the coach was told about the report")
	}

	if !strings.HasPrefix(reviewer.kinds(), "report_opened") {
		t.Fatal("the reviewer was not told")
	}
	var queue struct {
		OpenReports int `json:"open_reports"`
	}
	reviewer.do("GET", "/review/queue", nil, 200, &queue)
	var reports []report
	raw := reviewer.do("GET", "/review/reports", nil, 200, &reports)
	r := reports[0]
	if queue.OpenReports != 1 || len(reports) != 1 || r.Reporter.Phone != seed.Guardian2 || r.Reported.Phone != seed.Coach ||
		len(r.Reported.Mandates) != 1 || r.Invitation.Venue != "الصالة" || r.Status != "open" {
		t.Fatalf("reviewer sees %s", raw)
	}

	// The reviewer acts, and the family's erased account doesn't bury the report.
	reviewer.do("POST", "/review/invitations/"+i.ID+"/cancel", obj{"reason": "الدعوة اتلغت"}, 204, nil)
	coach.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.State != "cancelled" {
		t.Fatalf("state %s", i.State)
	}
	guardian.do("DELETE", "/me", nil, 204, nil)
	reports = nil
	reviewer.do("GET", "/review/reports", nil, 200, &reports)
	r = reports[0]
	if r.Note != "طلب فلوس" || r.Invitation == nil || r.InvitationID != nil {
		t.Fatalf("after the erasure: %+v", r)
	}
	at := "/review/reports/" + r.ID + "/close"
	reviewer.do("POST", at, obj{"outcome": "acted", "note": "وقفنا المدرب"}, 204, nil)
	reviewer.refused("POST", at, obj{"outcome": "acted"}, 409, "already_closed")
	reports = nil
	reviewer.do("GET", "/review/reports", nil, 200, &reports)
	if r = reports[0]; r.Note != "" || r.Status != "closed" || *r.Outcome != "acted" {
		t.Fatalf("after closing: %+v", r)
	}
	_ = player
}

func TestCoachReportsACard(t *testing.T) {
	w := newWorld(t)
	coach, guardian, reviewer := w.signIn(seed.Coach), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	need := coach.need("center", nil)
	player := coach.candidates(need)[0].ID
	body := obj{"about": "player_card", "reason": "false_information", "player_id": player}
	w.signIn(seed.Adult2).refused("POST", "/reports", body, 404, "not_found") // sees no cards yet
	guardian.refused("POST", "/reports", body, 422, "own_side")
	coach.do("POST", "/reports", body, 200, nil)
	var reports []report
	reviewer.do("GET", "/review/reports", nil, 200, &reports)
	if reports[0].Reported.Phone != seed.Guardian2 || reports[0].Invitation != nil {
		t.Fatalf("%+v", reports[0])
	}
	reviewer.do("POST", "/review/players/"+player+"/hide", obj{"reason": "راجع الطول"}, 204, nil)
	reviewer.refused("POST", "/review/players/"+player+"/hide", obj{"reason": "راجع الطول"}, 409, "not_published")
	if len(coach.candidates(need)) != 2 {
		t.Fatal("the hidden card is still shown")
	}
	if !strings.HasPrefix(guardian.kinds(), "player_sent_back") {
		t.Fatal("the guardian was not told")
	}
	reviewer.do("POST", "/review/reports/"+reports[0].ID+"/close", obj{"outcome": "no_action"}, 204, nil)
	var mine []report
	raw := coach.do("GET", "/reports", nil, 200, &mine)
	if mine[0].Status != "closed" || strings.Contains(raw, "outcome") || !strings.HasPrefix(coach.kinds(), "report_closed") {
		t.Fatalf("the coach sees %s", raw)
	}
}

func TestReviewerDoesNotJudgeThemselves(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian, reviewer := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2), w.signIn(seed.Reviewer)
	i, _, _ := confirmed(coach, officer)
	guardian.do("POST", "/reports", obj{"about": "coach", "reason": "behaviour", "invitation_id": i.ID}, 200, nil)
	ctx := context.Background()
	var id string
	if err := w.pool.QueryRow(ctx, "UPDATE reports SET about_id = $1, involved = ARRAY[$1::uuid] RETURNING id::text", reviewer.me().ID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	var reports []report
	reviewer.do("GET", "/review/reports", nil, 200, &reports)
	if len(reports) != 0 {
		t.Fatal("the reviewer sees a report about themselves")
	}
	reviewer.refused("POST", "/review/reports/"+id+"/close", obj{"outcome": "no_action"}, 403, "own_report")
}

func TestTooManyReports(t *testing.T) {
	w := newWorld(t)
	coach, officer, guardian := w.signIn(seed.Coach), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, _, _ := confirmed(coach, officer)
	body := obj{"about": "invitation", "reason": "other", "invitation_id": i.ID}
	for range 10 {
		guardian.do("POST", "/reports", body, 200, nil)
	}
	guardian.refused("POST", "/reports", body, 429, "too_many_reports")
}

func TestBlockingACoach(t *testing.T) {
	w := newWorld(t)
	coach, coach2, officer, guardian := w.signIn(seed.Coach), w.signIn(seed.Coach2), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, need, player := confirmed(coach, officer)
	need2 := coach2.need("center", nil)
	coach.refused("POST", "/blocks", obj{"invitation_id": i.ID, "who": "coach"}, 403, "wrong_side")
	guardian.do("POST", "/reports", obj{"about": "coach", "reason": "changed_place", "invitation_id": i.ID, "block": "coach"}, 200, nil)
	guardian.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "coach"}, 200, nil) // again is harmless

	if n := len(coach.candidates(need)); n != 0 { // all three centers are this guardian's
		t.Fatalf("the blocked coach still sees %d players", n)
	}
	if n := len(coach2.candidates(need2)); n != 3 {
		t.Fatalf("the other coach sees %d players", n)
	}
	coach.refused("POST", "/invitations", with(with(trial("الصالة"), "need_id", need), "player_id", player), 404, "not_found")
	raw := coach.do("GET", "/invitations/"+i.ID, nil, 200, &i)
	if i.State != "cancelled" || i.EndReason != "no_longer_allowed" || strings.Contains(raw, "block") {
		t.Fatalf("the coach sees %s", raw)
	}

	var blocks []struct{ ID, Who, Name string }
	guardian.do("GET", "/blocks", nil, 200, &blocks)
	if len(blocks) != 1 || blocks[0].Who != "coach" || blocks[0].Name != "مدرب تجريبي ١" {
		t.Fatalf("%+v", blocks)
	}
	coach.refused("DELETE", "/blocks/"+blocks[0].ID, nil, 404, "not_found")
	guardian.do("DELETE", "/blocks/"+blocks[0].ID, nil, 204, nil)
	if n := len(coach.candidates(need)); n != 3 {
		t.Fatalf("after unblocking the coach sees %d players", n)
	}
}

func TestBlockingAClub(t *testing.T) {
	w := newWorld(t)
	coach, coach2, officer, guardian := w.signIn(seed.Coach), w.signIn(seed.Coach2), w.signIn(seed.Officer), w.signIn(seed.Guardian2)
	i, need, _ := confirmed(coach, officer)
	need2 := coach2.need("center", nil)
	guardian.do("POST", "/blocks", obj{"invitation_id": i.ID, "who": "club"}, 200, nil)
	if len(coach.candidates(need))+len(coach2.candidates(need2)) != 0 {
		t.Fatal("a coach of the blocked club still sees the players")
	}
}

func TestReportAboutAnything(t *testing.T) {
	w := newWorld(t)
	guardian, reviewer, waiting, closed := w.signIn(seed.Guardian2), w.signIn(seed.Reviewer), w.signUp(1, stranger1), w.signUp(2, stranger2)
	closed.approve(nil)
	w.sql("UPDATE consents SET expires_at = now() WHERE account_id = $1", closed.me().ID)
	i, _, _ := confirmed(w.signIn(seed.Coach), w.signIn(seed.Officer))

	body := obj{"about": "general", "reason": "behaviour", "note": "حد كلّمني بره التطبيق"}
	guardian.refused("POST", "/reports", with(body, "note", " \n"), 422, "note_needed")
	guardian.refused("POST", "/reports", with(body, "invitation_id", i.ID), 422, "wrong_target")
	guardian.refused("POST", "/reports", with(body, "block", "coach"), 422, "wrong_target")
	for _, d := range []device{guardian, waiting.device, closed.device} {
		d.do("POST", "/reports", body, 200, nil)
		var mine []report
		if d.do("GET", "/reports", nil, 200, &mine); len(mine) != 1 || mine[0].About != "general" {
			t.Fatalf("%+v", mine)
		}
	}
	// The rest of reporting still needs an open account.
	waiting.refused("POST", "/reports", obj{"about": "coach", "reason": "money", "invitation_id": i.ID}, 403, "guardian_approval_needed")
	closed.refused("POST", "/reports", obj{"about": "coach", "reason": "money", "invitation_id": i.ID}, 403, "account_closed")

	// A no erases the player, and not what they told us.
	device{w: w}.do("POST", "/guardian-requests/decline", obj{"token": waiting.shared()}, 204, nil)
	waiting.refused("GET", "/me", nil, 401, "signed_out")
	w.nothingLeft(waiting.phone)
	var reports []struct{ ID, Note, About string }
	reviewer.do("GET", "/review/reports", nil, 200, &reports)
	if len(reports) != 3 || reports[1].Note != body["note"] || reports[1].About != "general" {
		t.Fatalf("%+v", reports)
	}
	for _, r := range reports {
		reviewer.do("POST", "/review/reports/"+r.ID+"/close", obj{"outcome": "acted"}, 204, nil)
	}
	if n := w.count("SELECT count(*) FROM reports WHERE note <> ''"); n != 2 { // the erased player's goes now
		t.Fatalf("%d notes", n)
	}

	for range 10 {
		guardian.do("POST", "/reports", body, 200, nil)
	}
	guardian.refused("POST", "/reports", body, 429, "too_many_reports")
}

func TestAGuardianNeverReadsTheirChildsReport(t *testing.T) {
	w := newWorld(t)
	other := w.signIn(seed.Reviewer)
	w.sql("UPDATE users SET is_reviewer = true WHERE phone IN ($1, $2)", seed.Guardian, seed.Guardian2)
	mother, father := w.signIn(seed.Guardian), w.signIn(seed.Guardian2)
	w.sql("UPDATE sessions SET passkey_at = now()")
	body := obj{"about": "general", "reason": "behaviour", "note": "محتاج مساعدة"}
	kept := func(when string, d device, want int) {
		t.Helper()
		var list []report
		d.do("GET", "/review/reports", nil, 200, &list)
		if told := strings.Count(d.kinds(), "report_opened"); len(list) != want || told != want {
			t.Fatalf("%s: %d reports, told %d times, want %d", when, len(list), told, want)
		}
	}

	p := w.signUp(1, seed.Guardian)
	p.do("POST", "/reports", body, 200, nil) // before the yes, only the phone says who it is
	kept("waiting", mother, 0)
	kept("waiting, somebody else", father, 1)
	p.do("PUT", "/signup/guardian-phone", obj{"guardian_phone": seed.Guardian2}, 200, nil)
	var list []report
	if father.do("GET", "/review/reports", nil, 200, &list); len(list) != 0 {
		t.Fatal("the phone was corrected to a reviewer, who still reads it")
	}
	p.approve(nil)
	p.do("POST", "/reports", body, 200, nil)
	if father.do("GET", "/review/reports", nil, 200, &list); len(list) != 0 {
		t.Fatal("the guardian reads it after the yes")
	}
	kept("the other reviewer", other, 2)
	other.do("GET", "/review/reports", nil, 200, &list)
	father.refused("POST", "/review/reports/"+list[0].ID+"/close", obj{"outcome": "no_action"}, 403, "own_report")

	p.do("DELETE", "/me", nil, 204, nil) // the link between the two goes, the rule stays
	if father.do("GET", "/review/reports", nil, 200, &list); len(list) != 0 {
		t.Fatal("the guardian reads it after the erasure")
	}
}

func TestOnePhoneCannotFloodTheReviewer(t *testing.T) {
	w := newWorld(t)
	reviewer := w.signIn(seed.Reviewer)
	body := obj{"about": "general", "reason": "other", "note": "x"}
	w.signIn(seed.Guardian2).do("POST", "/reports", with(body, "note", "real"), 200, nil)
	for range 2 {
		p := w.signUp(1, stranger1)
		for range 5 {
			p.do("POST", "/reports", body, 200, nil)
		}
		p.do("DELETE", "/me", nil, 204, nil)
	}
	w.signUp(1, stranger1).refused("POST", "/reports", body, 429, "too_many_reports")

	w.sql(`INSERT INTO reports (reporter_id, about, reason, note) SELECT id, 'general', 'other', 'x' FROM users, generate_series(1, 250) WHERE phone = $1`, seed.Guardian)
	var list []report
	reviewer.do("GET", "/review/reports", nil, 200, &list)
	if list[0].Note != "real" {
		t.Fatal("newer reports hide an older one")
	}
}
