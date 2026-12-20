#!/bin/sh
# End-to-end tests of the app against a real fluid-agent in Podman:
#
#   native/e2e/run.sh            # build the image, run the agent, run the tests
#   KEEP=1 native/e2e/run.sh     # leave the agent running afterwards
#   TARGET=macos native/e2e/run.sh  # the real native app (AppKit), off screen,
#                                   # with screenshots in SHOTS (default:
#                                   # e2e/.shots)
#   DNS=1.1.1.1 native/e2e/run.sh   # a resolver for the image build, where
#                                   # Podman's own fails (its VM's forwarder
#                                   # times out on IPv6 lookups, and Alpine's
#                                   # apk then cannot resolve its mirrors)
#
# Builds the agent's image from the repository's Dockerfile, starts it with
# its console and webhook listeners published on free loopback ports and a
# known editor token, reads the viewer token the agent generated, writes
# them to e2e/agent.json, runs e2e/*.test.tsx (headless, live network), and
# then removes the container (with its volume) and restores e2e/agent.json.
#
# Needs podman (a running `podman machine` on macOS and Windows) and nsh.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$HERE/.." && pwd)
ROOT=$(cd "$APP/.." && pwd)
IMAGE=${IMAGE:-localhost/fluid-agent:e2e}
NAME=fluid-agent-e2e-$$
VERSION=e2e-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo local)
EDITOR=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
NSH=${NSH:-nsh}
CONFIG=$HERE/agent.json
BACKUP=$(mktemp)

command -v podman >/dev/null || { echo "e2e: podman is not installed" >&2; exit 2; }
command -v "$NSH" >/dev/null || { echo "e2e: nsh is not installed (https://nsh.dev)" >&2; exit 2; }
podman info >/dev/null 2>&1 || { echo "e2e: podman cannot reach its machine: podman machine start" >&2; exit 2; }

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'; }
ADMIN_PORT=$(free_port)
WEBHOOK_PORT=$(free_port)
CLOSED_PORT=$(free_port) # nothing listens here: an unreachable agent

cp "$CONFIG" "$BACKUP"
cleanup() {
  status=$?
  cp "$BACKUP" "$CONFIG" && rm -f "$BACKUP"
  if [ "${KEEP:-}" = 1 ]; then
    echo "e2e: agent left running: $NAME at http://127.0.0.1:$ADMIN_PORT (editor token $EDITOR)"
  else
    [ $status = 0 ] || podman logs --tail 40 "$NAME" 2>&1 | sed 's/^/agent: /' >&2 || true
    podman rm -f -v "$NAME" >/dev/null 2>&1 || true # -v: and its /app volume
  fi
  exit $status
}
trap cleanup EXIT INT TERM

echo "e2e: building $IMAGE ($VERSION)"
podman build -q ${DNS:+--dns "$DNS"} --build-arg VERSION="$VERSION" -t "$IMAGE" "$ROOT" >/dev/null

echo "e2e: starting the agent"
# The console listens on every interface in the container (its default is
# loopback), published on loopback only; Podman forwards from a private
# address, which the default console allowlist admits.
podman run -d --name "$NAME" \
  -p "127.0.0.1:$ADMIN_PORT:9000" -p "127.0.0.1:$WEBHOOK_PORT:8081" \
  -e FLUID_ADMIN_ADDR=:9000 -e PROXY_ADMIN_TOKEN="$EDITOR" -e FLUID_LOG_LEVEL=info \
  "$IMAGE" >/dev/null

URL=http://127.0.0.1:$ADMIN_PORT
i=0
until curl -fs -H "Authorization: Bearer $EDITOR" "$URL/api/whoami" >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 60 ] || { echo "e2e: the agent did not answer at $URL" >&2; exit 1; }
  sleep 1
done

VIEWER=$(podman exec "$NAME" cat /app/dynamic/admin.json | python3 -c 'import json,sys; print(next(t["token"] for t in json.load(sys.stdin)["tokens"] if t["role"] == "viewer"))')
AGENT_VERSION=$(curl -fs -H "Authorization: Bearer $EDITOR" "$URL/api/status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')

SHOTS=${SHOTS:-$HERE/.shots}
[ -z "${TARGET:-}" ] || mkdir -p "$SHOTS"
python3 - "$CONFIG" "$URL" "$EDITOR" "$VIEWER" "$AGENT_VERSION" "http://127.0.0.1:$CLOSED_PORT" "${TARGET:-}" "$SHOTS" <<'EOF'
import json, sys
path, url, editor, viewer, version, closed, target, shots = sys.argv[1:]
c = json.load(open(path))
c.update(url=url, editor=editor, viewer=viewer, version=version, closed=closed, target=target, shots=shots)
json.dump(c, open(path, "w"), indent=2)
EOF

echo "e2e: agent $AGENT_VERSION at $URL; running the app's end-to-end tests"
cd "$APP"
if [ -n "${TARGET:-}" ]; then
  "$NSH" test --target "$TARGET" --headless e2e/agent.test.tsx
  echo "e2e: screenshots in $SHOTS"
else
  "$NSH" test e2e/agent.test.tsx
fi
