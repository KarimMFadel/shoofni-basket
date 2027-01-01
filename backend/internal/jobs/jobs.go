// Package jobs is the work that happens outside a request: preparing videos,
// erasing files, and the hourly clean-up. River keeps the queue in PostgreSQL,
// so a job is saved in the same transaction as the change that asked for it.
package jobs

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivertype"

	"scouting/internal/db"
	"scouting/internal/guardian"
	"scouting/internal/storage"
)

type Client = river.Client[pgx.Tx]

// Deps is what the jobs work with.
type Deps struct {
	Pool          *pgxpool.Pool
	Store         *storage.S3
	Log           *slog.Logger
	MaxPlayerTime time.Duration // all clips of one player together
	WorkDir       string        // clips are prepared here. Nothing else may use it
	Sender        Sender
	Guardian      guardian.Rules
	KeepLinksDays int     // how long to remember who opened a card or was given a link to a clip
	limits        *limits // only tests set it
}

const (
	videoQueue   = "video"
	messageQueue = "messages"
)

// errorLog makes every failed try of a job visible. River itself logs them as information only.
type errorLog struct{ log *slog.Logger }

func (e errorLog) HandleError(ctx context.Context, job *rivertype.JobRow, err error) *river.ErrorHandlerResult {
	e.log.ErrorContext(ctx, "job failed", "job", job.Kind, "id", job.ID, "attempt", job.Attempt, "error", err)
	return nil
}

func (e errorLog) HandlePanic(ctx context.Context, job *rivertype.JobRow, panicked any, trace string) *river.ErrorHandlerResult {
	e.log.ErrorContext(ctx, "job panicked", "job", job.Kind, "id", job.ID, "attempt", job.Attempt, "error", panicked, "trace", trace)
	return nil
}

// EmptyWorkDir removes what a stopped or crashed server left behind: a child's
// original could be there. Call it once, before the jobs start.
func EmptyWorkDir(dir string) error {
	left, err := filepath.Glob(filepath.Join(dir, workPrefix+"*")) // only ours, should the setting name a shared folder
	for _, d := range left {
		err = errors.Join(err, os.RemoveAll(d))
	}
	return errors.Join(err, os.MkdirAll(dir, 0o700))
}

const workPrefix = "scouting-clip-"

func New(d Deps) (*Client, error) {
	workers := river.NewWorkers()
	river.AddWorker(workers, &processVideo{Deps: d})
	river.AddWorker(workers, &eraseFiles{Deps: d})
	river.AddWorker(workers, &cleanUp{Deps: d})
	river.AddWorker(workers, &messageGuardian{Deps: d})
	return river.NewClient(riverpgxv5.New(d.Pool), &river.Config{
		Logger:       d.Log,
		ErrorHandler: errorLog{d.Log},
		// After a crash, when a job counts as abandoned. It has to be above the video job's time limit.
		RescueStuckJobsAfter: videoTimeLimit + 5*time.Minute,
		Workers:              workers,
		Queues: map[string]river.QueueConfig{
			river.QueueDefault: {MaxWorkers: 4},
			videoQueue:         {MaxWorkers: 1}, // FFmpeg is the heaviest thing on the one server
			// One after another, so each sees what the one before it sent. A provider that hangs holds up nothing else.
			messageQueue: {MaxWorkers: 1},
		},
		PeriodicJobs: []*river.PeriodicJob{
			river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return CleanUp{}, nil },
				&river.PeriodicJobOpts{RunOnStart: true}),
		},
	})
}

// PlayerPrefix holds every file of one player.
func PlayerPrefix(player uuid.UUID) string { return "players/" + player.String() + "/" }

// VideoPrefix holds every file of one video.
func VideoPrefix(player, video uuid.UUID) string {
	return PlayerPrefix(player) + video.String() + "/"
}

// OriginalKey is the file as it was uploaded. Only the video job reads it.
func OriginalKey(player, video uuid.UUID) string { return VideoPrefix(player, video) + "original" }

// PlayableKey is a prepared copy; height is 720 or 480.
func PlayableKey(player, video uuid.UUID, height string) string {
	return VideoPrefix(player, video) + height + ".mp4"
}

