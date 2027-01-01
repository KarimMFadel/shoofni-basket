-- +goose Up

-- Where the player played, as they say it: a list of {name, from_year, to_year, team, achievements}.
-- No to_year means still there.
ALTER TABLE players ADD COLUMN clubs jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(clubs) = 'array');

-- The text names the clubs now. Version 2 was never read by a real family, so a yes to it counts
-- like the oldest one, for coaches only, and nobody is asked twice once there are real ones.
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days) VALUES
('show_profile', 3,
 'مسودة للتجربة: موافق إن بطاقة اللاعب وصورته وفيديوهاته، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء أمورهم، مش المدربين بس. اللي مالوش حساب مش هيشوفهم. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة والأندية اللي لعب فيها، ومنها ناديه الحالي لو اتكتب، وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد ولا اسمي. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا.',
 'Trial draft: I agree that the player''s card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and their guardians, not only coaches. People without an account can''t see them. The card shows first name, age, position, height, weight, governorate, the clubs the player has played for (including the current one, if it is entered) and playing details. It doesn''t show a phone number, the birth date or my name. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted.', 180),
('show_own_profile', 3,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق إن بطاقتي وصورتي وفيديوهاتي، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء الأمور، مش المدربين بس. اللي مالوش حساب مش هيشوفهم. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة والأندية اللي لعبت فيها، ومنها ناديّ الحالي لو اتكتب، وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا.',
 'Trial draft: I am 18 or older, and I agree that my card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and guardians, not only coaches. People without an account can''t see them. The card shows first name, age, position, height, weight, governorate, the clubs I have played for (including the current one, if it is entered) and playing details. It doesn''t show a phone number or the birth date. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted.', 180)
ON CONFLICT DO NOTHING;
UPDATE consent_texts SET everyone = (version = 3) WHERE kind IN ('show_profile', 'show_own_profile');

INSERT INTO notifications (user_id, kind, player_id)
SELECT c.granted_by, 'new_yes_needed', c.player_id FROM consents c
WHERE c.kind IN ('show_profile', 'show_own_profile') AND c.version = 2 AND c.withdrawn_at IS NULL AND c.expires_at > now();

-- +goose Down
-- The new texts stay, and allow all that version 2 does.
UPDATE consent_texts SET everyone = true WHERE version = 2 AND kind IN ('show_profile', 'show_own_profile');
ALTER TABLE players DROP COLUMN clubs;
