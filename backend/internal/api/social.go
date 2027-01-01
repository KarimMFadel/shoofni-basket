package api

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
)

// Social is a player's account on another site. Only its name is kept and the address is built
// here, so a card can never carry a link to anywhere else.
type Social struct {
	Site   string `json:"site" enum:"instagram,facebook,tiktok,youtube,x"`
	Handle string `json:"handle" minLength:"1" maxLength:"60" doc:"The name only, without @ or an address"`
	URL    string `json:"url,omitempty" readOnly:"true" doc:"Built by the server. Ignored when sent"`
}

// socialSites has the letters each site allows in a name, and where its accounts are.
var socialSites = map[string]struct {
	name    *regexp.Regexp
	address string
}{
	"instagram": {regexp.MustCompile(`^[A-Za-z0-9._]{1,30}$`), "https://www.instagram.com/"},
	"facebook":  {regexp.MustCompile(`^[A-Za-z0-9.]{5,50}$`), "https://www.facebook.com/"}, // a number is an account too
	"tiktok":    {regexp.MustCompile(`^[A-Za-z0-9._]{2,24}$`), "https://www.tiktok.com/@"},
	"youtube":   {regexp.MustCompile(`^[A-Za-z0-9À-ɏء-ي٠-٩._·-]{3,30}$`), "https://www.youtube.com/@"},
	"x":         {regexp.MustCompile(`^[A-Za-z0-9_]{1,15}$`), "https://x.com/"},
}

func checkSocial(in []Social) error {
	seen := map[string]bool{}
	for _, s := range in {
		if seen[s.Site] {
			return invalid("bad_social", "one account for each site")
		}
		seen[s.Site] = true
		// Without a letter or a digit, or as a page such as profile.php, it is no account.
		if !socialSites[s.Site].name.MatchString(s.Handle) || strings.Trim(s.Handle, "._·-") == "" || strings.HasSuffix(strings.ToLower(s.Handle), ".php") || looksLikePhone(s) {
			return invalid("bad_social", "the name of the "+s.Site+" account only, without @ or a link")
		}
	}
	return nil
}

var (
	separators = strings.NewReplacer(".", "", "_", "", "-", "", "·", "", "٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9")
	mobile     = regexp.MustCompile(`^(00)?2?0?1[0125][0-9]{8}$`)
	onlyDigits = regexp.MustCompile(`^[0-9]{7,}$`)
)

// looksLikePhone refuses a name that is a phone number. On Facebook a long number is an account.
func looksLikePhone(s Social) bool {
	name := separators.Replace(s.Handle)
	return mobile.MatchString(name) || s.Site != "facebook" && onlyDigits.MatchString(name)
}

func keepSocial(in []Social) ([]byte, error) {
	return json.Marshal(each(in, func(s Social) Social { return Social{Site: s.Site, Handle: s.Handle} }))
}

// socialOf is for the family and the reviewer. Anybody else sees them only if SocialShown says so.
func socialOf(p db.Player) []Social {
	all := []Social{}
	_ = json.Unmarshal(p.Social, &all) // written only by keepSocial
	for i, s := range all {
		all[i].URL = socialSites[s.Site].address + url.PathEscape(s.Handle)
	}
	return all
}

// tellSocial lets the guardian know which way to the player others may get, when the player adds or changes one.
func tellSocial(ctx context.Context, q *db.Queries, who uuid.UUID, p db.Player, before []Social) error {
	if who == p.GuardianID || !slices.ContainsFunc(socialOf(p), func(s Social) bool { return !slices.Contains(before, s) }) {
		return nil
	}
	return q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: "player_social_changed", PlayerID: p.ID, ExceptID: who})
}

type RemoveSocialRequest struct {
	ByID
	Site string `path:"site" enum:"instagram,facebook,tiktok,youtube,x"`
}

func (s *Server) removeSocial(ctx context.Context, me db.User, in *RemoveSocialRequest) (*Empty, error) {
	return nil, s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		left, err := keepSocial(slices.DeleteFunc(socialOf(p), func(s Social) bool { return s.Site == in.Site }))
		if err != nil {
			return err
		}
		return q.SaveSocial(ctx, db.SaveSocialParams{ID: p.ID, Social: left})
	})
}

// otherPositions never repeats the main one. An app of before the list only knows the first of it, so
// the rest stays as it was.
func otherPositions(in PlayerCard, before []string) []string {
	all := in.OtherPositions
	if all == nil {
		if in.SecondPosition != nil {
			all = append(all, *in.SecondPosition)
		}
		if len(before) > 1 {
			all = append(all, before[1:]...)
		}
	}
	others := []string{}
	for _, p := range all {
		if p != in.Position && !slices.Contains(others, p) {
			others = append(others, p)
		}
	}
	return others
}

func second(p db.Player) *string {
	if len(p.OtherPositions) == 0 {
		return nil
	}
	return &p.OtherPositions[0]
}
