-- name: AccountState :one
SELECT account_state(@who)::text;

-- name: InsertPlayerAccount :exec
INSERT INTO player_accounts (id, birth_date, device_hash) VALUES ($1, $2, $3);

-- name: PlayerAccount :one
SELECT * FROM player_accounts WHERE id = $1;

-- name: LockPlayerAccount :one
SELECT * FROM player_accounts WHERE id = $1 FOR NO KEY UPDATE;

-- name: AccountsOfGuardian :many
SELECT a.*, u.name, p.id AS player_id, coalesce(p.first_name, u.name)::text AS first_name, account_state(a.id)::text AS state,
    (SELECT max(c.expires_at) FROM consents c WHERE c.account_id = a.id AND c.withdrawn_at IS NULL)::timestamptz AS agreed_until
FROM player_accounts a JOIN users u ON u.id = a.id LEFT JOIN players p ON p.player_user_id = a.id
WHERE a.guardian_id = @guardian_id::uuid ORDER BY a.id;

-- name: CardOfAccount :one
SELECT * FROM players WHERE player_user_id = @account_id::uuid FOR NO KEY UPDATE;

-- name: SetBirthDate :execrows
UPDATE player_accounts SET birth_date = @birth_date::date WHERE id = @id AND birth_date IS NOT NULL;

-- name: MoveBirthDate :exec
UPDATE player_accounts SET birth_date = NULL WHERE id = $1;

-- name: ApproveAccount :exec
UPDATE player_accounts SET guardian_id = @guardian_id::uuid, relation = @relation, held = @held, approved_at = now() WHERE id = @id;

-- name: ReleaseAccount :exec
UPDATE player_accounts SET held = '{}' WHERE id = $1;

-- name: HeldAccounts :many
SELECT a.*, u.name, coalesce(u.phone, '')::text AS phone, g.name AS guardian_name, coalesce(g.phone, '')::text AS guardian_phone, (g.verified_at IS NOT NULL)::bool AS guardian_checked
FROM player_accounts a JOIN users u ON u.id = a.id JOIN users g ON g.id = a.guardian_id
WHERE a.held <> '{}' ORDER BY a.approved_at LIMIT 100;

-- name: CountHeldFor :one
SELECT count(*)::int FROM player_accounts WHERE held <> '{}' AND guardian_id <> @reviewer_id::uuid;

-- name: ForgetPlayerAccount :exec
DELETE FROM player_accounts WHERE id = $1;

-- name: DeleteUser :exec
-- Only for an account that never opened: nothing that must stay points at it.
DELETE FROM users WHERE id = $1;

-- name: ForgetCodes :exec
DELETE FROM login_codes WHERE phone = $1;

-- name: ForgetApprovalCodes :exec
DELETE FROM login_codes WHERE phone = $1 AND purpose = 'approve';

-- name: PlayersUnderGuardian :one
-- Cards the guardian made, and accounts they approved.
SELECT ((SELECT count(*) FROM players WHERE guardian_id = @guardian_id::uuid AND player_user_id IS NULL)
      + (SELECT count(*) FROM player_accounts WHERE guardian_id = @guardian_id::uuid))::int;

-- name: ActsForClub :one
SELECT EXISTS (SELECT 1 FROM mandates WHERE user_id = $1 AND revoked_at IS NULL AND valid_until > now());

-- name: AnyUserByPhone :one
-- Also a suspended one, unlike UserByPhone.
SELECT * FROM users WHERE phone = @phone::text;

-- name: InsertGuardianRequest :one
INSERT INTO guardian_requests (id, account_id, guardian_phone, language, sent_hash, shared_hash, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;

-- name: GuardianRequest :one
SELECT sqlc.embed(r), u.name FROM guardian_requests r JOIN users u ON u.id = r.account_id WHERE r.id = $1 AND r.expires_at > now();

-- name: ApprovedAccount :one
SELECT u.name, g.phone::text AS guardian_phone, coalesce(g.language, 'ar')::text AS language
FROM player_accounts a JOIN users u ON u.id = a.id JOIN users g ON g.id = a.guardian_id WHERE a.id = $1 AND g.phone IS NOT NULL;

-- name: RequestOfAccount :one
SELECT * FROM guardian_requests WHERE account_id = $1 AND expires_at > now();

-- name: LockRequestOfAccount :one
SELECT * FROM guardian_requests WHERE account_id = $1 AND expires_at > now() FOR UPDATE;

-- name: RequestByLink :one
SELECT sqlc.embed(r), sqlc.embed(a), u.name, coalesce(u.phone, '')::text AS player_phone, (r.sent_hash = @hash)::bool AS from_message
FROM guardian_requests r JOIN player_accounts a ON a.id = r.account_id JOIN users u ON u.id = a.id
WHERE @hash::bytea IN (r.sent_hash, r.shared_hash) AND r.expires_at > now();

-- name: LockRequest :one
SELECT * FROM guardian_requests WHERE id = $1 AND link_version = $2 AND expires_at > now() FOR UPDATE;

-- name: DeleteRequest :exec
DELETE FROM guardian_requests WHERE id = $1;

-- name: CorrectGuardianPhone :one
UPDATE guardian_requests SET guardian_phone = @guardian_phone, link_version = link_version + 1,
    sent_hash = @sent_hash, shared_hash = @shared_hash, corrected_at = now()
WHERE id = @id RETURNING *;

-- name: CountMessage :exec
UPDATE guardian_requests SET messages = messages + 1, last_message_at = now() WHERE id = $1;

-- name: RequestsToRemind :many
UPDATE guardian_requests g SET reminded_at = now() FROM users p
WHERE p.id = g.account_id AND g.id IN (SELECT r.id FROM guardian_requests r WHERE r.reminded_at IS NULL AND r.created_at < now() - interval '24 hours'
             AND r.expires_at > now() ORDER BY r.id LIMIT 100 FOR UPDATE SKIP LOCKED)
RETURNING sqlc.embed(g), coalesce(p.phone, '')::text AS player_phone;

-- name: ExpiredRequests :many
SELECT r.id, r.account_id, r.guardian_phone, coalesce(u.phone, '')::text AS phone FROM guardian_requests r JOIN users u ON u.id = r.account_id
WHERE r.expires_at <= now() ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED;

-- name: Mark :exec
INSERT INTO phone_marks (kind, phone_hash) VALUES ($1, $2);

-- name: CountMarks :one
SELECT count(*)::int FROM phone_marks WHERE kind = @kind AND phone_hash = @phone_hash AND created_at > now() - make_interval(days => @days::int);

-- name: DeleteOldMarks :exec
DELETE FROM phone_marks WHERE created_at < now() - make_interval(days => CASE WHEN kind IN ('asked', 'asked_by') THEN 7 ELSE @declined_days::int END);

-- name: NotifyFamily :exec
-- The guardian, and the player if they have an account of their own.
INSERT INTO notifications (user_id, kind, player_id, invitation_id)
SELECT f.who, @kind::text, p.id, sqlc.narg('invitation_id')::uuid
FROM players p CROSS JOIN LATERAL (VALUES (p.guardian_id), (p.player_user_id)) f (who)
WHERE p.id = @player_id AND f.who IS NOT NULL AND f.who <> @except_id::uuid;
