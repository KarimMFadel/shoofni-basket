package api_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"scouting/internal/seed"
)

// Walks every operation in the API description, so a new one is covered the day it is added.
func TestEveryOperationChecksWhoIsAsking(t *testing.T) {
	w := newWorld(t)
	coach, reviewer := w.signIn(seed.Coach), w.signInWithCodeOnly(seed.Reviewer)
	res, err := http.Get(w.url + "/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var doc struct {
		Paths map[string]map[string]struct{ OperationID string }
	}
	if err := json.NewDecoder(res.Body).Decode(&doc); err != nil {
		t.Fatal(err)
	}
	public := map[string]bool{"get-meta": true, "request-code": true, "login": true, "signup-code": true, "signup": true,
		"open-guardian-request": true, "decline-guardian-request": true, "guardian-code": true, "approve-guardian-request": true, "list-consent-texts": true, "get-terms": true}
	waitingMay := map[string]bool{"get-me": true, "logout": true, "set-language": true, "delete-me": true, "accept-terms": true,
		"get-my-signup": true, "correct-guardian-phone": true, "agree-myself": true, "resend-to-guardian": true, "create-report": true, "list-my-reports": true}
	waiting, held, closed := w.signUp(1, stranger1), w.signUp(2, stranger2), w.signUp(3, stranger3)
	held.approve(nil)
	closed.approve(nil)
	w.sql("UPDATE player_accounts SET held = '{many_players}' WHERE id = $1", held.me().ID)
	w.sql("UPDATE consents SET expires_at = now() WHERE account_id = $1", closed.me().ID)
	operations := 0
	for path, methods := range doc.Paths {
		path = strings.NewReplacer("/v1", "", "{id}", "00000000-0000-0000-0000-000000000000",
			"{player_id}", "00000000-0000-0000-0000-000000000000", "{kind}", "show_profile").Replace(path)
		for method, op := range methods {
			operations++
			if public[op.OperationID] {
				continue
			}
			method = strings.ToUpper(method)
			device{w: w}.refused(method, path, nil, 401, "signed_out")
			device{w: w, token: "guess"}.refused(method, path, nil, 401, "signed_out")
			if strings.HasPrefix(path, "/review/") || strings.HasPrefix(path, "/passkeys") {
				waiting.refused(method, path, nil, 403, "forbidden")
			} else if !waitingMay[op.OperationID] {
				waiting.refused(method, path, nil, 403, "guardian_approval_needed")
				held.refused(method, path, nil, 403, "guardian_approval_needed")
				closed.refused(method, path, nil, 403, "account_closed")
			}
			if strings.HasPrefix(path, "/review/") || strings.HasPrefix(path, "/passkeys") {
				coach.refused(method, path, nil, 403, "forbidden")
			}
			if strings.HasPrefix(path, "/review/") || path == "/passkeys" {
				reviewer.refused(method, path, nil, 403, "second_step_needed")
			}
		}
	}
	if operations < 35 {
		t.Fatalf("only found %d operations", operations)
	}
}

func TestStrangersSeeNothing(t *testing.T) {
	w := newWorld(t)
	guardian, stranger, coach, coach2 := w.signIn(seed.Guardian), w.signIn(seed.Guardian2), w.signIn(seed.Coach), w.signIn(seed.Coach2)
	var mine []struct{ ID string }
	guardian.do("GET", "/players", nil, 200, &mine)
	at := "/players/" + mine[0].ID
	for _, d := range []device{stranger, coach} {
		d.refused("GET", at, nil, 404, "not_found")
		d.refused("PUT", at, card(), 404, "not_found")
		d.refused("DELETE", at, nil, 404, "not_found")
		d.refused("POST", at+"/submit", nil, 404, "not_found")
		d.refused("POST", at+"/consents", obj{"kind": "show_profile", "version": 4}, 404, "not_found")
		d.refused("DELETE", at+"/consents/show_profile", nil, 404, "not_found")
		d.refused("POST", at+"/videos", obj{"size_bytes": 10, "duration_ms": 1000, "setting": "match"}, 404, "not_found")
	}
	need := coach.need("center", nil)
	coach2.refused("GET", "/needs/"+need+"/players", nil, 404, "not_found")
	coach2.refused("POST", "/needs/"+need+"/close", nil, 404, "not_found")
	stranger.refused("POST", "/needs", obj{"club_id": coach.me().Mandates[0].ClubID, "category": "boys", "position": "center",
		"min_age": 14, "max_age": 17}, 403, "no_mandate")

	// What a coach receives has no birth date, phone or guardian.
	body := coach.do("GET", "/needs/"+need+"/players", nil, 200, nil)
	for _, secret := range []string{"birth", "phone", "guardian", seed.Guardian2, "review_note"} {
		if strings.Contains(body, secret) {
			t.Errorf("the coach's list contains %q", secret)
		}
	}
	var c []obj
	coach.do("GET", "/needs/"+need+"/players", nil, 200, &c)
	if c[0]["age"] == nil || c[0]["position"] != "center" {
		t.Fatalf("candidate: %v", c[0])
	}
}

