-- +goose Up

-- The reviewer's yes names the text they read, as in invitations.
ALTER TABLE players ADD COLUMN revision int NOT NULL DEFAULT 1;

-- Who ended an invitation. The guardian sees this instead of the club's own words.
ALTER TABLE invitations ADD COLUMN ended_by text NOT NULL DEFAULT ''
    CHECK (ended_by IN ('', 'guardian', 'coach', 'officer', 'reviewer', 'system'));
UPDATE invitations SET ended_by = CASE
    WHEN state = 'club_declined' THEN 'officer'
    WHEN state = 'guardian_declined' THEN 'guardian'
    WHEN end_reason = 'no_longer_allowed' THEN 'system'
    ELSE '' END
WHERE state IN ('club_declined', 'guardian_declined', 'cancelled');

-- Set after the trial's time. An invitation that is over holds no phone and blocks no new one.
ALTER TABLE invitations ADD COLUMN over_at timestamptz;
DROP INDEX one_live_invitation;
CREATE UNIQUE INDEX one_live_invitation ON invitations (need_id, player_id)
    WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL;

-- One row for each link to a clip, so "who opened it" has an answer. Ids only.
CREATE TABLE video_links (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at        timestamptz NOT NULL DEFAULT now(),
    viewer_id uuid NOT NULL,
    video_id  uuid NOT NULL,
    player_id uuid NOT NULL
);
CREATE INDEX ON video_links (viewer_id);
CREATE INDEX ON video_links (video_id);
CREATE INDEX ON video_links (player_id);
CREATE INDEX ON video_links (at);

-- Everyone on some side of what was reported. None of them may judge it.
ALTER TABLE reports ADD COLUMN involved uuid[] NOT NULL DEFAULT '{}';
UPDATE reports r SET involved = array_remove(ARRAY[r.about_id, r.reporter_id,
    (SELECT i.coach_id FROM invitations i WHERE i.id = r.invitation_id),
    (SELECT i.club_decided_by FROM invitations i WHERE i.id = r.invitation_id),
    (SELECT p.guardian_id FROM players p WHERE p.id = r.player_id)], NULL);

ALTER TABLE reports DROP CONSTRAINT reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check CHECK
    (reason IN ('money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'inappropriate_content', 'other'));

-- Where a login code was asked for, so a stranger can't use up the owner's codes.
-- Erased with the code, a day later.
ALTER TABLE login_codes ADD COLUMN address text NOT NULL DEFAULT '';

-- A request repeated after a lost answer gets what the first one made.
CREATE TABLE request_keys (
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    operation  text NOT NULL,
    key        uuid NOT NULL,
    entity_id  uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, operation, key)
);
CREATE INDEX ON request_keys (created_at);

-- +goose StatementBegin

-- Blocking a club covers everyone who was its coach at the time or since, also
-- when they come back through another club.
CREATE OR REPLACE FUNCTION is_blocked(guardian uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.guardian_id = guardian
          AND (b.coach_id = coach OR b.club_id = club
            OR EXISTS (SELECT 1 FROM mandates m
                       WHERE m.user_id = coach AND m.club_id = b.club_id AND m.kind = 'coach'
                         AND m.valid_until > b.created_at AND (m.revoked_at IS NULL OR m.revoked_at > b.created_at))))
$$;

-- What an invitation stands on, on the family's side. A card that is only back
-- in review doesn't end it, so this is not player_is_visible.
CREATE FUNCTION family_agrees(player uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.kind = 'show_profile'
             AND c.withdrawn_at IS NULL AND c.expires_at > now()
        WHERE p.id = player AND NOT is_blocked(g.id, coach, club))
$$;

-- 'cancel' for a live invitation that lost what it stands on: the family's agreement, or,
-- before the trial, the coach's mandate. 'reconfirm' when the officer who said yes was
-- removed or suspended; a mandate that simply ran out later does not undo that yes.
CREATE FUNCTION invitation_problem(invitation uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN NOT family_agrees(i.player_id, i.coach_id, i.club_id) THEN 'cancel'
        WHEN i.starts_at <= now() THEN NULL
        WHEN NOT has_mandate(i.coach_id, i.club_id, 'coach') THEN 'cancel'
        WHEN i.state <> 'awaiting_club' AND NOT EXISTS (
            SELECT 1 FROM mandates m JOIN users u ON u.id = m.user_id
            WHERE m.user_id = i.club_decided_by AND m.club_id = i.club_id AND m.kind = 'officer'
              AND m.revoked_at IS NULL AND u.suspended_at IS NULL) THEN 'reconfirm'
    END
    FROM invitations i
    WHERE i.id = invitation AND i.over_at IS NULL AND i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted')
$$;

-- The date in Egypt is written out here. A setting on the function kept PostgreSQL
-- from folding it into the query.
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

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION is_blocked(guardian uuid, coach uuid, club uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.guardian_id = guardian AND (b.coach_id = coach OR b.club_id = club))
$$;
-- +goose StatementEnd
DROP FUNCTION invitation_problem, family_agrees;
DROP TABLE request_keys, video_links;
ALTER TABLE login_codes DROP COLUMN address;
ALTER TABLE reports DROP COLUMN involved;
UPDATE reports SET reason = 'other' WHERE reason = 'inappropriate_content';
ALTER TABLE reports DROP CONSTRAINT reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check CHECK
    (reason IN ('money', 'changed_place', 'impersonation', 'behaviour', 'false_information', 'other'));
DROP INDEX one_live_invitation;
-- A past one and a new one for the same need can't both stay live without over_at.
UPDATE invitations SET state = 'cancelled' WHERE over_at IS NOT NULL AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted');
ALTER TABLE invitations DROP COLUMN over_at, DROP COLUMN ended_by;
CREATE UNIQUE INDEX one_live_invitation ON invitations (need_id, player_id)
    WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted');
ALTER TABLE players DROP COLUMN revision;
