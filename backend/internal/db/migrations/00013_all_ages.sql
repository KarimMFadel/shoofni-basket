-- +goose Up

-- Players of 18 and over act for themselves, and no call is needed before a card is shown.

-- An adult's account is its own guardian: guardian_id = id, on the account and on the card. So
-- every rule about the guardian is about them, and nobody else has a side on that card.
ALTER TABLE player_accounts DROP CONSTRAINT player_accounts_check;

-- The approval came from a browser where a player signed up or is signed in. Only a note for the
-- reviewer now, because families share phones.
ALTER TABLE player_accounts ADD COLUMN same_device boolean NOT NULL DEFAULT false;
-- Why a reviewer last changed the birth date or sent the account back to wait for a guardian.
ALTER TABLE player_accounts ADD COLUMN reviewer_note text NOT NULL DEFAULT '';
-- The birth date for which we said that 18 is a month away, and that it has come. Another birth
-- date makes both due again. On a card only if a guardian made it.
ALTER TABLE player_accounts ADD COLUMN told_soon_18 date, ADD COLUMN told_18 date;
ALTER TABLE players ADD COLUMN told_soon_18 date, ADD COLUMN told_18 date;

ALTER TABLE player_accounts DROP CONSTRAINT player_accounts_held_check;
UPDATE player_accounts SET same_device = true, held = array_remove(held, 'same_device') WHERE 'same_device' = ANY(held);
INSERT INTO notifications (user_id, kind)
SELECT who, 'account_opened' FROM player_accounts a, LATERAL (VALUES (a.id), (a.guardian_id)) f (who) WHERE a.same_device AND a.held = '{}';
-- adult_player: the guardian's phone belongs to an adult player. said_under_18: an adult's sign-up
-- from a phone or browser that gave a birth date under 18 lately.
ALTER TABLE player_accounts ADD CONSTRAINT player_accounts_held_check
    CHECK (held <@ ARRAY['club_or_reviewer', 'many_players', 'refused_before', 'adult_player', 'said_under_18']);

-- minor: a player's phone that gave a birth date under 18.
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused', 'reported', 'minor'));

