# Basketball scouting

One repository for the whole product. `backend/` is here now. The Flutter app
(`mobile/`) comes next, then the website (`web/`).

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

## What works

1. A guardian adds a player card, agrees to a consent text, and uploads clips.
2. The server measures each clip, makes 720p and 480p copies without location
   or phone data, and erases the original.
3. A reviewer publishes the card and approves the clips.
4. A coach writes a need, sees only the players who fit it, and answers each one:
   trial, question, save or decline.
5. The coach invites, the club's officer confirms, the guardian accepts.

## Rules the code keeps

- A coach needs a checked identity and a current mandate from the club. Both are
  read on every request, so taking one away counts at once, on every device.
- Changing the time or place voids every earlier yes. A yes names the revision
  it answers. The guardian sees the new place only after the club confirms it.
- Withdrawing the consent hides the card, cancels invitations and erases the videos.
- A video opens only through a link that lasts 5 minutes.
- The history records who changed what, never the values, so it holds no copy of
  a child's data.

## Settings

| Name | Default | Meaning |
|---|---|---|
| `MAX_CLIPS` | 3 | Clips per player. A proposal waiting for Youssef |
| `MAX_PLAYER_SECONDS` | 120 | All clips of one player together |
| `MAX_UPLOAD_MB` | 200 | One clip, as uploaded |
| `REPLY_HOURS` | 72 | How long a coach has to answer |
| `MIN_APP_VERSION` | 0.1.0 | Older apps must update |
| `DATABASE_URL`, `S3_*` | see `Makefile` | Database and video store. Any S3-compatible service |

## Not built yet

SMS or WhatsApp codes, push notifications, reports and blocking, a second sign-in
step for the reviewer, coach reminders, backups, and limits per network address.
The consent texts are drafts for the lawyer to replace.
