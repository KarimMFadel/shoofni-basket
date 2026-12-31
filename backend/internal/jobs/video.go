package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"

	"scouting/internal/db"
)

// ProcessVideo checks an uploaded clip and makes the two copies people watch.
type ProcessVideo struct {
	VideoID uuid.UUID `json:"video_id"`
}

func (ProcessVideo) Kind() string { return "process_video" }

func (ProcessVideo) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: videoQueue, MaxAttempts: 3}
}

type processVideo struct {
	river.WorkerDefaults[ProcessVideo]
	Deps
}

func (w *processVideo) Timeout(*river.Job[ProcessVideo]) time.Duration { return 15 * time.Minute }

// rejected is a problem with the clip itself, so trying again can't help.
type rejected string

func (r rejected) Error() string { return string(r) }

func (w *processVideo) Work(ctx context.Context, job *river.Job[ProcessVideo]) error {
	q := db.New(w.Pool)
	v, err := q.Video(ctx, job.Args.VideoID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // deleted meanwhile, and its files with it
	}
	if err != nil {
		return err
	}
	original := OriginalKey(v.PlayerID, v.ID)
	if v.Status != "processing" {
		return w.Store.DeletePrefix(ctx, original) // finished before, only this step was left
	}

	err = w.process(ctx, v)
	reason, final := errors.AsType[rejected](err)
	if err != nil && !final {
		if job.Attempt < job.MaxAttempts {
			return err
		}
		w.Log.Error("video could not be processed", "video", v.ID, "error", err)
		reason = "processing_error"
	}
	if err != nil {
		return w.fail(ctx, v, string(reason))
	}
	return w.Store.DeletePrefix(ctx, original)
}

func (w *processVideo) process(ctx context.Context, v db.Video) error {
	dir, err := os.MkdirTemp("", "video-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	source := filepath.Join(dir, "original")
	if err := w.Store.Download(ctx, OriginalKey(v.PlayerID, v.ID), source); err != nil {
		return err
	}
	length, err := measure(ctx, source)
	if err != nil {
		return err
	}
	if err := w.fits(ctx, db.New(w.Pool), v, length); err != nil {
		return err
	}
	if err := prepare(ctx, dir, source); err != nil {
		return err
	}
	for _, height := range []string{"720", "480"} {
		if err := w.Store.Upload(ctx, PlayableKey(v.PlayerID, v.ID, height), filepath.Join(dir, height+".mp4"), "video/mp4"); err != nil {
			return err
		}
	}
	return db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
		// The lock makes clips of one player finish one at a time, so two can't both fit the last seconds.
		_, err := q.LockPlayer(ctx, v.PlayerID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if err := w.fits(ctx, q, v, length); err != nil {
			return err
		}
		n, err := q.FinishVideo(ctx, db.FinishVideoParams{ID: v.ID, DurationMs: int32(length.Milliseconds())})
		if err != nil || n == 1 {
			return err
		}
		// Deleted while we worked: remove the copies we just uploaded.
		_, err = river.ClientFromContext[pgx.Tx](ctx).InsertTx(ctx, tx, EraseFiles{Prefix: VideoPrefix(v.PlayerID, v.ID)}, nil)
		return err
	})
}

func (w *processVideo) fits(ctx context.Context, q *db.Queries, v db.Video, length time.Duration) error {
	used, err := q.VideoUsage(ctx, db.VideoUsageParams{PlayerID: v.PlayerID, ExceptID: v.ID})
	if err != nil {
		return err
	}
	// Phones cut clips at frame borders, so allow a second over.
	if time.Duration(used.TotalMs)*time.Millisecond+length > w.MaxPlayerTime+time.Second {
		return rejected("too_long")
	}
	return nil
}

func (w *processVideo) fail(ctx context.Context, v db.Video, reason string) error {
	return db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
		n, err := q.SetVideoStatus(ctx, db.SetVideoStatusParams{ID: v.ID, FromStatus: "processing", Status: "failed", Failure: reason})
		if err != nil {
			return err
		}
		if n == 1 {
			p, err := q.Player(ctx, v.PlayerID)
			if err != nil {
				return err
			}
			if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: p.GuardianID, Kind: "video_failed", PlayerID: &p.ID}); err != nil {
				return err
			}
		}
		_, err = river.ClientFromContext[pgx.Tx](ctx).InsertTx(ctx, tx, EraseFiles{Prefix: VideoPrefix(v.PlayerID, v.ID)}, nil)
		return err
	})
}

// The file comes from a stranger's phone: read it only as a phone video, never
// as a playlist or anything else that could point FFmpeg at another file.
var untrustedInput = []string{"-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"}

func measure(ctx context.Context, path string) (time.Duration, error) {
	args := append([]string{"-v", "error"}, untrustedInput...)
	args = append(args, "-select_streams", "v:0", "-show_entries", "stream=codec_type:format=duration", "-of", "json", path)
	out, err := exec.CommandContext(ctx, "ffprobe", args...).Output()
	if ctx.Err() != nil {
		return 0, ctx.Err()
	}
	if _, bad := errors.AsType[*exec.ExitError](err); bad {
		return 0, rejected("unreadable")
	}
	if err != nil {
		return 0, err
	}
	var info struct {
		Streams []struct{} `json:"streams"`
		Format  struct {
			Duration string `json:"duration"`
		} `json:"format"`
	}
	if err := json.Unmarshal(out, &info); err != nil {
		return 0, err
	}
	seconds, err := strconv.ParseFloat(info.Format.Duration, 64)
	if err != nil || len(info.Streams) == 0 || seconds <= 0 {
		return 0, rejected("unreadable")
	}
	return time.Duration(seconds * float64(time.Second)), nil
}

// prepare writes 720.mp4 and 480.mp4 into dir. It never enlarges, and it drops
// all metadata, because phones write the place of filming into the file.
func prepare(ctx context.Context, dir, source string) error {
	shortSide := func(n int) string {
		return fmt.Sprintf("scale=w='if(gt(iw,ih),-2,trunc(min(%[1]d,iw)/2)*2)':h='if(gt(iw,ih),trunc(min(%[1]d,ih)/2)*2,-2)',format=yuv420p", n)
	}
	args := append([]string{"-v", "error", "-nostdin", "-y"}, untrustedInput...)
	args = append(args, "-i", source, "-filter_complex",
		"[0:v:0]fps=30,split[a][b];[a]"+shortSide(720)+"[v720];[b]"+shortSide(480)+"[v480]")
	for _, copy := range []struct{ height, crf, maxrate, bufsize string }{
		{"720", "24", "2500k", "5000k"},
		{"480", "26", "1000k", "2000k"},
	} {
		args = append(args, "-map", "[v"+copy.height+"]", "-map", "0:a:0?",
			"-map_metadata", "-1", "-map_chapters", "-1", "-sn", "-dn",
			"-c:v", "libx264", "-preset", "veryfast", "-crf", copy.crf, "-maxrate", copy.maxrate, "-bufsize", copy.bufsize,
			"-c:a", "aac", "-b:a", "64k", "-ac", "1", "-movflags", "+faststart", filepath.Join(dir, copy.height+".mp4"))
	}
	out, err := exec.CommandContext(ctx, "ffmpeg", args...).CombinedOutput()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return fmt.Errorf("ffmpeg: %w: %s", err, out)
	}
	return nil
}
