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
