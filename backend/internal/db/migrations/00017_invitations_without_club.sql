-- +goose Up

-- A coach's invitation goes straight to the family. The club's officer is told and can call it
-- off, and nobody waits for them. Old invitations keep what the club said: awaiting_club and
-- club_declined only stand in those, and club_decided_by and club_decided_at are written no more.
ALTER TABLE invitations DROP CONSTRAINT guardian_needs_club_yes;
ALTER TABLE invitations ALTER COLUMN state SET DEFAULT 'awaiting_guardian', ALTER COLUMN shown_to_guardian SET DEFAULT true;

-- Those that waited for a club go to the family now.
WITH moved AS (
    UPDATE invitations SET state = 'awaiting_guardian', shown_to_guardian = true, updated_at = now()
    WHERE state = 'awaiting_club' AND over_at IS NULL AND starts_at > now() RETURNING id, player_id)
INSERT INTO notifications (user_id, kind, player_id, invitation_id)
SELECT DISTINCT f.who, 'invitation_received', m.player_id, m.id
FROM moved m JOIN players p ON p.id = m.player_id CROSS JOIN LATERAL (VALUES (p.guardian_id), (p.player_user_id)) f (who)
WHERE f.who IS NOT NULL;

-- +goose StatementBegin
-- 'cancel' for a live invitation that lost what it stands on: the family's agreement, or,
-- before the trial, the coach's mandate.
CREATE OR REPLACE FUNCTION invitation_problem(invitation uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN NOT family_agrees(i.player_id, i.coach_id, i.club_id) THEN 'cancel'
        WHEN i.starts_at > now() AND NOT has_mandate(i.coach_id, i.club_id, 'coach') THEN 'cancel'
    END
    FROM invitations i
    WHERE i.id = invitation AND i.over_at IS NULL AND i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted')
$$;
-- +goose StatementEnd

-- +goose Down
-- What no club confirmed waits for it again, and the family has to answer again after it.
UPDATE invitations SET state = 'awaiting_club', guardian_decided_at = NULL, share_phone = false
WHERE club_decided_at IS NULL AND state IN ('awaiting_guardian', 'accepted') AND over_at IS NULL AND starts_at > now();
-- The rest took place. The older program only needs some time of the club's yes.
UPDATE invitations SET club_decided_at = created_at WHERE club_decided_at IS NULL AND state IN ('awaiting_guardian', 'accepted');
ALTER TABLE invitations ALTER COLUMN state SET DEFAULT 'awaiting_club', ALTER COLUMN shown_to_guardian SET DEFAULT false;
ALTER TABLE invitations ADD CONSTRAINT guardian_needs_club_yes CHECK (state NOT IN ('awaiting_guardian', 'accepted') OR club_decided_at IS NOT NULL);
-- +goose StatementBegin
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
