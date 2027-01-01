-- name: CardsAccess :one
SELECT cards_access(@viewer, @adults_need_check)::text;

-- name: CardsAccessAmong :many
SELECT id, cards_access(id, @adults_need_check)::text AS access FROM users WHERE id = ANY(@ids::uuid[]);

-- name: AdultsToCheck :many
-- Whoever waits longest first.
SELECT * FROM users WHERE may_see_cards IS NULL AND NOT is_reviewer AND suspended_at IS NULL AND erased_at IS NULL
  AND cards_access(id, @adults_need_check) = 'needs_check' ORDER BY id LIMIT 100;

-- name: AllowCards :exec
-- A player under 18 needs no reviewer, and a yes given now must not last beyond the 18th birthday.
UPDATE users u SET may_see_cards = CASE WHEN NOT @allow::bool THEN false
    WHEN NOT EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = u.id AND a.guardian_id IS DISTINCT FROM a.id) THEN true END
WHERE u.id = @id;

-- name: ForgetCardsYes :exec
-- An adult turned out to be a child. A no stays.
UPDATE users SET may_see_cards = NULL WHERE id = $1 AND may_see_cards;

-- name: SearchCards :many
-- The plain conditions spare the rule most players. A height that isn't known stays in, as in a coach's need.
SELECT sqlc.embed(p), (SELECT count(*) FROM videos v WHERE v.player_id = p.id AND v.status = 'approved')::int AS clips,
    (SELECT coalesce(sum(v.duration_ms), 0) FROM videos v WHERE v.player_id = p.id AND v.status = 'approved')::int AS clips_ms,
    is_family(@viewer, p.guardian_id, p.player_user_id)::bool AS mine
FROM players p
WHERE p.status = 'published'
  AND (sqlc.narg('before')::uuid IS NULL OR p.id < sqlc.narg('before'))
  AND (@category::text = '' OR p.category = @category)
  AND (NOT @only_own::bool OR @viewer IN (p.guardian_id, p.player_user_id))
  AND (@position::text = '' OR plays(p.position, p.other_positions, @position))
  AND age_today(p.birth_date) BETWEEN @min_age::int AND @max_age::int
  AND (@min_height_cm::int = 0 OR p.height_cm IS NULL OR p.height_cm >= @min_height_cm)
  AND (@governorate::text = '' OR p.governorate = @governorate)
  AND (@hand::text = '' OR p.dominant_hand = @hand)
  AND (@name::text = '' OR strpos(plain_name(p.first_name), plain_name(@name)) > 0)
  AND viewer_sees_player(@viewer, p.id, @adults_need_check)
ORDER BY p.id DESC LIMIT @most;

-- name: WasShutOut :one
-- Whether a reviewer shut somebody out, or a family blocked them or a club they acted for then.
SELECT (EXISTS (SELECT 1 FROM users u WHERE u.id = @id AND u.may_see_cards = false)
    OR EXISTS (SELECT 1 FROM blocks b WHERE b.coach_id = @id
        OR EXISTS (SELECT 1 FROM mandates m WHERE m.user_id = @id AND m.club_id = b.club_id
                   AND m.valid_until > b.created_at AND (m.revoked_at IS NULL OR m.revoked_at > b.created_at))))::bool;

-- name: HowSeen :one
-- In which ways somebody sees a card right now. A coach whose need fits sees more of it.
SELECT viewer_sees_player(@viewer, p.id, @adults_need_check)::bool AS as_viewer,
    EXISTS (SELECT 1 FROM needs n WHERE n.coach_id = @viewer AND need_shows_player(n.id, p.id)) AS as_coach,
    is_family(@viewer, p.guardian_id, p.player_user_id)::bool AS as_family
FROM players p WHERE p.id = @player;

-- name: SocialShown :one
SELECT social_shown(@player)::bool;

-- name: CardShownTo :one
SELECT card_shown_to(@player)::text;

-- name: OtherCardsToday :one
-- Opened since midnight in Egypt, without this one.
SELECT count(*)::int FROM card_views
WHERE viewer_id = @viewer_id AND day = (now() AT TIME ZONE 'Africa/Cairo')::date AND player_id <> @player_id AND opened;

-- name: SaveCardView :exec
INSERT INTO card_views (viewer_id, player_id, day) VALUES ($1, $2, (now() AT TIME ZONE 'Africa/Cairo')::date)
ON CONFLICT (viewer_id, day, player_id) DO UPDATE SET at = now(), opened = true;

-- name: SavePhotoViews :exec
INSERT INTO card_views (viewer_id, player_id, day, opened)
SELECT @viewer_id, unnest(@player_ids::uuid[]), (now() AT TIME ZONE 'Africa/Cairo')::date, false
ON CONFLICT (viewer_id, day, player_id) DO UPDATE SET at = CASE WHEN card_views.opened THEN card_views.at ELSE now() END; -- the time it was opened stays

-- name: CardViewsFor :many
SELECT * FROM card_views WHERE @id::uuid IN (viewer_id, player_id) ORDER BY at DESC LIMIT 200;

-- name: DeleteOldCardViews :exec
DELETE FROM card_views WHERE at < now() - make_interval(days => @days::int);
