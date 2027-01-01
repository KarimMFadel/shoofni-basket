package api

import (
	"context"
	"encoding/json"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"

	"scouting/internal/db"
	"scouting/internal/jobs"
)

// partSize is small so that a weak connection repeats little. S3 allows no less.
const partSize = 5 << 20

const (
	uploadLinkLife = time.Hour
	watchLinkLife  = 5 * time.Minute
)

type VideoInput struct {
	SizeBytes  int64    `json:"size_bytes" minimum:"1"`
	DurationMs int32    `json:"duration_ms" minimum:"1" doc:"As the phone reads it. The server measures it again"`
	Setting    string   `json:"setting" enum:"match,training"`
	RecordedOn *string  `json:"recorded_on,omitempty" format:"date"`
	Jersey     string   `json:"jersey,omitempty" maxLength:"60" doc:"Shirt number and colour, so the coach finds the player"`
	Moments    []Moment `json:"moments,omitempty" maxItems:"20"`
}

type Moment struct {
	Kind string `json:"kind" enum:"with_ball,without_ball,skill,shooting"`
	AtMs int32  `json:"at_ms" minimum:"0"`
}

type Video struct {
	ID         uuid.UUID `json:"id"`
	Status     string    `json:"status" enum:"uploading,processing,in_review,approved,rejected,failed"`
	Failure    string    `json:"failure,omitempty" doc:"too_long, unreadable, processing_error or the reviewer's reason"`
	DurationMs int32     `json:"duration_ms"`
	Setting    string    `json:"setting"`
	RecordedOn *string   `json:"recorded_on"`
	Jersey     string    `json:"jersey"`
	Moments    []Moment  `json:"moments"`
}

// Upload tells the client what is still missing. After a lost connection or a
// restart, ask for it again and carry on with the parts it lists.
type Upload struct {
	VideoID   uuid.UUID    `json:"video_id"`
	PartSize  int64        `json:"part_size"`
	ExpiresAt time.Time    `json:"expires_at"`
	Missing   []UploadPart `json:"missing" doc:"PUT the bytes from offset, exactly size of them, to url. Empty when all parts arrived"`
}

type UploadPart struct {
	Number int32  `json:"number"`
	Offset int64  `json:"offset"`
	Size   int64  `json:"size"`
	URL    string `json:"url"`
}

type NewVideoRequest struct {
	ByID
	Once
	Body VideoInput
}

type WatchRequest struct {
	ByID
	Quality string `query:"quality" enum:"480,720" default:"480"`
}

type WatchLink struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

func (s *Server) videoRoutes() {
	handle(s, signedIn, "guardian", "start-video", "POST", "/players/{id}/videos", "Start uploading a clip straight to storage", s.startVideo)
	handle(s, signedIn, "guardian", "get-upload", "GET", "/videos/{id}/upload", "The parts still missing, with fresh links", s.getUpload)
	handle(s, signedIn, "guardian", "complete-video", "POST", "/videos/{id}/complete", "All parts are uploaded; prepare the clip", s.completeVideo)
	handle(s, signedIn, "guardian", "delete-video", "DELETE", "/videos/{id}", "Erase a clip", s.deleteVideo)
	handle(s, signedIn, "video", "watch-video", "GET", "/videos/{id}/link",
		"A link that stops working after 5 minutes. For the family, the reviewer, and for an approved clip everyone who sees the card", s.watchVideo)
}

func showVideo(v db.Video) Video {
	moments := []Moment{}
	_ = json.Unmarshal(v.Moments, &moments) // written only by startVideo
	return Video{v.ID, v.Status, v.Failure, v.DurationMs, v.Setting, showDate(v.RecordedOn), v.Jersey, moments}
}

