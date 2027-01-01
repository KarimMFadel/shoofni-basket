package jobs

import (
	"context"
	"errors"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"

	"scouting/internal/db"
	"scouting/internal/guardian"
)

// TextFamilies looks each minute for news about invitations that the family should also get on the
// phone. The notifications are the list, so a message can't get lost or go out for a change that
// was never saved, and several changes within a minute make one message.
type TextFamilies struct{}

func (TextFamilies) Kind() string { return "text_families" }

func (TextFamilies) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 1} }

// maxTexts is for one person in a day, whatever coaches do. Cancellations come on top.
const maxTexts = 10

type textFamilies struct {
	river.WorkerDefaults[TextFamilies]
	Deps
}

func (w *textFamilies) Work(ctx context.Context, _ *river.Job[TextFamilies]) error {
	return db.InTx(ctx, w.Pool, uuid.Nil(), func(tx pgx.Tx, q *db.Queries) error {
		due, err := q.InvitationTextsDue(ctx, maxTexts)
		if err != nil {
			return err
		}
		var ids []uuid.UUID
		for _, d := range due {
			ids = append(ids, d.ID)
			args := TextFamily{Message: d.Kind, UserID: d.UserID, InvitationID: d.InvitationID}
			if _, err := river.ClientFromContext[pgx.Tx](ctx).InsertTx(ctx, tx, args, nil); err != nil {
				return err
			}
		}
		if len(ids) == 0 {
			return nil
		}
		return q.Texted(ctx, ids)
	})
}

// TextFamily sends one of them, to the guardian or the adult player. Like MessageGuardian it
// carries ids only, and the message names no player, coach, place or time.
type TextFamily struct {
	Message      string    `json:"message"` // the kind of the notification
	UserID       uuid.UUID `json:"user_id"`
	InvitationID uuid.UUID `json:"invitation_id"`
}

func (TextFamily) Kind() string { return "text_family" }

func (TextFamily) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: 14, Queue: messageQueue}
}

type textFamily struct {
	river.WorkerDefaults[TextFamily]
	Deps
}

func (w *textFamily) NextRetry(job *river.Job[TextFamily]) time.Time {
	return time.Now().Add(waitAfter(job.Attempt))
}

func (w *textFamily) Work(ctx context.Context, job *river.Job[TextFamily]) error {
	to, err := db.New(w.Pool).InvitationText(ctx, db.InvitationTextParams{UserID: job.Args.UserID, InvitationID: job.Args.InvitationID, Kind: job.Args.Message})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // answered, called off or erased in the meantime, or the family ended it themselves
	}
	if err != nil {
		return err
	}
	soon, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	text := guardian.InvitationText(job.Args.Message, to.Language, w.Guardian.Site+"/invitations/"+job.Args.InvitationID.String())
	if err := SendError(w.Sender.SendText(soon, to.Phone, text)); err != nil {
		if job.Attempt >= job.MaxAttempts {
			w.Log.ErrorContext(ctx, "a message about an invitation was given up", "message", job.Args.Message, "job", job.ID)
		}
		return err
	}
	return nil
}
