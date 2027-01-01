-- +goose Up

-- When a message to the phone was queued for this notification, if it is one of those a family
-- shouldn't only find inside the site. The older ones get none.
ALTER TABLE notifications ADD COLUMN text_queued_at timestamptz;
UPDATE notifications SET text_queued_at = created_at WHERE kind IN ('invitation_received', 'invitation_changed', 'invitation_cancelled');
CREATE INDEX ON notifications (created_at) WHERE text_queued_at IS NULL AND kind IN ('invitation_received', 'invitation_changed', 'invitation_cancelled');

-- +goose Down
ALTER TABLE notifications DROP COLUMN text_queued_at;
