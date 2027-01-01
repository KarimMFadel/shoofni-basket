package main

import (
	"strings"
	"testing"

	"scouting/internal/api"
	"scouting/internal/guardian"
)

func TestReadyForPeople(t *testing.T) {
	a, b := []byte(strings.Repeat("a", 32)), []byte(strings.Repeat("b", 32))
	for name, c := range map[string]struct {
		link, phone []byte
		origins     string
		ok          bool
	}{
		"good":       {a, b, "https://site.example", true},
		"short key":  {a[:31], b, "https://site.example", false},
		"one secret": {a, a, "https://site.example", false},
		"no https":   {a, b, "https://site.example,http://localhost:8080", false},
		"nothing":    {a, b, "", false},
	} {
		cfg := api.Config{Guardian: guardian.Rules{LinkKey: c.link, PhoneKey: c.phone}, WebOrigins: strings.Split(c.origins, ",")}
		if err := readyForPeople(cfg); (err == nil) != c.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}
