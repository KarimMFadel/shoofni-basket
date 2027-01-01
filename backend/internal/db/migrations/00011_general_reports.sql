-- +goose Up

-- A report about anything, with a note and nothing it is tied to.
ALTER TABLE reports DROP CONSTRAINT reports_about_check;
ALTER TABLE reports ADD CONSTRAINT reports_about_check CHECK (about IN ('coach', 'officer', 'guardian', 'player_card', 'invitation', 'general'));

-- +goose Down
-- The program before this one shows them as a problem with an invitation that is gone.
UPDATE reports SET about = 'invitation' WHERE about = 'general';
ALTER TABLE reports DROP CONSTRAINT reports_about_check;
ALTER TABLE reports ADD CONSTRAINT reports_about_check CHECK (about IN ('coach', 'officer', 'guardian', 'player_card', 'invitation'));
