-- name: Terms :one
-- This version, or the live one for 0.
SELECT * FROM terms WHERE version = @version::int OR @version::int = 0 ORDER BY version DESC LIMIT 1;

-- name: LiveTerms :one
SELECT max(version)::int FROM terms;

-- name: AcceptTerms :exec
INSERT INTO terms_accepted (user_id, version, language) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;

-- name: TermsWanted :one
SELECT terms_wanted(@who)::bool;

-- name: SetMarketing :execrows
UPDATE players SET no_marketing = NOT @allowed::bool WHERE id = @id;

-- name: MayUseInMarketing :one
SELECT may_use_in_marketing(@player)::bool;
