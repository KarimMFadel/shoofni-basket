-- +goose Up

-- A player picks every position they play: the main one, and up to four others in the order they chose.
ALTER TABLE players ADD COLUMN other_positions text[] NOT NULL DEFAULT '{}';
UPDATE players SET other_positions = ARRAY[second_position] WHERE second_position <> position;
ALTER TABLE players DROP COLUMN second_position,
    -- Each of the five counts once, so anything else, or a repeat, makes the list longer than the sum.
    ADD CONSTRAINT players_other_positions CHECK (array_position(other_positions, NULL) IS NULL
        AND position <> ALL (other_positions)
        AND cardinality(other_positions) = ('point_guard' = ANY (other_positions))::int + ('shooting_guard' = ANY (other_positions))::int
          + ('small_forward' = ANY (other_positions))::int + ('power_forward' = ANY (other_positions))::int + ('center' = ANY (other_positions))::int),
    -- [{site, handle}]: the account name only. The program builds the address.
    ADD COLUMN social jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(social) = 'array');

-- The texts that name the social media accounts. Each is version 4 with one sentence more, and marketing
-- leaves the accounts out. A yes to version 4 stays good for all the rest, so nobody is told to agree again.
ALTER TABLE consent_texts ADD COLUMN social boolean NOT NULL DEFAULT false;
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days, everyone, marketing)
SELECT t.kind, 5,
    replace(replace(replace(t.body_ar, ' ولا النادي الحالي.', ' ولا النادي الحالي ولا حسابات السوشيال ميديا.'),
            'التسويق مفيهوش رقم تليفون ولا تاريخ الميلاد.', 'التسويق مفيهوش رقم تليفون ولا تاريخ الميلاد ولا حسابات السوشيال ميديا.'),
        'وبيانات اللعب، ومفيهاش رقم تليفون', 'وبيانات اللعب. ' || more.ar || ' ومفيهاش رقم تليفون'),
    replace(replace(replace(t.body_en, 'a phone number, the birth date or the current club.', 'a phone number, the birth date, the current club or social media names.'),
            'Marketing never includes a phone number or the birth date.', 'Marketing never includes a phone number, the birth date or social media names.'),
        'and playing details. It doesn''t show', 'and playing details. ' || more.en || ' It doesn''t show'),
    t.valid_days, t.everyone, t.marketing
FROM consent_texts t JOIN (VALUES
    ('show_profile', 'وفيها كمان أسماء حسابات اللاعب على السوشيال ميديا لو اتكتبت، وأي حد بيشوف البطاقة يقدر يكلّم اللاعب منها على طول بره الموقع، من غير ما يعدّي عليّ.',
     'It also shows the player''s social media account names, if they are entered, and anyone who sees the card can write to the player there directly, outside the site, without going through me.'),
    ('show_own_profile', 'وفيها كمان أسماء حساباتي على السوشيال ميديا لو كتبتها، وأي حد بيشوف البطاقة يقدر يوصل لي منها بره الموقع.',
     'It also shows my social media account names, if I enter them, and anyone who sees the card can reach me there, outside the site.')) more (kind, ar, en) USING (kind)
WHERE t.version = 4
ON CONFLICT DO NOTHING;
UPDATE consent_texts SET social = true WHERE kind IN ('show_profile', 'show_own_profile') AND version = 5;

-- +goose StatementBegin
-- The one rule for which position a player is found by, in a search and in a coach's need.
CREATE FUNCTION plays(main text, others text[], wanted text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT wanted = main OR wanted = ANY (others) $$;

-- The one rule for whether others see the social media names on a card they may open: whoever answers
-- for the player now agreed to a text that names them.
CREATE FUNCTION social_shown(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT card_is_agreed(player) AND EXISTS (
        SELECT 1 FROM players p
        JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
             AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
        JOIN consent_texts t ON t.kind = c.kind AND t.version = c.version AND t.social
        WHERE p.id = player)
$$;

CREATE OR REPLACE FUNCTION need_shows_player(need uuid, player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM needs n, players p
        WHERE n.id = need AND p.id = player AND n.closed_at IS NULL
          AND p.category = n.category
          AND plays(p.position, p.other_positions, n.position)
          AND date_part('year', age((now() AT TIME ZONE 'Africa/Cairo')::date, p.birth_date)) BETWEEN n.min_age AND n.max_age
          AND (n.min_height_cm IS NULL OR p.height_cm IS NULL OR p.height_cm >= n.min_height_cm)
          AND has_mandate(n.coach_id, n.club_id, 'coach')
          AND NOT is_blocked(p.guardian_id, n.coach_id, n.club_id)
          AND NOT is_guardians_club(p.guardian_id, p.player_user_id, n.club_id)
          AND player_is_visible(p.id))
$$;
-- +goose StatementEnd

-- +goose Down
-- The third position and on are lost, and so are the social media names. The consent texts stay.
ALTER TABLE players ADD COLUMN second_position text CHECK (second_position IN ('point_guard', 'shooting_guard', 'small_forward', 'power_forward', 'center'));
UPDATE players SET second_position = other_positions[1];
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION need_shows_player(need uuid, player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM needs n, players p
        WHERE n.id = need AND p.id = player AND n.closed_at IS NULL
          AND p.category = n.category
          AND n.position IN (p.position, p.second_position)
          AND date_part('year', age((now() AT TIME ZONE 'Africa/Cairo')::date, p.birth_date)) BETWEEN n.min_age AND n.max_age
          AND (n.min_height_cm IS NULL OR p.height_cm IS NULL OR p.height_cm >= n.min_height_cm)
          AND has_mandate(n.coach_id, n.club_id, 'coach')
          AND NOT is_blocked(p.guardian_id, n.coach_id, n.club_id)
          AND NOT is_guardians_club(p.guardian_id, p.player_user_id, n.club_id)
          AND player_is_visible(p.id))
$$;
-- +goose StatementEnd
DROP FUNCTION social_shown, plays;
ALTER TABLE consent_texts DROP COLUMN social;
ALTER TABLE players DROP COLUMN other_positions, DROP COLUMN social;
