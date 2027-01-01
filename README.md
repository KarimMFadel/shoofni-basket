# Shoofni Basket · شوفني باسكت

Connects basketball players in Egypt with coaches and clubs. The name is the working name for now;
the app still shows the older one, CourtScout.

One repository for the whole product: `backend/` (Go), `mobile/` (Flutter) and
`web/` (React with TypeScript). What was discussed and decided is in
[`docs/`](docs/README.md), in Arabic.

**Made-up players only.** The database refuses anything else, on purpose, until
the legal questions are answered. The server also refuses to start outside
development, because there is no SMS or WhatsApp sender yet.

## Run it

You need Go 1.27, Docker and FFmpeg. On Windows, use WSL or Git Bash with `make`.

```
cd backend
make run
```

Open http://localhost:8080/docs for every operation. `make run` prints the
made-up phone numbers it created: a reviewer, two coaches, a club officer and
two guardians. To sign in, ask `POST /v1/auth/code` for a code (in development
the answer contains it), then send it to `POST /v1/auth/login`.

`make test` runs the tests against a real PostgreSQL and a real S3-compatible
store. `make generate` is needed after changing SQL or the API.

To try the API and the website with nothing but Docker installed:

```
cd backend
docker compose --profile app up --build
```

Then open http://localhost:8080.

## Run the mobile app

You need Flutter 3.50 and the Android SDK.

```
cd mobile
flutter run                                              # made-up data inside the app, no server
flutter run --dart-define=API_URL=http://10.0.2.2:8080   # the backend above, from an emulator
flutter build apk --release                              # an APK to try, on made-up data
```

A real phone reaches the backend by the computer's address, and debug builds
only allow plain http. Videos go straight to the store, so set
`S3_PUBLIC_ENDPOINT` to an address the phone can reach as well.

`flutter test` runs the journeys of the guardian, the coach and the club
officer, and checks every request against `backend/openapi.yaml`. With
`SHOTS=folder` it also saves pictures of the screens. `tool/trial.sh` sends a
real clip to the running backend over a slow line, cuts the line, kills the app,
and checks that the clip still arrives.

`tool/upload_trial.dart` and `tool/shrink_trial.dart` do the same work on an
Android phone or emulator. In a `flutter build apk --release` of the upload
trial, allow plain http for the time of the trial.

## Run the website

You need Node 22.22 or later, and the backend above running.

```
cd web
npm ci
npm run dev       # http://localhost:5173, for working on it
npm run build     # makes web/dist, plain files that the Go server sends
```

To see it as visitors will, start the backend with `WEB_DIR=../web/dist make run`
and open http://localhost:8080.

`npm run check` checks the types, also against `backend/openapi.yaml` after
`npm run api`. `npm test` runs the small tests. `npm run e2e` walks through the
whole journey in Chrome, with a real backend and a fresh database of made-up
people: it needs the backend's services, `psql` or Docker, FFmpeg and Google Chrome.
With `SHOTS=folder` it also saves pictures of the screens.
Each file of tests runs with a database of its own, three files at a time (`JOBS=3`).
`npm run e2e -- cards` runs one file.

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
  out: withdrawing, deleting, reporting and signing out.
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
  for the reviewer, and signs nobody in there. Nobody publishes a card or clip of their own family. The guardian's own club never sees the player.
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
  goes a day later.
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

## Settings