func TestLoginLimits(t *testing.T) {
	w := newWorld(t)
	d := device{w: w}
	ask := func() (sent loginCode) {
		d.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, &sent)
		return sent
	}
	login := func(c loginCode) obj { return c.login(seed.Coach) }
	code := ask()
	wrong := loginCode{"000000", code.RequestID}
	if code == wrong {
		wrong.DevCode = "000001"
	}
	for range 3 {
		d.refused("POST", "/auth/login", login(wrong), 401, "wrong_code")
	}
	d.refused("POST", "/auth/login", login(code), 401, "wrong_code") // right, but out of tries

	code = ask()
	d.do("POST", "/auth/login", login(code), 200, nil)
	d.refused("POST", "/auth/login", login(code), 401, "wrong_code") // one use only
	ask()
	d.refused("POST", "/auth/code", obj{"phone": seed.Coach}, 429, "too_many_codes")

	// A phone with no account gets the same answers.
	d.do("POST", "/auth/code", obj{"phone": "+201900009999"}, 200, nil)
	d.refused("POST", "/auth/login", loginCode{"123456", code.RequestID}.login("+201900009999"), 401, "wrong_code")
}

func TestOneAddressCannotAskForManyCodes(t *testing.T) {
	w := newWorld(t) // 20 for each address
	for i := range 20 {
		device{w: w}.do("POST", "/auth/code", obj{"phone": fmt.Sprintf("+2019001%05d", i)}, 200, nil)
	}
	device{w: w}.refused("POST", "/auth/code", obj{"phone": seed.Coach}, 429, "too_many_codes")
	// The address is the one we were called from. A made-up header changes nothing.
	req, _ := http.NewRequest("POST", w.url+"/v1/auth/code", strings.NewReader(`{"phone":"`+seed.Coach+`"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forwarded-For", "203.0.113.9")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 429 {
		t.Fatalf("got %d", res.StatusCode)
	}
}

func TestWebsiteCookie(t *testing.T) {
	w := newWorld(t)
	var sent loginCode
	device{w: w}.do("POST", "/auth/code", obj{"phone": seed.Coach}, 200, &sent)
	res, err := http.Post(w.url+"/v1/auth/login", "application/json",
		strings.NewReader(`{"phone":"`+seed.Coach+`","code":"`+sent.DevCode+`","request_id":"`+sent.RequestID+`","client":"web"}`))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if strings.Contains(string(body), `"token"`) {
		t.Fatal("the website's token is readable by scripts")
	}
	cookie := res.Cookies()[0]
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("cookie: %v", cookie)
	}
	call := func(method, path, site, body string) int {
		req, _ := http.NewRequest(method, w.url+"/v1"+path, strings.NewReader(body))
		req.AddCookie(cookie)
		req.Header.Set("Sec-Fetch-Site", site)
		req.Header.Set("Content-Type", "application/json")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if got := call("GET", "/me", "same-origin", ""); got != 200 {
		t.Fatalf("GET /me: %d", got)
	}
	if got := call("POST", "/auth/logout", "cross-site", `{"everywhere":true}`); got != 403 {
		t.Fatalf("another site could act for the user: %d", got)
	}
	if got := call("POST", "/auth/logout", "same-origin", `{"everywhere":true}`); got != 204 {
		t.Fatalf("logout: %d", got)
	}
	if got := call("GET", "/me", "same-origin", ""); got != 401 {
		t.Fatalf("still signed in after logout: %d", got)
	}
}
