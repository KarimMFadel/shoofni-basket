# Run it

[Back to the README](../../README.md)

Commands start from the root of the repository.

## The backend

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

## The mobile app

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

## The website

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
