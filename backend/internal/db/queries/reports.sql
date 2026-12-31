-- name: CountOpenReportsBy :one
SELECT count(*) FROM reports WHERE reporter_id = $1 AND closed_at IS NULL;

-- name: InsertReport :one
INSERT INTO reports (reporter_id, about, about_id, about_name, reason, note, player_id, invitation_id, invitation)
VALUES (@reporter_id, @about, sqlc.narg('about_id'), coalesce((SELECT name FROM users WHERE id = sqlc.narg('about_id')), ''),
        @reason, @note, sqlc.narg('player_id'), sqlc.narg('invitation_id'), @invitation)
RETURNING *;

-- name: ReportsBy :many
SELECT * FROM reports WHERE reporter_id = $1 ORDER BY id DESC LIMIT 100;

-- name: ReportsForReviewer :many
-- A reviewer never sees a report about themselves; another reviewer has to handle it.
SELECT * FROM reports WHERE about_id IS DISTINCT FROM @reviewer_id::uuid
ORDER BY closed_at IS NOT NULL, id DESC LIMIT 200;

-- name: CountOpenReportsFor :one
SELECT count(*)::int FROM reports WHERE closed_at IS NULL AND about_id IS DISTINCT FROM @reviewer_id::uuid;

-- name: LockReport :one
SELECT * FROM reports WHERE id = $1 FOR UPDATE;

-- name: CloseReport :exec
UPDATE reports r SET closed_at = now(), closed_by = @reviewer_id::uuid, outcome = @outcome::text, outcome_note = @outcome_note,
    note = CASE WHEN (SELECT erased_at FROM users WHERE id = r.reporter_id) IS NULL THEN r.note ELSE '' END
WHERE r.id = @id;

-- name: ForgetReportNotes :exec
-- An open report keeps its note until it is closed, so erasing an account can't bury it.
UPDATE reports SET note = '' WHERE reporter_id = $1 AND closed_at IS NOT NULL;

-- name: NotifyReviewers :exec
INSERT INTO notifications (user_id, kind)
SELECT id, @kind::text FROM users WHERE is_reviewer AND suspended_at IS NULL AND id IS DISTINCT FROM sqlc.narg('except_id')::uuid;

-- name: UsersByID :many
SELECT * FROM users WHERE id = ANY(@ids::uuid[]);

-- name: CoachSeesPlayer :one
SELECT EXISTS (SELECT 1 FROM needs n WHERE n.coach_id = @coach_id AND need_shows_player(n.id, @player_id));

-- name: SaveBlock :one
INSERT INTO blocks (guardian_id, coach_id, club_id) VALUES ($1, $2, $3)
ON CONFLICT ON CONSTRAINT one_block DO UPDATE SET created_at = blocks.created_at
RETURNING *;

-- name: BlocksOf :many
SELECT b.*, coalesce(u.name, c.name, '')::text AS name
FROM blocks b LEFT JOIN users u ON u.id = b.coach_id LEFT JOIN clubs c ON c.id = b.club_id
WHERE b.guardian_id = $1 ORDER BY b.id DESC;

-- name: DeleteBlock :execrows
DELETE FROM blocks WHERE id = $1 AND guardian_id = $2;

-- name: DeleteBlocksOf :exec
DELETE FROM blocks WHERE guardian_id = $1;
