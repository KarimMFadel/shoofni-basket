package api_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/descope/virtualwebauthn"

	"scouting/internal/api"
	"scouting/internal/seed"
)

// securityKey plays the reviewer's fingerprint reader.
type securityKey struct {
	site   virtualwebauthn.RelyingParty
	device virtualwebauthn.Authenticator
	key    virtualwebauthn.Credential
}

func newSecurityKey() *securityKey {
	return &securityKey{
		virtualwebauthn.RelyingParty{ID: "site.example", Name: "site.example", Origin: webOrigin},
		virtualwebauthn.NewAuthenticator(), virtualwebauthn.NewCredential(virtualwebauthn.KeyTypeEC2),
	}
}

func credential(d device, answer string) (c obj) {
	d.w.t.Helper()
	if err := json.Unmarshal([]byte(answer), &c); err != nil {
		d.w.t.Fatal(err)
	}
	return c
}

func (k *securityKey) create(d device, code string) obj {
	d.w.t.Helper()
	options, err := virtualwebauthn.ParseAttestationOptions(d.do("POST", "/passkeys/enrol/options", obj{"code": code}, 200, nil))
	if err != nil {
		d.w.t.Fatal(err)
	}
	return obj{"name": "موبايل المراجع", "credential": credential(d, virtualwebauthn.CreateAttestationResponse(k.site, k.device, k.key, *options))}
}

func (k *securityKey) sign(d device) obj {
	d.w.t.Helper()
	options, err := virtualwebauthn.ParseAssertionOptions(d.do("POST", "/passkeys/verify/options", nil, 200, nil))
	if err != nil {
		d.w.t.Fatal(err)
	}
	k.key.Counter++
	return obj{"credential": credential(d, virtualwebauthn.CreateAssertionResponse(k.site, k.device, k.key, *options))}
}

func (d device) step() string {
	d.w.t.Helper()
	var m struct {
		Step string `json:"reviewer_step"`
	}
	d.do("GET", "/me", nil, 200, &m)
	return m.Step
}

// pass does whatever is left of the second step.
func (k *securityKey) pass(d device) {
	d.w.t.Helper()
	switch d.step() {
	case "enrol":
		d.do("POST", "/passkeys/enrol", k.create(d, ""), 200, nil)
	case "verify":
		d.do("POST", "/passkeys/verify", k.sign(d), 204, nil)
	}
}

func TestReviewerNeedsThePasskey(t *testing.T) {
	w := newWorld(t)
	first := w.signInWithCodeOnly(seed.Reviewer)
	first.refused("GET", "/review/queue", nil, 403, "second_step_needed")
	w.key.pass(first)
	if first.step() != "done" {
		t.Fatal("adding a passkey should pass the second step")
	}
	first.do("GET", "/review/queue", nil, 200, nil)

	// Someone with only the phone gets nowhere.
	thief, theirs := w.signInWithCodeOnly(seed.Reviewer), newSecurityKey()
	if thief.step() != "verify" {
		t.Fatalf("step %q", thief.step())
	}
	thief.refused("POST", "/passkeys/enrol/options", obj{}, 403, "enrol_code_needed")
	thief.refused("POST", "/passkeys/enrol/options", obj{"code": "GUESS"}, 403, "enrol_code_needed")
	thief.refused("POST", "/passkeys/verify", theirs.sign(thief), 403, "passkey_failed")
	thief.refused("DELETE", "/passkeys/00000000-0000-0000-0000-000000000000", nil, 403, "second_step_needed")

	// An answer collected on a fake site, or used twice, or without the finger, fails.
	fake := *w.key
	fake.site.Origin = "http://site.example.fake.example"
	thief.refused("POST", "/passkeys/verify", fake.sign(thief), 403, "passkey_failed")
	noFinger := *w.key
	noFinger.device = virtualwebauthn.NewAuthenticatorWithOptions(virtualwebauthn.AuthenticatorOptions{UserNotVerified: true})
	thief.refused("POST", "/passkeys/verify", noFinger.sign(thief), 403, "passkey_failed")
	w.key.key.Counter = 10
	second := w.signInWithCodeOnly(seed.Reviewer)
	answer := w.key.sign(second)
	second.do("POST", "/passkeys/verify", answer, 204, nil)
	second.refused("POST", "/passkeys/verify", answer, 403, "passkey_failed")
	thief.refused("POST", "/passkeys/verify", answer, 403, "passkey_failed")
	copied := *w.key
	copied.key.Counter = 3
	thief.refused("POST", "/passkeys/verify", copied.sign(thief), 403, "passkey_failed")
	thief.refused("GET", "/review/people", nil, 403, "second_step_needed")
}

func TestReplacingALostPasskey(t *testing.T) {
	w := newWorld(t)
	ctx := context.Background()
	old := w.signIn(seed.Reviewer)
	var keys []struct{ ID string }
	old.do("GET", "/passkeys", nil, 200, &keys)
	old.refused("DELETE", "/passkeys/"+keys[0].ID, nil, 409, "last_passkey")

	if _, err := api.NewPasskeyCode(ctx, w.pool, seed.Coach); err == nil {
		t.Fatal("made a reviewer's code for a coach")
	}
	code, err := api.NewPasskeyCode(ctx, w.pool, seed.Reviewer)
	if err != nil {
		t.Fatal(err)
	}
	fresh, replacement := w.signInWithCodeOnly(seed.Reviewer), newSecurityKey()
	fresh.do("POST", "/passkeys/enrol", replacement.create(fresh, code), 200, nil)
	fresh.do("GET", "/review/queue", nil, 200, nil)
	other := w.signInWithCodeOnly(seed.Reviewer)
	other.refused("POST", "/passkeys/enrol/options", obj{"code": code}, 403, "enrol_code_needed") // used up

	fresh.do("DELETE", "/passkeys/"+keys[0].ID, nil, 204, nil)
	old.refused("GET", "/me", nil, 401, "signed_out") // the lost device
	fresh.do("GET", "/passkeys", nil, 200, &keys)
	if len(keys) != 1 {
		t.Fatalf("%d passkeys", len(keys))
	}
}

func TestOnlyReviewersHaveAStep(t *testing.T) {
	w := newWorld(t)
	if s := w.signIn(seed.Coach).step(); s != "" {
		t.Fatalf("a coach got step %q", s)
	}
}
