-- +goose Up

-- What a user may do comes from facts that can end (is_reviewer, a verified
-- identity, a live mandate, owning a player), not from a fixed role column.
CREATE TABLE users (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    phone        text UNIQUE,            -- E.164; null once the account is erased
    name         text NOT NULL,
    is_reviewer  boolean NOT NULL DEFAULT false,
    verified_at  timestamptz,            -- identity checked by a reviewer
    suspended_at timestamptz,
    erased_at    timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CHECK (phone IS NOT NULL OR erased_at IS NOT NULL)
);

CREATE TABLE login_codes (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    phone       text NOT NULL,
    code_hash   bytea NOT NULL,
    attempts    int NOT NULL DEFAULT 0,
    expires_at  timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON login_codes (phone, created_at DESC);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,        -- the token itself is never stored
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    client     text NOT NULL CHECK (client IN ('app', 'web')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE clubs (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    name           text NOT NULL,
    governorate    text NOT NULL,
    official_phone text NOT NULL,        -- what a guardian calls to check an invitation
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- The right to act for a club. It is separate from identity and always ends.
CREATE TABLE mandates (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id     uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    club_id     uuid NOT NULL REFERENCES clubs,
    kind        text NOT NULL CHECK (kind IN ('coach', 'officer')),
    title       text NOT NULL,           -- e.g. head of the basketball section
    valid_until timestamptz NOT NULL,
    revoked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON mandates (user_id);
CREATE INDEX ON mandates (club_id);

CREATE TABLE players (
    id                  uuid PRIMARY KEY DEFAULT uuidv7(),
    guardian_id         uuid NOT NULL REFERENCES users,
    -- Only made-up players may be stored for now. Dropping this check is a
    -- deliberate step that waits for the lawyer's answer.
    synthetic           boolean NOT NULL DEFAULT true CONSTRAINT made_up_players_only CHECK (synthetic),
    first_name          text NOT NULL,
    birth_date          date NOT NULL,
    category            text NOT NULL CHECK (category IN ('boys', 'girls')),
    position            text NOT NULL CHECK (position IN ('point_guard', 'shooting_guard', 'small_forward', 'power_forward', 'center')),
    second_position     text CHECK (second_position IN ('point_guard', 'shooting_guard', 'small_forward', 'power_forward', 'center')),
    height_cm           int CHECK (height_cm BETWEEN 100 AND 240),   -- null means "not known"
    height_measured_on  date,
    dominant_hand       text CHECK (dominant_hand IN ('right', 'left', 'both')),
    experience          text NOT NULL DEFAULT '',
    registration        text NOT NULL CHECK (registration IN ('free', 'registered', 'unsure')),
    governorate         text NOT NULL,
    travel              text NOT NULL DEFAULT '',
    training_days       text[] NOT NULL DEFAULT '{}',
    strengths           text[] NOT NULL DEFAULT '{}',
    improving           text NOT NULL DEFAULT '',
    stats               text NOT NULL DEFAULT '',
    source              text NOT NULL CHECK (source IN ('player', 'former_coach', 'match_video')),
    status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'published', 'rejected')),
    review_note         text NOT NULL DEFAULT '',
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON players (guardian_id);
CREATE INDEX ON players (status, position);

CREATE TABLE consent_texts (
    kind       text NOT NULL CHECK (kind IN ('show_profile', 'ask_previous_club')),
    version    int NOT NULL,
    body       text NOT NULL,
    valid_days int NOT NULL,
    PRIMARY KEY (kind, version)
);

-- One row per yes. A withdrawal ends the row and never deletes it.
CREATE TABLE consents (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    player_id    uuid NOT NULL REFERENCES players ON DELETE CASCADE,
    kind         text NOT NULL,
    version      int NOT NULL,
    granted_by   uuid NOT NULL REFERENCES users,
    granted_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    withdrawn_at timestamptz,
    FOREIGN KEY (kind, version) REFERENCES consent_texts
);
CREATE UNIQUE INDEX one_open_consent ON consents (player_id, kind) WHERE withdrawn_at IS NULL;

CREATE TABLE videos (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    player_id     uuid NOT NULL REFERENCES players ON DELETE CASCADE,
    status        text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'processing', 'in_review', 'approved', 'rejected', 'failed')),
    failure       text NOT NULL DEFAULT '',
    upload_id     text NOT NULL,
    size_bytes    bigint NOT NULL,
    duration_ms   int NOT NULL,          -- declared by the client, then measured by us
    setting       text NOT NULL CHECK (setting IN ('match', 'training')),
    recorded_on   date,
    jersey        text NOT NULL DEFAULT '',
    moments       jsonb NOT NULL DEFAULT '[]',
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON videos (player_id);

CREATE TABLE needs (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    coach_id      uuid NOT NULL REFERENCES users,
    club_id       uuid NOT NULL REFERENCES clubs,
    category      text NOT NULL CHECK (category IN ('boys', 'girls')),
    position      text NOT NULL CHECK (position IN ('point_guard', 'shooting_guard', 'small_forward', 'power_forward', 'center')),
    min_age       int NOT NULL,
    max_age       int NOT NULL,
    min_height_cm int,
    note          text NOT NULL DEFAULT '',
    reply_by      timestamptz NOT NULL,
    closed_at     timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CHECK (min_age <= max_age)
);
CREATE INDEX ON needs (coach_id);

CREATE TABLE responses (
    need_id    uuid NOT NULL REFERENCES needs,
    player_id  uuid NOT NULL REFERENCES players ON DELETE CASCADE,
    decision   text NOT NULL CHECK (decision IN ('trial', 'question', 'save', 'decline')),
    note       text NOT NULL DEFAULT '',  -- private to the coach
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (need_id, player_id)
);

CREATE TABLE invitations (
    id                  uuid PRIMARY KEY DEFAULT uuidv7(),
    need_id             uuid NOT NULL REFERENCES needs,
    player_id           uuid NOT NULL REFERENCES players ON DELETE CASCADE,
    coach_id            uuid NOT NULL REFERENCES users,
    club_id             uuid NOT NULL REFERENCES clubs,
    state               text NOT NULL DEFAULT 'awaiting_club' CHECK (state IN
                            ('awaiting_club', 'awaiting_guardian', 'accepted', 'club_declined', 'guardian_declined', 'cancelled')),
    -- Goes up with every change of details. A yes only counts for the
    -- revision the person actually saw.
    revision            int NOT NULL DEFAULT 1,
    starts_at           timestamptz NOT NULL,
    venue               text NOT NULL,
    handover            text NOT NULL,    -- who receives the player and hands them back
    cost_note           text NOT NULL,
    club_decided_by     uuid REFERENCES users,
    club_decided_at     timestamptz,
    -- Once true, the guardian keeps seeing this invitation. Otherwise a change
    -- would make it vanish, and the family would trust the old place.
    shown_to_guardian   boolean NOT NULL DEFAULT false,
    guardian_decided_at timestamptz,
    share_phone         boolean NOT NULL DEFAULT false,
    end_reason          text NOT NULL DEFAULT '',
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT guardian_needs_club_yes CHECK (state NOT IN ('awaiting_guardian', 'accepted') OR club_decided_at IS NOT NULL),
    CONSTRAINT accepted_needs_guardian_yes CHECK (state <> 'accepted' OR guardian_decided_at IS NOT NULL),
    CONSTRAINT club_is_not_the_coach CHECK (club_decided_by <> coach_id)
);
CREATE INDEX ON invitations (player_id);
CREATE INDEX ON invitations (coach_id);
CREATE INDEX ON invitations (club_id);
CREATE UNIQUE INDEX one_live_invitation ON invitations (need_id, player_id)
    WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted');

CREATE TABLE notifications (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    kind          text NOT NULL,
    player_id     uuid REFERENCES players ON DELETE SET NULL,   -- "cancelled" must still reach
    invitation_id uuid REFERENCES invitations ON DELETE SET NULL, -- the club after an erasure
    read_at       timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, id DESC);

-- Access rules. Every query that shows a player to a coach goes through these,
-- and they are read live, so a withdrawal counts from the next request.

-- +goose StatementBegin
CREATE FUNCTION has_mandate(who uuid, club uuid, what text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM mandates m JOIN users u ON u.id = m.user_id
        WHERE m.user_id = who AND m.club_id = club AND m.kind = what
          AND m.revoked_at IS NULL AND m.valid_until > now()
          AND u.verified_at IS NOT NULL AND u.suspended_at IS NULL)
$$;

CREATE FUNCTION player_is_visible(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND p.status = 'published')
$$;

CREATE FUNCTION need_shows_player(need uuid, player uuid) RETURNS boolean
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

-- Who changed what and when. Column names and states only, never the values:
-- a copy of a child's data here would outlive its deletion.
CREATE TABLE audit_log (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at       timestamptz NOT NULL DEFAULT now(),
    actor_id uuid,                        -- null for background jobs and seeds
    entity   text NOT NULL,
    entity_id uuid NOT NULL,
    action   text NOT NULL,
    changed  text[] NOT NULL DEFAULT '{}',
    state    text NOT NULL DEFAULT ''
);
CREATE INDEX ON audit_log (entity_id, id);

CREATE FUNCTION write_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_row jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}' ELSE to_jsonb(OLD) END;
    new_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}' ELSE to_jsonb(NEW) END;
    row_now jsonb := CASE WHEN TG_OP = 'DELETE' THEN old_row ELSE new_row END;
    columns text[] := '{}';
