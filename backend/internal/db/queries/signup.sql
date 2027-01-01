-- name: AccountState :one
SELECT account_state(@who)::text;

-- name: InsertPlayerAccount :exec
INSERT INTO player_accounts (id, birth_date) VALUES ($1, $2);

-- name: PlayerAccount :one
SELECT * FROM player_accounts WHERE id = $1;

-- name: LockPlayerAccount :one
SELECT * FROM player_accounts WHERE id = $1 FOR NO KEY UPDATE;

-- name: BirthOf :one
-- Of a player's own account, wherever it is kept.
SELECT birth_of(@account_id)::date;

-- name: PlayerAccountsAmong :many
SELECT id, account_state(id)::text AS state, coalesce(guardian_id = id, false)::bool AS adult FROM player_accounts WHERE id = ANY(@ids::uuid[]);

-- name: AccountsOfGuardian :many
-- Never their own, nor one whose player turned 18.
SELECT a.*, u.name, p.id AS player_id, coalesce(p.first_name, u.name)::text AS first_name, account_state(a.id)::text AS state,
    sqlc.embed(c), sqlc.embed(t)
FROM player_accounts a JOIN users u ON u.id = a.id LEFT JOIN players p ON p.player_user_id = a.id
JOIN consents c ON c.account_id = a.id AND c.withdrawn_at IS NULL JOIN consent_texts t ON t.kind = c.kind AND t.version = c.version
WHERE a.guardian_id = @guardian_id::uuid AND a.id <> @guardian_id::uuid AND age_today(birth_of(a.id)) < 18 ORDER BY a.id;

-- name: CardOfAccount :one
SELECT * FROM players WHERE player_user_id = @account_id::uuid FOR NO KEY UPDATE;

-- name: SetBirthDate :execrows
UPDATE player_accounts SET birth_date = @birth_date::date, guardian_called_at = CASE WHEN birth_date = @birth_date::date THEN guardian_called_at END
WHERE id = @id AND birth_date IS NOT NULL;

-- name: MoveToCard :exec
-- The birth date and the call are on the card from now on.
UPDATE player_accounts SET birth_date = NULL, guardian_called_at = NULL WHERE id = $1;

-- name: ApproveAccount :exec
UPDATE player_accounts SET guardian_id = @guardian_id::uuid, relation = @relation, held = @held, same_device = @same_device,
    guardian_called_at = NULL, approved_at = now() WHERE id = @id;

-- name: GiveCardTo :exec
-- The card follows its account to whoever answers for the player now.
UPDATE players SET guardian_id = @guardian_id::uuid, guardian_called_at = NULL, updated_at = now() WHERE player_user_id = @account_id::uuid;

-- name: WaitForGuardian :exec
-- Nobody answers for this player any more.
UPDATE player_accounts SET guardian_id = NULL, approved_at = NULL, held = '{}', relation = '', same_device = false, guardian_called_at = NULL WHERE id = $1;

-- name: CorrectBirthDate :exec
-- By a reviewer, with the reason. MoveToCard keeps the account's own date empty once there is a card.
UPDATE player_accounts SET birth_date = CASE WHEN birth_date IS NOT NULL THEN @birth_date::date END, reviewer_note = @note WHERE id = @id;

-- name: CorrectCardBirthDate :exec
UPDATE players SET birth_date = @birth_date::date, guardian_called_at = NULL, revision = revision + 1, updated_at = now()
WHERE player_user_id = @account_id::uuid;

-- name: ReleaseAccount :exec
-- The reviewer may have called the guardian first.
UPDATE player_accounts SET held = '{}', guardian_called_at = CASE WHEN @called::bool THEN now() ELSE guardian_called_at END WHERE id = @id;

-- name: GuardianCalledAboutCard :exec
UPDATE players SET guardian_called_at = now() WHERE id = $1;

-- name: HeldAccounts :many
SELECT a.*, birth_of(a.id)::date AS birth, u.name, coalesce(u.phone, '')::text AS phone, g.name AS guardian_name, coalesce(g.phone, '')::text AS guardian_phone
FROM player_accounts a JOIN users u ON u.id = a.id JOIN users g ON g.id = a.guardian_id
WHERE a.held <> '{}' ORDER BY a.approved_at LIMIT 100;

-- name: CountHeldFor :one
SELECT count(*)::int FROM player_accounts WHERE held <> '{}' AND guardian_id <> @reviewer_id::uuid;

-- name: ForgetPlayerAccount :exec
DELETE FROM player_accounts WHERE id = $1;

-- name: DeleteUser :exec
-- Only for an account that never opened and never reported anything: nothing that must stay points at it.
DELETE FROM users WHERE id = $1;

-- name: ForgetCodes :exec
-- Codes to approve go with their request.
DELETE FROM login_codes WHERE phone = $1 AND purpose <> 'approve';

-- name: ForgetCodesOfRequest :exec
DELETE FROM login_codes WHERE guardian_request_id = @request_id::uuid;

