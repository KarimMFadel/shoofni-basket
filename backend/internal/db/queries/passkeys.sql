-- name: PasskeysOf :many
SELECT * FROM passkeys WHERE user_id = $1 ORDER BY id;

-- name: InsertPasskey :one
INSERT INTO passkeys (user_id, name, credential_id, credential) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: UsePasskey :exec
-- The credential holds a counter that shows whether the key was copied.
UPDATE passkeys SET credential = $3, last_used_at = now() WHERE user_id = $1 AND credential_id = $2;

-- name: DeletePasskey :execrows
DELETE FROM passkeys WHERE id = $1 AND user_id = $2;

-- name: DeletePasskeysOf :exec
DELETE FROM passkeys WHERE user_id = $1;

-- name: SavePasskeyCode :exec
INSERT INTO passkey_codes (user_id, code_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')
ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at;

-- name: PasskeyCodeFits :one
SELECT EXISTS (SELECT 1 FROM passkey_codes WHERE user_id = $1 AND code_hash = $2 AND expires_at > now());

-- name: DeletePasskeyCode :exec
DELETE FROM passkey_codes WHERE user_id = $1;

-- name: SaveChallenge :exec
INSERT INTO passkey_challenges (token_hash, kind, data, expires_at) VALUES ($1, $2, $3, now() + interval '5 minutes')
ON CONFLICT (token_hash) DO UPDATE SET kind = excluded.kind, data = excluded.data, expires_at = excluded.expires_at;

-- name: TakeChallenge :one
DELETE FROM passkey_challenges WHERE token_hash = $1 AND kind = $2 AND expires_at > now() RETURNING data;

-- name: PassSecondStep :exec
UPDATE sessions SET passkey_at = now() WHERE token_hash = $1;

-- name: DeleteOtherSessions :exec
DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2;
