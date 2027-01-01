package api

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/jobs"
	"scouting/internal/photo"
)

// maxPhotoBytes is small, because the clients shrink a photo before they send it.
const maxPhotoBytes = 5 << 20

// photosAtOnce is for one account in 15 minutes: preparing one costs the server memory.
const photosAtOnce = 20

type Photo struct {
	Small string `json:"small" doc:"At most 320 pixels on the long side. The link stops working after 5 minutes"`
	Large string `json:"large" doc:"At most 1080 pixels on the long side. The link stops working after 5 minutes"`
}

// OwnPhoto is what the family and the reviewer see.
type OwnPhoto struct {
	ID     uuid.UUID `json:"id"`
	Status string    `json:"status" enum:"in_review,approved,rejected" doc:"An approved one stays on the card while a newer one is in_review"`
	Reason string    `json:"reason,omitempty" doc:"Why the reviewer refused it"`
	Photo  *Photo    `json:"photo,omitempty" doc:"Left out for a refused one, which is erased"`
}

type PhotoToReview struct {
	PlayerID  uuid.UUID  `json:"player_id"`
	FirstName string     `json:"first_name"`
	Age       int        `json:"age"`
	Adult     bool       `json:"adult" doc:"Signed up as 18 or older. If the photo says otherwise, use needs-guardian with account_id"`
	AccountID *uuid.UUID `json:"account_id,omitempty" doc:"The player's own account. Left out for a card that a guardian made"`
	OwnPhoto
}

type PhotoRequest struct {
	ByID
	RawBody []byte `contentType:"application/octet-stream"`
}

var (
	errTooManyPhotos = fail(http.StatusTooManyRequests, "too_many_photos", "wait 15 minutes before sending another photo")
	errBusy          = fail(http.StatusServiceUnavailable, "busy", "other photos are being prepared; try again in a moment")
	errBadPhoto      = invalid("unreadable_photo", "send a JPEG, PNG or WebP picture")
	errBigPhoto      = invalid("photo_too_big", "shrink the photo before sending it")
)

func (s *Server) photoRoutes() {
	handle(s, signedIn, "guardian", "put-photo", "PUT", "/players/{id}/photo",
		"Send the card's photo: the bytes of a JPEG, PNG or WebP of at most 5 MB and 25 megapixels. It waits for the reviewer, and the one before it stays until then", s.putPhoto,
		func(op *huma.Operation) {
			op.MaxBodyBytes, op.BodyReadTimeout = maxPhotoBytes, 25*time.Second
		})
	handle(s, evenClosed, "guardian", "delete-photo", "DELETE", "/players/{id}/photo", "Erase the card's photo, and one that waits for the reviewer", s.deletePhoto)
	handle(s, reviewer, "review", "review-photo", "POST", "/review/photos/{id}",
		"Approve a photo or refuse it. Refuse one with another person, a school's name, an address, a phone or unsuitable clothing. An approved one can still be refused, which erases it", s.reviewPhoto)
}

