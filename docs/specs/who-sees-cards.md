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
- First name, age in years, category, positions, height, weight, hand, registration status, governorate, experience, strengths, clubs played for, approved photo, approved clips.
- Never: phone, family name, birth date, guardian, who signed up how, reviewer's notes, invitations, travel and training days. The last two say where a child is and when, so only a coach whose need shows the player gets them, as today.
- Free text was written for coaches: the reviewer's check must look for phones, schools, addresses and social accounts, and the form says so. Social names have their own place, below.
- Photo and clip links: 5 minutes, logged for every viewer as today. No download button.
- Search: signed in only, in pages, with a limit per account and day on cards opened (default 200), and an alarm in the log. No count of all players, no export.
- Responses may not be cached or indexed (`noindex`, no link previews with a child's data).

## Consent
- New version of `show_profile`, Arabic and English, one for the guardian and one for the adult player. It must say plainly that everyone with an open account on the site sees the card and clips, other players included, not only coaches; that visitors without an account don't; and that it can be withdrawn at any time.
- `open_account`: "no coach sees anything until I agree a second time" becomes "nobody else sees anything until I agree a second time". New version.
- Asking the previous club stays a separate consent, for coaches only.
- Draft words, still "مسودة للتجربة / trial draft" until the lawyer reads them:

`show_profile`, guardian (under 18)
> مسودة للتجربة: موافق إن بطاقة اللاعب وصورته وفيديوهاته، بعد ما المراجع يوافق عليهم، يشوفهم أي حد عنده حساب مفتوح على الموقع، يعني المدربين واللاعيبة التانيين وأولياء أمورهم، مش المدربين بس. اللي مالوش حساب مش هيشوفهم على الموقع. وموافق كمان إن الموقع يستخدم الصورة والفيديوهات وبيانات البطاقة في التسويق له، زي صفحاته على السوشيال ميديا وإعلاناته، ومن غير مقابل مادي، ووقتها أي حد ممكن يشوفهم حتى من غير حساب. التسويق مفيهوش رقم تليفون ولا تاريخ الميلاد ولا النادي الحالي. البطاقة فيها الاسم الأول والسن والمركز والطول والوزن والمحافظة والأندية اللي لعب فيها، ومنها ناديه الحالي لو اتكتب، وبيانات اللعب، ومفيهاش رقم تليفون ولا تاريخ الميلاد ولا اسمي. أقدر أسحب الموافقة في أي وقت، ووقتها البطاقة تختفي والصورة والفيديوهات يتمسحوا، والموقع يوقّف استخدامهم في التسويق ويشيلهم من صفحاته. اللي ناس تانية نسخته قبلها مش هنقدر نرجّعه.

> Trial draft: I agree that the player's card, photo and videos, once our reviewer has approved them, can be seen by anyone with an open account on the site. That means coaches, other players and their guardians, not only coaches. People without an account can't see them on the site. I also agree that the site may use the photo, videos and card details to market itself, such as on its social media pages and in its advertisements, without payment, where anyone may see them, also without an account. Marketing never includes a phone number, the birth date or the current club. The card shows first name, age, position, height, weight, governorate, the clubs the player has played for (including the current one, if it is entered) and playing details. It doesn't show a phone number, the birth date or my name. I can withdraw this at any time. The card is then hidden, and the photo and videos are deleted. The site stops using them in marketing and takes them off its own pages. What others copied before that can't be taken back.

`show_profile`, adult player: the same, with "بطاقتي وصورتي وفيديوهاتي" / "my card, photo and videos", "لعبت فيها" and "ناديّ الحالي" / "I have played for", "المدربين واللاعيبة التانيين وأولياء الأمور" / "coaches, other players and guardians", and no "ولا اسمي" / "or my name". The adult text leaves "ولا النادي الحالي" / "or the current club" out of the marketing sentence, because the terms promise that only under 18.

`open_account`, both: the sentence about coaches becomes "محدش غير المراجع هيشوف حاجة غير لما أوافق موافقة تانية" / "Nobody except the reviewer sees anything until I agree a second time".

- After an update, a guardian with an old yes is asked for the new one. Until then the card stays with coaches only.
- Every page that promises "only coaches": the guardian's page, home, the card's own page, the privacy policy and terms.

## Accepting the terms, and marketing (Karim, 2027-01-01 23:16 and 23:34 Cairo)
Karim's choice: the permission to use uploads in marketing the site is part of the terms for everyone, with no tick of its own. Under 18 the guardian accepts the terms, not the player. Claude had suggested a separate tick for children, and the lawyer hasn't answered yet.
- **Who accepts, and where:** an adult player, coach or club officer when they sign up or first sign in; a guardian on the approval page, before the code; a player under 18 accepts nothing and reads that their guardian does. Nobody uses an account without it.
- **One tick**, never ticked beforehand, for the consent text and the terms together, with a link to the terms. Right beside it, in normal size and not only behind the link: "الشروط بتسمح لنا نستخدم الصور والفيديوهات وبيانات البطاقة في التسويق للموقع." / "The terms let us use the photos, videos and card details to market the site." For coaches and officers the tick is for the terms alone.
- **Kept:** person, terms version, language and time. Terms get a version number, and the accepted text stays readable. A new version is asked for at the next sign-in. Until then the person can still read the terms, withdraw, delete the account, report and sign out.
- **Turning 18:** the guardian's acceptance ends, and the player accepts for themselves with their own yes.
- **When marketing is allowed:** only while the live terms were accepted by the right person, and there is a live yes to a `show_profile` text that names marketing, and the card is published. One function answers it. An older yes keeps the card as visible as it was and allows no marketing.
- **Objecting to marketing alone:** the privacy policy lets anyone object to one use. A reviewer can record a "no marketing" for one player on the family's or adult player's request. The card stays visible, and the function above answers no. No page says that withdrawing everything is the only way.
- **Not built now:** any export or posting. Before the first use: a list of what was used where, so that a withdrawal can be followed, and a person who checks each item. Real people's pictures still wait for Karim's explicit word.
- The line in the terms and privacy policy that says marketing hasn't started changes only when Karim starts it. Its reason must stay true: once both parts are built, it says that we ask for both and haven't begun.

**Tested:** no account opens without an acceptance, also when the client skips it; a player under 18 can't accept in the guardian's place; the version and language are kept; a new version asks again and still lets a person leave; marketing is refused for an old yes, old terms, a withdrawal, a hidden card, a recorded "no marketing" and a birthday at 18.

## The photo (Karim, 2027-01-01 22:56 Cairo)
- One, optional. It can be added only once the account is open, so never before the guardian's first yes. A card without one shows a plain drawing, not a gap or a warning.
- Shown only after a reviewer approves it, and a new photo waits for review too; the old one stays until then. Refuse it if it shows another person, a school name, an address, a phone or unsuitable clothing.
- The server re-encodes it and drops hidden data such as place and time. Same access rule as clips. Never in a visitor's page or a link preview.
- Erased when consent is withdrawn or the account goes. The guardian can remove it alone at any time.
- The photo isn't covered by a yes to an older text.

## Clubs played for (Karim, 2027-01-01 23:07 Cairo)
- Entered by the player or guardian, optional: club name, from year, to year, team or age group, achievements. Said by the player and not checked by us, and the page says so.
- An entry without an end year means "still there", so it tells everyone with an account where a child trains. (default) Under 18, the form says next to it: "ناديك الحالي هيظهر لكل اللي عندهم حساب. تقدر تسيبه فاضي." / "Your current club will be shown to everyone with an account. You can leave it out." Leaving it out is never held against the player.
- No branch, address, training days or times, and no names of coaches or team mates. The reviewer's check covers the achievements text and every later change to the list.
- Not a reference: asking a previous club still needs its own consent.

## The six skills (Karim, same message)
Shooting, defence, fitness, speed, game intelligence, potential. Their places show on the player's page, empty, with words such as "لسه ما اتقيّمتش" / "Not rated yet". Nobody can write them in this version, and the server stores and returns no values for them. No total and no score out of 100. Before the first real rating: who rates, how, who may see it, and a consent text that names ratings. Today's text doesn't cover them.

## Social media names (Karim, 2027-01-01 23:52 Cairo: optional, for every age)
- Optional, in their own fields: the account name on a known network, never free text or any link. The page builds the link itself.
- **Adult player:** shown to whoever may see the card, only under a live yes to version 5 of `show_own_profile`. Version 5 is version 4 with one sentence before "ومفيهاش رقم تليفون" / before "It doesn't show a phone number":
  > وفيها كمان أسماء حساباتي على السوشيال ميديا لو كتبتها، وأي حد بيشوف البطاقة يقدر يوصل لي منها بره الموقع.

  > It also shows my social media account names, if I enter them, and anyone who sees the card can reach me there, outside the site.

  The marketing sentence ends "ولا تاريخ الميلاد ولا حسابات السوشيال ميديا" / "a phone number, the birth date or social media names".
- A yes to version 4 stays good for everything else. Only a player who enters a name is asked for version 5. Until then the form says that the names aren't shown yet.
- **Under 18:** the same, shown under the guardian's live yes to version 5 of `show_profile`. Version 5 is version 4 with the same change to the marketing sentence, and with this before "ومفيهاش رقم تليفون" / before "It doesn't show a phone number":
  > وفيها كمان أسماء حسابات اللاعب على السوشيال ميديا لو اتكتبت، وأي حد بيشوف البطاقة يقدر يكلّم اللاعب منها على طول بره الموقع، من غير ما يعدّي عليّ.

  > It also shows the player's social media account names, if they are entered, and anyone who sees the card can write to the player there directly, outside the site, without going through me.

  Player or guardian may enter a name. The guardian gets a notification when the player adds or changes one, and can remove it alone. The form says in one line that everyone with an account will see it.
- Turning 18 doesn't show them: the player's own yes does. They go at once when the player removes them, withdraws or is blocked from view, and they are erased with the card. Never in search results, a link preview or marketing.

## Reports and blocks
Any viewer can report a card. The card's side can block a viewer only if they know them, so the reviewer can also shut an account out.

## Not in this step
Filling in the six skills, and measured jump and speed: Karim is still working out how. Height and weight come from the player or guardian. No score out of 100.

## Must be tested
Not signed in, waiting, held, closed and suspended accounts get nothing from any route, clips included; an adult not yet checked gets nothing but their own; old consent means coaches only; withdrawal, block and turning 18 act on the next request; no answer holds a field from the "never" list; the limits hold.