ALTER TABLE reports DROP CONSTRAINT reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check CHECK
    (reason IN ('money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'inappropriate_content', 'looks_under_18', 'other'));

-- An adult's own yeses. Drafts, like the others.
ALTER TABLE consent_texts DROP CONSTRAINT consent_texts_kind_check;
ALTER TABLE consent_texts ADD CONSTRAINT consent_texts_kind_check
    CHECK (kind IN ('show_profile', 'ask_previous_club', 'open_account', 'open_own_account', 'show_own_profile'));
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days) VALUES
('open_own_account', 1,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق أفتح حساب باسمي وتاريخ ميلادي ورقم تليفوني، وأجهّز بطاقتي وفيديوهاتي. البطاقة والفيديوهات بتتحفظ عندكم والمراجع بيشوفها. مفيش مدرب هيشوف حاجة غير لما أوافق موافقة تانية. أقدر أمسح الحساب في أي وقت، ووقتها البطاقة والفيديوهات يتمسحوا.',
 'Draft for the trial: I am 18 or older, and I agree to open an account with my name, birth date and phone number, and to prepare my card and videos. You keep the card and videos, and your reviewer sees them. No coach sees anything until I agree a second time. I can delete the account at any time; the card and videos are then erased.', 365),
('show_own_profile', 1,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق إن بطاقتي وفيديوهاتي يظهروا للمدربين الموثقين اللي احتياجهم مناسب ليا. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والفيديوهات تتمسح.',
 'Draft for the trial: I am 18 or older, and I agree that my card and videos are shown to verified coaches whose need fits me. I can withdraw this agreement at any time; the card is then hidden and the videos are erased.', 180);
ALTER TABLE consents DROP CONSTRAINT consent_is_about;
ALTER TABLE consents ADD CONSTRAINT consent_is_about CHECK
    (CASE WHEN kind IN ('open_account', 'open_own_account') THEN account_id IS NOT NULL AND player_id IS NULL ELSE player_id IS NOT NULL AND account_id IS NULL END);

-- +goose StatementBegin

-- By the date in Egypt, like ageToday in the program.
CREATE FUNCTION age_today(birth date) RETURNS int
LANGUAGE sql STABLE AS $$
    SELECT date_part('year', age((now() AT TIME ZONE 'Africa/Cairo')::date, birth))::int
$$;

-- The birth date of a player's own account: on the card, once there is one.
CREATE FUNCTION birth_of(account uuid) RETURNS date
LANGUAGE sql STABLE AS $$
    SELECT coalesce(a.birth_date, (SELECT p.birth_date FROM players p WHERE p.player_user_id = a.id)) FROM player_accounts a WHERE a.id = account
$$;

-- What a signed-in person's account is: 'not_player' for everyone who isn't a player.
-- Read live, so what the guardian does counts from the player's next request, and so does
-- the 18th birthday: a guardian's yes covers nobody of 18, and nobody younger covers themselves.
CREATE OR REPLACE FUNCTION account_state(who uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT CASE
            WHEN a.guardian_id IS NULL THEN 'waiting'
            WHEN a.held <> '{}' THEN 'held'
            WHEN u.suspended_at IS NULL AND g.suspended_at IS NULL AND g.erased_at IS NULL
              AND (a.guardian_id = a.id) = (age_today(birth_of(a.id)) >= 18) AND EXISTS (
                SELECT 1 FROM consents c WHERE c.account_id = a.id AND c.granted_by = a.guardian_id
                  AND c.kind = CASE WHEN a.guardian_id = a.id THEN 'open_own_account' ELSE 'open_account' END
                  AND c.withdrawn_at IS NULL AND c.expires_at > now()) THEN 'open'
            ELSE 'closed' END
        FROM player_accounts a JOIN users u ON u.id = a.id LEFT JOIN users g ON g.id = a.guardian_id
        WHERE a.id = who), 'not_player')
$$;

-- The one rule for "my player": the guardian, or the player while the account is open. A
-- guardian's part in a player's own account ends at 18.
CREATE OR REPLACE FUNCTION is_family(who uuid, guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN who = player_user THEN account_state(who) = 'open'
                ELSE who = guardian AND (player_user IS NULL OR age_today(birth_of(player_user)) < 18) END
$$;

-- The family's live yes to showing this card, from whoever may give it at this age.
CREATE FUNCTION card_is_agreed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
             AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
        WHERE p.id = player
          AND CASE WHEN p.player_user_id IS NULL THEN age_today(p.birth_date) < 18 ELSE account_state(p.player_user_id) = 'open' END)
$$;

CREATE OR REPLACE FUNCTION player_is_visible(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM players p WHERE p.id = player AND p.status = 'published') AND card_is_agreed(player)
$$;

CREATE OR REPLACE FUNCTION family_agrees(player uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        WHERE p.id = player AND NOT is_blocked(p.guardian_id, coach, club)
          AND NOT is_guardians_club(p.guardian_id, p.player_user_id, club)) AND card_is_agreed(player)
$$;
-- +goose StatementEnd

DROP FUNCTION call_needed;
ALTER TABLE players DROP COLUMN child_since;
ALTER TABLE users DROP COLUMN refused_at;

-- +goose Down
ALTER TABLE users ADD COLUMN refused_at timestamptz;
ALTER TABLE players ADD COLUMN child_since timestamptz NOT NULL DEFAULT now();
-- The program before this one knows no adult players. Those who signed up as one, or whom
-- a reviewer sent back to wait, are stopped, signed out and taken off their invitations.
UPDATE invitations SET state = 'cancelled', share_phone = false, end_reason = 'no_longer_allowed', ended_by = 'system', updated_at = now()
WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL AND NOT card_is_agreed(player_id)
   OR state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL
  AND player_id IN (SELECT id FROM players WHERE player_user_id = guardian_id);
