-- +goose Up

-- Sign-up has no age limit, so a small child's height and weight have to fit.
ALTER TABLE players DROP CONSTRAINT players_height_cm_check, DROP CONSTRAINT players_weight_kg_check,
    ADD CONSTRAINT players_height_cm_check CHECK (height_cm BETWEEN 50 AND 240),
    ADD CONSTRAINT players_weight_kg_check CHECK (weight_kg BETWEEN 2 AND 250);

-- +goose Down
UPDATE players SET height_cm = NULL, height_measured_on = NULL WHERE height_cm < 100;
UPDATE players SET weight_kg = NULL WHERE weight_kg < 10;
ALTER TABLE players DROP CONSTRAINT players_height_cm_check, DROP CONSTRAINT players_weight_kg_check,
    ADD CONSTRAINT players_height_cm_check CHECK (height_cm BETWEEN 100 AND 240),
    ADD CONSTRAINT players_weight_kg_check CHECK (weight_kg BETWEEN 10 AND 250);
