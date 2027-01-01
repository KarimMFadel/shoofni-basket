-- +goose Up

-- Fixes from the attack review of the sign-up.

-- This account was made by approving a player from a link, so nobody here ever met the person.
ALTER TABLE users ADD COLUMN by_link boolean NOT NULL DEFAULT false;
UPDATE users u SET by_link = true FROM player_accounts a WHERE a.guardian_id = u.id AND a.approved_at = u.created_at;

-- A reviewer called the guardian about this player. It says nothing about anybody's identity
-- (users.verified_at) or about the guardian's other players.
ALTER TABLE player_accounts ADD COLUMN guardian_called_at timestamptz;
ALTER TABLE players ADD COLUMN guardian_called_at timestamptz; -- for a card the guardian made

-- last_message_at is when a message left; queued_at is when it was asked for.
ALTER TABLE guardian_requests ADD COLUMN queued_at timestamptz;
UPDATE guardian_requests SET queued_at = last_message_at;

-- A code to approve belongs to one request and goes with it.
DELETE FROM login_codes WHERE purpose = 'approve';
ALTER TABLE login_codes ADD COLUMN guardian_request_id uuid REFERENCES guardian_requests ON DELETE CASCADE;
ALTER TABLE login_codes ADD CONSTRAINT approve_codes_have_a_request CHECK ((purpose = 'approve') = (guardian_request_id IS NOT NULL));
CREATE INDEX ON login_codes (guardian_request_id);

-- code_signup, code_shared, code_sent, code_after_no: one code to a phone that may be a stranger's;
-- to sign up, and to approve through the shared link, the link we sent, or after a no.
-- suspended: the account with this phone was stopped, and then erased.
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'suspended'));
ALTER TABLE phone_marks ADD COLUMN other_hash bytea; -- not_my_child: the guardian's phone, so one person counts once

CREATE INDEX ON consents (account_id);

-- +goose StatementBegin

-- Whether a reviewer still has to call the guardian before coaches may see this card.
CREATE FUNCTION call_needed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p.player_user_id IS NULL THEN g.by_link AND p.guardian_called_at IS NULL
                ELSE a.guardian_called_at IS NULL END
    FROM players p JOIN users g ON g.id = p.guardian_id LEFT JOIN player_accounts a ON a.id = p.player_user_id
    WHERE p.id = player
$$;

CREATE OR REPLACE FUNCTION player_is_visible(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND p.status = 'published' AND NOT call_needed(p.id)
          AND (p.player_user_id IS NULL OR account_state(p.player_user_id) = 'open'))
$$;

CREATE OR REPLACE FUNCTION family_agrees(player uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND NOT is_blocked(g.id, coach, club)
          AND NOT call_needed(p.id)
          AND (p.player_user_id IS NULL OR account_state(p.player_user_id) = 'open')
          AND NOT is_guardians_club(p.guardian_id, p.player_user_id, club))
$$;
-- +goose StatementEnd
DROP FUNCTION guardian_is_checked;
UPDATE players SET status = 'in_review' WHERE status = 'published' AND call_needed(id);

-- +goose Down
-- The program before this one publishes their cards without a call.
UPDATE users u SET suspended_at = now() WHERE by_link AND suspended_at IS NULL AND erased_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM player_accounts a WHERE a.guardian_id = u.id AND a.guardian_called_at IS NOT NULL);
DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND u.suspended_at IS NOT NULL;
-- +goose StatementBegin
CREATE FUNCTION guardian_is_checked(guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT player_user IS NULL OR account_state(player_user) = 'open'
        AND EXISTS (SELECT 1 FROM users g WHERE g.id = guardian AND g.verified_at IS NOT NULL)
$$;
CREATE OR REPLACE FUNCTION player_is_visible(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND p.status = 'published' AND guardian_is_checked(p.guardian_id, p.player_user_id))
$$;
CREATE OR REPLACE FUNCTION family_agrees(player uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND NOT is_blocked(g.id, coach, club)
          AND guardian_is_checked(p.guardian_id, p.player_user_id)
          AND NOT is_guardians_club(p.guardian_id, p.player_user_id, club))
$$;
-- +goose StatementEnd
DROP FUNCTION call_needed;
DROP INDEX consents_account_id_idx;
DELETE FROM phone_marks WHERE kind IN ('code_signup', 'code_shared', 'code_sent', 'code_after_no', 'suspended');
ALTER TABLE phone_marks DROP COLUMN other_hash, DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair', 'not_my_child'));
DELETE FROM login_codes WHERE purpose = 'approve';
ALTER TABLE login_codes DROP COLUMN guardian_request_id;
ALTER TABLE guardian_requests DROP COLUMN queued_at;
ALTER TABLE players DROP COLUMN guardian_called_at;
ALTER TABLE player_accounts DROP COLUMN guardian_called_at;
ALTER TABLE users DROP COLUMN by_link;
