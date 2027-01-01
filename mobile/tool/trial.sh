#!/bin/bash
# Uploads a clip with the app's real code, cuts the line for 5 seconds, then
# kills the app half way and starts it again. Needs the backend's services
# (make services), FFmpeg, and on a computer without a screen, xvfb.
set -e
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$work"' EXIT
export XDG_DATA_HOME=$work/data CLIP=$work/clip.mp4
ffmpeg -v error -f lavfi -i testsrc2=size=1280x720:rate=30:duration=20 -f lavfi -i sine=duration=20 -c:v libx264 \
  -preset ultrafast -b:v 14M -minrate 14M -maxrate 14M -bufsize 14M -x264-params nal-hrd=cbr -c:a aac "$CLIP"
flutter build linux --debug -t tool/upload_trial.dart --dart-define=API_URL=http://localhost:8090 > /dev/null
(cd ../backend && go build -o "$work/api" ./cmd/scouting)
export APP_ENV=dev DATABASE_URL=${DATABASE_URL:-postgres://scouting:dev@localhost:5433/scouting}
export S3_ENDPOINT=http://localhost:8333 S3_ACCESS_KEY=dev S3_SECRET_KEY=devsecret
S3_PUBLIC_ENDPOINT=http://localhost:8334 LISTEN=:8090 "$work/api" serve 2> "$work/api.log" &
dart compile exe -o "$work/line" tool/weak_line.dart > /dev/null
line() { "$work/line" 8334 8333 4 & line=$!; }
line; sleep 2
app() { (exec xvfb-run -a build/linux/x64/debug/bundle/scouting) > "$work/$1" 2>&1 & }
percent() { grep -o '[0-9]*%' "$work/$1" | tail -1 | tr -d %; }
wait_for() { for _ in $(seq 300); do [ "$(percent "$1")" -ge "$2" ] 2>/dev/null && return; sleep .1; done; cat "$work/$1"; exit 1; }

app first; wait_for first 20
kill $line; echo "line cut at $(percent first)%"; sleep 5; echo "still at $(percent first)%"
line; wait_for first 60
pkill -9 -f bundle/scouting; echo "app killed at $(percent first)%"
app second; second=$!
for _ in $(seq 300); do grep -q 'server says' "$work/second" && break; sleep .2; done
grep -m1 'waiting' "$work/second"; echo "carried on from $(grep -o '[1-9][0-9]*%' "$work/second" | head -1)"
grep 'sent\|server says' "$work/second" || { cat "$work/first" "$work/second"; exit 1; }
grep -q 'in_review' "$work/second"
