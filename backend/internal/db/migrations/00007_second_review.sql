-- +goose Up

-- Everyone who ever answered for the club. A change of details clears club_decided_by,
-- but none of them may judge a complaint about the invitation.
ALTER TABLE invitations ADD COLUMN deciders uuid[] NOT NULL DEFAULT '{}';
UPDATE invitations SET deciders = ARRAY[club_decided_by] WHERE club_decided_by IS NOT NULL;

-- Counted apart from the job's tries, which storage trouble uses up too.
ALTER TABLE videos ADD COLUMN ffmpeg_failures int NOT NULL DEFAULT 0;

-- What the key was first used for, so it can't stand for something else.
ALTER TABLE request_keys ADD COLUMN content bytea;

-- +goose StatementBegin
-- 'reconfirm' also when the family blocked the officer who said yes.
CREATE OR REPLACE FUNCTION invitation_problem(invitation uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN NOT family_agrees(i.player_id, i.coach_id, i.club_id) THEN 'cancel'
        WHEN i.starts_at <= now() THEN NULL
        WHEN NOT has_mandate(i.coach_id, i.club_id, 'coach') THEN 'cancel'
        WHEN i.state <> 'awaiting_club' AND (is_blocked(p.guardian_id, i.club_decided_by, NULL) OR NOT EXISTS (
            SELECT 1 FROM mandates m JOIN users u ON u.id = m.user_id
            WHERE m.user_id = i.club_decided_by AND m.club_id = i.club_id AND m.kind = 'officer'
              AND m.revoked_at IS NULL AND u.suspended_at IS NULL)) THEN 'reconfirm'
    END
    FROM invitations i JOIN players p ON p.id = i.player_id
    WHERE i.id = invitation AND i.over_at IS NULL AND i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted')
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION invitation_problem(invitation uuid) RETURNS text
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
-- +goose StatementEnd
ALTER TABLE request_keys DROP COLUMN content;
ALTER TABLE videos DROP COLUMN ffmpeg_failures;
ALTER TABLE invitations DROP COLUMN deciders;
