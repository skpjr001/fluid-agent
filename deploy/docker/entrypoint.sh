#!/bin/sh
# Container entrypoint. Started as root, it makes /app usable by the agent's
# user, then runs the agent as that user (never as root). Platforms that
# create mounted folders as root (Coolify, Docker with a missing host path,
# most PaaS) work without a manual chown. Started as any other user
# (docker run --user, Kubernetes runAsUser), it runs the agent directly.
set -eu
APP_UID=${APP_UID:-65532}
APP_GID=${APP_GID:-65532}

if [ "$(id -u)" = 0 ]; then
  for d in /app/data /app/dynamic; do
    mkdir -p "$d" 2>/dev/null || true
    # only entries that are not the agent's: no full walk of a big tree on every start
    find "$d" \( ! -user "$APP_UID" -o ! -group "$APP_GID" \) -exec chown "$APP_UID:$APP_GID" {} + 2>/dev/null ||
      echo "entrypoint: cannot give $d to uid $APP_UID (read-only mount?)" >&2
  done
  # the agent writes /app/config.json only when it is missing
  if [ ! -e /app/config.json ] && [ "$(stat -c %u /app)" != "$APP_UID" ]; then
    chown "$APP_UID:$APP_GID" /app 2>/dev/null || echo "entrypoint: cannot give /app to uid $APP_UID" >&2
  fi
  exec su-exec "$APP_UID:$APP_GID" "$@"
fi
exec "$@"
