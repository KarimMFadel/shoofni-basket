// Package seed fills a development database with made-up people: the ten
// profiles of the 14-day trial kit, two adult players, two coaches, a club officer and a reviewer.
package seed

import (
	"context"
	"fmt"
	"io"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"scouting/internal/db"
)

// Egypt has no 019 mobile numbers, so none of these can belong to anyone.
const (
	Reviewer  = "+201900000001"
	Coach     = "+201900000002"
	Coach2    = "+201900000003"
	Officer   = "+201900000004"
	Guardian  = "+201900000005" // of the players in Alexandria
	Guardian2 = "+201900000006" // of the players in Kafr El Sheikh
	Adult     = "+201900000007" // players of 18 or older, who signed up alone
	Adult2    = "+201900000008"
)

const alex, kafr = "إسكندرية", "كفر الشيخ"

type profile struct {
	name, position string
	age            int
	height         int32 // 0 is not known
	registration   string
	governorate    string
	experience     string
}

var profiles = []profile{
	{"آدم", "center", 15, 194, "free", kafr, "مدرسة"},
	{"مازن", "point_guard", 16, 174, "registered", alex, "نادي صغير ٣ مواسم"},
	{"ياسين", "small_forward", 14, 183, "free", alex, "أكاديمية موسمين"},
	{"عمر", "shooting_guard", 17, 182, "registered", alex, "نادي ٥ مواسم"},
	{"حمزة", "center", 14, 190, "free", kafr, "أول سنة سلة"},
	{"زياد", "power_forward", 16, 189, "unsure", kafr, "مدرسة وأكاديمية"},
	{"سيف", "point_guard", 15, 168, "free", alex, "أكاديمية ٤ مواسم"},
	{"يوسف", "center", 17, 198, "registered", kafr, "نادي موسم واحد"},
	{"مالك", "small_forward", 15, 0, "free", kafr, "مركز شباب"},
	{"فارس", "shooting_guard", 16, 179, "free", alex, "أكاديمية ٣ مواسم"},
}

var adults = []struct {
	phone string
	profile
}{
	{Adult, profile{"شادي", "point_guard", 21, 181, "free", alex, "نادي ٤ مواسم"}},
	{Adult2, profile{"هاني", "center", 26, 201, "registered", "القاهرة", "دوري الجامعات ونادي موسمين"}},
}

func Run(ctx context.Context, pool *pgxpool.Pool, w io.Writer) error {
	return db.InTx(ctx, pool, uuid.Nil(), func(_ pgx.Tx, q *db.Queries) error {
		if _, err := q.UserByPhone(ctx, Reviewer); err == nil {
			fmt.Fprintln(w, "already seeded")
			return nil
		}
		terms, err := q.LiveTerms(ctx)
		if err != nil {
			return err
		}
		people := map[string]uuid.UUID{}
		for _, p := range []struct {
			phone, name        string
			reviewer, verified bool
		}{
			{Reviewer, "مراجع تجريبي", true, true},
			{Coach, "مدرب تجريبي ١", false, true},
			{Coach2, "مدرب تجريبي ٢", false, true},
			{Officer, "إداري تجريبي", false, true},
			{Guardian, "ولي أمر تجريبي ١", false, false},
			{Guardian2, "ولي أمر تجريبي ٢", false, false},
		} {
			u, err := q.InsertUser(ctx, db.InsertUserParams{Phone: p.phone, Name: p.name, IsReviewer: p.reviewer, Verified: p.verified})
			if err != nil {
				return err
			}
			if err := q.AcceptTerms(ctx, db.AcceptTermsParams{UserID: u.ID, Version: terms, Language: "ar"}); err != nil {
				return err
			}
			people[p.phone] = u.ID
			fmt.Fprintf(w, "%s  %s\n", p.phone, p.name)
		}
		club, err := q.InsertClub(ctx, db.InsertClubParams{Name: "نادي المثال", Governorate: alex, OfficialPhone: "+20390000000"})
		if err != nil {
			return err
		}
		for phone, m := range map[string][2]string{
			Coach: {"coach", "مدرب الناشئين"}, Coach2: {"coach", "مدرب مساعد"}, Officer: {"officer", "إداري السلة"},
		} {
			if _, err := q.InsertMandate(ctx, db.InsertMandateParams{
				UserID: people[phone], ClubID: club.ID, Kind: m[0], Title: m[1], ValidUntil: time.Now().AddDate(0, 6, 0),
			}); err != nil {
				return err
			}
		}
		for _, p := range profiles {
			guardian := people[Guardian]
			if p.governorate == kafr {
				guardian = people[Guardian2]
			}
			if err := p.publish(ctx, q, guardian, nil, "show_profile"); err != nil {
				return err
			}
		}
		for _, a := range adults {
			u, err := q.InsertUser(ctx, db.InsertUserParams{Phone: a.phone, Name: a.name})
			if err != nil {
				return err
			}
			if err := q.AcceptTerms(ctx, db.AcceptTermsParams{UserID: u.ID, Version: terms, Language: "ar"}); err != nil {
				return err
			}
			if err := q.InsertPlayerAccount(ctx, db.InsertPlayerAccountParams{ID: u.ID}); err != nil {
				return err
			}
			if err := q.ApproveAccount(ctx, db.ApproveAccountParams{ID: u.ID, GuardianID: u.ID, Held: []string{}}); err != nil {
				return err
			}
			if _, err := q.GrantOpenAccount(ctx, db.GrantOpenAccountParams{Kind: "open_own_account", AccountID: u.ID, GrantedBy: u.ID, Version: 2, Language: "ar"}); err != nil {
				return err
			}
			if a.phone == Adult { // the other one still waits for a reviewer's yes
				if err := q.AllowCards(ctx, db.AllowCardsParams{ID: u.ID, Allow: true}); err != nil {
					return err
				}
			}
			if err := a.publish(ctx, q, u.ID, &u.ID, "show_own_profile"); err != nil {
				return err
			}
			fmt.Fprintf(w, "%s  %s\n", a.phone, a.name)
		}
		fmt.Fprintf(w, "%d made-up players\n", len(profiles)+len(adults))
		return nil
	})
}

func (p profile) publish(ctx context.Context, q *db.Queries, guardian uuid.UUID, account *uuid.UUID, consent string) error {
	var height *int32
	if p.height != 0 {
		height = &p.height
	}
	row, err := q.InsertPlayer(ctx, db.InsertPlayerParams{
		GuardianID: guardian, PlayerUserID: account, FirstName: p.name, BirthDate: time.Now().AddDate(-p.age, 0, -90), Category: "boys",
		Position: p.position, HeightCm: height, Experience: p.experience, Registration: p.registration,
		Governorate: p.governorate, TrainingDays: []string{}, Strengths: []string{}, Source: "player", Clubs: []byte("[]"), OtherPositions: []string{}, Social: []byte("[]"),
	})
	if err != nil {
		return err
	}
	if _, err := q.GrantConsent(ctx, db.GrantConsentParams{PlayerID: row.ID, Kind: consent, Version: 5, Language: "ar", GrantedBy: guardian}); err != nil {
		return err
	}
	_, err = q.SetPlayerStatus(ctx, db.SetPlayerStatusParams{ID: row.ID, Status: "published", FromStatus: []string{"draft"}})
	return err
}
