-- +goose Up

-- The reviewer's second step: a passkey after the phone code.
CREATE TABLE passkeys (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    name          text NOT NULL,
    credential_id bytea NOT NULL UNIQUE,
    credential    jsonb NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_used_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON passkeys (user_id);

-- Made by a command on the server, so a stolen phone number can't add a passkey.
CREATE TABLE passkey_codes (
    user_id    uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    code_hash  bytea NOT NULL,
    expires_at timestamptz NOT NULL
);

-- One question at a time for each signed-in device, answered once.
CREATE TABLE passkey_challenges (
    token_hash bytea PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('enrol', 'verify')),
    data       jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);

ALTER TABLE sessions ADD COLUMN passkey_at timestamptz; -- when this device passed the second step

CREATE TABLE reports (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    reporter_id   uuid NOT NULL REFERENCES users,
    about         text NOT NULL CHECK (about IN ('coach', 'officer', 'guardian', 'player_card', 'invitation')),
    about_id      uuid REFERENCES users,      -- null when it is about the invitation itself
    about_name    text NOT NULL DEFAULT '',   -- stays if that person erases the account
    reason        text NOT NULL CHECK (reason IN ('money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'other')),
    note          text NOT NULL DEFAULT '',
    player_id     uuid REFERENCES players ON DELETE SET NULL,
    invitation_id uuid REFERENCES invitations ON DELETE SET NULL,
    invitation    jsonb,                      -- as it was when reported, with nothing about the player
    created_at    timestamptz NOT NULL DEFAULT now(),
    closed_at     timestamptz,
    closed_by     uuid REFERENCES users,
    outcome       text CHECK (outcome IN ('acted', 'no_action')),
    outcome_note  text NOT NULL DEFAULT '',   -- for reviewers only
    CHECK ((closed_at IS NULL) = (outcome IS NULL))
);
CREATE INDEX ON reports (reporter_id);
CREATE INDEX ON reports (created_at) WHERE closed_at IS NULL;

-- A guardian shuts out one coach, or a club with all its coaches.
CREATE TABLE blocks (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    guardian_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    coach_id    uuid REFERENCES users,
    club_id     uuid REFERENCES clubs,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(coach_id, club_id) = 1),
    CONSTRAINT one_block UNIQUE NULLS NOT DISTINCT (guardian_id, coach_id, club_id)
);

-- +goose StatementBegin
CREATE FUNCTION is_blocked(guardian uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.guardian_id = guardian AND (b.coach_id = coach OR b.club_id = club))
$$;

CREATE OR REPLACE FUNCTION need_shows_player(need uuid, player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM needs n, players p
        WHERE n.id = need AND p.id = player AND n.closed_at IS NULL
          AND has_mandate(n.coach_id, n.club_id, 'coach')
          AND p.category = n.category
          AND n.position IN (p.position, p.second_position)
          AND date_part('year', age(p.birth_date)) BETWEEN n.min_age AND n.max_age
          AND (n.min_height_cm IS NULL OR p.height_cm IS NULL OR p.height_cm >= n.min_height_cm)
          AND NOT is_blocked(p.guardian_id, n.coach_id, n.club_id)
          AND player_is_visible(p.id))
$$;
-- +goose StatementEnd

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON passkeys FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON reports  FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON blocks   FOR EACH ROW EXECUTE FUNCTION write_audit();

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION need_shows_player(need uuid, player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM needs n, players p
        WHERE n.id = need AND p.id = player AND n.closed_at IS NULL
          AND has_mandate(n.coach_id, n.club_id, 'coach')
          AND p.category = n.category
          AND n.position IN (p.position, p.second_position)
          AND date_part('year', age(p.birth_date)) BETWEEN n.min_age AND n.max_age
          AND (n.min_height_cm IS NULL OR p.height_cm IS NULL OR p.height_cm >= n.min_height_cm)
          AND player_is_visible(p.id))
$$;
-- +goose StatementEnd
DROP FUNCTION is_blocked;
DROP TABLE blocks, reports, passkey_challenges, passkey_codes, passkeys;
ALTER TABLE sessions DROP COLUMN passkey_at;