// putPhoto never stores what was sent: only the two copies it makes, which hold no place or time.
func (s *Server) putPhoto(ctx context.Context, me db.User, in *PhotoRequest) (*Out[OwnPhoto], error) {
	p, err := s.q.MyPlayer(ctx, db.MyPlayerParams{ID: in.ID, Who: me.ID})
	if err != nil {
		return nil, err
	}
	if err := mayKeepFiles(ctx, s.q, p, photoNamed); err != nil {
		return nil, err
	}
	if !s.photos.allow(me.ID.String(), time.Now()) {
		return nil, errTooManyPhotos
	}
	copies, err := s.prepare(ctx, in.RawBody)
	switch {
	case errors.Is(err, errBusy), ctx.Err() != nil:
		return nil, err
	case errors.Is(err, photo.ErrTooBig):
		return nil, errBigPhoto
	case err != nil:
		return nil, errBadPhoto
	}
	id := uuid.NewV7()
	// A withdrawal may have erased the files before the last one arrived, and then nobody looks again.
	erase := func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		files := jobs.EraseFiles{Prefix: jobs.PhotoPrefix(in.ID, id)}
		// Once more later, as the store may still be writing a copy after the sender has left.
		later := &river.InsertOpts{ScheduledAt: time.Now().Add(time.Minute)}
		if _, err := s.jobs.InsertMany(ctx, []river.InsertManyParams{{Args: files}, {Args: files, InsertOpts: later}}); err != nil {
			s.log.ErrorContext(ctx, "the files of a photo that failed may stay in storage", "photo", id, "error", err)
		}
	}
	// The row comes first, so the hourly job finds the files if the server stops in between.
	if err := s.tx(ctx, me, func(_ pgx.Tx, q *db.Queries) error {
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if err := mayKeepFiles(ctx, q, p, photoNamed); err != nil { // again, as it may have been withdrawn meanwhile
			return err
		}
		return q.InsertPhoto(ctx, db.InsertPhotoParams{ID: id, PlayerID: in.ID})
	}); err != nil {
		return nil, err
	}
	for size, file := range copies {
		if err := s.store.Put(ctx, jobs.PhotoKey(in.ID, id, size), file, "image/jpeg"); err != nil {
			erase()
			return nil, err
		}
	}
	gone := false
	if err := s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		e := s.erasing(tx, q)
		_, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if gone = errors.Is(err, pgx.ErrNoRows); gone { // the card, or the right to it, went meanwhile
			if err := e.Photos(ctx, in.ID, "uploading"); err != nil {
				return err
			}
			_, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.PhotoPrefix(in.ID, id)}, nil)
			return err
		} else if err != nil {
			return err
		}
		if err := e.Photos(ctx, in.ID, "in_review", "rejected"); err != nil {
			return err
		}
		n, err := q.PhotoArrived(ctx, id)
		if err == nil && n == 0 { // erased with a consent that was withdrawn meanwhile
			gone = true
			_, err = s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.PhotoPrefix(in.ID, id)}, nil)
		}
		return err
	}); err != nil {
		erase()
		return nil, err
	}
	if gone {
		return nil, errNotFound
	}
	f, err := s.showPhoto(ctx, db.Photo{ID: id, PlayerID: in.ID, Status: "in_review"})
	return out(f), err
}

// photoNamed is the first version of each yes whose text names a photo.
const photoNamed = 2

// prepare opens one picture at a time, as a large one takes hundreds of megabytes while it is open.
func (s *Server) prepare(ctx context.Context, raw []byte) (map[string][]byte, error) {
	wait := time.NewTimer(10 * time.Second)
	defer wait.Stop()
	select {
	case s.preparing <- struct{}{}:
	case <-wait.C:
		return nil, errBusy
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-s.preparing }()
	return photo.Prepare(raw)
}

func (s *Server) deletePhoto(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		if _, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID}); err != nil {
			return err
		}
		return s.erasing(tx, q).Photos(ctx, in.ID, jobs.AnyPhoto...)
	})
}

func (s *Server) reviewPhoto(ctx context.Context, me db.User, in *ReviewRequest) (*Empty, error) {
	status, kind, from := "approved", "photo_approved", []string{"in_review"}
	if !in.Body.Approve {
		status, kind, from = "rejected", "photo_rejected", []string{"in_review", "approved"}
		if in.Body.Reason == "" {
			return nil, errReasonNeeded
		}
	}
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		f, err := q.Photo(ctx, in.ID)
		if err != nil {
			return err
		}
		p, err := q.LockPlayer(ctx, f.PlayerID)
		if err != nil {
			return err
		}
		if in.Body.Approve && p.GuardianID == me.ID {
			return errOwnCase
		}
		// Again under the lock: a newer photo may have taken its place.
		if f, err = q.Photo(ctx, in.ID); errors.Is(err, pgx.ErrNoRows) {
			return errNotWaiting
		} else if err != nil {
			return err
		}
		if f.Status != "in_review" && (in.Body.Approve || f.Status != "approved") {
			return errNotWaiting
		}
		if err := s.erasing(tx, q).Photos(ctx, p.ID, status); err != nil { // the one it replaces
			return err
		}
		if _, err := q.DecidePhoto(ctx, db.DecidePhotoParams{ID: f.ID, Status: status, Reason: in.Body.Reason, FromStatus: from}); err != nil {
			return err
		}
		if !in.Body.Approve {
			if _, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.PhotoPrefix(p.ID, f.ID)}, nil); err != nil {
				return err
			}
		}
		return q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: kind, PlayerID: p.ID})
	})
}

