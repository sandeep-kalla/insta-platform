#!/bin/sh
set -e

export PORT="${PORT:-10000}"
export HOST="127.0.0.1"
export NODE_ENV="production"
export NODE_OPTIONS="--max-old-space-size=64"
export MEDIA_WORKER_CONCURRENCY="1"

export IDENTITY_SERVICE_URL="http://127.0.0.1:3001"
export CONTENT_SERVICE_URL="http://127.0.0.1:3002"
export FEED_SERVICE_URL="http://127.0.0.1:3003"
export REALTIME_SERVICE_URL="http://127.0.0.1:3004"

# Cap worker_processes in nginx.conf directly (avoids duplicate directive error)
sed -i 's/^worker_processes .*/worker_processes 1;/' /etc/nginx/nginx.conf
envsubst '${PORT}' < /etc/nginx/templates/allinone.conf.template > /etc/nginx/conf.d/default.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t

# Start internal services & worker on 127.0.0.1 only
node /app/services/identity-graph/dist/index.js &
PID1=$!
node /app/services/content-media/dist/index.js &
PID2=$!
node /app/services/feed-discovery/dist/index.js &
PID3=$!
node /app/services/realtime-notify/dist/index.js &
PID4=$!
node /app/apps/media-worker/dist/index.js &
PID5=$!
node /app/apps/mobile-bff/dist/index.js &
PID6=$!

trap 'kill -TERM $PID1 $PID2 $PID3 $PID4 $PID5 $PID6 2>/dev/null || true; nginx -s quit 2>/dev/null || true; exit 0' TERM INT

# Wait up to 25s for mobile-bff to bind 127.0.0.1:3000 before opening Nginx
i=0
while [ $i -lt 50 ]; do
  if curl -fsS http://127.0.0.1:3000/healthz >/dev/null 2>&1; then
    break
  fi
  i=$((i + 1))
  sleep 0.5
done

echo "[allinone] Services up; starting Nginx on 0.0.0.0:${PORT}"
exec nginx -g 'daemon off;'