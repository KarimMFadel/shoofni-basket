// Package jobs is the work that happens outside a request: preparing videos,
// erasing files, and the hourly clean-up. River keeps the queue in PostgreSQL,
// so a job is saved in the same transaction as the change that asked for it.
package jobs

import (
	"context"
	"log/slog"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	"scouting/internal/db"
	"scouting/internal/storage"
)

type Client = river.Client[pgx.Tx]

// Deps is what the jobs work with.
type Deps struct {
	Pool          *pgxpool.Pool
	Store         *storage.S3
	Log           *slog.Logger
	MaxPlayerTime time.Duration // all clips of one player together
}

const videoQueue = "video"

func New(d Deps) (*Client, error) {
	workers := river.NewWorkers()
	river.AddWorker(workers, &processVideo{Deps: d})
	river.AddWorker(workers, &eraseFiles{Deps: d})
	river.AddWorker(workers, &cleanUp{Deps: d})
	return river.NewClient(riverpgxv5.New(d.Pool), &river.Config{
		Logger:  d.Log,
		Workers: workers,
		Queues: map[string]river.QueueConfig{
			river.QueueDefault: {MaxWorkers: 4},
			videoQueue:         {MaxWorkers: 1}, // FFmpeg is the heaviest thing on the one server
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

// EraseFiles removes everything stored under a prefix.
type EraseFiles struct {
	Prefix string `json:"prefix"`
}

func (EraseFiles) Kind() string { return "erase_files" }

type eraseFiles struct {
	river.WorkerDefaults[EraseFiles]
	Deps
}

func (w *eraseFiles) Work(ctx context.Context, job *river.Job[EraseFiles]) error {
	return w.Store.DeletePrefix(ctx, job.Args.Prefix)
}

// CleanUp drops expired logins and abandoned uploads, reminds coaches whose time
// to answer is running out, and stops invitations whose mandate or consent ran
// out by date.
type CleanUp struct{}

func (CleanUp) Kind() string { return "clean_up" }

type cleanUp struct {
	river.WorkerDefaults[CleanUp]
	Deps
}

func (w *cleanUp) Work(ctx context.Context, _ *river.Job[CleanUp]) error {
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
		if err := q.RemindCoaches(ctx); err != nil {
			return err
		}
		return RecheckInvitations(ctx, q)
	})
}

// RecheckInvitations cancels upcoming invitations that lost the coach's mandate
// or the family's consent, and sends back those confirmed by an officer who was
// removed. Call it after anything that takes a right away.
func RecheckInvitations(ctx context.Context, q *db.Queries) error {
	cancel, err := q.InvitationsToCancel(ctx)
	if err != nil {
		return err
	}
	for _, i := range cancel {
		if _, err := q.CancelInvitation(ctx, db.CancelInvitationParams{ID: i.ID, Reason: "no_longer_allowed"}); err != nil {
			return err
		}
		if err := NotifyAll(ctx, q, i, "invitation_cancelled", uuid.Nil()); err != nil {
			return err
		}
	}
	again, err := q.InvitationsToReconfirm(ctx)
	if err != nil {
		return err
	}
	for _, i := range again {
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

// NotifyAll tells the coach, the club's officers and, if they already know
// about the invitation, the guardian. It leaves out the person who acted.
func NotifyAll(ctx context.Context, q *db.Queries, i db.Invitation, kind string, except uuid.UUID) error {
	people := []uuid.UUID{i.CoachID}
	if i.ShownToGuardian {
		player, err := q.Player(ctx, i.PlayerID)
		if err != nil {
			return err
		}
		people = append(people, player.GuardianID)
	}
	for _, p := range people {
		if p == except {
			continue
		}
		if err := q.InsertNotification(ctx, db.InsertNotificationParams{UserID: p, Kind: kind, PlayerID: &i.PlayerID, InvitationID: &i.ID}); err != nil {
			return err
		}
	}
	return q.NotifyOfficers(ctx, db.NotifyOfficersParams{Kind: kind, InvitationID: i.ID, ExceptID: except})
}
