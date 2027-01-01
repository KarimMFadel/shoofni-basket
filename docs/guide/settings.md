# Settings

[Back to the README](../../README.md)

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
| `TERMS_NEEDED` | yes | `no` lets people in who haven't accepted the terms. Only for development |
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
Undoing 15 forgets the photos but leaves their files in storage under `players/`: delete those by hand. Undoing 20 forgets who asked for
no marketing, and undoing 14 who was shut out of the cards.