UPDATE users SET suspended_at = now() WHERE suspended_at IS NULL AND id IN (SELECT id FROM player_accounts
    WHERE guardian_id = id OR guardian_id IS NULL AND birth_date IS NULL OR age_today(birth_of(id)) >= 18
       OR id IN (SELECT account_id FROM guardian_requests WHERE guardian_phone = ''));
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE suspended_at IS NOT NULL);
DELETE FROM guardian_requests WHERE guardian_phone = '';
UPDATE player_accounts SET guardian_id = NULL, approved_at = NULL, held = '{}' WHERE guardian_id = id;
UPDATE players SET status = 'draft' WHERE player_user_id = guardian_id OR age_today(birth_date) >= 18;
DELETE FROM consents WHERE kind IN ('open_own_account', 'show_own_profile');
ALTER TABLE consents DROP CONSTRAINT consent_is_about;
ALTER TABLE consents ADD CONSTRAINT consent_is_about CHECK
    (CASE WHEN kind = 'open_account' THEN account_id IS NOT NULL AND player_id IS NULL ELSE player_id IS NOT NULL AND account_id IS NULL END);
DELETE FROM consent_texts WHERE kind IN ('open_own_account', 'show_own_profile');
ALTER TABLE consent_texts DROP CONSTRAINT consent_texts_kind_check;
ALTER TABLE consent_texts ADD CONSTRAINT consent_texts_kind_check CHECK (kind IN ('show_profile', 'ask_previous_club', 'open_account'));
-- +goose StatementBegin
CREATE FUNCTION call_needed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT p.guardian_called_at IS NULL AND (p.player_user_id IS NOT NULL OR g.by_link OR coalesce(p.child_since > g.refused_at, false))
    FROM players p JOIN users g ON g.id = p.guardian_id
    WHERE p.id = player
$$;
CREATE OR REPLACE FUNCTION account_state(who uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT CASE
            WHEN a.guardian_id IS NULL THEN 'waiting'
            WHEN a.held <> '{}' THEN 'held'
            WHEN u.suspended_at IS NULL AND g.suspended_at IS NULL AND g.erased_at IS NULL AND EXISTS (
                SELECT 1 FROM consents c WHERE c.account_id = a.id
                  AND c.withdrawn_at IS NULL AND c.expires_at > now()) THEN 'open'
            ELSE 'closed' END
        FROM player_accounts a JOIN users u ON u.id = a.id LEFT JOIN users g ON g.id = a.guardian_id
        WHERE a.id = who), 'adult')
$$;
CREATE OR REPLACE FUNCTION is_family(who uuid, guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT who = guardian OR coalesce(who = player_user, false) AND account_state(who) = 'open'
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
DROP FUNCTION card_is_agreed, birth_of, age_today;
-- Cards that were shown without a call go back to the reviewer, who has to make it.
UPDATE players SET status = 'in_review' WHERE status = 'published' AND call_needed(id);
UPDATE reports SET reason = 'other' WHERE reason = 'looks_under_18';
ALTER TABLE reports DROP CONSTRAINT reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check CHECK
    (reason IN ('money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'inappropriate_content', 'other'));
DELETE FROM phone_marks WHERE kind = 'minor';
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused', 'reported'));
ALTER TABLE player_accounts DROP CONSTRAINT player_accounts_held_check;
UPDATE player_accounts SET held = array_append(array_remove(array_remove(held, 'adult_player'), 'refused_before'), 'refused_before') WHERE 'adult_player' = ANY(held);
ALTER TABLE player_accounts ADD CONSTRAINT player_accounts_held_check
    CHECK (held <@ ARRAY['club_or_reviewer', 'many_players', 'same_device', 'refused_before']);
ALTER TABLE player_accounts ADD CONSTRAINT player_accounts_check CHECK (guardian_id <> id);
ALTER TABLE players DROP COLUMN told_soon_18, DROP COLUMN told_18;
ALTER TABLE player_accounts DROP COLUMN told_soon_18, DROP COLUMN told_18, DROP COLUMN same_device, DROP COLUMN reviewer_note;