// PhotoPrefix holds both copies of one photo.
func PhotoPrefix(player, photo uuid.UUID) string {
	return PlayerPrefix(player) + "photo-" + photo.String() + "/"
}

// PhotoKey is a prepared copy; size is small or large.
func PhotoKey(player, photo uuid.UUID, size string) string {
	return PhotoPrefix(player, photo) + size + ".jpg"
}

// EraseFiles removes everything stored under a prefix.
type EraseFiles struct {
	Prefix string `json:"prefix"`
}

func (EraseFiles) Kind() string { return "erase_files" }

// InsertOpts practically never gives up: these are a child's files.
func (EraseFiles) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 10_000} }

func (w *eraseFiles) NextRetry(job *river.Job[EraseFiles]) time.Time {
	return time.Now().Add(min(waitAfter(job.Attempt), 6*time.Hour))
}

// waitAfter grows quickly: 1 second, 16, 81, 4 minutes, 10, 22, 40.
func waitAfter(attempt int) time.Duration {
	n := time.Duration(min(attempt, 30))
	return n * n * n * n * time.Second
}

type eraseFiles struct {
	river.WorkerDefaults[EraseFiles]
	Deps
}

func (w *eraseFiles) Work(ctx context.Context, job *river.Job[EraseFiles]) error {
	return w.Store.DeletePrefix(ctx, job.Args.Prefix)
}

// CleanUp drops expired logins and abandoned uploads, picks up clips whose job
// was lost, reminds guardians and coaches whose time to answer is running out, erases players'
// accounts that no guardian approved, no reviewer released or nobody renewed, ends the guardian's
// part when a player turns 18, ends invitations after the trial's time, and stops those whose mandate or consent ran out by date.
type CleanUp struct{}

func (CleanUp) Kind() string { return "clean_up" }

type cleanUp struct {
	river.WorkerDefaults[CleanUp]
	Deps
}

func (w *cleanUp) Timeout(*river.Job[CleanUp]) time.Duration { return 10 * time.Minute }

func (w *cleanUp) Work(ctx context.Context, _ *river.Job[CleanUp]) error {
	return errors.Join(w.accounts(ctx), w.rest(ctx))
}

func (w *cleanUp) rest(ctx context.Context) error {
	return db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
		if err := q.DeleteStaleLogins(ctx); err != nil {
			return err
		}
		abandoned, err := q.AbandonedUploads(ctx)
		if err != nil {
			return err
		}
		client := river.ClientFromContext[pgx.Tx](ctx)
		for _, v := range abandoned {
			if _, err := q.DeleteVideo(ctx, v.ID); err != nil {
				return err
			}
			if _, err := client.InsertTx(ctx, tx, EraseFiles{Prefix: VideoPrefix(v.PlayerID, v.ID)}, nil); err != nil {
				return err
			}
		}
		photos, err := q.AbandonedPhotos(ctx)
		if err != nil {
			return err
		}
		for _, p := range photos {
			if _, err := client.InsertTx(ctx, tx, EraseFiles{Prefix: PhotoPrefix(p.PlayerID, p.ID)}, nil); err != nil {
				return err
			}
		}
		lost, err := q.ProcessingVideos(ctx)
		if err != nil {
			return err
		}
		for _, v := range lost { // does nothing for a clip that still has its job
			if _, err := client.InsertTx(ctx, tx, ProcessVideo{PlayerID: v.PlayerID, VideoID: v.ID}, nil); err != nil {
				return err
			}
		}
		if err := w.countOldErasures(ctx, tx); err != nil {
			return err
		}
		if err := q.DeleteOldVideoLinks(ctx, int32(w.KeepLinksDays)); err != nil {
			return err
		}
		if err := q.DeleteOldCardViews(ctx, int32(w.KeepLinksDays)); err != nil {
			return err
		}
		if err := q.DeleteOldKeys(ctx); err != nil {
			return err
		}
		if err := q.DeleteOldMarks(ctx, int32(w.Guardian.DeclinedDays)); err != nil {
			return err
		}
		if err := q.RemindCoaches(ctx); err != nil {
			return err
		}
		if err := q.TellAccountsSoon18(ctx); err != nil {
			return err
		}
		if err := q.TellCardsSoon18(ctx); err != nil {
			return err
		}
		if err := q.EndPastInvitations(ctx); err != nil {
			return err
		}
		return RecheckInvitations(ctx, q, nil)
	})
}

