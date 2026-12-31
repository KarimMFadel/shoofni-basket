export APP_ENV ?= dev
export DATABASE_URL ?= postgres://scouting:dev@localhost:5433/scouting
export S3_ENDPOINT ?= http://localhost:8333
export S3_ACCESS_KEY ?= dev
export S3_SECRET_KEY ?= devsecret

.PHONY: services run test generate check

services:            ## PostgreSQL and the video store, in Docker
	docker compose up -d --wait

run: services        ## The API on http://localhost:8080, with made-up people
	go run ./cmd/scouting migrate
	go run ./cmd/scouting seed
	go run ./cmd/scouting serve

test: services
	go test -race ./...

generate:            ## After changing SQL or the API
	go tool -modfile=tools.mod sqlc generate
	go run ./cmd/scouting openapi > openapi.yaml

check: generate      ## Fails if generated files were not committed
	go vet ./...
	git diff --exit-code -- internal/db openapi.yaml
