-- name: InsertPlayer :one
INSERT INTO players (guardian_id, first_name, birth_date, category, position, other_positions, height_cm,
    height_measured_on, dominant_hand, experience, registration, governorate, travel, training_days,
    strengths, improving, stats, source, player_user_id, guardian_called_at, weight_kg, clubs, social)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
RETURNING *;

-- name: UpdatePlayer :one
-- An edited card goes back to the reviewer before coaches see it again. With another name, birth
-- date or category it may be another child, whom a call so far wasn't about.
UPDATE players SET first_name = $2, birth_date = $3, category = $4, position = $5, other_positions = $6,
    height_cm = $7, height_measured_on = $8, dominant_hand = $9, experience = $10, registration = $11,
    governorate = $12, travel = $13, training_days = $14, strengths = $15, improving = $16, stats = $17,
    source = $18, weight_kg = $19, clubs = $20, social = $21, status = CASE WHEN status = 'published' THEN 'in_review' ELSE status END,
    guardian_called_at = CASE WHEN (first_name, birth_date, category) = ($2, $3, $4) THEN guardian_called_at END,
    revision = revision + 1, updated_at = now()
WHERE id = $1 RETURNING *;

-- name: SaveSocial :exec
-- Only for taking a name off, which needs no reviewer.
UPDATE players SET social = $2, updated_at = now() WHERE id = $1;

-- name: FilesAgreed :one
SELECT EXISTS (SELECT 1 FROM players p JOIN consents c ON c.withdrawn_at IS NULL AND c.expires_at > now() AND c.version >= @since::int
        AND (c.player_id = p.id AND c.kind = @show_kind
          OR c.account_id = p.player_user_id AND account_state(p.player_user_id) = 'open')
    WHERE p.id = @player_id);

-- name: PlayersOf :many
-- A guardian's players, or a player's own card.
SELECT * FROM players WHERE @who::uuid IN (guardian_id, player_user_id) ORDER BY id;

-- name: MyPlayers :many
SELECT * FROM players p WHERE @who::uuid IN (p.guardian_id, p.player_user_id) AND is_family(@who, p.guardian_id, p.player_user_id) ORDER BY p.id;

-- name: LockPlayersOf :many
SELECT id FROM players WHERE @who::uuid IN (guardian_id, player_user_id) ORDER BY id FOR NO KEY UPDATE;

-- name: CardsMadeBy :many
-- Without those of players who signed up themselves.
SELECT * FROM players WHERE guardian_id = $1 AND player_user_id IS NULL ORDER BY id;

-- name: MyPlayer :one
SELECT * FROM players p WHERE p.id = @id AND is_family(@who, p.guardian_id, p.player_user_id);

-- name: LockMyPlayer :one
SELECT * FROM players p WHERE p.id = @id AND is_family(@who, p.guardian_id, p.player_user_id) FOR NO KEY UPDATE;

-- name: LockPlayer :one
SELECT * FROM players WHERE id = $1 FOR NO KEY UPDATE;

-- name: Player :one
SELECT * FROM players WHERE id = $1;

-- name: DeletePlayer :execrows
DELETE FROM players WHERE id = $1;

-- name: SetPlayerStatus :execrows
UPDATE players SET status = @status, review_note = @review_note, updated_at = now()
WHERE id = @id AND status = ANY(@from_status::text[]);

-- name: PlayersInReview :many
SELECT sqlc.embed(p), g.name AS guardian_name, coalesce(g.phone, '')::text AS guardian_phone, coalesce(a.relation, '')::text AS relation,
    coalesce(a.same_device, false)::bool AS same_device
FROM players p JOIN users g ON g.id = p.guardian_id LEFT JOIN player_accounts a ON a.id = p.player_user_id
WHERE p.status = 'in_review' ORDER BY p.updated_at LIMIT 100;

-- name: CurrentConsentTexts :many
SELECT DISTINCT ON (kind) * FROM consent_texts ORDER BY kind, version DESC;

-- name: GrantOpenAccount :one
-- The kind is open_account from a guardian, or an adult's own open_own_account.
INSERT INTO consents (account_id, kind, version, language, granted_by, expires_at)
SELECT @account_id::uuid, t.kind, t.version, @language, @granted_by, now() + make_interval(days => t.valid_days)
FROM consent_texts t
WHERE t.kind = @kind AND t.version = @version
  AND t.version = (SELECT max(version) FROM consent_texts l WHERE l.kind = t.kind)
