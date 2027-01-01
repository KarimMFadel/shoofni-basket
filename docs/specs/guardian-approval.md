# Player signs up, guardian approves

Date: 2027-01-01 (Cairo). Base: c1448c0. Idea: Youssef's, wanted by Karim.
Items marked (default) are Claude's choices: keep them in settings, Karim may change them.
**Version 2, 2027-01-01 evening: all ages, and no required call. The section "Version 2" at the end wins over everything above it.**
Made-up players only stays in force. No real message is sent: use the development sender.

## Flow
1. The player gives a phone and proves it with a code, then first name, birth date and the guardian's phone. Nothing else is asked or stored yet.
2. The guardian gets a link two ways: a message from us (simulated for now), and a share button so the player sends the same link from their own WhatsApp.
3. The link opens a web page, no app needed. It shows the player's first name and age, who we are, and the consent text. One tap declines. To approve: name, relation, unticked consent box, then a login code sent to the guardian's phone.
4. Approval creates the guardian's account (or uses the one that phone has) and opens the player's. The guardian gets a confirmation message saying how to withdraw.
5. The player fills in the card and clips. Showing it to coaches needs a second, separate yes from the guardian (`show_profile`, as today).
6. The reviewer checks the card and clips before they are published. A call to the guardian is optional (version 2).

## Rules
- Ages: see version 2.
- Guardian phone must differ from the player's. One correction allowed.
- Waiting: 7 days (default), one reminder after 24 hours, at most 3 messages for one request, and 3 in 7 days to one guardian phone whoever asks. Limits per network address as for login codes.
- Declined, cancelled or expired: erase the request and the waiting account at once. Keep only a keyed hash of the guardian phone for 90 days (default) so the same number isn't asked again after a decline. "Not my child" also counts against the sender's phone.
- The answer to the player never tells whether the guardian's phone has an account.
- Token: 32 random bytes, stored hashed, single use, dead after 7 days. Put it after `#` in the link so it stays out of logs. The token alone may only read first name and age, and decline. Approving always needs the code to the guardian's phone, so a player who opens the link can't approve.
- GET changes nothing: WhatsApp opens links to make previews.
- Hold for the reviewer, with the reason: guardian phone belongs to a coach, officer or reviewer; the same guardian phone for more than 4 players; an approval from the same session or device as the player.
- A coach or officer may not be the only approver of a player shown to their own club.

## Who may do what
| | Player | Guardian |
|---|---|---|
| Edit card, add or erase clips, submit | yes, after approval | yes |
| Change birth date or guardian | no, reviewer only | birth date yes |
| Consents: give, withdraw | no | yes |
| Invitations | read only, once the guardian sees them; no phones | decide |
| Share phone, block | no | yes |
| Report a problem | yes | yes |
| Erase the account | yes, guardian is told | yes |

A withdrawal, suspension or erasure of the guardian closes the player's access from the next request. A player's change to a published card sends it back to review and notifies the guardian.

## Backend
- New migration. Suggested: `guardian_requests`; a link from the player's user to the guardian; `players.player_user_id` (unique, nullable). `players` has required columns, so create the card row when the player fills it in, not at approval.
- New consent kind `open_account`, Arabic and English drafts, language recorded as today. Kept separate from `show_profile`.
- `player_is_visible` and `family_agrees` also need the guardian's `verified_at` and a live `open_account` for players who signed up themselves. Existing guardian-made players keep working.
- Today `/auth/code` sends nothing to unknown phones. Sign-up needs a code to a new phone: a separate operation with tighter limits, without revealing whether an account exists.
- A waiting player has a session that may only see, correct, resend or cancel their request. Add an access level for it in `handle`.
- Operations: start sign-up; my request (state, masked guardian phone, next resend time, share link); correct phone; resend; cancel; open by token; decline by token; approve by token plus code; reviewer: held requests, mark guardian checked.
- Sender behind the same kind of interface as `CodeSender`: guardian request, reminder, confirmation. Words in both languages. First name only in the message.
- Hourly job: reminder and expiry. Erasure as in `erasePlayer`.
- Read "my players" and invitations through one rule for both player and guardian, so no query forgets one.

## Website
Sign-up for the player, the waiting page, the guardian's page from the link (this is the one most families see: phone first, works in WhatsApp's own browser), the reviewer's held list and "called the guardian" mark.

## App
Sign-up and waiting screens with the share button, and the player's own view with the rights above. Old installed apps must keep working.

## Must be tested
A player can't approve with the link; a used, expired or declined token does nothing; previews change nothing; each "no" in the table is refused by the API; decline and expiry leave no name, birth date or phone; the card is invisible until both yeses and the call; withdrawal closes everything; limits on messages to one stranger's phone hold across many players.
Then Karim's attack review.

## Open, for the lawyer
Whether asking for name, birth date and guardian phone before the yes is allowed under 15; whether this electronic yes counts as written; whether the mother's yes is enough; how long to keep proof of a yes; what happens at 18.

