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
            AND c.withdrawn_at IS NULL AND c.expires_at > now()) AS may_ask_previous_club,
    viewer_sees_player(n.coach_id, p.id, @adults_need_check)::bool AS current_yes -- an older one covers neither the photo nor the clubs
FROM needs n
-- The plain conditions are in need_shows_player too. Here they spare it most players.
JOIN players p ON p.category = n.category AND plays(p.position, p.other_positions, n.position) AND p.status = 'published'
    AND need_shows_player(n.id, p.id)
LEFT JOIN responses r ON r.need_id = n.id AND r.player_id = p.id
WHERE n.id = @need_id ORDER BY p.id LIMIT 200;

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

-- name: Invitation :one
SELECT * FROM invitations WHERE id = $1;

-- name: LockInvitation :one
-- Lock its player first.
SELECT * FROM invitations WHERE id = $1 FOR NO KEY UPDATE;

-- name: ChangeInvitation :one
-- New details void the family's earlier yes.
UPDATE invitations SET starts_at = $2, venue = $3, handover = $4, cost_note = $5,
    revision = revision + 1, state = 'awaiting_guardian', club_decided_by = NULL, club_decided_at = NULL,
    guardian_decided_at = NULL, share_phone = false, updated_at = now()
WHERE id = $1 AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND starts_at > now() AND over_at IS NULL RETURNING *;

-- name: GuardianDecides :execrows
UPDATE invitations SET state = CASE WHEN @accept::bool THEN 'accepted' ELSE 'guardian_declined' END,
    guardian_decided_at = now(), share_phone = @share_phone, end_reason = @reason,
    ended_by = CASE WHEN @accept::bool THEN '' ELSE 'guardian' END, updated_at = now()
WHERE id = @id AND revision = @revision AND state = 'awaiting_guardian' AND starts_at > now();

-- name: CancelInvitation :execrows
UPDATE invitations SET state = 'cancelled', share_phone = false, end_reason = @reason, ended_by = @ended_by, updated_at = now()
WHERE id = @id AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL;

-- name: ActedForClub :exec
-- Whoever did never judges a report about it.
UPDATE invitations SET deciders = array_append(array_remove(deciders, @officer_id::uuid), @officer_id::uuid) WHERE id = @id;

-- name: FamilyAgrees :one
SELECT family_agrees(@player_id, @coach_id, @club_id)::bool;

-- name: InvitationProblem :one
SELECT coalesce(invitation_problem(@id), '')::text;

-- name: LockPlayersToRecheck :many
-- Players are always locked before their invitations, and in one order, so two changes
-- can't each wait for the other.
SELECT p.id FROM players p
WHERE p.id IN (SELECT i.player_id FROM invitations i
               WHERE i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND i.over_at IS NULL
                 AND i.player_id = coalesce(sqlc.narg('player_id')::uuid, i.player_id)
                 AND invitation_problem(i.id) IS NOT NULL)
ORDER BY p.id FOR NO KEY UPDATE;

-- name: InvitationsToRecheck :many
SELECT * FROM invitations i
WHERE i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND i.over_at IS NULL
  AND i.player_id = ANY(@player_ids::uuid[]) AND invitation_problem(i.id) IS NOT NULL
ORDER BY i.id FOR NO KEY UPDATE OF i;

-- name: LiveInvitationsOfPlayer :many
SELECT * FROM invitations
WHERE player_id = $1 AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL
ORDER BY id FOR NO KEY UPDATE;

-- name: EndPastInvitations :exec
-- An accepted one keeps the shared phone for a day after the start, in case someone is late.
UPDATE invitations SET over_at = now(), share_phone = false
WHERE state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND over_at IS NULL
  AND starts_at < now() - CASE WHEN state = 'accepted' THEN interval '1 day' ELSE interval '0' END;

-- name: EndPastInvitation :exec
-- A new invitation for the same need ends the one whose time has passed.
UPDATE invitations SET over_at = now(), share_phone = false
WHERE need_id = $1 AND player_id = $2 AND starts_at < now() AND over_at IS NULL
  AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted');

-- name: ForgetGuardiansWords :exec
-- What the former guardian wrote about an invitation isn't for whoever answers now.
UPDATE invitations SET end_reason = '' WHERE player_id = $1 AND ended_by = 'guardian' AND end_reason <> '';

-- name: AnsweredAt :one
-- Who answered for the player then, by the yes of that time.
SELECT granted_by FROM consents WHERE player_id = @player_id::uuid AND kind IN ('show_profile', 'show_own_profile') AND granted_at <= @at::timestamptz
ORDER BY granted_at DESC LIMIT 1;

