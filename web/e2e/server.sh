#!/bin/bash
# The real backend with a fresh database of made-up people, serving the built site.
# Needs the services of `make services` in ../backend.
set -e
cd "$(dirname "$0")/../../backend"
main=${DATABASE_URL:-postgres://scouting:dev@localhost:5433/scouting}
psql -q "$main" -c 'DROP DATABASE IF EXISTS scouting_e2e WITH (FORCE)' -c 'CREATE DATABASE scouting_e2e' ||
  docker compose exec -T db psql -q -U scouting -c 'DROP DATABASE IF EXISTS scouting_e2e WITH (FORCE)' -c 'CREATE DATABASE scouting_e2e'
export APP_ENV=dev DATABASE_URL=${main%/*}/scouting_e2e LISTEN=:8091 WEB_DIR=$PWD/../web/dist
export S3_BUCKET=videos-e2e WEB_ORIGINS=http://localhost:8091
export S3_ENDPOINT=${S3_ENDPOINT:-http://localhost:8333} S3_ACCESS_KEY=${S3_ACCESS_KEY:-dev} S3_SECRET_KEY=${S3_SECRET_KEY:-devsecret}
mkdir -p tmp
go build -o tmp/e2e ./cmd/scouting
tmp/e2e migrate
tmp/e2e seed
exec tmp/e2e serve