## Settled with the backend, 2027-01-01 (these win over the text above)
- Token: made from the request's id and a server key, never stored; changes when the phone is corrected; useless once the request is decided or over.
- Two links. A decline from the link we sent counts for that guardian phone whoever asks. A decline from the link the player shares counts only for that player's phone.
- Nothing is stored before the player's own code is right. All sign-up fields go with the code.
- For self-signed players `open_account` is enough to upload clips, so its text says we keep the card and clips and our reviewer sees them. Withdrawing it closes the account and erases them. Withdrawing `show_profile` still hides the card and erases the clips, as its text promises.
- Message limit reached, or the phone declined in the last 90 days: we send nothing, and sign-up goes on with the share link only. The answer is the same in both cases and says nothing about why.
- "Not to the guardian's own club" is for self-signed players. "Checked" is `verified_at`.
- Deleting a self-signed player's card erases the player's account too. The confirmation must say so. The guardian's account stays.
- Dropped: detecting an approval from the player's own device.

## Version 2, 2027-01-01 (Karim's word: all ages, and the WhatsApp approval is enough)
Karim decided the first and third point. The rest is Claude's reading of how to do it; (default) means a setting.

**Ages**
- **No age limit of ours** (Karim, 2027-01-01 23:19 Cairo: open to any age, for sign-up and for what a coach asks for). This replaces the earlier 6 to 60. The server refuses only an impossible birth date: in the future, or more than 100 years ago, with the words "Check the birth date" and no mention of an allowed age.
- Under 18: the player signs up, and the guardian approves from the link, as built. Karim's message didn't touch this rule.
- 18 and over: the player signs up alone. No guardian phone, no waiting, no guardian link.
- The form asks the birth date first, without saying which age changes what, and then shows the guardian's phone only if it is needed. The server decides by the date in Egypt and refuses an under 18 without a guardian phone (new error code).

**The adult player**
- Agrees for themselves. They need their own consent texts for the account and for showing the card: today's say "I am the guardian". Same rule: unticked, versioned, both languages, two separate yeses.
- Does everything the guardian column says, for their own card only: consents, invitations, sharing their own phone, blocking, reports, erasing. May have one card and can't add other players.
- Invitations: the coach and club see "18 or over" instead of a guardian. The handover field (who receives the child) is not asked for and not shown.
- A coach's need takes any age, and "all ages" is the first choice. Search the same. A card still passes the reviewer first.

**A child who says 18**
This is the way round the guardian, so:
- Birth date can't be changed by the player after sign-up. Only the reviewer can, with a note in the history.
- If the same phone or browser gave an under 18 date in the last 90 days (keyed hash, as the other marks), an adult sign-up is held for the reviewer, in neutral words.
- The reviewer sees "signed up as an adult" on the card and its clips, and can answer "looks under 18": the card is hidden, its live invitations are cancelled, and the account goes to waiting until a guardian approves, with a corrected birth date. The same operation sends an account with a false guardian back to waiting, which was still open.
- Report reason for coaches and clubs: "looks younger than 18" on an adult's card.

**The call**
- Never required, for publishing or for anything else. `call_needed` stops hiding cards, blocking publication or cancelling invitations. The reviewer may still record a call, and sees if there was one.
- An approval from the player's own phone is no longer held: families share phones. It is shown to the reviewer as a note. Still no guardian session on that device.
- Still held for the reviewer's decision, without a call being required: the guardian's phone belongs to a coach, officer or reviewer (now or before), or already has more than 4 players, or belongs to an adult player. An earlier refusal of the same two phones also still holds.
- A name or birth date changed on a published card still sends it back to review, but no longer cancels an accepted trial by itself, unless the age crosses 18. Change the warnings on the website and in the app to match.

**Turning 18**
On the birthday, by the date in Egypt, the guardian's yes no longer covers the player: the card is hidden and the player is asked to agree for themselves. Then it is an adult account, and the former guardian sees nothing of it any more. A month earlier both get a notice. A card made by a guardian, with no player's account, is hidden, and the guardian is told that the player can sign up.

**Words that must change**
Home page, the guardian's page ("under 18"), age errors, the promise "we call you", "a reviewer calls first" on held pages, the privacy policy and terms, demo data.

**Must be tested**
Under 18 can't get an account without a guardian, whatever the client sends; an adult never meets a guardian step; ages 0, 5, 61 and 100 accepted for sign-up and for needs, with no screen naming a limit; the birthday at 18 by the date in Egypt; the held case after an earlier under 18 date; "looks under 18" closes what it should; a card is published with no call and a coach sees it; a coach's phone as guardian is still held; turning 18 hides the card until the player's own yes; installed 0.5.x apps keep working.
Then Karim's attack review.

**Lawyer, later, as Karim chose**: turning 18, and a child who claims to be 18. Real people's data, real messages and publishing still wait for Karim's explicit word.

**Order (Karim, 2027-01-01 22:36 Cairo):** backend and website now. The app's part of version 2 waits. The new name and look are separate work, not part of this change.

**Who sees cards** is settled in `who-sees-cards.md`: everyone with an open account.