| Name | Default | Meaning |
|---|---|---|
| `MAX_CLIPS` | 3 | Clips per player. A proposal waiting for Youssef |
| `MAX_PLAYER_SECONDS` | 120 | All clips of one player together |
| `MAX_UPLOAD_MB` | 200 | One clip, as uploaded |
| `REPLY_HOURS` | 72 | How long a coach has to answer. The reminder comes when a third of it is left |
| `CODES_PER_ADDRESS` | 60 | Login codes in 15 minutes from one network address |
| `SIGNUPS_PER_ADDRESS` | 20 | Codes to sign up, or to approve, in 15 minutes from one network address |
| `GUARDIAN_WAIT_DAYS` | 7 | How long a guardian has to answer. A proposal |
| `KEEP_DECLINED_DAYS` | 90 | No messages to a phone that said no. A proposal |
| `PLAYERS_PER_GUARDIAN` | 4 | With more under one phone, a reviewer looks first. A proposal |
| `HELD_APPROVAL_DAYS` | 30 | How long an approval waits for a reviewer, then counts as refused. A proposal |
| `KEEP_ENDED_DAYS` | 90 | How long a player's account stays after the guardian's yes, or an adult's own, ran out, or ended at 18. A placeholder: Karim and the lawyer decide |
| `LINK_KEY` | only in development | A secret of 32 characters or more. Makes the guardians' links. After a new one the links that are out stop working, and players share new ones |
| `PHONE_KEY` | only in development | Another such secret, for the marks that stand for phones. Never change it: every no and every limit would be forgotten |
| `KEEP_LINKS_DAYS` | 365 | How long to remember who opened a card and who was given a link to a clip. A placeholder: Karim and the lawyer decide |
| `TERMS_NEEDED` | yes | `no` lets people in who haven't accepted the terms. Only for development, until the website asks for them |
| `ADULTS_NEED_CHECK` | yes | `no` lets every adult with an account see the cards without a reviewer. Waiting for Karim |
| `CARDS_PER_DAY` | 200 | Other families' cards that one account may open in a day. A proposal |
| `WORK_DIR` | a folder in the system's temporary one | Clips are prepared here. Leftovers are removed at start |
| `BEHIND_PROXY` | empty | `yes` when a proxy sits in front and writes `X-Forwarded-For`. Without a proxy leave it empty, or visitors can fake their address |
| `MIN_APP_VERSION` | 0.5.0 | Older apps must update. Before 0.5.0 they delete a player's card without saying that the account goes too |
| `WEB_DIR` | empty | The website's built folder. The server serves it beside the API |
| `WEB_ORIGINS` | `http://localhost:8080,http://localhost:5173` | The website's addresses, all on one host. Passkeys belong to that host, and in development its pages may upload clips. The first one is in the guardians' links. Outside development all must be https |
| `DATABASE_URL`, `S3_*` | see `Makefile` | Database and video store. Any S3-compatible service |

Browsers upload clips straight to the video store. In development the server sets
that up. The real bucket needs a CORS rule by hand: allow `PUT` with the
`content-type` header from the website's address only. Keep the bucket private.

A client repeats a request safely by sending the same `Idempotency-Key` header (a new UUID for
each thing to create): player, clip, need, report and invitation.

## Going back to an older version

Never run an older program on a newer database: it would take a player who waits for a guardian for
an adult. The program refuses this from migration 9 on. With the newer program stopped, undo its migrations first
(from its `backend` folder: `go run github.com/pressly/goose/v3/cmd/goose@latest -dir internal/db/migrations postgres "$DATABASE_URL" down`, once for each). That erases players whom nobody approved, and stops the others, adults too.

## Not built yet

Players and guardians: only a reviewer can take a guardian away, with `needs-guardian`. Nobody is warned before a yes runs out.
A card that a guardian made can't become the player's own. What a former guardian blocked isn't carried over to a player of 18.
A player who turns 18 reads it only when they open the app or the site: no message goes out.

The mobile app has no iPhone version, no reviewer screens (they are on the
website) and no push notifications.

The website has the dark orange design and a light one, in Arabic and English.
Its name, شوفني باسكت (Shoofni Basket), is for now. It was tried in Chrome only, not on an iPhone or in Safari.

SMS or WhatsApp codes, push notifications, backups.
The consent texts are drafts for the lawyer to replace.

Before real families:
- The `open_account` text should also say that the guardian gets an account that stays, that the reviewer sees
  both phones and may call, that the yes lasts 365 days, and what remains after erasure.
- Withdrawing erases the proof that a yes was given. The lawyer says what to keep and how long.
- The guardian is warned before the yes runs out.
- A daily ceiling and an alarm for paid messages.
- The sign-up form doesn't show which age passes.

The privacy policy, the terms and a public page for deleting an account are on the website (`/privacy`, `/terms`,
`/delete-account`) and linked from the app. All three are drafts. Before they count:
- `web/src/operator.ts` needs who runs the site, the contact, the hosting and messaging companies, how long backups, reports
  and the history are kept, that those companies protect the data as well, and the start date. The pages mark each gap, and call themselves drafts until there is a start date.
- The policy promises to ask for consent again if a change touches what somebody agreed to. The code does this only for who sees the card
  (`consent_texts.everyone`). Any other change of a consent text needs its own rule for the old yeses.
- The terms let the site use photos, videos and card details in marketing, as Karim asked, and say that we haven't begun.
  The permission is part of the terms for everyone, without a separate tick (Karim). The server keeps both yeses and a reviewer can
  record a "no marketing" for one player. Before it starts: the website's pages for the terms, a list of what was used where, so that
  a withdrawal can be followed, and a lawyer's answer for players under 18.
- A server started with other times than the defaults above breaks what the policy says: change `operator.ts` too.
- A lawyer reviews them, and writes the limits of responsibility, and the law and court.

Before a store release: the app asks for the terms, as the server needs.
