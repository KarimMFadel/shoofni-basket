# Working here

- Reply to Karim in simple Egyptian Arabic. Code and comments are in English.
- Never store or test with a real child's data. Do not remove the
  `made_up_players_only` check without Karim's explicit word after legal review.
- Do not deploy, open accounts or spend without Karim's approval.

## Backend

- `internal/db/migrations`: schema and the access rules (`has_mandate`,
  `player_is_visible`, `need_shows_player`). A query that shows a player to a
  coach must go through them.
- `internal/db/queries`: plain SQL; sqlc writes the Go in `internal/db`. Never edit generated files.
- `internal/api`: one file per area. Add operations only through `handle`, which sets who may call.
- `internal/jobs`: video processing, erasing files, hourly clean-up. Insert jobs in the
  same transaction as the change.
- Call `jobs.RecheckInvitations` after anything that takes a right away.
- After changing SQL or the API: `make generate`, then `make test`. Commit `openapi.yaml`.
- Until the first deployment, change `00001_init.sql` directly. After it, add new migrations.

## Mobile

- The interface is Egyptian Arabic, right to left, with Arabic digits (`ar()`).
  All words for values and errors of the API are in `lib/data/labels.dart`.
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
- `android/app/trial.keystore` signs trial builds. A store needs a real key that is not in git.
