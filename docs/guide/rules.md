# What works, and the rules the code keeps

[Back to the README](../../README.md)

## What works

1. A guardian adds a player card, agrees to a consent text, and uploads clips.
2. The server measures each clip, makes 720p and 480p copies without location
   or phone data, and erases the original.
3. A reviewer publishes the card and approves the clips.
4. A coach writes a need, sees only the players who fit it, and answers each one:
   trial, question, save or decline.
5. The coach invites the player directly. Under 18 the guardian accepts or declines, and an adult
   answers for themselves. The club's officer and the reviewers are told, and can call it off.

## Rules the code keeps

- A coach needs a checked identity and a current mandate from the club. Both are
  read on every request, so taking one away counts at once, on every device.
- Nobody waits for the club: an invitation goes straight to the family, and a child only reads it.
  Changing the time or place voids the yes and asks again. A yes names the revision it answers.
- A family also gets a message on the phone about a new invitation, a changed place or time, and a cancellation. It holds a
  link and no name, place or time. Like every message it is only written to the log until there is a provider.
- The reviewers get a notice of every invitation, change, answer and cancellation, and read the
  details in `GET /review/invitations`. Nobody checks a place before the family reads it, so the
  pages must tell them to call the club on its official phone.
- The family learns who ended an invitation, never the coach's or the officer's free text.
- Withdrawing the consent hides the card, cancels invitations and erases the videos. A block, a
  suspension and a consent that ran out also take the player off the club's side of an invitation.
- Any age can sign up; only a birth date in the future or over 100 years ago is refused.
  Under 18 the account waits for the guardian, who gets a link in two
  ways: a message from us, and one the player shares. The link reads a first name and an age, and
  declines. Approving always needs a code sent to the guardian's own phone.
- From 18 on, by the date in Egypt, a player signs up without a guardian and agrees to texts of their own:
  `open_own_account`, and then `show_own_profile`. In the database they are their own guardian, so they do all that a
  guardian does, for one card. Nobody hands them over, so their invitations have no `handover`.
- Coaches see a card only with both yeses, for the account and for showing it, and after a reviewer published it. No call is
  needed. A reviewer may record one; another first name, birth date or category on the card clears it. The player under
  18 edits the card and clips, and reads invitations without phones. Consents, answers and blocks are the guardian's.
- A guardian whose approval a reviewer still has to decide about sees no more than the link showed. If they
  leave, the account goes back to wait for another guardian and nothing is erased.
- An adult player can answer for a child. If their own yes runs out, their account stays as long as the child's does,
  and they can still withdraw and erase for the child.
- A phone that gave a birth date under 18 is remembered for `KEEP_DECLINED_DAYS`, also with an error and after the account
  is erased. Signing up as an adult with it waits for a reviewer.
- Adult players, guardians, coaches and officers accept the terms (`terms`, one row for each version) before anything
  else works, and again when there is a new version. A player under 18 accepts nothing. What is left open meanwhile are the ways
  out: withdrawing, deleting, reading and calling off invitations, blocking, reporting and signing out.
- `may_use_in_marketing` is the one answer to whether a player's uploads may be used to market the site. Nothing uses them yet.
- A card that a guardian made is erased `KEEP_ENDED_DAYS` after the 18th birthday.
- The birth date: the guardian may correct it, up to 17. Otherwise only a reviewer, with a note that other reviewers read.
- An adult's sign-up waits for a reviewer if the same phone gave a birth date under 18 in the last 90 days (a keyed hash),
  or the same browser (a cookie), or if the client says so (`under_18_before`).
- `needs-guardian` is a reviewer's answer to an adult who looks under 18, or to a false guardian: the card goes back to a
  draft, its invitations are cancelled, the yeses end, and the account waits up to 30 days until the player names a
  guardian who approves. The clips stay, unseen. Players whom that adult answered for wait too.
- On the 18th birthday the guardian's yes stops counting: the card is hidden and the guardian sees nothing of it any more.
  The account stays shut until the player agrees to `open_own_account`, and the card until `show_own_profile`; then it shows again
  without another review. After 90 days without the first, everything is erased. Both are told a month before. A card that a
  guardian made, without a player's account, is hidden for good.