RETURNING *;

-- name: WithdrawOpenAccount :exec
UPDATE consents SET withdrawn_at = now() WHERE account_id = @account_id::uuid AND withdrawn_at IS NULL;

-- name: GrantConsent :one
INSERT INTO consents (player_id, kind, version, language, granted_by, expires_at)
SELECT @player_id::uuid, t.kind, t.version, @language, @granted_by, now() + make_interval(days => t.valid_days)
FROM consent_texts t
WHERE t.kind = @kind AND t.version = @version
  AND t.version = (SELECT max(version) FROM consent_texts l WHERE l.kind = t.kind)
RETURNING *;

-- name: WithdrawConsent :execrows
UPDATE consents SET withdrawn_at = now() WHERE player_id = @player_id::uuid AND kind = @kind AND withdrawn_at IS NULL;

-- name: WithdrawCardConsents :exec
-- Without erasing the clips: the card waits for somebody else's yes.
UPDATE consents SET withdrawn_at = now() WHERE player_id = @player_id::uuid AND withdrawn_at IS NULL;

-- name: ConsentsOfPlayer :many
SELECT * FROM consents WHERE player_id = @player_id::uuid ORDER BY id DESC;

-- name: HasConsent :one
SELECT EXISTS (SELECT 1 FROM consents WHERE player_id = @player_id::uuid AND kind = @kind AND withdrawn_at IS NULL AND expires_at > now());

-- name: InsertVideo :one
INSERT INTO videos (id, player_id, upload_id, size_bytes, duration_ms, setting, recorded_on, jersey, moments)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *;

-- name: VideoUsage :one
SELECT count(*)::int AS clips, coalesce(sum(duration_ms), 0)::int AS total_ms
FROM videos WHERE player_id = @player_id AND id <> @except_id AND status NOT IN ('rejected', 'failed');

-- name: VideosOfPlayer :many
SELECT * FROM videos WHERE player_id = $1 ORDER BY id;

-- name: ApprovedVideosOfPlayers :many
SELECT * FROM videos WHERE player_id = ANY(@player_ids::uuid[]) AND status = 'approved' ORDER BY id;

-- name: Video :one
SELECT * FROM videos WHERE id = $1;

-- name: MyVideo :one
SELECT v.* FROM videos v JOIN players p ON p.id = v.player_id WHERE v.id = @id AND is_family(@who, p.guardian_id, p.player_user_id);

-- name: SetVideoStatus :execrows
UPDATE videos SET status = @status, failure = @failure WHERE id = @id AND status = ANY(@from_status::text[]);

-- name: CountFFmpegFailure :one
UPDATE videos SET ffmpeg_failures = ffmpeg_failures + 1 WHERE id = $1 RETURNING ffmpeg_failures;

-- name: FinishVideo :execrows
UPDATE videos SET status = 'in_review', duration_ms = @duration_ms WHERE id = @id AND status = 'processing';

-- name: DeleteVideo :execrows
DELETE FROM videos WHERE id = $1;

-- name: DeleteVideosOfPlayer :many
DELETE FROM videos WHERE player_id = $1 RETURNING id;

-- name: VideosInReview :many
SELECT sqlc.embed(v), p.first_name, p.birth_date, p.player_user_id, coalesce(p.player_user_id = p.guardian_id, false)::bool AS own_guardian FROM videos v JOIN players p ON p.id = v.player_id
WHERE v.status = 'in_review' ORDER BY v.id LIMIT 100;

-- name: AbandonedUploads :many
-- Locked, so an upload that finishes at this moment waits and then finds it gone.
SELECT * FROM videos WHERE status = 'uploading' AND created_at < now() - interval '24 hours' LIMIT 100 FOR UPDATE SKIP LOCKED;

-- name: ProcessingVideos :many
SELECT id, player_id FROM videos WHERE status = 'processing' AND created_at < now() - interval '1 hour' LIMIT 100;

-- name: InsertVideoLink :exec
INSERT INTO video_links (viewer_id, video_id, player_id) VALUES ($1, $2, $3);

-- name: VideoLinksFor :many
SELECT * FROM video_links WHERE @id::uuid IN (viewer_id, video_id, player_id) ORDER BY id DESC LIMIT 200;

-- name: DeleteOldVideoLinks :exec
DELETE FROM video_links WHERE at < now() - make_interval(days => @days::int);