func (s *Server) photoLinks(ctx context.Context, player, id uuid.UUID) (*Photo, error) {
	small, err := s.store.Link(ctx, jobs.PhotoKey(player, id, "small"), watchLinkLife)
	if err != nil {
		return nil, err
	}
	large, err := s.store.Link(ctx, jobs.PhotoKey(player, id, "large"), watchLinkLife)
	return &Photo{small, large}, err
}

func (s *Server) showPhoto(ctx context.Context, f db.Photo) (OwnPhoto, error) {
	p := OwnPhoto{ID: f.ID, Status: f.Status, Reason: f.Reason}
	var err error
	if f.Status != "rejected" {
		p.Photo, err = s.photoLinks(ctx, f.PlayerID, f.ID)
	}
	return p, err
}

// cardPhotos makes the links to the approved photos of cards that somebody sees. Call
// recordPhotos or SaveCardView with it, except for the person's own family.
func (s *Server) cardPhotos(ctx context.Context, q *db.Queries, players []uuid.UUID) (map[uuid.UUID]*Photo, error) {
	rows, err := q.ShownPhotos(ctx, players)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	links := map[uuid.UUID]*Photo{}
	for _, r := range rows {
		if links[r.PlayerID], err = s.photoLinks(ctx, r.PlayerID, r.ID); err != nil {
			return nil, err
		}
	}
	return links, nil
}

func (s *Server) recordPhotos(ctx context.Context, viewer uuid.UUID, players []uuid.UUID, photos map[uuid.UUID]*Photo) error {
	players = slices.DeleteFunc(players, func(id uuid.UUID) bool { return photos[id] == nil })
	if len(players) == 0 {
		return nil
	}
	return s.q.SavePhotoViews(ctx, db.SavePhotoViewsParams{ViewerID: viewer, PlayerIds: players})
}

func (s *Server) photosToReview(ctx context.Context, me uuid.UUID) ([]PhotoToReview, error) {
	rows, err := s.q.PhotosInReview(ctx)
	if err != nil {
		return nil, err
	}
	list := make([]PhotoToReview, len(rows))
	for i, r := range rows {
		f, err := s.showPhoto(ctx, r.Photo)
		if err != nil {
			return nil, err
		}
		age := ageToday(r.BirthDate)
		list[i] = PhotoToReview{r.Photo.PlayerID, r.FirstName, age, r.OwnGuardian && age >= guardian.Adult, r.PlayerUserID, f}
	}
	if len(rows) == 0 {
		return list, nil
	}
	return list, s.q.SavePhotoViews(ctx, db.SavePhotoViewsParams{ViewerID: me, PlayerIds: each(rows, func(r db.PhotosInReviewRow) uuid.UUID { return r.Photo.PlayerID })})
}

// recordOwnPhotos is for a reviewer, who reads cards as the family does.
func (s *Server) recordOwnPhotos(ctx context.Context, me uuid.UUID, players []Player) error {
	var seen []uuid.UUID
	for _, p := range players {
		if slices.ContainsFunc(p.Photos, func(f OwnPhoto) bool { return f.Photo != nil }) {
			seen = append(seen, p.ID)
		}
	}
	if len(seen) == 0 {
		return nil
	}
	return s.q.SavePhotoViews(ctx, db.SavePhotoViewsParams{ViewerID: me, PlayerIds: seen})
}
