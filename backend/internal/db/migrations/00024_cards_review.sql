-- +goose Up

-- An account that was shut out of the cards, or that a family blocked, leaves a mark when it is erased.
-- The next one on that phone starts shut out, until a reviewer lets it in.
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused', 'reported', 'minor', 'shut_out'));

-- Whether a message to the phone really went out for it, and not only together with a newer one.
ALTER TABLE notifications ADD COLUMN texted boolean NOT NULL DEFAULT false;
UPDATE notifications SET texted = true WHERE text_queued_at IS NOT NULL;

-- Going back below 20 and up again forgets this for the texts of 23.
UPDATE consent_texts SET marketing = true WHERE kind IN ('show_profile', 'show_own_profile') AND version = 5;

-- +goose StatementBegin
-- Somebody shut out doesn't get in through the account of a child they answer for either.
CREATE OR REPLACE FUNCTION cards_access(viewer uuid, adults_need_check boolean) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT CASE
            WHEN u.suspended_at IS NOT NULL OR u.erased_at IS NOT NULL OR u.may_see_cards = false
              OR EXISTS (SELECT 1 FROM player_accounts a JOIN users g ON g.id = a.guardian_id WHERE a.id = u.id AND g.may_see_cards = false)
              OR account_state(u.id) NOT IN ('open', 'not_player') THEN 'shut'
            WHEN NOT adults_need_check OR u.may_see_cards THEN 'open'
            WHEN EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = u.id AND a.guardian_id <> a.id) THEN 'open'
            WHEN u.verified_at IS NOT NULL AND EXISTS (SELECT 1 FROM mandates m
                WHERE m.user_id = u.id AND m.revoked_at IS NULL AND m.valid_until > now()) THEN 'open'
            ELSE 'needs_check' END
        FROM users u WHERE u.id = viewer), 'shut')
$$;
-- +goose StatementEnd

-- +goose Down
ALTER TABLE notifications DROP COLUMN texted;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cards_access(viewer uuid, adults_need_check boolean) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT CASE
            WHEN u.suspended_at IS NOT NULL OR u.erased_at IS NOT NULL OR u.may_see_cards = false
              OR account_state(u.id) NOT IN ('open', 'not_player') THEN 'shut'
            WHEN NOT adults_need_check OR u.may_see_cards THEN 'open'
            WHEN EXISTS (SELECT 1 FROM player_accounts a WHERE a.id = u.id AND a.guardian_id <> a.id) THEN 'open'
            WHEN u.verified_at IS NOT NULL AND EXISTS (SELECT 1 FROM mandates m
                WHERE m.user_id = u.id AND m.revoked_at IS NULL AND m.valid_until > now()) THEN 'open'
            ELSE 'needs_check' END
        FROM users u WHERE u.id = viewer), 'shut')
$$;
-- +goose StatementEnd
DELETE FROM phone_marks WHERE kind = 'shut_out';
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused', 'reported', 'minor'));
