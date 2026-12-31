-- name: SetActor :exec
SELECT set_config('app.actor', @actor::text, true);

-- name: UserByPhone :one
SELECT * FROM users WHERE phone = @phone::text AND suspended_at IS NULL;

-- name: LockPhone :exec
SELECT pg_advisory_xact_lock(hashtextextended(@phone::text, 0));

-- name: CountRecentCodes :one
SELECT count(*) FROM login_codes WHERE phone = $1 AND created_at > now() - interval '15 minutes';

-- name: InsertCode :exec
INSERT INTO login_codes (phone, code_hash, expires_at) VALUES ($1, $2, $3);

-- name: TryCode :one
-- Counts the attempt before the code is compared, so parallel guesses can't go over the limit.
UPDATE login_codes SET attempts = attempts + 1
WHERE id = (SELECT c.id FROM login_codes c WHERE c.phone = $1 ORDER BY c.created_at DESC LIMIT 1)
  AND consumed_at IS NULL AND expires_at > now() AND attempts < 5
RETURNING id, code_hash;

-- name: ConsumeCode :execrows
UPDATE login_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL;

-- name: InsertSession :exec
INSERT INTO sessions (token_hash, user_id, client, expires_at) VALUES ($1, $2, $3, $4);

-- name: SessionUser :one
SELECT sqlc.embed(u), (s.passkey_at IS NOT NULL)::bool AS second_step FROM sessions s JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1 AND s.expires_at > now() AND u.suspended_at IS NULL AND u.erased_at IS NULL;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = $1;

-- name: DeleteStaleLogins :exec
WITH old_codes AS (DELETE FROM login_codes WHERE login_codes.expires_at < now() - interval '1 day')
DELETE FROM sessions WHERE sessions.expires_at < now();

-- name: InsertUser :one
INSERT INTO users (phone, name, is_reviewer, verified_at)
VALUES (@phone::text, @name, @is_reviewer, CASE WHEN @verified::bool THEN now() END) RETURNING *;

-- name: ListUsers :many
SELECT * FROM users WHERE erased_at IS NULL ORDER BY id DESC LIMIT 200;

-- name: VerifyUser :execrows
UPDATE users SET verified_at = now() WHERE id = $1 AND erased_at IS NULL;

-- name: SuspendUser :execrows
UPDATE users SET suspended_at = now() WHERE id = $1 AND suspended_at IS NULL AND erased_at IS NULL;

-- name: UnsuspendUser :execrows
UPDATE users SET suspended_at = NULL WHERE id = $1 AND erased_at IS NULL;

-- name: SetLanguage :exec
UPDATE users SET language = @language::text WHERE id = @id;

-- name: EraseUser :exec
UPDATE users SET phone = NULL, name = '', language = NULL, is_reviewer = false, verified_at = NULL, erased_at = now() WHERE id = $1;

-- name: InsertClub :one
INSERT INTO clubs (name, governorate, official_phone) VALUES ($1, $2, $3) RETURNING *;

-- name: ListClubs :many
SELECT * FROM clubs ORDER BY name;

-- name: InsertMandate :one
INSERT INTO mandates (user_id, club_id, kind, title, valid_until) VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: RevokeMandate :one
UPDATE mandates SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING *;

-- name: RevokeUserMandates :exec
UPDATE mandates SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL;

-- name: MandatesOf :many
SELECT m.*, c.name AS club_name, has_mandate(m.user_id, m.club_id, m.kind)::bool AS active
FROM mandates m JOIN clubs c ON c.id = m.club_id
WHERE m.user_id = ANY(@user_ids::uuid[]) AND m.revoked_at IS NULL AND m.valid_until > now() ORDER BY m.id;

-- name: HasMandate :one
SELECT has_mandate(@who, @club, @kind::text)::bool;

-- name: InsertNotification :exec
INSERT INTO notifications (user_id, kind, player_id, invitation_id) VALUES ($1, $2, $3, $4);

-- name: NotifyOfficers :exec
INSERT INTO notifications (user_id, kind, player_id, invitation_id)
SELECT DISTINCT m.user_id, @kind::text, i.player_id, i.id
FROM invitations i JOIN mandates m ON m.club_id = i.club_id AND m.kind = 'officer'
WHERE i.id = @invitation_id AND m.user_id NOT IN (i.coach_id, @except_id) AND has_mandate(m.user_id, m.club_id, 'officer');

-- name: ListNotifications :many
SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 100;

-- name: ReadNotifications :exec
UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL;

-- name: AuditFor :many
SELECT * FROM audit_log WHERE entity_id = $1 ORDER BY id DESC LIMIT 200;

-- name: LockUser :exec
SELECT 1 FROM users WHERE id = $1 FOR UPDATE;
