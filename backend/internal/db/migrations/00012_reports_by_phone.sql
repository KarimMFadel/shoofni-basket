-- +goose Up

-- reported: a report from this phone, which outlives an account that is made, used and erased again.
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused', 'reported'));
-- A guardian never handles a report of their own child.
UPDATE reports r SET involved = r.involved || g.id FROM users g
WHERE NOT g.id = ANY(r.involved) AND (g.id = (SELECT a.guardian_id FROM player_accounts a WHERE a.id = r.reporter_id)
    OR g.phone = (SELECT q.guardian_phone FROM guardian_requests q WHERE q.account_id = r.reporter_id));
-- Cards that a refusal hid without sending them back to the reviewer.
UPDATE players SET status = 'in_review' WHERE status = 'published' AND call_needed(id);

-- +goose Down
DELETE FROM phone_marks WHERE kind = 'reported';
ALTER TABLE phone_marks DROP CONSTRAINT phone_marks_kind_check;
ALTER TABLE phone_marks ADD CONSTRAINT phone_marks_kind_check CHECK (kind IN ('asked', 'asked_by', 'declined', 'declined_pair',
    'not_my_child', 'code_signup', 'code_shared', 'code_sent', 'code_after_no', 'code_pair', 'suspended', 'refused'));