func (w *cleanUp) countOldErasures(ctx context.Context, tx pgx.Tx) error {
	var old int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM river_job WHERE kind = $1 AND finalized_at IS NULL
		AND created_at < now() - interval '1 day'`, EraseFiles{}.Kind()).Scan(&old)
	if err == nil && old > 0 {
		w.Log.ErrorContext(ctx, "files that had to be erased are still stored after a day", "erasures", old)
	}
	return err
}

// RecheckInvitations cancels invitations that lost the family's agreement or the
// coach's mandate, and sends back those confirmed by an officer who was removed.
// Call it after anything that takes a right away; only limits it to one player.
func RecheckInvitations(ctx context.Context, q *db.Queries, only *uuid.UUID) error {
	players, err := q.LockPlayersToRecheck(ctx, only)
	if err != nil || len(players) == 0 {
		return err
	}
	rows, err := q.InvitationsToRecheck(ctx, players)
	if err != nil {
		return err
	}
	for _, r := range rows {
		i := r.Invitation
		if r.Problem == "cancel" {
			if err := CallOff(ctx, q, i); err != nil {
				return err
			}
			continue
		}
		if _, err := q.ChangeInvitation(ctx, db.ChangeInvitationParams{
			ID: i.ID, StartsAt: i.StartsAt, Venue: i.Venue, Handover: i.Handover, CostNote: i.CostNote,
		}); err != nil {
			return err
		}
		if err := NotifyAll(ctx, q, i, "invitation_needs_confirming_again", uuid.Nil()); err != nil {
			return err
		}
	}
	return nil
}

// CallOff cancels an invitation that is no longer allowed. It doesn't say why.
func CallOff(ctx context.Context, q *db.Queries, i db.Invitation) error {
	n, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: i.ID, Reason: "no_longer_allowed", EndedBy: "system"})
	if err != nil || n == 0 {
		return err
	}
	return NotifyAll(ctx, q, i, "invitation_cancelled", uuid.Nil())
}

// CallOffAll cancels every live invitation of one player, whom the caller has locked.
func CallOffAll(ctx context.Context, q *db.Queries, player uuid.UUID) error {
	live, err := q.LiveInvitationsOfPlayer(ctx, player)
	if err != nil {
		return err
	}
	for _, i := range live {
		if err := CallOff(ctx, q, i); err != nil {
			return err
		}
	}
	return nil
}

// NotifyAll tells the coach, the club's officers and, if they already know
// about the invitation, the family. It leaves out the person who acted.
func NotifyAll(ctx context.Context, q *db.Queries, i db.Invitation, kind string, except uuid.UUID) error {
	if i.CoachID != except {
		if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: i.CoachID, Kind: kind, PlayerID: &i.PlayerID, InvitationID: &i.ID}); err != nil {
			return err
		}
	}
	if i.ShownToGuardian {
		if err := q.NotifyFamily(ctx, db.NotifyFamilyParams{Kind: kind, PlayerID: i.PlayerID, InvitationID: &i.ID, ExceptID: except}); err != nil {
			return err
		}
	}
	return TellOfficers(ctx, q, i.ID, kind, except)
}

// TellOfficers also tells the reviewers when an invitation waits for a club in which
// nobody can answer: it has no other officer, or the family blocked them.
func TellOfficers(ctx context.Context, q *db.Queries, invitation uuid.UUID, kind string, except uuid.UUID) error {
	told, err := q.NotifyOfficers(ctx, db.NotifyOfficersParams{Kind: kind, InvitationID: invitation, ExceptID: except})
	if err != nil || told > 0 {
		return err
	}
	i, err := q.Invitation(ctx, invitation)
	if err != nil || i.State != "awaiting_club" {
		return err
	}
	return q.TellReviewersAbout(ctx, db.TellReviewersAboutParams{Kind: "invitation_without_officer", InvitationID: invitation})
}
