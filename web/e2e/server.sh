#!/bin/bash
# The real backend with a fresh database of made-up people, serving the built site.
# Needs the services of `make services` in ../backend.
set -e
cd "$(dirname "$0")/../../backend"
port=${E2E_PORT:-8091} name=scouting_e2e_$port
main=${DATABASE_URL:-postgres://scouting:dev@localhost:5433/scouting}
psql -q "$main" -c "DROP DATABASE IF EXISTS $name WITH (FORCE)" -c "CREATE DATABASE $name" ||
  docker compose exec -T db psql -q -U scouting -c "DROP DATABASE IF EXISTS $name WITH (FORCE)" -c "CREATE DATABASE $name"
export APP_ENV=dev DATABASE_URL=${main%/*}/$name LISTEN=:$port WEB_DIR=$PWD/../web/dist
export S3_BUCKET=videos-e2e-$port WEB_ORIGINS=http://localhost:$port
export S3_ENDPOINT=${S3_ENDPOINT:-http://localhost:8333} S3_ACCESS_KEY=${S3_ACCESS_KEY:-dev} S3_SECRET_KEY=${S3_SECRET_KEY:-devsecret}
export SIGNUPS_PER_ADDRESS=500 # All the tests come from one address.
export TERMS_NEEDED=no # Until the pages ask for the terms. Then take this out, here and in ../backend/compose.yaml.
mkdir -p tmp
go build -o tmp/e2e-$port ./cmd/scouting
tmp/e2e-$port migrate
tmp/e2e-$port seed
exec tmp/e2e-$port serve
