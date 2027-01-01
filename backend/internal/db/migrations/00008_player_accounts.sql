-- +goose Up

-- A player who signed up without waiting for a guardian to start. The name is in users.
CREATE TABLE player_accounts (
    id          uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    birth_date  date,                    -- moves to the card once there is one
    guardian_id uuid REFERENCES users,   -- null until a guardian approved
    relation    text NOT NULL DEFAULT '' CHECK (relation IN ('', 'father', 'mother', 'other')),
    -- Why a reviewer has to look at the approval before it counts.
    held        text[] NOT NULL DEFAULT '{}'
        CHECK (held <@ ARRAY['club_or_reviewer', 'many_players', 'same_device']),
    device_hash bytea,                   -- the browser the player signed up in
    created_at  timestamptz NOT NULL DEFAULT now(),
    approved_at timestamptz,
    CHECK (guardian_id <> id),
    CHECK ((guardian_id IS NULL) = (approved_at IS NULL))
);
CREATE INDEX ON player_accounts (guardian_id);

-- Waiting for the guardian. Deleted with the answer, or with the account.
CREATE TABLE guardian_requests (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    account_id      uuid NOT NULL UNIQUE REFERENCES player_accounts ON DELETE CASCADE,
    guardian_phone  text NOT NULL,
    language        text NOT NULL CHECK (language IN ('ar', 'en')),
    -- Two links to the same page: the one we send to the phone, and the one the
    -- player shares. Only the first proves that the phone's owner opened it.
    link_version    int NOT NULL DEFAULT 1,
    sent_hash       bytea NOT NULL UNIQUE,
    shared_hash     bytea NOT NULL UNIQUE,
    messages        int NOT NULL DEFAULT 0,
    last_message_at timestamptz,
    reminded_at     timestamptz,
    corrected_at    timestamptz,
    expires_at      timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- What must outlive an erased request, with no phone in it: a keyed hash.
-- asked: one message to a guardian's phone. asked_by: the same, for the player's phone.
-- declined: a guardian's phone said no, so we send it nothing for a while. declined_pair: no,
-- through the link that player shared. not_my_child: held against the player's phone.
CREATE TABLE phone_marks (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    kind       text NOT NULL CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair', 'not_my_child')),
    phone_hash bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON phone_marks (phone_hash, kind, created_at);

ALTER TABLE players ADD COLUMN player_user_id uuid UNIQUE REFERENCES player_accounts;

-- What a code is for: one asked for to approve can't sign anybody in.
ALTER TABLE login_codes ADD COLUMN purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'signup', 'approve'));

ALTER TABLE consent_texts DROP CONSTRAINT consent_texts_kind_check;
ALTER TABLE consent_texts ADD CONSTRAINT consent_texts_kind_check CHECK (kind IN ('show_profile', 'ask_previous_club', 'open_account'));
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days) VALUES ('open_account', 1,
 'مسودة للتجربة: أنا ولي أمر اللاعب، وموافق إنه يفتح حساب باسمه وتاريخ ميلاده ورقم تليفونه، ويجهّز بطاقته وفيديوهاته. البطاقة والفيديوهات بتتحفظ عندكم والمراجع بيشوفها. مفيش مدرب هيشوف حاجة غير لما أوافق موافقة تانية. أقدر أسحب الموافقة في أي وقت، ووقتها الحساب يتقفل والبطاقة والفيديوهات يتمسحوا.',
 'Draft for the trial: I am the player''s guardian, and I agree that they open an account with their name, birth date and phone number, and prepare their card and videos. You keep the card and videos, and your reviewer sees them. No coach sees anything until I agree a second time. I can withdraw this agreement at any time; the account is then closed, and the card and videos are erased.', 365);

-- A yes to the account comes before there is a card.
ALTER TABLE consents ALTER COLUMN player_id DROP NOT NULL;
ALTER TABLE consents ADD COLUMN account_id uuid REFERENCES player_accounts ON DELETE CASCADE;
ALTER TABLE consents ADD CONSTRAINT consent_is_about CHECK
    (CASE WHEN kind = 'open_account' THEN account_id IS NOT NULL AND player_id IS NULL ELSE player_id IS NOT NULL AND account_id IS NULL END);
CREATE UNIQUE INDEX one_open_account_consent ON consents (account_id) WHERE withdrawn_at IS NULL AND account_id IS NOT NULL;

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON player_accounts FOR EACH ROW EXECUTE FUNCTION write_audit();