func (s *Server) startVideo(ctx context.Context, me db.User, in *NewVideoRequest) (*Out[Upload], error) {
	b := in.Body
	if b.SizeBytes > s.cfg.MaxUploadBytes {
		return nil, invalid("file_too_big", "compress the clip before uploading it")
	}
	recorded, err := parseOptionalDate(b.RecordedOn)
	if err != nil {
		return nil, err
	}
	if b.Moments == nil {
		b.Moments = []Moment{}
	}
	moments, err := json.Marshal(b.Moments)
	if err != nil {
		return nil, err
	}

	// Ask storage before the transaction, so slow storage can't hold the database.
	if _, err := s.q.MyPlayer(ctx, db.MyPlayerParams{ID: in.ID, Who: me.ID}); err != nil {
		return nil, err
	}
	id := uuid.NewV7()
	key := jobs.OriginalKey(in.ID, id)
	uploadID, err := s.store.StartUpload(ctx, key)
	if err != nil {
		return nil, err
	}
	var v db.Video
	err = s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		// The lock keeps two uploads started together inside the limit.
		p, err := q.LockMyPlayer(ctx, db.LockMyPlayerParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		earlier, err := in.made(ctx, q, me.ID, "video", []any{in.ID, in.Body})
		if err != nil {
			return err
		}
		if earlier != nil {
			v, err = q.MyVideo(ctx, db.MyVideoParams{ID: *earlier, Who: me.ID})
			return err
		}
		if err := mayKeepFiles(ctx, q, p); err != nil {
			return err
		}
		used, err := q.VideoUsage(ctx, db.VideoUsageParams{PlayerID: in.ID, ExceptID: id})
		if err != nil {
			return err
		}
		if int(used.Clips) >= s.cfg.MaxClips {
			return conflict("too_many_clips", "delete a clip before adding another")
		}
		if int64(used.TotalMs)+int64(b.DurationMs) > int64(s.cfg.MaxPlayerSeconds)*1000+1000 {
			return conflict("too_long", "the clips together are over the time limit")
		}
		v, err = q.InsertVideo(ctx, db.InsertVideoParams{
			ID: id, PlayerID: in.ID, UploadID: uploadID, SizeBytes: b.SizeBytes, DurationMs: b.DurationMs,
			Setting: b.Setting, RecordedOn: recorded, Jersey: b.Jersey, Moments: moments,
		})
		if err != nil {
			return err
		}
		return in.keep(ctx, q, me.ID, "video", v.ID)
	})
	if v.ID != id || err != nil { // refused, or an earlier request already made it
		if err := s.store.AbortUpload(context.WithoutCancel(ctx), key, uploadID); err != nil {
			s.log.WarnContext(ctx, "an empty upload stays in storage", "key", key, "error", err)
		}
	}
	if err != nil {
		return nil, err
	}
	return s.showUpload(ctx, v)
}

func (s *Server) getUpload(ctx context.Context, me db.User, in *ByID) (*Out[Upload], error) {
	v, err := s.q.MyVideo(ctx, db.MyVideoParams{ID: in.ID, Who: me.ID})
	if err != nil {
		return nil, err
	}
	if v.Status != "uploading" {
		return nil, conflict("not_uploading", "this upload is already finished")
	}
	return s.showUpload(ctx, v)
}

func (s *Server) showUpload(ctx context.Context, v db.Video) (*Out[Upload], error) {
	up := Upload{VideoID: v.ID, PartSize: partSize, ExpiresAt: time.Now().Add(uploadLinkLife), Missing: []UploadPart{}}
	if v.Status != "uploading" {
		return out(up), nil
	}
	key := jobs.OriginalKey(v.PlayerID, v.ID)
	arrived, err := s.store.Parts(ctx, key, v.UploadID)
	if err != nil {
		// Storage may have joined the parts already, with the answer lost. Then only complete is left.
		if joined, e := s.store.Exists(ctx, key); e == nil && joined {
			return out(up), nil
		}
		return nil, err
	}
	have := map[int32]int64{}
	for _, p := range arrived {
		have[p.Number] = p.Size
	}
	for offset, number := int64(0), int32(1); offset < v.SizeBytes; offset, number = offset+partSize, number+1 {
		size := min(partSize, v.SizeBytes-offset)
		if have[number] == size {
			continue
		}
		url, err := s.store.PartURL(ctx, key, v.UploadID, number, size, uploadLinkLife)
		if err != nil {
			return nil, err
		}
		up.Missing = append(up.Missing, UploadPart{number, offset, size, url})
	}
	return out(up), nil
}

