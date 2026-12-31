package api_test

import (
	"regexp"
	"testing"

	"scouting/internal/seed"
)

func TestLanguageIsRememberedForThePerson(t *testing.T) {
	w := newWorld(t)
	phone, laptop := w.signIn(seed.Guardian), w.signIn(seed.Guardian)
	language := func(d device) string {
		var m struct{ Language string }
		d.do("GET", "/me", nil, 200, &m)
		return m.Language
	}
	if l := language(phone); l != "" {
		t.Fatalf("nobody chose a language yet, got %q", l)
	}
	phone.do("PUT", "/me/language", obj{"language": "en"}, 204, nil)
	if l := language(laptop); l != "en" {
		t.Fatalf("the other device got %q", l)
	}
	if l := language(w.signIn(seed.Guardian2)); l != "" {
		t.Fatalf("another person's language changed to %q", l)
	}
	phone.refused("PUT", "/me/language", obj{"language": "fr"}, 422, "invalid_request")
	device{w: w}.refused("PUT", "/me/language", obj{"language": "en"}, 401, "signed_out")
}

func TestConsentKeepsTheLanguageThatWasRead(t *testing.T) {
	w := newWorld(t)
	guardian := w.signIn(seed.Guardian)

	var texts []struct {
		Kind, Body string
		BodyEn     string `json:"body_en"`
	}
	guardian.do("GET", "/consent-texts", nil, 200, &texts)
	arabic := regexp.MustCompile(`\p{Arabic}`)
	if len(texts) != 2 {
		t.Fatalf("got %d texts", len(texts))
	}
	for _, c := range texts {
		if !arabic.MatchString(c.Body) || c.BodyEn == "" || arabic.MatchString(c.BodyEn) {
			t.Fatalf("%s is not in both languages: %+v", c.Kind, c)
		}
	}

	var p struct{ ID string }
	guardian.do("POST", "/players", card(), 200, &p)
	at := "/players/" + p.ID + "/consents"
	// The language is what was on the screen, not the account's setting.
	guardian.do("PUT", "/me/language", obj{"language": "ar"}, 204, nil)
	guardian.do("POST", at, obj{"kind": "show_profile", "version": 1, "language": "en"}, 200, nil)
	guardian.do("POST", at, obj{"kind": "ask_previous_club", "version": 1}, 200, nil) // an older app
	guardian.refused("POST", at, obj{"kind": "show_profile", "version": 1, "language": "fr"}, 422, "invalid_request")

	var full struct {
		Consents []struct{ Kind, Language string }
	}
	guardian.do("GET", "/players/"+p.ID, nil, 200, &full)
	got := map[string]string{}
	for _, c := range full.Consents {
		got[c.Kind] = c.Language
	}
	if len(full.Consents) != 2 || got["show_profile"] != "en" || got["ask_previous_club"] != "ar" {
		t.Fatalf("got %+v", full.Consents)
	}
}