BEGIN
    IF TG_OP = 'UPDATE' THEN
        SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}') INTO columns
        FROM jsonb_each(new_row) n
        WHERE n.value IS DISTINCT FROM old_row -> n.key AND n.key <> 'updated_at';
        IF columns = '{}' THEN RETURN NULL; END IF;
    END IF;
    INSERT INTO audit_log (actor_id, entity, entity_id, action, changed, state)
    VALUES (nullif(current_setting('app.actor', true), '')::uuid, TG_TABLE_NAME,
            coalesce(row_now ->> 'id', row_now ->> 'player_id')::uuid, lower(TG_OP), columns,
            coalesce(row_now ->> 'state', row_now ->> 'status', row_now ->> 'decision', ''));
    RETURN NULL;
END $$;
-- +goose StatementEnd

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON users       FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON mandates    FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON players     FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON consents    FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON videos      FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON needs       FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON responses   FOR EACH ROW EXECUTE FUNCTION write_audit();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON invitations FOR EACH ROW EXECUTE FUNCTION write_audit();

-- Drafts for made-up profiles. The real wording comes from the lawyer.
INSERT INTO consent_texts (kind, version, body, valid_days) VALUES
('show_profile', 1, 'مسودة للتجربة: موافق إن بطاقة اللاعب والفيديو يظهروا للمدربين الموثقين اللي احتياجهم مناسب له. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والفيديو يتمسح.', 180),
('ask_previous_club', 1, 'مسودة للتجربة: موافق إن المدرب يسأل عن اللاعب في ناديه السابق.', 180);

-- +goose Down
DROP TABLE notifications, invitations, responses, needs, videos, consents, consent_texts, players, mandates, clubs, sessions, login_codes, users, audit_log CASCADE;
DROP FUNCTION need_shows_player, player_is_visible, has_mandate, write_audit;