-- name: PlayersUnderGuardian :one
-- Cards the guardian made, and accounts they approved, while those players are under 18.
SELECT ((SELECT count(*) FROM players WHERE guardian_id = @guardian_id::uuid AND player_user_id IS NULL)
      + (SELECT count(*) FROM player_accounts a WHERE a.guardian_id = @guardian_id::uuid AND a.id <> @guardian_id::uuid AND age_today(birth_of(a.id)) < 18))::int;

-- name: OnlyHeldApproval :one
-- This person approved a player, and no approval of theirs counts yet.
SELECT (EXISTS (SELECT 1 FROM player_accounts a WHERE a.guardian_id = @who::uuid AND a.id <> @who::uuid AND a.held <> '{}')
   AND NOT EXISTS (SELECT 1 FROM player_accounts a WHERE a.guardian_id = @who::uuid AND a.held = '{}'))::bool;

-- name: HasNothingLeft :one
-- An account made by the approval of that moment, with nobody and nothing under it any more.
SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = @who::uuid AND u.by_link AND u.created_at = @approved_at AND NOT u.is_reviewer
    AND NOT EXISTS (SELECT 1 FROM player_accounts a WHERE a.guardian_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM players p WHERE p.guardian_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM mandates m WHERE m.user_id = u.id));

-- name: ActsForClub :one
-- Or ever did.
SELECT EXISTS (SELECT 1 FROM mandates WHERE user_id = $1);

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

-- name: LockOldRequestOfAccount :one
-- Also one that is too old, for erasing it.
SELECT * FROM guardian_requests WHERE account_id = $1 FOR UPDATE;

-- name: RequestByLink :one
SELECT sqlc.embed(r), birth_of(a.id)::date AS birth, a.id AS account_id, u.name, coalesce(u.phone, '')::text AS player_phone, (r.sent_hash = @hash)::bool AS from_message
FROM guardian_requests r JOIN player_accounts a ON a.id = r.account_id JOIN users u ON u.id = a.id
-- Not one that still has no guardian's phone. At 18 the player answers alone.
WHERE @hash::bytea IN (r.sent_hash, r.shared_hash) AND r.expires_at > now() AND r.guardian_phone <> '' AND age_today(birth_of(a.id)) < 18;

-- name: LockRequest :one
SELECT * FROM guardian_requests WHERE id = $1 AND link_version = $2 AND expires_at > now() FOR UPDATE;

-- name: DeleteRequest :exec
DELETE FROM guardian_requests WHERE id = $1;

-- name: DeleteRequestOf :exec
DELETE FROM guardian_requests WHERE account_id = $1;

-- name: CorrectGuardianPhone :one
-- Giving the first one, after a reviewer sent the account back to wait, isn't a correction.
UPDATE guardian_requests SET guardian_phone = @guardian_phone, link_version = link_version + 1,
    sent_hash = @sent_hash, shared_hash = @shared_hash, corrected_at = CASE WHEN guardian_phone <> '' THEN now() END, queued_at = NULL, last_message_at = NULL
WHERE id = @id RETURNING *;

-- name: CountMessage :one
UPDATE guardian_requests SET messages = messages + 1, queued_at = now() WHERE id = $1 RETURNING queued_at::timestamptz;

-- name: MessageLeft :exec
UPDATE guardian_requests SET last_message_at = now() WHERE id = $1 AND link_version = $2;

-- name: MessageGivenUp :exec
-- Unless another one was asked for since.
UPDATE guardian_requests SET queued_at = last_message_at WHERE id = @id AND queued_at = @queued_at::timestamptz;

-- name: RequestLinks :many
SELECT id, link_version, sent_hash, shared_hash FROM guardian_requests ORDER BY id FOR UPDATE;

-- name: SetRequestLinks :exec
-- What was sent holds the old link, so it counts as not sent.
UPDATE guardian_requests SET sent_hash = $2, shared_hash = $3, queued_at = NULL, last_message_at = NULL WHERE id = $1;

-- name: AccountsToRemind :many
-- Once, a day after the first message, and never right after another one.
SELECT account_id FROM guardian_requests WHERE guardian_phone <> '' AND reminded_at IS NULL AND created_at < now() - interval '24 hours' AND expires_at > now()
  AND coalesce(greatest(queued_at, last_message_at), created_at) < now() - interval '24 hours' AND age_today(birth_of(account_id)) < 18 AND account_id > @after ORDER BY account_id LIMIT 100;

-- name: Reminded :execrows
UPDATE guardian_requests SET reminded_at = now() WHERE id = $1 AND reminded_at IS NULL;

-- name: ExpiredAccounts :many
SELECT account_id FROM guardian_requests r WHERE expires_at <= now() AND waits_until(r, @days::int) <= now() AND account_id > @after ORDER BY account_id LIMIT 100;

-- name: WaitsUntil :one
SELECT waits_until(r, @days::int)::timestamptz FROM guardian_requests r WHERE account_id = @account_id;

-- name: AccountsHeldTooLong :many
SELECT id FROM player_accounts WHERE held <> '{}' AND approved_at < now() - make_interval(days => @days::int) AND id > @after ORDER BY id LIMIT 100;

