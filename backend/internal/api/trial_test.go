package api_test

import (
	"context"
	"testing"

	"scouting/internal/db"
	"scouting/internal/seed"
)

func TestCoachIsRemindedOnce(t *testing.T) {
	w := newWorld(t)
	ctx, q := context.Background(), db.New(w.pool)
	coach, coach2 := w.signIn(seed.Coach), w.signIn(seed.Coach2)
	need := coach.need("center", nil)
	done := coach2.need("small_forward", nil)
	for _, c := range coach2.candidates(done) {
		coach2.do("PUT", "/needs/"+done+"/players/"+c.ID+"/response", obj{"decision": "save"}, 200, nil)
	}
	remind := func(hoursAgo int) {
		t.Helper()
		if _, err := w.pool.Exec(ctx, "UPDATE needs SET created_at = now() - make_interval(hours => $1), reply_by = now() + make_interval(hours => 72 - $1)", hoursAgo); err != nil {
			t.Fatal(err)
		}
		if err := q.RemindCoaches(ctx); err != nil {
			t.Fatal(err)
		}
	}
	remind(47)
	if got := coach.kinds(); got != "" {
		t.Fatalf("reminded with more than a day left: %s", got)
	}
	remind(49)
	remind(50)
	var notes []struct {
		Kind   string
		NeedID string `json:"need_id"`
	}
	coach.do("GET", "/notifications", nil, 200, &notes)
	if len(notes) != 1 || notes[0].Kind != "answers_due" || notes[0].NeedID != need {
		t.Fatalf("%+v", notes)
	}
	if got := coach2.kinds(); got != "" {
		t.Fatalf("reminded a coach who answered every card: %s", got)
	}
}

func TestTrialNumbers(t *testing.T) {
	w := newWorld(t)
	coach, reviewer := w.signIn(seed.Coach), w.signIn(seed.Reviewer)
	need := coach.need("center", nil)
	players := coach.candidates(need)
	answer := func(i int, decision string) {
		coach.do("PUT", "/needs/"+need+"/players/"+players[i].ID+"/response", obj{"decision": decision, "note": "سر المدرب"}, 200, nil)
	}
	answer(0, "decline")
	if _, err := w.pool.Exec(context.Background(), "UPDATE needs SET reply_by = now()"); err != nil {
		t.Fatal(err)
	}
	answer(0, "trial") // changed late, first answered in time
	answer(1, "save")
	var rows []struct {
		Waiting, Answered, Trial, Save, Decline int
		InTime                                  int    `json:"in_time"`
		CoachName                               string `json:"coach_name"`
	}
	reviewer.do("GET", "/review/trial", nil, 200, &rows)
	r := rows[0]
	if len(rows) != 1 || r.Waiting != 1 || r.Answered != 2 || r.InTime != 1 || r.Trial != 1 || r.Save != 1 || r.Decline != 0 || r.CoachName != "مدرب تجريبي ١" {
		t.Fatalf("%+v", rows)
	}
}