-- name: InvitationsToFollow :many
-- For the reviewers: every coming tryout, then the latest news of the 200 others that changed last.
SELECT sqlc.embed(i), p.first_name, age_today(p.birth_date)::int AS player_age, c.name AS club_name, coach.name AS coach_name
FROM invitations i JOIN players p ON p.id = i.player_id JOIN clubs c ON c.id = i.club_id JOIN users coach ON coach.id = i.coach_id
CROSS JOIN LATERAL (SELECT i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted') AND i.starts_at > now() AS coming) x
WHERE i.id = sqlc.narg('id') OR sqlc.narg('id')::uuid IS NULL AND (x.coming
   OR i.id IN (SELECT o.id FROM invitations o WHERE o.state NOT IN ('awaiting_club', 'awaiting_guardian', 'accepted') OR o.starts_at <= now() ORDER BY o.updated_at DESC, o.id DESC LIMIT 200))
ORDER BY x.coming DESC, i.updated_at DESC, i.id DESC;

-- name: InvitationsOfPerson :many
-- For the reviewer: whichever side the person is on.
SELECT sqlc.embed(i), p.first_name, age_today(p.birth_date)::int AS player_age, c.name AS club_name, coach.name AS coach_name
FROM invitations i JOIN players p ON p.id = i.player_id JOIN clubs c ON c.id = i.club_id JOIN users coach ON coach.id = i.coach_id
WHERE @person::uuid IN (i.coach_id, i.club_decided_by, p.guardian_id, p.player_user_id)
ORDER BY i.id DESC LIMIT 100;

-- name: InvitationsFor :many
-- Everything the invitation screen needs, for whichever side the user is on.
-- Officers only see invitations of clubs they can act for right now, and never one of a
-- family that blocked them, also if they were blocked as a coach.
-- Old invitations that the club never confirmed stay hidden from the family. The club's side sees the player while
-- the family agrees and the invitation is live. After it ended, a card that went back to
-- review is hidden from them too, as in the coach's list.
SELECT sqlc.embed(i), (is_family(@viewer, p.guardian_id, p.player_user_id) OR family_agrees(p.id, i.coach_id, i.club_id)
        AND (p.status = 'published' OR i.over_at IS NULL AND i.state IN ('awaiting_club', 'awaiting_guardian', 'accepted')))::bool AS shows_player,
    p.first_name, p.category, p.guardian_id, p.position, p.height_cm, p.registration, p.governorate,
    date_part('year', age((now() AT TIME ZONE 'Africa/Cairo')::date, p.birth_date))::int AS player_age,
    c.name AS club_name, c.official_phone, coach.name AS coach_name,
    coalesce(o.name, '')::text AS officer_name,
    coalesce((SELECT m.title FROM mandates m WHERE m.user_id = i.club_decided_by AND m.club_id = i.club_id AND m.kind = 'officer'
              ORDER BY m.id DESC LIMIT 1), '')::text AS officer_title,
    coalesce(g.phone, '')::text AS guardian_phone,
    (p.guardian_id = @viewer AND is_family(@viewer, p.guardian_id, p.player_user_id))::bool AS as_guardian,
    is_family(@viewer, p.guardian_id, p.player_user_id)::bool AS as_family,
    (i.coach_id = @viewer AND has_mandate(i.coach_id, i.club_id, 'coach'))::bool AS as_coach,
    (has_mandate(@viewer, i.club_id, 'officer') AND NOT is_blocked(p.guardian_id, @viewer, NULL))::bool AS as_officer,
    -- Somebody at the club who can arrange it with the family. Without one a shared phone goes to the coach.
    EXISTS (SELECT 1 FROM mandates m WHERE m.club_id = i.club_id AND m.kind = 'officer' AND has_mandate(m.user_id, i.club_id, 'officer')
            AND NOT is_blocked(p.guardian_id, m.user_id, NULL))::bool AS has_officer
FROM invitations i
JOIN players p ON p.id = i.player_id
JOIN users g ON g.id = p.guardian_id
JOIN clubs c ON c.id = i.club_id
JOIN users coach ON coach.id = i.coach_id
LEFT JOIN users o ON o.id = i.club_decided_by
WHERE (sqlc.narg('id')::uuid IS NULL OR i.id = sqlc.narg('id'))
  AND ((@viewer IN (p.guardian_id, p.player_user_id) AND i.shown_to_guardian AND is_family(@viewer, p.guardian_id, p.player_user_id))
    OR (i.coach_id = @viewer AND has_mandate(i.coach_id, i.club_id, 'coach'))
    OR (has_mandate(@viewer, i.club_id, 'officer') AND NOT is_blocked(p.guardian_id, @viewer, NULL) AND i.starts_at > now() - interval '7 days'))
ORDER BY i.id DESC LIMIT 200;

-- name: RemindCoaches :exec
-- Once for each need, when a third of the reply time is left and a card still has no answer.
WITH due AS (
    UPDATE needs n SET reminded_at = now()
    WHERE n.closed_at IS NULL AND n.reminded_at IS NULL
      AND now() BETWEEN n.reply_by - (n.reply_by - n.created_at) / 3 AND n.reply_by
      AND EXISTS (SELECT 1 FROM players p WHERE p.category = n.category AND plays(p.position, p.other_positions, n.position)
                  AND p.status = 'published' AND need_shows_player(n.id, p.id)
                  AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.need_id = n.id AND r.player_id = p.id))
    RETURNING n.id, n.coach_id)
