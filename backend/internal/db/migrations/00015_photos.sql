-- +goose Up

-- One photo of a player at a time, and a newer one that waits for the reviewer meanwhile.
-- uploading: its files are on their way to storage. rejected: only the reason is left.
CREATE TABLE photos (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    player_id  uuid NOT NULL REFERENCES players ON DELETE CASCADE,
    status     text NOT NULL CHECK (status IN ('uploading', 'in_review', 'approved', 'rejected')),
    reason     text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON photos (player_id);
CREATE UNIQUE INDEX one_photo ON photos (player_id, status) WHERE status <> 'uploading';
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON photos FOR EACH ROW EXECUTE FUNCTION write_audit();

-- Who was given the link to a photo in a list, without opening the card. These don't count
-- against the limit of a day.
ALTER TABLE card_views ADD COLUMN opened boolean NOT NULL DEFAULT true;

-- +goose Down
DELETE FROM card_views WHERE NOT opened;
ALTER TABLE card_views DROP COLUMN opened;
DROP TABLE photos;
