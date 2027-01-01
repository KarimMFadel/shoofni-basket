// Package guardian holds the rules for players who sign up, and the words for asking a
// guardian to approve one under 18.
package guardian

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strings"
	"time"
	_ "time/tzdata" // the small server image has no time zones
	"uuid"

	"scouting/internal/db"
)

// Rules are settings: the numbers are proposals, not Karim's decisions.
type Rules struct {
	WaitDays      int    // how long the guardian has to answer
	DeclinedDays  int    // no messages to a phone that declined
	PlayersEach   int    // more players than this under one phone, and a reviewer looks
	HeldDays      int    // how long an approval waits for a reviewer, then counts as refused
	EndedDays     int    // how long an account is kept after the guardian's yes ran out
	LinkKey       []byte // makes links. A new key ends every open link; RenewLinks makes new ones
	PhoneKey      []byte // hides phones. A new key forgets every no and every limit
	Site          string // the website's address, for links
	ResendAfter   time.Duration
	PerRequest    int // messages for one request, the reminder included
	PerPhone      int // messages to one guardian's phone in 7 days, whoever asks
	PerPlayer     int // messages one player's phone can cause in 7 days
	NotMyChildMax int // after so many, that player's phone can't sign up for DeclinedDays
}

func mac(key []byte, parts ...string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(strings.Join(parts, "|")))
	return h.Sum(nil)
}

// HidePhone gives what is kept of a phone after its request is erased.
func (r Rules) HidePhone(phone string) []byte { return mac(r.PhoneKey, "phone", phone) }

// Egypt is where a day begins and ends here.
var Egypt = func() *time.Location {
	place, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		panic(err) // time/tzdata is built in, so this can't happen
	}
	return place
}()

// Age counts today, by the date in Egypt, like need_shows_player in the database.
func Age(birth time.Time) int {
	day := time.Now().In(Egypt)
	age := day.Year() - birth.Year()
	if day.Month() < birth.Month() || day.Month() == birth.Month() && day.Day() < birth.Day() {
		age--
	}
	return age
}

// Under18 counts by the date in Egypt.
func Under18(birth time.Time) bool { return Age(birth) < Adult }

// SaidUnder18 marks a phone that gave this birth date. Each date counts once.
func (r Rules) SaidUnder18(phone string, birth time.Time) db.MarkParams {
	return db.MarkParams{Kind: "minor", PhoneHash: r.HidePhone(phone), OtherHash: mac(r.PhoneKey, "born", phone, birth.Format(time.DateOnly))}
}

// HidePair is the same for one player's phone and one guardian's together.
func (r Rules) HidePair(player, guardian string) []byte {
	return mac(r.PhoneKey, "pair", player, guardian)
}

// Links are the secret ends of the two links of a request. They can be made again
// from the key, so the database only holds their hashes.
func (r Rules) Links(request uuid.UUID, version int32) (sent, shared string) {
	link := func(kind string) string {
		return base64.RawURLEncoding.EncodeToString(mac(r.LinkKey, "link", kind, request.String(), fmt.Sprint(version)))
	}
	return link("sent"), link("shared")
}

// URL keeps the secret after #, so it never reaches a server's log.
func (r Rules) URL(secret string) string {
	return strings.TrimRight(r.Site, "/") + "/approve#" + secret
}

func HashLink(secret string) []byte {
	h := sha256.Sum256([]byte(secret))
	return h[:]
}

// Adult is the age from which players answer for themselves. The database has it too, in
// account_state, is_family and card_is_agreed.
const Adult = 18

// Kinds of message.
const (
	Ask       = "ask"
	Remind    = "remind"
	Confirmed = "confirmed"
)

// Text is the message in Arabic (ar) or English (en). It holds a first name and
// nothing else about the player.
func Text(kind, language, name, url string) string {
	ar, en := "", ""
	switch kind {
	case Ask:
		ar = "وصلنا طلب حساب لاعب سلة باسم %s، ورقمك مكتوب كولي الأمر. اقرا التفاصيل ووافق أو ارفض من هنا: %s"
		en = "%s wants to open a basketball player account and needs your approval as their guardian. Read the details and approve or decline here: %s"
	case Remind:
		ar = "تذكير: طلب حساب لاعب السلة باسم %s لسه مستني ردك. وافق أو ارفض من هنا: %s"
		en = "Reminder: %s is still waiting for your answer about the basketball player account. Approve or decline here: %s"
	case Confirmed:
		ar = "وصلتنا موافقتك على حساب %s. تقدر تسحبها في أي وقت من حسابك هنا: %s"
		en = "We received your approval of %s's account. You can withdraw it at any time from your account here: %s"
	}
	if language == "en" {
		return fmt.Sprintf(en, name, url)
	}
	return fmt.Sprintf(ar, name, url)
}

// InvitationText is the message about an invitation, by the kind of its notification.
func InvitationText(kind, language, url string) string {
	words := map[string][2]string{
		"invitation_received":  {"فيه دعوة تمرين جديدة مستنية ردك. التفاصيل هنا: ", "There is a new tryout invitation waiting for your answer. The details are here: "},
		"invitation_changed":   {"ميعاد أو مكان تمرينة اتغيّر، ومحتاجين ردك تاني. التفاصيل هنا: ", "The time or place of a tryout changed, and we need your answer again. The details are here: "},
		"invitation_cancelled": {"دعوة تمرين اتلغت، والميعاد مش قايم. التفاصيل هنا: ", "A tryout was cancelled, so please don't go. The details are here: "},
	}[kind]
	if language == "en" {
		return words[1] + url
	}
	return words[0] + url
}