func (s *Server) completeVideo(ctx context.Context, me db.User, in *ByID) (*Out[Video], error) {
	v, err := s.q.MyVideo(ctx, db.MyVideoParams{ID: in.ID, Who: me.ID})
	if err != nil {
		return nil, err
	}
	if v.Status != "uploading" {
		return out(showVideo(v)), nil // a repeated call after a lost answer
	}
	key := jobs.OriginalKey(v.PlayerID, v.ID)
	// Storage may have joined the parts already, if we stopped before saving that.
	joined, err := s.store.Exists(ctx, key)
	if err != nil {
		return nil, err
	}
	if !joined {
		parts, err := s.store.Parts(ctx, key, v.UploadID)
		if err != nil {
			return nil, err
		}
		var arrived int64
		for _, p := range parts {
			arrived += p.Size
		}
		if arrived != v.SizeBytes {
			return nil, conflict("parts_missing", "some parts have not arrived yet")
		}
		if err := s.store.FinishUpload(ctx, key, v.UploadID, parts); err != nil {
			return nil, err
		}
	}
	gone := false
	err = s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		n, err := q.SetVideoStatus(ctx, db.SetVideoStatusParams{ID: v.ID, FromStatus: []string{"uploading"}, Status: "processing"})
		if err != nil {
			return err
		}
		if n == 1 {
			_, err = s.jobs.InsertTx(ctx, tx, jobs.ProcessVideo{PlayerID: v.PlayerID, VideoID: v.ID}, nil)
			return err
		}
		// Either a second call at the same moment, or the clip was deleted while its
		// parts were being joined, and then nothing else would erase the file.
		if _, err := q.Video(ctx, v.ID); !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err := s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.VideoPrefix(v.PlayerID, v.ID)}, nil); err != nil {
			return err
		}
		gone = true
		return nil
	})
	if err != nil {
		return nil, err
	}
	if gone {
		return nil, errNotFound
	}
	v.Status = "processing"
	return out(showVideo(v)), nil
}

func (s *Server) deleteVideo(ctx context.Context, me db.User, in *ByID) (*Empty, error) {
	return nil, s.tx(ctx, me, func(tx pgx.Tx, q *db.Queries) error {
		v, err := q.MyVideo(ctx, db.MyVideoParams{ID: in.ID, Who: me.ID})
		if err != nil {
			return err
		}
		if _, err := q.DeleteVideo(ctx, v.ID); err != nil {
			return err
		}
		_, err = s.jobs.InsertTx(ctx, tx, jobs.EraseFiles{Prefix: jobs.VideoPrefix(v.PlayerID, v.ID)}, nil)
		return err
	})
}

func (s *Server) watchVideo(ctx context.Context, me db.User, in *WatchRequest) (*Out[WatchLink], error) {
	v, err := s.q.Video(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	if err := s.mayWatch(ctx, me, v); err != nil {
		return nil, err
	}
	url, err := s.store.Link(ctx, jobs.PlayableKey(v.PlayerID, v.ID, in.Quality), watchLinkLife)
	if err != nil {
		return nil, err
	}
	// No link without a record of who got it.
	if err := s.q.InsertVideoLink(ctx, db.InsertVideoLinkParams{ViewerID: me.ID, VideoID: v.ID, PlayerID: v.PlayerID}); err != nil {
		return nil, err
	}
	return out(WatchLink{url, time.Now().Add(watchLinkLife)}), nil
}

func (s *Server) mayWatch(ctx context.Context, me db.User, v db.Video) error {
	if v.Status != "in_review" && v.Status != "approved" {
		return errNotFound
	}
	if actsAsReviewer(ctx, me) {
		return nil
	}
	_, err := s.q.MyVideo(ctx, db.MyVideoParams{ID: v.ID, Who: me.ID})
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if v.Status != "approved" {
		return errNotFound
	}
	_, err = s.seesCard(ctx, s.q, me.ID, v.PlayerID)
	return err
}

// mayKeepFiles is asked before a clip or a photo of a player is stored.
func mayKeepFiles(ctx context.Context, q *db.Queries, p db.Player) error {
	agreed, err := q.HasConsent(ctx, db.HasConsentParams{PlayerID: p.ID, Kind: jobs.ShowKind(p)})
	if err != nil {
		return err
	}
	// The yes to the account already covers keeping the files of a player who signed up.
	if !agreed && p.PlayerUserID != nil {
		state, err := q.AccountState(ctx, *p.PlayerUserID)
		if err != nil {
			return err
		}
		agreed = state == "open"
	}
	if !agreed {
		return conflict("consent_needed", "the guardian must agree to show the profile first")
	}
	return nil
}
