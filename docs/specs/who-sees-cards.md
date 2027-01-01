# Who sees a player's card

Date: 2027-01-01. Karim's decision: everyone with an account sees the real cards. Coaches see players, and players see each other. Somebody who isn't signed in sees none.
Applies to version 2 of `guardian-approval.md`, as its own commit after it. It replaces that version's test line "adults and children don't see each other's cards".
(default) means Claude's choice, in a setting. Made-up people only still stands.

## The rule
One database function decides it, used by search, a single card, clips and pictures: `viewer_sees_player(viewer, player)`. True when all hold:
1. The viewer is signed in and the account is open. Waiting, held, closed and suspended accounts see nothing but their own.
2. The card is published, as `player_is_visible` says today, with its live consents.
3. That consent is to the new text (below). A yes to the old text still means coaches only, by the old rule.
4. The family or adult player hasn't blocked the viewer. A block covers any account, not just coaches and clubs.
5. (default, on) An adult who isn't a checked coach or club officer was let in by a reviewer: `ADULTS_NEED_CHECK`. This covers adult players, and guardians for cards other than their own family's. Karim has been told about this risk and has not decided. Turning the setting off must need nothing else.

Players under 18 with a guardian's approval see cards without rule 5.
Needs, candidates and invitations stay for verified coaches with a mandate. Seeing a card gives nobody a way to contact the player.

## What the viewer gets
- First name, age in years, category, positions, height, weight, hand, registration status, governorate, experience, strengths, approved photo, approved clips.
- Never: phone, family name, birth date, guardian, who signed up how, reviewer's notes, invitations, travel and training days. The last two say where a child is and when, so only a coach whose need shows the player gets them, as today.
- Free text was written for coaches: the reviewer's check must look for phones, schools, addresses and social accounts, and the form says so.
- Photo and clip links: 5 minutes, logged for every viewer as today. No download button.
- Search: signed in only, in pages, with a limit per account and day on cards opened (default 200), and an alarm in the log. No count of all players, no export.
- Responses may not be cached or indexed (`noindex`, no link previews with a child's data).

## Consent
- New version of `show_profile`, Arabic and English, one for the guardian and one for the adult player. It must say plainly that everyone with an open account on the site sees the card and clips, other players included, not only coaches; that visitors without an account don't; and that it can be withdrawn at any time.
- `open_account`: "no coach sees anything until I agree a second time" becomes "nobody else sees anything until I agree a second time". New version.
- Asking the previous club stays a separate consent, for coaches only.
- Draft words, still "مسودة للتجربة / trial draft" until the lawyer reads them:

`show_profile`, guardian (under 18)
> مسودة للتجربة: موافق إن بطاقة اللاعب وصورته وفيديوهاته، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء أمورهم، مش المدربين بس. اللي مالوش حساب مش هيشوفهم. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد ولا اسمي. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا.

> Trial draft: I agree that the player's card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and their guardians, not only coaches. People without an account can't see them. The card shows first name, age, position, height, weight, governorate and playing details. It doesn't show a phone number, the birth date or my name. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted.

`show_profile`, adult player: the same, with "بطاقتي وصورتي وفيديوهاتي" / "my card, photo and videos", "المدربين واللاعيبة التانيين وأولياء الأمور" / "coaches, other players and guardians", and no "ولا اسمي" / "or my name".

`open_account`, both: the sentence about coaches becomes "محدش غير المراجع هيشوف حاجة غير لما أوافق موافقة تانية" / "Nobody except the reviewer sees anything until I agree a second time".

- After an update, a guardian with an old yes is asked for the new one. Until then the card stays with coaches only.
- Every page that promises "only coaches": the guardian's page, home, the card's own page, the privacy policy and terms.

## The photo (Karim, 2027-01-01 22:56 Cairo)
- One, optional. It can be added only once the account is open, so never before the guardian's first yes. A card without one shows a plain drawing, not a gap or a warning.
- Shown only after a reviewer approves it, and a new photo waits for review too; the old one stays until then. Refuse it if it shows another person, a school name, an address, a phone or unsuitable clothing.
- The server re-encodes it and drops hidden data such as place and time. Same access rule as clips. Never in a visitor's page or a link preview.
- Erased when consent is withdrawn or the account goes. The guardian can remove it alone at any time.
- The photo isn't covered by a yes to an older text.

## Reports and blocks
Any viewer can report a card. The card's side can block a viewer only if they know them, so the reviewer can also shut an account out.

## Not in this step
Jump, speed and skills: entered by our team after a check; Karim is still working out how. No empty places for them on the card either. Height and weight come from the player or guardian. No score out of 100.

## Must be tested
Not signed in, waiting, held, closed and suspended accounts get nothing from any route, clips included; an adult not yet checked gets nothing but their own; old consent means coaches only; withdrawal, block and turning 18 act on the next request; no answer holds a field from the "never" list; the limits hold.
