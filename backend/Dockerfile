FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags=-s -o /scouting ./cmd/scouting

FROM alpine:3.23
RUN apk add --no-cache ffmpeg ca-certificates && adduser -D app
USER app
COPY --from=build /scouting /usr/local/bin/scouting
EXPOSE 8080
CMD ["scouting", "serve"]