-- +goose StatementBegin

-- What a signed-in person's account is: 'adult' for everyone who isn't a player.
-- Read live, so what the guardian does counts from the player's next request.
CREATE FUNCTION account_state(who uuid) RETURNS text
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

-- The one rule for "my player": the guardian, or the player while the account is open.
CREATE FUNCTION is_family(who uuid, guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT who = guardian OR coalesce(who = player_user, false) AND account_state(who) = 'open'
$$;

-- A player who signed up alone is shown only while the account is open and after a
-- reviewer called the guardian.
CREATE FUNCTION guardian_is_checked(guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT player_user IS NULL OR account_state(player_user) = 'open'
        AND EXISTS (SELECT 1 FROM users g WHERE g.id = guardian AND g.verified_at IS NOT NULL)
$$;

-- Nobody approves a player alone and then sees them for their own club.
CREATE FUNCTION is_guardians_club(guardian uuid, player_user uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT player_user IS NOT NULL AND EXISTS (
        SELECT 1 FROM mandates m WHERE m.user_id = guardian AND m.club_id = club
          AND m.revoked_at IS NULL AND m.valid_until > now())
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

-- +goose Down
-- Without player_accounts a player would count as an adult. Those nobody approved go, unless
-- they have a card; the others are stopped, signed out and taken off their invitations.
UPDATE invitations SET state = 'cancelled', share_phone = false, end_reason = 'no_longer_allowed', ended_by = 'system', updated_at = now()
WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL
  AND player_id IN (SELECT id FROM players WHERE player_user_id IS NOT NULL);
-- One whom something holds on to is only forgotten: who reported, or once agreed for another player.
CREATE TEMPORARY TABLE still_named AS SELECT a.id FROM player_accounts a
WHERE EXISTS (SELECT 1 FROM reports r WHERE a.id IN (r.reporter_id, r.about_id))
   OR EXISTS (SELECT 1 FROM consents c WHERE c.granted_by = a.id AND c.account_id IS DISTINCT FROM a.id)
   OR EXISTS (SELECT 1 FROM player_accounts o WHERE o.guardian_id = a.id AND o.id <> a.id)
   OR EXISTS (SELECT 1 FROM players p WHERE p.guardian_id = a.id);
UPDATE users SET phone = NULL, name = '', language = NULL, erased_at = now()
WHERE id IN (SELECT id FROM player_accounts WHERE guardian_id IS NULL OR held <> '{}')
  AND id NOT IN (SELECT player_user_id FROM players WHERE player_user_id IS NOT NULL) AND id IN (SELECT id FROM still_named);
DELETE FROM users WHERE id IN (SELECT id FROM player_accounts WHERE guardian_id IS NULL OR held <> '{}')
  AND id NOT IN (SELECT player_user_id FROM players WHERE player_user_id IS NOT NULL) AND id NOT IN (SELECT id FROM still_named);
DROP TABLE still_named;
UPDATE users SET suspended_at = now() WHERE suspended_at IS NULL AND id IN (SELECT id FROM player_accounts);
DELETE FROM sessions WHERE user_id IN (SELECT id FROM player_accounts);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION player_is_visible(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND p.status = 'published')
$$;
CREATE OR REPLACE FUNCTION family_agrees(player uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND NOT is_blocked(g.id, coach, club))
$$;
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
          AND player_is_visible(p.id))
$$;
-- +goose StatementEnd
DROP FUNCTION is_guardians_club, guardian_is_checked, is_family, account_state;
-- Without these rules the cards of players who signed up alone would show at once.
UPDATE players SET status = 'draft' WHERE player_user_id IS NOT NULL;
DELETE FROM consents WHERE kind = 'open_account';
ALTER TABLE consents DROP CONSTRAINT consent_is_about, DROP COLUMN account_id;
ALTER TABLE consents ALTER COLUMN player_id SET NOT NULL;
DELETE FROM consent_texts WHERE kind = 'open_account';
ALTER TABLE consent_texts DROP CONSTRAINT consent_texts_kind_check;
ALTER TABLE consent_texts ADD CONSTRAINT consent_texts_kind_check CHECK (kind IN ('show_profile', 'ask_previous_club'));
DELETE FROM login_codes WHERE purpose <> 'login';
ALTER TABLE login_codes DROP COLUMN purpose;
ALTER TABLE players DROP COLUMN player_user_id;
DROP TABLE phone_marks, guardian_requests, player_accounts;
