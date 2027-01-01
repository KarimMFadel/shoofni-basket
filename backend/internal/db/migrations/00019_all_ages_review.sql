-- +goose Up

-- Findings of the review of sign-up for all ages.

-- +goose StatementBegin
-- The one rule for "my player": the guardian whose approval counts, or the player while the account
-- is open. A guardian's part in a player's own account ends at 18, and doesn't begin while a
-- reviewer still has to decide about it.
CREATE OR REPLACE FUNCTION is_family(who uuid, guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN who = player_user THEN account_state(who) = 'open'
                ELSE who = guardian AND (player_user IS NULL OR age_today(birth_of(player_user)) < 18
                    AND EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = player_user AND a.guardian_id = who AND a.held = '{}')) END
$$;

-- The family's live yes to showing this card, from whoever may give it at this age.
CREATE OR REPLACE FUNCTION card_is_agreed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
             AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
        WHERE p.id = player
          AND CASE WHEN p.player_user_id IS NULL THEN age_today(p.birth_date) < 18
              ELSE account_state(p.player_user_id) = 'open'
               AND EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = p.player_user_id AND a.guardian_id = p.guardian_id) END)
$$;

-- The yes to the account ran out that many days ago and nobody renewed it. Never an adult who still
-- answers for a player under 18. After 18 the days count from the birthday at the earliest.
CREATE FUNCTION account_long_ended(account uuid, days int) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT a.guardian_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM consents c WHERE c.account_id = a.id AND c.withdrawn_at IS NULL AND c.expires_at > now() - make_interval(days => account_long_ended.days))
       AND CASE WHEN a.guardian_id = a.id
           THEN NOT EXISTS (SELECT 1 FROM player_accounts o WHERE o.guardian_id = a.id AND o.id <> a.id AND age_today(birth_of(o.id)) < 18)
           ELSE age_today(birth_of(a.id)) < 18 OR birth_of(a.id) + interval '18 years' < now() - make_interval(days => account_long_ended.days) END
    FROM player_accounts a WHERE a.id = account
$$;

-- Until when an account waits for a guardian. A player who turns 18 meanwhile answers alone, and
-- gets as many days for it as one whose guardian's part ended at 18.
CREATE FUNCTION waits_until(request guardian_requests, days int) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN age_today(birth_of(request.account_id)) < 18 THEN request.expires_at
        ELSE greatest(request.expires_at, birth_of(request.account_id) + interval '18 years' + make_interval(days => days)) END
$$;
-- +goose StatementEnd

-- Accounts that wait and have no request, left by going back to an older program and forward again,
-- would wait for ever. The player gives the guardian's phone, and the links are made then.
INSERT INTO guardian_requests (account_id, guardian_phone, language, sent_hash, shared_hash, expires_at)
SELECT a.id, '', coalesce(u.language, 'ar'), sha256(uuid_send(gen_random_uuid())), sha256(uuid_send(gen_random_uuid())), now() + interval '30 days'
FROM player_accounts a JOIN users u ON u.id = a.id
WHERE a.guardian_id IS NULL AND u.phone IS NOT NULL AND NOT EXISTS (SELECT 1 FROM guardian_requests r WHERE r.account_id = a.id);

-- +goose Down
DROP FUNCTION account_long_ended, waits_until;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION is_family(who uuid, guardian uuid, player_user uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN who = player_user THEN account_state(who) = 'open'
                ELSE who = guardian AND (player_user IS NULL OR age_today(birth_of(player_user)) < 18) END
$$;
CREATE OR REPLACE FUNCTION card_is_agreed(player uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        JOIN users g ON g.id = p.guardian_id AND g.suspended_at IS NULL
        JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
             AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
        WHERE p.id = player
          AND CASE WHEN p.player_user_id IS NULL THEN age_today(p.birth_date) < 18 ELSE account_state(p.player_user_id) = 'open' END)
$$;
-- +goose StatementEnd
