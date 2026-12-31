-- +goose Up
ALTER TABLE needs ADD COLUMN reminded_at timestamptz;
ALTER TABLE notifications ADD COLUMN need_id uuid REFERENCES needs ON DELETE SET NULL;

-- +goose Down
ALTER TABLE notifications DROP COLUMN need_id;
ALTER TABLE needs DROP COLUMN reminded_at;
