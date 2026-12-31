# One image with the API and the website. Build it from the repository's root:
#   docker build -f backend/Dockerfile .
FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags=-s -o /scouting ./cmd/scouting

FROM alpine:3.23
RUN apk add --no-cache ffmpeg ca-certificates && adduser -D app
COPY --from=build /scouting /usr/local/bin/scouting
COPY --from=web /src/web/dist /srv/web
ENV WEB_DIR=/srv/web
USER app
EXPOSE 8080
CMD ["scouting", "serve"]