-- name: CountHeldWithoutReviewer :one
-- The only reviewers are the guardians themselves, or there are none.
SELECT count(*)::int FROM player_accounts a WHERE a.held <> '{}' AND NOT EXISTS (
    SELECT 1 FROM users r WHERE r.is_reviewer AND r.suspended_at IS NULL AND r.erased_at IS NULL AND r.id <> a.guardian_id);

-- name: AccountsLongEnded :many
SELECT a.id FROM player_accounts a WHERE a.id > @after AND account_long_ended(a.id, @days::int) ORDER BY a.id LIMIT 100;

-- name: IsLongEnded :one
SELECT account_long_ended(@account_id, @days::int)::bool;

-- name: AccountsTurned18 :many
-- The guardian's yes ended by itself on the birthday. They are still to be told.
SELECT a.id FROM player_accounts a WHERE a.guardian_id <> a.id AND a.told_18 IS DISTINCT FROM birth_of(a.id)
  AND age_today(birth_of(a.id)) >= 18 AND a.id > @after ORDER BY a.id LIMIT 100;

-- name: AccountTold18 :execrows
UPDATE player_accounts SET told_18 = birth_of(id) WHERE id = $1 AND told_18 IS DISTINCT FROM birth_of(id) AND age_today(birth_of(id)) >= 18;

-- name: EndOpenAccount :exec
-- It ends by date, so that the days an ended account is kept count from now.
UPDATE consents SET expires_at = now() WHERE account_id = @account_id::uuid AND withdrawn_at IS NULL AND expires_at > now();

-- name: EndCardConsents :exec
UPDATE consents SET expires_at = now() WHERE player_id = @player_id::uuid AND withdrawn_at IS NULL AND expires_at > now();

-- name: CardsTurned18 :many
-- Made by a guardian, for a player without an account.
SELECT id FROM players WHERE player_user_id IS NULL AND told_18 IS DISTINCT FROM birth_date AND age_today(birth_date) >= 18 AND id > @after ORDER BY id LIMIT 100;

-- name: CardsLongEnded :many
-- Nobody can show or change these any more: the player signs up alone at 18.
SELECT id FROM players WHERE player_user_id IS NULL AND birth_date + interval '18 years' < now() - make_interval(days => @days::int) AND id > @after ORDER BY id LIMIT 100;

-- name: CardTold18 :one
UPDATE players SET told_18 = birth_date WHERE id = $1 AND told_18 IS DISTINCT FROM birth_date AND age_today(birth_date) >= 18 RETURNING guardian_id;

-- name: TellAccountsSoon18 :exec
-- Both sides, a month before.
WITH due AS (
    UPDATE player_accounts a SET told_soon_18 = birth_of(a.id)
    WHERE a.guardian_id <> a.id AND a.held = '{}' AND a.told_soon_18 IS DISTINCT FROM birth_of(a.id) AND age_today(birth_of(a.id)) = 17
      AND age((now() AT TIME ZONE 'Africa/Cairo')::date + interval '1 month', birth_of(a.id)) >= interval '18 years'
    RETURNING a.id, a.guardian_id)
INSERT INTO notifications (user_id, kind, player_id)
SELECT f.who, 'player_soon_18', (SELECT p.id FROM players p WHERE p.player_user_id = due.id)
FROM due CROSS JOIN LATERAL (VALUES (due.id), (due.guardian_id)) f (who);

-- name: TellCardsSoon18 :exec
WITH due AS (
    UPDATE players SET told_soon_18 = birth_date
    WHERE player_user_id IS NULL AND told_soon_18 IS DISTINCT FROM birth_date AND age_today(birth_date) = 17
      AND age((now() AT TIME ZONE 'Africa/Cairo')::date + interval '1 month', birth_date) >= interval '18 years'
    RETURNING id, guardian_id)
INSERT INTO notifications (user_id, kind, player_id) SELECT guardian_id, 'player_soon_18', id FROM due;

-- name: Mark :exec
INSERT INTO phone_marks (kind, phone_hash, other_hash) VALUES ($1, $2, $3);

-- name: ForgetMarks :exec
DELETE FROM phone_marks WHERE kind = $1 AND phone_hash = $2;

-- name: CountMarks :one
-- Marks that name somebody else count once for each of them.
SELECT count(DISTINCT coalesce(other_hash, uuid_send(id)))::int FROM phone_marks WHERE kind = @kind AND phone_hash = @phone_hash AND created_at > now() - make_interval(days => @days::int);

-- name: DeleteOldMarks :exec
DELETE FROM phone_marks WHERE created_at < now() - make_interval(days => CASE WHEN kind IN ('asked', 'asked_by', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'reported') THEN 7 ELSE @declined_days::int END);

-- name: NotifyFamily :exec
-- The guardian, and the player if they have an account of their own. Once, for an adult.
INSERT INTO notifications (user_id, kind, player_id, invitation_id)
SELECT DISTINCT f.who, @kind::text, p.id, sqlc.narg('invitation_id')::uuid
FROM players p CROSS JOIN LATERAL (VALUES (p.guardian_id), (p.player_user_id)) f (who)
WHERE p.id = @player_id AND f.who IS NOT NULL AND f.who <> @except_id::uuid;