- An approval waits for a reviewer when the guardian is a reviewer, is or was a coach or officer, has more
  than 4 players, or has a player's account of 18 or over. Until then a new guardian can add no card. A no, or 30 days
  without an answer, erases the player's account, and the guardian's if the approval made it. For 90 days, the next approval
  with either phone waits for a reviewer too. An approval in a browser where any player signed up or is signed in is only noted
  for the reviewer, and signs nobody in there. Nobody publishes a card or clip of their own family. The guardian's own club never finds the player among its needs, and can't invite them.
- Codes to a phone that may be a stranger's are counted by marks that outlive the request: 6 in a day and 12
  in 7 days, apart for the shared link and the link we sent. So that a stranger can't use these up, a player
  who asked for fewer than 2 codes to that guardian in 7 days still gets one, and so does an address that
  signs up for the first time that day, up to 20 in 7 days. After a no, a shared link gets 2 codes for each player
  and 8 in all in 7 days.
- Messages to guardians go out one at a time, at least 30 minutes apart for one phone.
- A player may erase the account also while it is closed. A reviewer can erase an account for somebody who
  can't. The phone of an account that was stopped can't open or approve one for 90 days after that.
- No answer in 7 days, a no, or a cancel erases the player's account at once. A keyed hash of the phones
  stays for 7 days, or 90 after a no, to limit messages. Withdrawing `open_account` erases the account,
  the card and the clips.
- An invitation is over at its start time: nothing can be answered or changed. The shared phone
  goes a day later. Only the club's officer sees it, or the inviting coach while the club has no officer that the family hasn't blocked.
- The reviewer's yes names the revision of the card they read. An edit since then is refused.
- A video opens only through a link that lasts 5 minutes. Each link is written down: who, which
  clip, when. The reviewer reads it in the history.
- Trouble that is ours, such as storage being down, never costs a family their clip: it waits and is
  tried again for about three weeks. Erasing files is tried until it works.
- A reviewer needs a passkey (fingerprint, face or security key) after the phone
  code. Until then the account opens no review page. In development the first
  passkey needs nothing more. Otherwise, and after losing a passkey, run
  `scouting enrol +20...` on the server for a one-hour code. The last reviewer can't erase
  their account. `scouting reviewer +20... "name"` adds the first one, or another.
- A guardian, a player, a coach or a club officer can report a person, a card or an
  invitation, or anything else with a written note. A player whose account isn't open
  can do only the last. A reviewer who is named in the note isn't left out, as we can't tell, but the
  guardian of the player who reports is. The person reported is never told. A report keeps the invitation's
  details without the player. However the reporter's account is erased (by them, by a guardian's or a reviewer's no,
  or because time ran out), an open report's note stays until a reviewer closes it, then goes too.
- At most 10 open reports for one account, and in 7 days 20 from one phone, or 10 while its account isn't open.
  A keyed hash of the phone stays for those 7 days.
- Everyone with an open account can search the cards and open them, if the family said yes to the current text. A yes to
  the older text still means coaches whose need fits, and the guardian is asked for the new one. Nobody
  sees a phone, a family name, a birth date or the guardian. Where and when a player trains is only for a coach whose need fits.
- An adult who isn't a verified coach or officer sees other families' cards only after a reviewer's yes
  (`ADULTS_NEED_CHECK`). A player under 18 whose guardian approved needs none. A reviewer can shut any account out.
- A card can have one photo. The server keeps only two smaller copies it makes itself, without the place and time a phone writes
  into a picture. A reviewer approves it first, the one before stays until then, and it is erased with the clips.
- A card can list the clubs the player played for, as the player says it. Like the photo, it shows only under a yes to the current text.
- Which cards an account opened is recorded with the day, and limited (`CARDS_PER_DAY`). Searching too fast is refused.
- A guardian can block a coach, or a club with everyone who coaches for it, also through
  another club. The coach stops seeing the players, and open invitations are cancelled without saying why.
- The history records who changed what, never the values, so it holds no copy of
  a child's data.
- An account that was shut out of the cards, or that a family blocked, leaves a mark when it is erased. For `KEEP_DECLINED_DAYS`, a new account on
  that phone starts shut out, until a reviewer allows it. Somebody shut out doesn't get in through a child's account either.
- No clip or photo is stored without a live yes that names it.
- A coach has one live invitation to a player, whatever the need. One person gets at most 10 messages a day about invitations; the cancellation of
  one they know of always goes out on top.
