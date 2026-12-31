package jobs

import (
	"bytes"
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
	"github.com/riverqueue/river/rivertype"

	"scouting/internal/db"
)

// ProcessVideo checks an uploaded clip and makes the two copies people watch.
type ProcessVideo struct {
	PlayerID uuid.UUID `json:"player_id"` // to find the files when the clip's row is gone
	VideoID  uuid.UUID `json:"video_id"`
}

func (ProcessVideo) Kind() string { return "process_video" }

// limits are how long each step of one clip may take. Only running out of the
// encoding time counts against the clip.
type limits struct{ transfer, encode time.Duration }

var usualLimits = limits{transfer: 3 * time.Minute, encode: 10 * time.Minute}

const videoTimeLimit = 20 * time.Minute // a download, the encoding and two uploads, with room

// Trouble that is ours, such as storage being down, is tried again for about
// three weeks. A clip that FFmpeg can't finish gets clipTries, counted apart.
const clipTries = 5

func (ProcessVideo) InsertOpts() river.InsertOpts {
	return river.InsertOpts{
		Queue: videoQueue, MaxAttempts: 25,
		UniqueOpts: river.UniqueOpts{ByArgs: true, ByState: []rivertype.JobState{ // one at a time for each clip
			rivertype.JobStateAvailable, rivertype.JobStatePending, rivertype.JobStateRunning,
			rivertype.JobStateRetryable, rivertype.JobStateScheduled,
		}},
	}
}

type processVideo struct {
	river.WorkerDefaults[ProcessVideo]
	Deps
}

func (w *processVideo) Timeout(*river.Job[ProcessVideo]) time.Duration { return videoTimeLimit }

func (w *processVideo) NextRetry(job *river.Job[ProcessVideo]) time.Time {
	return time.Now().Add(waitAfter(job.Attempt))
}

// rejected is a problem with the clip itself, so trying again can't help.
type rejected string

func (r rejected) Error() string { return string(r) }

// ffmpegFailed is most likely the clip's fault, but the server may have been short of memory.
type ffmpegFailed struct{ error }

func (w *processVideo) Work(ctx context.Context, job *river.Job[ProcessVideo]) error {
	v, err := db.New(w.Pool).Video(ctx, job.Args.VideoID)
	if errors.Is(err, pgx.ErrNoRows) {
		// Deleted meanwhile. An earlier try may have stored a copy after its files were erased.
		return w.Store.DeletePrefix(ctx, VideoPrefix(job.Args.PlayerID, job.Args.VideoID))
	}
	if err != nil {
		return err
	}
	if v.Status != "processing" {
		return nil
	}

	err = w.process(ctx, v)
	if err == nil {
		return nil
	}
	if reason, ok := errors.AsType[rejected](err); ok {
		return w.fail(ctx, v, string(reason))
	}
	if ctx.Err() == context.Canceled {
		return river.JobSnooze(0) // the server is stopping; this try doesn't count
	}
	last := job.Attempt >= job.MaxAttempts
	if _, ok := errors.AsType[ffmpegFailed](err); ok {
		failures, e := db.New(w.Pool).CountFFmpegFailure(ctx, v.ID)
		if e != nil {
			return errors.Join(err, e)
		}
		last = last || failures >= clipTries
	}
	if !last {
		return err
	}
	w.Log.Error("video could not be processed", "video", v.ID, "error", err)
	return w.fail(ctx, v, "processing_error")
}

// transfer gives one step with storage its own time.
func (w *processVideo) transfer(ctx context.Context, step func(ctx context.Context) error) error {
	ctx, cancel := context.WithTimeout(ctx, w.times().transfer)
	defer cancel()
	return step(ctx)
}

func (w *processVideo) times() limits {
	if w.limits != nil {
		return *w.limits
	}
	return usualLimits
}

// encode checks the original and makes the copies. It returns their length.
func (w *processVideo) encode(ctx context.Context, v db.Video, dir, source string) (time.Duration, error) {
	short, cancel := context.WithTimeout(ctx, w.times().encode)
	defer cancel()
	length, err := measure(short, source)
	if err == nil {
		err = w.fits(short, db.New(w.Pool), v, length)
	}
	if err == nil {
		// The file can lie about its length. So FFmpeg stops a little past the limit,
		// and what counts is the length of the finished copy.
		err = prepare(short, dir, source, w.MaxPlayerTime+3*time.Second)
	}
	if err == nil {
		length, err = measure(short, filepath.Join(dir, "720.mp4"))
	}
	if err != nil && short.Err() == context.DeadlineExceeded && ctx.Err() == nil {
		err = ffmpegFailed{fmt.Errorf("too slow: %w", err)}
	}
	return length, err
}

func (w *processVideo) process(ctx context.Context, v db.Video) error {
	dir, err := os.MkdirTemp(w.WorkDir, workPrefix)
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	source := filepath.Join(dir, "original")
	if err := w.transfer(ctx, func(ctx context.Context) error {
		return w.Store.Download(ctx, OriginalKey(v.PlayerID, v.ID), source)
	}); err != nil {
		return err
	}
	length, err := w.encode(ctx, v, dir, source)
	if err != nil {
		return err
	}
	if err := w.fits(ctx, db.New(w.Pool), v, length); err != nil {
		return err
	}
	for _, height := range []string{"720", "480"} {
		if err := w.transfer(ctx, func(ctx context.Context) error {
			return w.Store.Upload(ctx, PlayableKey(v.PlayerID, v.ID, height), filepath.Join(dir, height+".mp4"), "video/mp4")
		}); err != nil {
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
		if err != nil {
			return err
		}
		erase := OriginalKey(v.PlayerID, v.ID)
		if n == 0 {
			erase = VideoPrefix(v.PlayerID, v.ID) // deleted while we worked, so the new copies go too
		}
		_, err = river.ClientFromContext[pgx.Tx](ctx).InsertTx(ctx, tx, EraseFiles{Prefix: erase}, nil)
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
	// The job's own time may be up, and the original still has to go.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	return db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
		n, err := q.SetVideoStatus(ctx, db.SetVideoStatusParams{ID: v.ID, FromStatus: []string{"processing"}, Status: "failed", Failure: reason})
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
		} else if _, err := q.Video(ctx, v.ID); !errors.Is(err, pgx.ErrNoRows) {
			return err // another try finished it, and its files must stay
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
	if bad, ran := errors.AsType[*exec.ExitError](err); ran {
		// Killed for lack of memory, or together with the server, says nothing about the clip.
		if _, e := os.Stat(path); !bad.Exited() || e != nil {
			return 0, ffmpegFailed{errors.Join(fmt.Errorf("ffprobe: %w", err), e)}
		}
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
func prepare(ctx context.Context, dir, source string, most time.Duration) error {
	shortSide := func(n int) string {
		return fmt.Sprintf("scale=w='if(gt(iw,ih),-2,trunc(min(%[1]d,iw)/2)*2)':h='if(gt(iw,ih),trunc(min(%[1]d,ih)/2)*2,-2)',format=yuv420p", n)
	}
	args := append([]string{"-v", "error", "-nostdin", "-y"}, untrustedInput...)
	args = append(args, "-t", strconv.FormatFloat(most.Seconds(), 'f', 3, 64), "-i", source, "-filter_complex",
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
		err = fmt.Errorf("ffmpeg: %w: %s", err, out)
		if _, ran := errors.AsType[*exec.ExitError](err); ran && !bytes.Contains(out, []byte("No space left")) {
			return ffmpegFailed{err}
		}
	}
	return err
}
