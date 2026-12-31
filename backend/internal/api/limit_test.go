package api

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
)

func TestCallerAddress(t *testing.T) {
	for _, c := range []struct {
		remote, header string
		proxy          bool
		want           string
	}{
		{"198.51.100.7:4000", "203.0.113.9", false, "198.51.100.7"},
		{"10.0.0.2:4000", "1.1.1.1, 203.0.113.9", true, "203.0.113.9"}, // the first was sent by the visitor
		{"10.0.0.2:4000", "", true, "10.0.0.2"},
		{"[::ffff:198.51.100.7]:4000", "", false, "198.51.100.7"},
		{"[2001:db8:1:2:aaaa::1]:4000", "", false, "2001:db8:1:2::/64"},
	} {
		r := httptest.NewRequest("POST", "/", nil)
		r.RemoteAddr = c.remote
		if c.header != "" {
			r.Header.Set("X-Forwarded-For", c.header)
		}
		if got := callerAddress(humago.NewContext(&huma.Operation{}, r, httptest.NewRecorder()), c.proxy); got != c.want {
			t.Errorf("%+v: got %s", c, got)
		}
	}
}

func TestAddressLimitStartsAgain(t *testing.T) {
	l, now := addressLimit{most: 1}, time.Now()
	if !l.allow("a", now) || l.allow("a", now) || !l.allow("b", now) || !l.allow("a", now.Add(codeWindow+time.Second)) {
		t.Fatal("one in each window for each address")
	}
}
