# Working here

- Reply to Karim in simple Egyptian Arabic. Code and comments are in English.
- Never store or test with a real child's data. Do not remove the
  `made_up_players_only` check without Karim's explicit word after legal review.
- Do not deploy, open accounts or spend without Karim's approval.
- What Karim decided is in `docs/decisions/README.md`. Add a new decision there in the same change that
  follows it, and keep it apart from Youssef's opinions and from proposals Karim has not confirmed.
- Keep `README.md` short: the idea, the logo and links. Details go in `docs/guide`: `run.md`, `rules.md`, `settings.md` and `not-built-yet.md`.
- This repository is public. Keep phone numbers, emails, real people's details, private links and keys out of it.

## Backend

- `internal/db/migrations`: schema and the access rules (`has_mandate`,
  `player_is_visible`, `need_shows_player`). A query that shows a player to a
  coach must go through them.
- Outside a coach's need one rule decides who sees a card, a clip or a photo: `viewer_sees_player` (Go: `seesCard`). `cards_access` says
  whether an account sees other families' cards at all. The answer is `Card` in `cards.go`, with fields of its own: never return `PlayerCard` to a viewer.
  A yes counts for everyone only if its text has `consent_texts.everyone`.
- `internal/db/queries`: plain SQL; sqlc writes the Go in `internal/db`. Never edit generated files.
- `internal/api`: one file per area. Add operations only through `handle`, which sets who may call.
- `internal/jobs`: video processing, erasing files, hourly clean-up. Insert jobs in the
  same transaction as the change.
- Lock order: phones (`lockPhones`), guardian requests, users (a guardian before the player), players' accounts, players, invitations
  (`lockInvitation`). `jobs.LockAccount` does this for a player's account; erase people and players only through `jobs.Erasing`. Whoever acts for a club takes `LockMandates` before them. `db.InTx` may run its function again after
  a deadlock, so nothing in it may touch storage or anything else outside the database.
- What the club's side reads of a player in an invitation goes through `family_agrees`, and an officer the family blocked reads nothing (`is_blocked` with the viewer).
- "My player" is `is_family` (the guardian, or the player while the account is open): use `MyPlayer`, `MyVideo`,
  `LockMyPlayer`. What only the guardian may do also checks `p.GuardianID == me.ID`. Tell both with `NotifyFamily`.
- `plays` is the one rule for which position finds a player (main or any of `other_positions`), `social_shown` for whether others see
  the social media names. Only names are stored, and only `GET /cards/{id}` shows them: never a list, a link preview or marketing.
- A player of 18 or over is their own guardian: `guardian_id = id` on the account and the card. `card_is_agreed` is the one rule for
  whose yes counts at which age, `jobs.ShowKind` names it, and the age itself is `birth_of` (on the card once there is one).
- `account_state` says what a player's account may do. `handle` with `signedIn` lets in only non-players and open
  accounts; `anyAccount` is for what a waiting player needs.
- `users.verified_at` is a checked identity and nothing else. A call to a guardian is recorded per player
  (`guardian_called_at`) as a note, and nothing depends on it.
- What a provider says when a message fails may hold the phone and the text: log and store only `jobs.SendError`.
- Never tell a player whether the guardian's phone has an account, declined before, or reached a limit.
- Job arguments hold ids, never phones or names: finished jobs stay in the database for a day.
- Call `jobs.RecheckInvitations` after anything that takes a right away.
- After changing SQL or the API: `make generate`, then `make test`. Commit `openapi.yaml`.
- Never edit a migration that is saved in the shared copy: people already run it. Add a new one.
- Ages count by the date in Egypt: `ageToday` in Go, `Africa/Cairo` in SQL. Never a bare `current_date` or `age(x)`.
- Two languages: the API answers with codes (errors, notifications, states) and the clients hold
  the words. Texts the server owns, such as consents, carry both `ar` and `en` in one version, and a
  consent records the language that was on the screen. Governorates are stored by their Arabic name.
- Test the reviewer with `actsAsReviewer`, never `me.IsReviewer`: before the passkey they are an ordinary account.

## Mobile

- Egyptian Arabic, right to left with Arabic digits, is the default; English turns the page left
  to right. Every text a person sees is `t('عربي', 'English')` from `lib/data/language.dart`, and every
  number goes through `digits()`. All words for values and errors of the API are in `lib/data/labels.dart`.
