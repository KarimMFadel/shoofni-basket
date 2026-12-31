-- +goose Up
-- Empty until the person chooses, so the screen keeps the language of the device.
ALTER TABLE users ADD COLUMN language text CHECK (language IN ('ar', 'en'));

-- One version is the same promise in both languages: changing either makes a new version.
ALTER TABLE consent_texts RENAME COLUMN body TO body_ar;
ALTER TABLE consent_texts ADD COLUMN body_en text;
-- Drafts, like the Arabic ones. The real wording comes from the lawyer.
UPDATE consent_texts SET body_en = CASE kind
    WHEN 'show_profile' THEN 'Draft for the trial: I agree that the player''s card and video are shown to verified coaches whose need fits the player. I can withdraw this agreement at any time; the card is then hidden and the video is erased.'
    WHEN 'ask_previous_club' THEN 'Draft for the trial: I agree that the coach may ask about the player at their previous club.'
END;
ALTER TABLE consent_texts ALTER COLUMN body_en SET NOT NULL;

-- The language the guardian read. Every yes before this was given to the Arabic text.
ALTER TABLE consents ADD COLUMN language text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en'));
ALTER TABLE consents ALTER COLUMN language DROP DEFAULT;

-- +goose Down
ALTER TABLE consents DROP COLUMN language;
ALTER TABLE consent_texts DROP COLUMN body_en;
ALTER TABLE consent_texts RENAME COLUMN body_ar TO body;
ALTER TABLE users DROP COLUMN language;
