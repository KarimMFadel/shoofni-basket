-- name: CountOpenReportsBy :one
SELECT count(*) FROM reports WHERE reporter_id = $1 AND closed_at IS NULL;

-- name: StillNamed :one
-- Something that must stay points at this person, so the row stays too, without who they were.
SELECT (EXISTS (SELECT 1 FROM reports WHERE @who::uuid IN (reporter_id, about_id))
    OR EXISTS (SELECT 1 FROM consents WHERE granted_by = @who::uuid AND account_id IS DISTINCT FROM @who::uuid)
    OR EXISTS (SELECT 1 FROM player_accounts WHERE guardian_id = @who::uuid AND id <> @who::uuid)
    OR EXISTS (SELECT 1 FROM players WHERE guardian_id = @who::uuid AND player_user_id IS DISTINCT FROM @who::uuid))::bool;

-- name: InsertReport :one
INSERT INTO reports (reporter_id, about, about_id, about_name, reason, note, player_id, invitation_id, invitation, involved)
VALUES (@reporter_id, @about, sqlc.narg('about_id'), coalesce((SELECT name FROM users WHERE id = sqlc.narg('about_id')), ''),
        @reason, @note, sqlc.narg('player_id'), sqlc.narg('invitation_id'), @invitation, @involved)
RETURNING *;

-- name: KeepFromGuardian :exec
-- The guardian of the player who reported never handles it, also if they are a reviewer. Before
-- the approval only the phone that the player gave says who that is. Kept on the report, as
-- an erasure takes the link between the two away.
UPDATE reports r SET involved = r.involved || g.id FROM users g
WHERE r.reporter_id = @reporter_id AND NOT g.id = ANY(r.involved)
  AND (g.id = (SELECT a.guardian_id FROM player_accounts a WHERE a.id = @reporter_id)
    OR g.phone = (SELECT q.guardian_phone FROM guardian_requests q WHERE q.account_id = @reporter_id));

-- name: ReportsBy :many
SELECT * FROM reports WHERE reporter_id = $1 ORDER BY id DESC LIMIT 100;

-- name: ReportsForReviewer :many
-- A reviewer never sees a report they are part of; another reviewer has to handle it.
SELECT * FROM reports WHERE NOT @reviewer_id::uuid = ANY(involved)
ORDER BY closed_at IS NOT NULL, CASE WHEN closed_at IS NULL THEN id END, id DESC LIMIT 200; -- the oldest open one first, so newer ones can't hide it

-- name: CountOpenReportsFor :one
SELECT count(*)::int FROM reports WHERE closed_at IS NULL AND NOT @reviewer_id::uuid = ANY(involved);

-- name: LockReport :one
SELECT * FROM reports WHERE id = $1 FOR UPDATE;

-- name: CloseReport :exec
UPDATE reports r SET closed_at = now(), closed_by = @reviewer_id::uuid, outcome = @outcome::text, outcome_note = @outcome_note,
    note = CASE WHEN (SELECT erased_at FROM users WHERE id = r.reporter_id) IS NULL THEN r.note ELSE '' END
WHERE r.id = @id;

-- name: ForgetReportNotes :exec
-- An open report keeps its note until it is closed, so erasing an account can't bury it.
UPDATE reports SET note = '' WHERE reporter_id = $1 AND closed_at IS NOT NULL;

-- name: NotifyReviewers :execrows
INSERT INTO notifications (user_id, kind)
SELECT id, @kind::text FROM users WHERE is_reviewer AND suspended_at IS NULL AND NOT id = ANY(@except_ids::uuid[]);

-- name: TellReviewersAbout :exec
-- Not those who hear of it anyway, as a side of it.
INSERT INTO notifications (user_id, kind, player_id, invitation_id)
SELECT u.id, @kind::text, i.player_id, i.id FROM users u, invitations i JOIN players p ON p.id = i.player_id
WHERE i.id = @invitation_id AND u.is_reviewer AND u.suspended_at IS NULL AND u.erased_at IS NULL
  AND u.id NOT IN (i.coach_id, p.guardian_id, @except_id) AND NOT has_mandate(u.id, i.club_id, 'officer');

-- name: UsersByID :many
SELECT * FROM users WHERE id = ANY(@ids::uuid[]);

-- name: SaveBlock :one
INSERT INTO blocks (guardian_id, coach_id, club_id) VALUES ($1, $2, $3)
ON CONFLICT ON CONSTRAINT one_block DO UPDATE SET created_at = blocks.created_at
RETURNING *;

-- name: CarryBlocks :execrows
-- To the guardian whose approval counts now: what a player blocked who signed up as an adult.
INSERT INTO blocks (guardian_id, coach_id, club_id, created_at) SELECT @guardian_id::uuid, coach_id, club_id, created_at FROM blocks
WHERE blocks.guardian_id = @account_id::uuid AND @guardian_id::uuid <> @account_id::uuid ON CONFLICT DO NOTHING;

-- name: BlocksOf :many
SELECT b.*, coalesce(u.name, c.name, '')::text AS name
FROM blocks b LEFT JOIN users u ON u.id = b.coach_id LEFT JOIN clubs c ON c.id = b.club_id
WHERE b.guardian_id = $1 ORDER BY b.id DESC;

-- name: DeleteBlock :execrows
DELETE FROM blocks WHERE id = $1 AND guardian_id = $2;

-- name: DeleteBlocksOf :exec
DELETE FROM blocks WHERE guardian_id = $1;

-- name: ReportBy :one
SELECT * FROM reports WHERE id = $1 AND reporter_id = $2;