- Never put such a text in a `const` or a `static final`: it would keep the old language.
- Journey tests run in both languages (`inBoth`), and fail if an English screen shows Arabic.
- `lib/data/api.dart` is written by hand, not generated: generated clients fail
  on fields and values they don't know, which would break installed apps each
  time the backend grows. `test/contract_test.dart` compares it with
  `backend/openapi.yaml`. Run it after changing either side.
- Limits (clips, seconds, file size) come from `/v1/meta`. Never write them in the app.
- Uploads: the server knows which parts arrived, and the phone keeps no record
  besides the file itself. `lib/data/uploads.dart` runs without the screen, also
  after Android closes the app, so nothing there may use the session or widgets.
  Run `tool/trial.sh` after changing it.
- `lib/data/demo.dart` stands in for the backend when `API_URL` is not set. New
  operations go there too, with made-up people only.
- A player's own account (`Me.playerAccount`): anything but `open` shows `Waiting` and nothing else. In their own
  pages say "you"; consents, answers and blocks are the guardian's, so leave those buttons out, don't grey them.
- The phone keeps only the state of a player's account, never a name or number, to explain a request that ended.
- `flutter test tool/signup_trial.dart` walks the sign-up through the real backend (`make run` first).
- `android/app/trial.keystore` signs trial builds. A store needs a real key that is not in git.

## Website

- React with TypeScript, React Router and Vite. No Next.js, component library or
  state library: ask Karim before adding a big dependency, and give a plain reason.
- `src/schema.d.ts` is generated: `npm run api` after the backend's `openapi.yaml`
  changes, then `npm run check`. `src/api.ts` is the only file that calls the server.
- Arabic and English stand side by side: `t('عربي', 'English')` from `src/lang.ts`. Every
  text a person sees goes through it. Arabic is the default. Governorates are stored in
  Arabic whatever the language; `governorateName` translates them for the page.
- All words for values and errors of the API are in `src/words.ts`, the same as the
  app's `labels.dart`. Change both.
- The look is in `src/theme.css`: colours, type, spacing. `src/style.css` uses only
  those names, and "start" and "end" instead of left and right.
- The look is Youssef's dark orange design with a light one beside it. The person's choice
  is in `src/mode.ts`. `look()` in the browser tests checks both, on a phone and a computer.
- The name, شوفني باسكت (Shoofni Basket), is Karim's for now and stands only in `src/name.ts`.
- The server sends a strict Content-Security-Policy: no inline scripts or styles, and
  nothing from other sites. Test with `npm run e2e`, which goes through that server.
- Clips: `shrink.ts` cuts and shrinks in the browser, `uploads.ts` sends. The server
  knows which parts arrived. A clip waits in IndexedDB and is erased at sign-out or
  when somebody else signs in.
- Pages load their data in `router.tsx`. A page that loads again without a connection
  keeps what it shows, so forms are not lost.
- Leaving an account goes through `src/leave.ts` only: it erases drafts and clips and
  tells the other tabs. Half-written forms are kept with `useDraft`, except the report
  form, because the phone may be shared.
- Creating something goes through `once()` in `src/api.ts`: a repeat after a lost answer
  sends the same Idempotency-Key.
- Player sign-up: `signup.tsx` (the player), `approve.tsx` (the guardian's page from the link, most often inside
  WhatsApp's browser) and `player-account.tsx`. The link's secret stays after `#` and goes only to the API. On the
  player's own phone the server signs no guardian in (`signed_in: false`). What happened stays in the address as `?done=`.
  The kept answer holds the version of the text that was ticked; a new text needs a new yes. A player's account that isn't open sees only `/waiting`.
- `legal.tsx` says what is kept, who sees it, for how long and what stays after deletion. Whoever changes one of these in
  the code changes the page too, in both languages. Gaps are filled only with what Karim settled, in `operator.ts`.
  A changed word in the terms is a new version: a row in `terms` in a migration of its own, and `termsVersion`. An e2e test compares them, and everybody is asked again.
- Times are shown and typed in Cairo time, wherever the device is (`src/format.ts`).
- `prototype/` is a clickable version for showing only, made by `npm run prototype` into `dist-prototype/` (not in git).
  It is `src/` itself with a made-up backend in the page, so nothing in `src/` may know about it. When the API
  changes, `npm run check` shows what `prototype/backend.ts` misses. After a change of what it keeps, raise `version` in
  `shell.ts`. `npm run prototype:file` puts it all in one HTML file to send. Made-up people only, and their social links go to example.com.
