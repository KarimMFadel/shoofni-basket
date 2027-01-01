-- name: InsertPhoto :exec
INSERT INTO photos (id, player_id, status) VALUES ($1, $2, 'uploading');

-- name: PhotoArrived :execrows
UPDATE photos SET status = 'in_review' WHERE id = $1 AND status = 'uploading';

-- name: Photo :one
SELECT * FROM photos WHERE id = $1;

-- name: DecidePhoto :execrows
UPDATE photos SET status = @status, reason = @reason WHERE id = @id AND status = ANY(@from_status::text[]);

-- name: DeletePhotos :many
-- All of a player's photos in one of these states.
DELETE FROM photos WHERE player_id = @player_id AND status = ANY(@statuses::text[]) RETURNING id;

-- name: PhotosOfPlayer :many
SELECT * FROM photos WHERE player_id = $1 AND status <> 'uploading' ORDER BY id;

-- name: ShownPhotos :many
SELECT player_id, id FROM photos WHERE player_id = ANY(@player_ids::uuid[]) AND status = 'approved';

-- name: PhotosInReview :many
SELECT sqlc.embed(f), p.first_name, p.birth_date, p.player_user_id, coalesce(p.player_user_id = p.guardian_id, false)::bool AS own_guardian
FROM photos f JOIN players p ON p.id = f.player_id WHERE f.status = 'in_review' ORDER BY f.id LIMIT 100;

-- name: AbandonedPhotos :many
DELETE FROM photos WHERE status = 'uploading' AND created_at < now() - interval '1 hour' RETURNING player_id, id;
