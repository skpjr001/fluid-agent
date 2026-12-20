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
MAIL=$NAME-mail # Mailpit: a real SMTP server whose API shows what arrived
NET=$NAME-net
MAILPIT_IMAGE=${MAILPIT_IMAGE:-docker.io/axllent/mailpit:v1.27}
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
MAIL_PORT=$(free_port)

cp "$CONFIG" "$BACKUP"
cleanup() {
  status=$?
  cp "$BACKUP" "$CONFIG" && rm -f "$BACKUP"
  if [ "${KEEP:-}" = 1 ]; then
    echo "e2e: agent left running: $NAME at http://127.0.0.1:$ADMIN_PORT (editor token $EDITOR); mail at http://127.0.0.1:$MAIL_PORT"
  else
    [ $status = 0 ] || podman logs --tail 40 "$NAME" 2>&1 | sed 's/^/agent: /' >&2 || true
    podman rm -f -v "$NAME" "$MAIL" >/dev/null 2>&1 || true # -v: and its /app volume
    podman network rm -f "$NET" >/dev/null 2>&1 || true
  fi
  exit $status
}
trap cleanup EXIT INT TERM

echo "e2e: building $IMAGE ($VERSION)"
podman build -q ${DNS:+--dns "$DNS"} --build-arg VERSION="$VERSION" -t "$IMAGE" "$ROOT" >/dev/null

echo "e2e: starting Mailpit"
podman network create "$NET" >/dev/null
podman run -d --name "$MAIL" --network "$NET" --network-alias mailpit -p "127.0.0.1:$MAIL_PORT:8025" "$MAILPIT_IMAGE" >/dev/null

echo "e2e: starting the agent"
# The console listens on every interface in the container (its default is
# loopback), published on loopback only; Podman forwards from a private
# address, which the default console allowlist admits.
podman run -d --name "$NAME" --network "$NET" \
  -p "127.0.0.1:$ADMIN_PORT:9000" -p "127.0.0.1:$WEBHOOK_PORT:8081" \
  -e FLUID_ADMIN_ADDR=:9000 -e PROXY_ADMIN_TOKEN="$EDITOR" -e FLUID_LOG_LEVEL=info -e FLUID_ENV=development \
  "$IMAGE" >/dev/null

URL=http://127.0.0.1:$ADMIN_PORT
i=0
until curl -fs -H "Authorization: Bearer $EDITOR" "$URL/api/whoami" >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -lt 60 ] || { echo "e2e: the agent did not answer at $URL" >&2; exit 1; }
  sleep 1
done

# development: the API docs are served (and only then)
curl -fs "$URL/api/docs/" | grep -q swagger-ui-bundle.js || { echo "e2e: no API docs at $URL/api/docs/" >&2; exit 1; }
curl -fs "$URL/api/openapi.json" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["openapi"] == "3.1.0" and len(d["paths"]) > 30, d.get("openapi")' || { echo "e2e: bad /api/openapi.json" >&2; exit 1; }
echo "e2e: API docs served (FLUID_ENV=development)"

VIEWER=$(podman exec "$NAME" cat /app/dynamic/admin.json | python3 -c 'import json,sys; print(next(t["token"] for t in json.load(sys.stdin)["tokens"] if t["role"] == "viewer"))')
AGENT_VERSION=$(curl -fs -H "Authorization: Bearer $EDITOR" "$URL/api/status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')

SHOTS=${SHOTS:-$HERE/.shots}
[ -z "${TARGET:-}" ] || mkdir -p "$SHOTS"
python3 - "$CONFIG" "$URL" "$EDITOR" "$VIEWER" "$AGENT_VERSION" "http://127.0.0.1:$CLOSED_PORT" "${TARGET:-}" "$SHOTS" "http://127.0.0.1:$MAIL_PORT" <<'EOF'
import json, sys
path, url, editor, viewer, version, closed, target, shots, mail = sys.argv[1:]
c = json.load(open(path))
# smtp: where the agent (in the same Podman network) reaches Mailpit
c.update(url=url, editor=editor, viewer=viewer, version=version, closed=closed, target=target, shots=shots, mail=mail, smtp="mailpit:1025")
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

# The test's email, as Mailpit received it (the test host has no network of its own).
echo "e2e: checking the test email in Mailpit"
python3 - "http://127.0.0.1:$MAIL_PORT" <<'EOF'
import json, sys, urllib.request
base = sys.argv[1]
get = lambda p: urllib.request.urlopen(base + p, timeout=10).read()
msgs = json.loads(get("/api/v1/messages"))["messages"]
assert len(msgs) == 1, f"want 1 email, Mailpit has {len(msgs)}"
m = json.loads(get("/api/v1/message/" + msgs[0]["ID"]))
addrs = lambda k: [x["Address"] for x in m[k] or []]
assert m["From"] == {"Name": "Fluid E2E", "Address": "agent@e2e.test"}, m["From"]
assert addrs("To") == ["ops@e2e.test"], addrs("To")
assert addrs("Cc") == ["lead@e2e.test"], addrs("Cc")
assert addrs("Bcc") == ["audit@e2e.test"], addrs("Bcc")  # delivered to it...
# ...but never shown: Mailpit puts a Bcc line of its own (from the SMTP
# envelope) and its trace lines above what the agent sent, which starts at From:
raw = get("/api/v1/message/" + msgs[0]["ID"] + "/raw").decode()
sent = raw[raw.index("\nFrom: ") + 1:]
assert "audit@e2e.test" not in sent.split("\r\n\r\n")[0].split("\n\n")[0], "Bcc must never be in the agent's headers"
assert "Test alert" in m["Subject"], m["Subject"]
print(f"e2e: email ok: {m['Subject']!r} to {addrs('To')}, cc {addrs('Cc')}, bcc delivered and hidden")
EOF
