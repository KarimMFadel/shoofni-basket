-- name: InsertNeed :one
INSERT INTO needs (coach_id, club_id, category, position, min_age, max_age, min_height_cm, note, reply_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *;

-- name: NeedsOfCoach :many
SELECT * FROM needs WHERE coach_id = $1 ORDER BY id DESC;

-- name: NeedOfCoach :one
SELECT * FROM needs WHERE id = $1 AND coach_id = $2;

-- name: CloseNeed :execrows
UPDATE needs SET closed_at = now() WHERE id = $1 AND coach_id = $2 AND closed_at IS NULL;

-- name: PlayersForNeed :many
SELECT sqlc.embed(p), r.decision, r.note AS response_note, r.updated_at AS responded_at,
    EXISTS (SELECT 1 FROM consents c WHERE c.player_id = p.id AND c.kind = 'ask_previous_club'
            AND c.withdrawn_at IS NULL AND c.expires_at > now()) AS may_ask_previous_club
FROM needs n
JOIN players p ON need_shows_player(n.id, p.id)
LEFT JOIN responses r ON r.need_id = n.id AND r.player_id = p.id
WHERE n.id = $1 ORDER BY p.id LIMIT 200;

-- name: NeedShowsPlayer :one
SELECT need_shows_player(@need_id, @player_id)::bool;

-- name: SaveResponse :one
INSERT INTO responses (need_id, player_id, decision, note) VALUES ($1, $2, $3, $4)
ON CONFLICT (need_id, player_id) DO UPDATE SET decision = excluded.decision, note = excluded.note, updated_at = now()
RETURNING *;

-- name: MarkTrial :exec
-- Inviting means "trial". It keeps the coach's note.
INSERT INTO responses (need_id, player_id, decision) VALUES ($1, $2, 'trial')
ON CONFLICT (need_id, player_id) DO UPDATE SET decision = 'trial', updated_at = now();

-- name: InsertInvitation :one
INSERT INTO invitations (need_id, player_id, coach_id, club_id, starts_at, venue, handover, cost_note)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *;

-- name: LockInvitation :one
SELECT * FROM invitations WHERE id = $1 FOR UPDATE;

-- name: ChangeInvitation :one
-- New details void every earlier yes.
UPDATE invitations SET starts_at = $2, venue = $3, handover = $4, cost_note = $5,
    revision = revision + 1, state = 'awaiting_club', club_decided_by = NULL, club_decided_at = NULL,
    guardian_decided_at = NULL, share_phone = false, updated_at = now()
WHERE id = $1 AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted') RETURNING *;

-- name: ClubDecides :execrows
UPDATE invitations SET state = CASE WHEN @approve::bool THEN 'awaiting_guardian' ELSE 'club_declined' END,
    club_decided_by = @officer_id::uuid, club_decided_at = now(),
    shown_to_guardian = shown_to_guardian OR @approve::bool, end_reason = @reason, updated_at = now()
WHERE id = @id AND revision = @revision AND state = 'awaiting_club' AND starts_at > now();

-- name: GuardianDecides :execrows
UPDATE invitations SET state = CASE WHEN @accept::bool THEN 'accepted' ELSE 'guardian_declined' END,
    guardian_decided_at = now(), share_phone = @share_phone, end_reason = @reason, updated_at = now()
WHERE id = @id AND revision = @revision AND state = 'awaiting_guardian' AND starts_at > now();

-- name: CancelInvitation :execrows
UPDATE invitations SET state = 'cancelled', share_phone = false, end_reason = @reason, updated_at = now()
WHERE id = @id AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted');

-- name: InvitationsToCancel :many
-- Upcoming invitations that lost what they stand on: the coach's mandate or the family's
-- consent, or whose coach or club the family has blocked.
SELECT i.* FROM invitations i
WHERE i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND i.starts_at > now()
  AND (NOT has_mandate(i.coach_id, i.club_id, 'coach')
    OR NOT EXISTS (SELECT 1 FROM consents c WHERE c.player_id = i.player_id AND c.kind = 'show_profile'
                   AND c.withdrawn_at IS NULL AND c.expires_at > now())
    OR EXISTS (SELECT 1 FROM players p JOIN users g ON g.id = p.guardian_id
               WHERE p.id = i.player_id AND (g.suspended_at IS NOT NULL OR is_blocked(g.id, i.coach_id, i.club_id))))
FOR UPDATE OF i;

-- name: InvitationsToReconfirm :many
-- A yes from an officer who was removed or suspended has to be given again.
-- A mandate that simply ran out later does not undo it.
SELECT i.* FROM invitations i
WHERE i.state IN ('awaiting_guardian', 'accepted') AND i.starts_at > now()
  AND NOT EXISTS (SELECT 1 FROM mandates m JOIN users u ON u.id = m.user_id
                  WHERE m.user_id = i.club_decided_by AND m.club_id = i.club_id AND m.kind = 'officer'
                    AND m.revoked_at IS NULL AND u.suspended_at IS NULL)
FOR UPDATE OF i;

-- name: InvitationsFor :many
-- Everything the invitation screen needs, for whichever side the user is on.
-- Officers only see invitations of clubs they can act for right now, and
-- guardians only see what the club has confirmed.
SELECT sqlc.embed(i), p.first_name, p.guardian_id, p.position, p.height_cm, p.registration, p.governorate,
    date_part('year', age(p.birth_date))::int AS player_age,
    c.name AS club_name, c.official_phone, coach.name AS coach_name,
    coalesce(o.name, '')::text AS officer_name,
    coalesce((SELECT m.title FROM mandates m WHERE m.user_id = i.club_decided_by AND m.club_id = i.club_id AND m.kind = 'officer'
              ORDER BY m.id DESC LIMIT 1), '')::text AS officer_title,
    coalesce(g.phone, '')::text AS guardian_phone,
    (p.guardian_id = @viewer)::bool AS as_guardian,
    (i.coach_id = @viewer AND has_mandate(i.coach_id, i.club_id, 'coach'))::bool AS as_coach,
    has_mandate(@viewer, i.club_id, 'officer')::bool AS as_officer
FROM invitations i
JOIN players p ON p.id = i.player_id
JOIN users g ON g.id = p.guardian_id
JOIN clubs c ON c.id = i.club_id
JOIN users coach ON coach.id = i.coach_id
LEFT JOIN users o ON o.id = i.club_decided_by
WHERE (sqlc.narg('id')::uuid IS NULL OR i.id = sqlc.narg('id'))
  AND ((p.guardian_id = @viewer AND i.shown_to_guardian)
    OR (i.coach_id = @viewer AND has_mandate(i.coach_id, i.club_id, 'coach'))
    OR (has_mandate(@viewer, i.club_id, 'officer') AND i.starts_at > now() - interval '7 days'))
ORDER BY i.id DESC LIMIT 200;
