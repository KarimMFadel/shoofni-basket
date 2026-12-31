-- +goose Up
-- The server's date changes two or three hours after Egypt's, so birthdays were late.
-- age(birth_date) inside the function now counts to today in Egypt.
ALTER FUNCTION need_shows_player SET timezone = 'Africa/Cairo';

-- +goose Down
ALTER FUNCTION need_shows_player RESET timezone;
