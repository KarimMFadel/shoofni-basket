-- +goose Up

-- Everyone with an open account sees the cards whose family said yes to that.

ALTER TABLE players ADD COLUMN weight_kg int CHECK (weight_kg BETWEEN 10 AND 250);

-- What a reviewer said about this account and the cards of others: null is nothing yet, which is
-- enough for a verified coach or officer and for a player under 18. False shuts anyone out.
ALTER TABLE users ADD COLUMN may_see_cards boolean;

-- Which cards an account opened on which day, so "who saw it" has an answer and a day has a limit. Ids only.
CREATE TABLE card_views (
    viewer_id uuid NOT NULL,
    player_id uuid NOT NULL,
    day       date NOT NULL,
    at        timestamptz NOT NULL DEFAULT now(), -- the last time that day
    PRIMARY KEY (viewer_id, day, player_id)
);
CREATE INDEX ON card_views (player_id);
CREATE INDEX ON card_views (at);

-- everyone: the text says that everyone with an account sees the card. A yes to an older text is
-- a yes to coaches only.
ALTER TABLE consent_texts ADD COLUMN everyone boolean NOT NULL DEFAULT false;
-- Drafts, like the others. They may be here already, from before a Down.
INSERT INTO consent_texts (kind, version, body_ar, body_en, valid_days) VALUES
('show_profile', 2,
 'مسودة للتجربة: موافق إن بطاقة اللاعب وصورته وفيديوهاته، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء أمورهم، مش المدربين بس. اللي مالوش حساب مش هيشوفهم. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد ولا اسمي. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا.',
 'Trial draft: I agree that the player''s card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and their guardians, not only coaches. People without an account can''t see them. The card shows first name, age, position, height, weight, governorate and playing details. It doesn''t show a phone number, the birth date or my name. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted.', 180),
('show_own_profile', 2,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق إن بطاقتي وصورتي وفيديوهاتي، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء الأمور، مش المدربين بس. اللي مالوش حساب مش هيشوفهم. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا.',
 'Trial draft: I am 18 or older, and I agree that my card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and guardians, not only coaches. People without an account can''t see them. The card shows first name, age, position, height, weight, governorate and playing details. It doesn''t show a phone number or the birth date. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted.', 180),
('open_account', 2,
 'مسودة للتجربة: أنا ولي أمر اللاعب، وموافق إنه يفتح حساب باسمه وتاريخ ميلاده ورقم تليفونه، ويجهّز بطاقته وصورته وفيديوهاته. البطاقة والصورة والفيديوهات بتتحفظ عندكم والمراجع بيشوفها. محدش غير المراجع هيشوف حاجة غير لما أوافق موافقة تانية. أقدر أسحب الموافقة في أي وقت، ووقتها الحساب يتقفل والبطاقة والصورة والفيديوهات يتمسحوا.',
 'Draft for the trial: I am the player''s guardian, and I agree that they open an account with their name, birth date and phone number, and prepare their card, photo and videos. You keep the card, photo and videos, and your reviewer sees them. Nobody except the reviewer sees anything until I agree a second time. I can withdraw this agreement at any time; the account is then closed, and the card, photo and videos are erased.', 365),
('open_own_account', 2,
 'مسودة للتجربة: عندي 18 سنة أو أكتر، وموافق أفتح حساب باسمي وتاريخ ميلادي ورقم تليفوني، وأجهّز بطاقتي وصورتي وفيديوهاتي. البطاقة والصورة والفيديوهات بتتحفظ عندكم والمراجع بيشوفها. محدش غير المراجع هيشوف حاجة غير لما أوافق موافقة تانية. أقدر أمسح الحساب في أي وقت، ووقتها البطاقة والصورة والفيديوهات يتمسحوا.',
 'Draft for the trial: I am 18 or older, and I agree to open an account with my name, birth date and phone number, and to prepare my card, photo and videos. You keep the card, photo and videos, and your reviewer sees them. Nobody except the reviewer sees anything until I agree a second time. I can delete the account at any time; the card, photo and videos are then erased.', 365)
ON CONFLICT DO NOTHING;
UPDATE consent_texts SET everyone = true WHERE kind IN ('show_profile', 'show_own_profile') AND version = 2;

-- Whoever said yes to the old text is asked for the new one.
INSERT INTO notifications (user_id, kind, player_id)
SELECT c.granted_by, 'new_yes_needed', c.player_id FROM consents c
WHERE c.kind IN ('show_profile', 'show_own_profile') AND c.version = 1 AND c.withdrawn_at IS NULL AND c.expires_at > now();

-- +goose StatementBegin

-- Arabic names are typed with and without the hamza, and with either last letter.
CREATE FUNCTION plain_name(name text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT translate(lower(trim(name)), 'أإآةى', 'اااهي')
$$;

-- Whether an account may see other families' cards: 'open', 'needs_check' (an adult waits for a
-- reviewer) or 'shut'. Players of 18 and over, guardians and everyone else who isn't a player
-- under 18 is an adult here.
CREATE FUNCTION cards_access(viewer uuid, adults_need_check boolean) RETURNS text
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

-- A family's block covers the person in every role: as a coach or officer of a blocked club, and
-- through the account of a child they answer for.
CREATE FUNCTION is_shut_out(guardian uuid, viewer uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM blocks b
        JOIN (SELECT viewer UNION SELECT a.guardian_id FROM player_accounts a WHERE a.id = viewer) person (id) ON true
        WHERE b.guardian_id = guardian
          AND (b.coach_id = person.id
            OR EXISTS (SELECT 1 FROM mandates m
                       WHERE m.user_id = person.id AND m.club_id = b.club_id
                         AND m.valid_until > b.created_at AND (m.revoked_at IS NULL OR m.revoked_at > b.created_at))))
$$;

-- Who a card is shown to: 'nobody', 'coaches' (an older yes) or 'everyone' with an open account.
CREATE FUNCTION card_shown_to(player uuid) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN NOT player_is_visible(player) THEN 'nobody'
        WHEN EXISTS (
            SELECT 1 FROM players p
            JOIN consents c ON c.player_id = p.id AND c.granted_by = p.guardian_id AND c.withdrawn_at IS NULL AND c.expires_at > now()
                 AND c.kind = CASE WHEN p.player_user_id = p.guardian_id THEN 'show_own_profile' ELSE 'show_profile' END
            JOIN consent_texts t ON t.kind = c.kind AND t.version = c.version AND t.everyone
            WHERE p.id = player) THEN 'everyone'
        ELSE 'coaches' END
$$;

-- The one rule for seeing a card outside a coach's need: search, a single card, clips and photos.
CREATE FUNCTION viewer_sees_player(viewer uuid, player uuid, adults_need_check boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM players p
        WHERE p.id = player AND card_shown_to(p.id) = 'everyone'
          AND (is_family(viewer, p.guardian_id, p.player_user_id)
            OR cards_access(viewer, adults_need_check) = 'open' AND NOT is_shut_out(p.guardian_id, viewer)))
$$;
-- +goose StatementEnd

-- +goose Down
-- The new texts and the yeses to them stay: they allow more than the older program does.
DROP FUNCTION viewer_sees_player, card_shown_to, is_shut_out, cards_access, plain_name;
ALTER TABLE consent_texts DROP COLUMN everyone;
DROP TABLE card_views;
ALTER TABLE users DROP COLUMN may_see_cards;
ALTER TABLE players DROP COLUMN weight_kg;
