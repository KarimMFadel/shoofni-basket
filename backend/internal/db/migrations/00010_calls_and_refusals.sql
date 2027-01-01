-- +goose Up

-- From the second look at the sign-up fixes.

-- When the card last became about another child: a new name, birth date or category. The call
-- (guardian_called_at) is cleared with it. Once a player's own account has its card, the call
-- is on the card, as the birth date is.
ALTER TABLE players ADD COLUMN child_since timestamptz NOT NULL DEFAULT now();
UPDATE players SET child_since = created_at;
UPDATE players p SET guardian_called_at = a.guardian_called_at FROM player_accounts a WHERE a.id = p.player_user_id;

-- A reviewer last refused this person's approval of a player. Cards for a child added since need a call.
ALTER TABLE users ADD COLUMN refused_at timestamptz;

-- code_pair: a code to approve for one player's phone and one guardian's together.
-- refused: a phone in an approval that a reviewer refused.
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused'));
ALTER TABLE player_accounts DROP CONSTRAINT player_accounts_held_check;
ALTER TABLE player_accounts ADD CONSTRAINT player_accounts_held_check
    CHECK (held <@ ARRAY['club_or_reviewer', 'many_players', 'same_device', 'refused_before']);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION call_needed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT p.guardian_called_at IS NULL AND (p.player_user_id IS NOT NULL OR g.by_link OR coalesce(p.child_since > g.refused_at, false))
    FROM players p JOIN users g ON g.id = p.guardian_id
    WHERE p.id = player
$$;
-- +goose StatementEnd

-- Any player's browser counts now, so there is nothing to compare.
ALTER TABLE player_accounts DROP COLUMN device_hash;

-- +goose Down
ALTER TABLE player_accounts ADD COLUMN device_hash bytea;
UPDATE player_accounts a SET guardian_called_at = p.guardian_called_at FROM players p WHERE p.player_user_id = a.id;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION call_needed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p.player_user_id IS NULL THEN g.by_link AND p.guardian_called_at IS NULL
                ELSE a.guardian_called_at IS NULL END
    FROM players p JOIN users g ON g.id = p.guardian_id LEFT JOIN player_accounts a ON a.id = p.player_user_id
    WHERE p.id = player
$$;
-- +goose StatementEnd
-- The program before this one doesn't know these rules.
UPDATE users SET by_link = true WHERE refused_at IS NOT NULL;
UPDATE player_accounts SET held = CASE WHEN held = '{refused_before}' THEN '{same_device}' ELSE array_remove(held, 'refused_before') END
WHERE 'refused_before' = ANY(held);
ALTER TABLE player_accounts DROP CONSTRAINT player_accounts_held_check;
ALTER TABLE player_accounts ADD CONSTRAINT player_accounts_held_check CHECK (held <@ ARRAY['club_or_reviewer', 'many_players', 'same_device']);
DELETE FROM phone_marks WHERE kind IN ('code_pair', 'refused');
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'suspended'));
ALTER TABLE users DROP COLUMN refused_at;
ALTER TABLE players DROP COLUMN child_since;