INSERT INTO notifications (user_id, kind, need_id) SELECT coach_id, 'answers_due', id FROM due;

-- name: TrialNumbers :many
-- Whether coaches answer, and in time. A changed answer keeps the time of the first one.
SELECT sqlc.embed(n), u.name AS coach_name, c.name AS club_name,
    (SELECT count(*) FROM players p WHERE n.closed_at IS NULL AND p.category = n.category
        AND plays(p.position, p.other_positions, n.position) AND p.status = 'published' AND need_shows_player(n.id, p.id)
        AND NOT EXISTS (SELECT 1 FROM responses r WHERE r.need_id = n.id AND r.player_id = p.id))::int AS waiting,
    count(r.need_id)::int AS answered,
    (count(*) FILTER (WHERE r.created_at <= n.reply_by))::int AS in_time,
    (count(*) FILTER (WHERE r.decision = 'trial'))::int AS trial,
    (count(*) FILTER (WHERE r.decision = 'question'))::int AS question,
    (count(*) FILTER (WHERE r.decision = 'save'))::int AS save,
    (count(*) FILTER (WHERE r.decision = 'decline'))::int AS decline
FROM needs n JOIN users u ON u.id = n.coach_id JOIN clubs c ON c.id = n.club_id
LEFT JOIN responses r ON r.need_id = n.id
WHERE n.id IN (SELECT latest.id FROM needs latest ORDER BY latest.id DESC LIMIT 100)
GROUP BY n.id, u.name, c.name ORDER BY n.id DESC;

-- name: InvitationTextsDue :many
-- News for whoever answers for the player, unless they already read it on the site. The latest for each
-- invitation. At most so many a day for one person, and a cancellation is outside that count: it always
-- goes to a family that was told of the invitation or answered it, and never to one that wasn't.
WITH due AS (
    UPDATE notifications n SET text_queued_at = now() FROM invitations i JOIN players p ON p.id = i.player_id
    WHERE n.invitation_id = i.id AND n.user_id = p.guardian_id AND n.text_queued_at IS NULL AND n.read_at IS NULL
      AND n.kind IN ('invitation_received', 'invitation_changed', 'invitation_cancelled') AND n.created_at > now() - interval '1 day'
    RETURNING n.id, n.user_id, i.id AS invitation_id, n.kind, i.guardian_decided_at),
latest AS (SELECT DISTINCT ON (user_id, invitation_id) * FROM due ORDER BY user_id, invitation_id, id DESC),
placed AS (
    SELECT l.*, l.kind = 'invitation_cancelled' AS off, row_number() OVER (PARTITION BY l.user_id, l.kind = 'invitation_cancelled' ORDER BY l.id) AS place,
        (SELECT count(*) FROM notifications o WHERE o.user_id = l.user_id AND o.texted AND o.kind <> 'invitation_cancelled'
            AND o.text_queued_at > now() - interval '1 day') AS today
    FROM latest l)
SELECT x.id, x.user_id, x.invitation_id::uuid AS invitation_id, x.kind FROM placed x
WHERE CASE WHEN x.off THEN x.guardian_decided_at IS NOT NULL
        OR EXISTS (SELECT 1 FROM notifications o WHERE o.user_id = x.user_id AND o.invitation_id = x.invitation_id AND (o.texted OR o.read_at IS NOT NULL))
    ELSE x.today + x.place <= @most::int END
ORDER BY x.id;

-- name: Texted :exec
UPDATE notifications SET texted = true WHERE id = ANY(@ids::uuid[]);

-- name: NoTextFor :exec
-- Somebody who just withdrew or blocked knows that the invitations are off. now() is the same in the whole transaction.
UPDATE notifications SET text_queued_at = now() WHERE user_id = $1 AND kind = 'invitation_cancelled' AND text_queued_at IS NULL AND created_at = now();

-- name: InvitationText :one
-- If it is still true and nothing newer was queued: after an outage only the last word goes out. A
-- cancellation goes to whoever had answered, also when their yes has ended since.
SELECT g.phone::text AS phone, coalesce(g.language, 'ar')::text AS language
FROM invitations i JOIN players p ON p.id = i.player_id JOIN users g ON g.id = p.guardian_id
WHERE i.id = @invitation_id AND g.id = @user_id AND g.phone IS NOT NULL AND g.suspended_at IS NULL AND i.shown_to_guardian AND i.starts_at > now()
  AND @kind::text = (SELECT n.kind FROM notifications n WHERE n.user_id = g.id AND n.invitation_id = i.id AND n.texted ORDER BY n.id DESC LIMIT 1)
  AND CASE WHEN @kind::text = 'invitation_cancelled' THEN i.state = 'cancelled' AND i.ended_by <> 'guardian'
      ELSE i.state = 'awaiting_guardian' AND is_family(g.id, p.guardian_id, p.player_user_id) END;

-- name: LiveInvitation :one
SELECT EXISTS (SELECT 1 FROM invitations WHERE coach_id = @coach_id AND player_id = @player_id AND over_at IS NULL AND starts_at > now()
    AND state IN ('awaiting_club', 'awaiting_guardian', 'accepted'));
