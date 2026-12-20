# fluid-agent

A single Go binary for servers whose IP is allowlisted by payment providers, exchanges and other partners. It runs three listeners:

| Listener | Default | Purpose |
|---|---|---|
| Proxy | `:8080` | Real HTTP/`CONNECT` forward proxy (works with `HTTPS_PROXY`) **and** two relays that work behind a reverse proxy: `/relay` (send your request unchanged) and JSON `POST /forward`. Named client tokens, host/port allowlist, private-address guard. |
| Webhook / ingest | `:8081` | `/hooks/{id}[/sub/path]` webhooks, plus path-rule **callback ingest** on every other path. Optional auth, per-IP rate limit, durable delivery with retries. |
| Admin | `127.0.0.1:9000` | Web console (JIRA-style), REST API, live stream, Prometheus `/metrics`. **Viewer** and **editor** tokens. |

Everything is stored in one SQLite file (logs, events, deliveries) and all configuration lives in **JSON files** (the *file provider*) that are hot-reloaded and validated against published [JSON Schemas](schema/).

## Quick start

No setup is needed: on first start the agent creates every directory and config file it is missing (see [First start](#first-start-what-is-created)).

**On a fresh Linux VM** (Ubuntu, Debian, Fedora, RHEL/Rocky/Alma, Amazon Linux, openSUSE, Alpine), the installer checks the system, installs Docker if needed and runs the agent in a container:

```bash
curl -fsSL https://raw.githubusercontent.com/skpjr001/fluid-agent/main/deploy/install.sh | sudo bash
```

It asks whether to expose the proxy, the webhook listener and the console on the host, each separately and **not exposed by default**, where to keep data (one folder either way, holding `config.json`, `data/` and `dynamic/`: the Docker volume `fluid-agent` by default, or a host folder, `/fluid/agent`), which client IPs may use the proxy and console, and which additional Docker networks to join (so a reverse proxy or your applications in containers reach it by name). See [deploy/README.md](deploy/README.md#installer-for-a-linux-vm).

**On a host**

```bash
fluid-agent                              # creates ./config.json, ./dynamic/ and ./data/, then serves
cat dynamic/admin.json                   # the generated editor and viewer tokens for the console
```

**With systemd** (unit in [`deploy/systemd`](deploy/systemd/fluid-agent.service))

```bash
sudo useradd -r -s /usr/sbin/nologin -d /var/lib/fluid-agent fluid
sudo install -m 755 fluid-agent /usr/local/bin/
sudo cp deploy/systemd/fluid-agent.service /etc/systemd/system/
sudo systemctl enable --now fluid-agent  # everything is created under /var/lib/fluid-agent
sudo cat /var/lib/fluid-agent/dynamic/admin.json
```

**In a container**

```bash
docker build -t fluid-agent .
docker network create fluid
mkdir -p fluid-agent && cp examples/config.docker.json fluid-agent/config.json
docker run -d --name fluid-agent --network fluid -v "$PWD/fluid-agent:/app" fluid-agent
```

Everything the agent keeps lives in that one folder, mounted at `/app`:

```text
fluid-agent/
├── config.json      static settings
├── data/            SQLite database (logs, events, deliveries); acme/ certificate cache
└── dynamic/         proxy.json, access.json, admin.json, webhooks/, ingest/, profiles/
```

Back it up, move it to another host or inspect it as one directory. Only `config.json` needs to exist beforehand; the rest is created on first start. The folder may belong to root, as platforms such as Coolify create it: the entrypoint starts as root, gives `data/` and `dynamic/` (and `/app` when `config.json` is missing) to uid 65532, and runs the agent as that user, never as root. Started with `--user` (or Kubernetes `runAsUser`), it skips that step, and the folder must already be writable by that user.

**Coolify** (Dockerfile build pack): add one persistent storage mounted at `/app`, put your `config.json` in it or let the agent write its defaults (in a container its console listens on every interface, `:9000`; set base paths and `trusted_proxies` behind Coolify's Traefik, or the `FLUID_*` variables), and keep the Dockerfile's health check; it probes all three listeners. A named volume works the same way (`-v fluid-agent:/app`).

No ports are published on the host: containers on the `fluid` network (your apps, a reverse proxy) reach the agent by name, `http://fluid-agent:8080` for the proxy, `:8081` for webhooks and `:9000` for the console (`config.docker.json` listens on every interface). Publish one with `-p` only if something outside Docker needs it.

For the Traefik setup in [`compose.yml`](compose.yml): prepare `fluid-agent/` as above, `cp example.env .env` and set `PROXY_ADMIN_TOKEN`, set the host in `compose.yml`, then `docker compose up -d`.

**Upgrading from separate mounts** (`config.json`, `dynamic/` and a `fluid-data` volume): stop the container, then gather them into the folder: `mkdir -p fluid-agent/data && cp config.json fluid-agent/ && cp -a dynamic fluid-agent/ && docker run --rm -v fluid-data:/from -v "$PWD/fluid-agent/data:/to" alpine cp -a /from/. /to/`. Compose names the volume after the project, e.g. `fluid-agent_fluid-data` (`docker volume ls`).

**Then:** open the console through an SSH tunnel to the container's address: on the server, `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' fluid-agent` prints it; from your machine, `ssh -L 9000:<container-ip>:9000 server`, then <http://localhost:9000> and sign in with the token from `admin.json`. Add proxy clients, allowed hosts, webhooks and ingest rules there, or copy the samples from [`examples/dynamic`](examples/dynamic) (replace every CHANGE-ME value) and run `fluid-agent check`.

### Debugging inside a container

The image is Alpine with `sh` and `curl` (plus CA certificates and time-zone data); the agent runs as uid 65532. `docker exec` runs as root unless you pass `-u 65532`. Open a shell, or probe each listener on the container's own loopback:

```bash
docker exec -it fluid-agent sh
docker exec fluid-agent curl -fsS http://127.0.0.1:8080/livez        # proxy
docker exec fluid-agent curl -fsS http://127.0.0.1:8081/readyz       # webhook
docker exec fluid-agent curl -fsS http://127.0.0.1:9000/healthz      # console/API
docker exec fluid-agent curl -s -x http://ci:<CLIENT_TOKEN>@127.0.0.1:8080 https://api.razorpay.com/
```

For the agent's own view, use `docker exec -u 65532 fluid-agent fluid-agent check -config /app/config.json`, `… healthcheck` and `… logs` (as the agent's user, so nothing it writes ends up owned by root; the entrypoint also fixes that on the next start).

### First start: what is created

Existing files are never overwritten. Each item is logged as `info` with `kind: "deploy"`, `topic: "bootstrap"` and its absolute path; anything that cannot be created (read-only mount, wrong owner) is logged as `warn` and the agent runs on built-in defaults.

| Path (defaults) | Contents |
|---|---|
| `config.json` (`-config`) | every static setting with its default value and `$schema` |
| `dynamic/` + `webhooks/`, `ingest/`, `profiles/` | empty collections |
| `dynamic/proxy.json` | no clients, no allowed hosts, port 443: every proxy request is refused until you add some |
| `dynamic/access.json` | proxy and console IP allowlists, set to the **restricted default**: loopback and private networks only (local use works; the internet is refused until you add addresses) |
| `dynamic/admin.json` (mode 0600) | an editor token named `admin` and a read-only viewer token named `viewer`, each random 64 hex chars; the values are never logged. With `PROXY_ADMIN_TOKEN` set (the editor) only the viewer token is created |
| `data/` (`database.path`) | the SQLite database |
| `data/acme/` or `acme.cache_dir` (mode 0700) | certificate cache, only when ACME is configured |

### Commands

| Command | What it does |
|---|---|
| `fluid-agent [serve] [-config config.json]` | create anything missing, then run the agent |
| `fluid-agent init [-config …]` | create anything missing and validate, without serving (exit 1 on invalid files or items it could not create) |
| `fluid-agent check [-config …]` | validate config.json and every dynamic file, print deployment notes; writes nothing |
| `fluid-agent logs [flags]` | query the SQLite log store ([below](#logs-sqlite-and-querying)) |
| `fluid-agent healthcheck [-config …] [-listener all\|proxy,webhook,admin] [-ready]` | exit 0 if every listener answers `/livez` (or `/readyz`); prints one line per listener (container health checks) |
| `fluid-agent version` | print the version |

## Where it can run

On a host (systemd) or in a container; directly with built-in HTTPS or behind nginx, Traefik or Caddy; on a root domain, a subdomain or a path. See **[deploy/README.md](deploy/README.md)** for the full matrix and ready-made configs, all covered by an end-to-end test behind the real proxies.

* `webhook_base_path`, `admin_base_path`, `proxy_base_path` mount a listener under a path; requests work whether or not the reverse proxy strips the prefix.
* With no base path set, every listener works at the root, on a subdomain, and under a prefix the reverse proxy strips. The console takes the prefix from `X-Forwarded-Prefix` (Traefik's StripPrefix sends it) or, when the proxy strips silently (Caddy `handle_path`, nginx `proxy_pass http://up/`), works it out in the browser; open it with the trailing slash (`/fluid-admin/`) or redirect to it. A proxy that keeps the prefix needs the base path.
* In a container the console listens on every interface (`:9000`), on a host on `127.0.0.1:9000`: in a container loopback is unreachable for a reverse proxy, and nothing is published unless you publish it.
* `webhook_tls`, `admin_tls`, `proxy_tls` serve HTTPS from certificate files (reloaded on renewal) or automatic ACME/Let's Encrypt certificates. `proxy_tls` turns the forward proxy into an `https://` proxy.
* The HTTP/CONNECT forward proxy cannot go through an HTTP reverse proxy; expose it directly (firewalled), use `proxy_tls`, or TCP passthrough (nginx `stream`, Traefik TCP router).

## Configuration: the file provider

`config.json` is read once at startup (created with defaults if missing). `FLUID_*` environment variables override it (see below). Everything else lives in `dynamic_dir`, is checked every `reload_interval`, and is written back by the console/API (atomic temp-file + rename). Every file is decoded strictly (unknown keys are errors) and carries a `$schema` for editor validation.

```
config.json                     static: listeners, database, outbox, telemetry   (schema/config.schema.json)
dynamic/
  proxy.json                    proxy clients, allowed hosts/ports, private-address rules  (proxy.schema.json)
  admin.json                    console/API tokens with role viewer | editor               (admin.schema.json)
  access.json                   client IP allowlists for the proxy and the console         (access.schema.json)
  webhooks/<id>.json            one webhook per file                                       (webhook.schema.json)
  ingest/<id>.json              one callback ingest rule per file                          (ingest.schema.json)
  profiles/<name>.json          one /forward profile per file                              (profile.schema.json)
  alerts.json                   alert settings: agent name, cooldown, master switch         (alerts.schema.json)
  integrations/<id>.json        one alert channel per file: email (SMTP) or webhook         (integration.schema.json)
```

* A file that fails validation is reported (`fluid-agent check`, the Status page, `fluid_config_errors` metric) and **the previous good version keeps running**.
* `admin.json` is never writable over the API, so a viewer token can never become an editor token. `PROXY_ADMIN_TOKEN` adds one extra editor token (`name: env`).
* Rotate any token by editing the file — no restart.
* `GET /api/config` (viewer or editor) returns the whole configuration as one read-only JSON document: `config.json` after `FLUID_*` overrides (with `from_env` naming the overriding variables), each dynamic file as loaded with its defaults filled in, and any load errors. Every secret is masked, for editors too. The console's **Configuration (JSON)** page and the app's section of the same name show it, one file at a time or all together.
* Every save endpoint takes `?dry_run`: the agent runs exactly the checks a save runs and writes nothing, answering `200 {"valid": true, "config": …}` (the object as it would be stored, secrets masked) or the same `4xx` and error a save would. Dry runs are not logged as admin changes. The editors' **Validate** button uses it.

### Environment variables

For platforms configured through the environment (Coolify, Kubernetes, Compose), these override `config.json`. Empty values are ignored; the Status page and the startup log list the ones in effect. The first-run `config.json` is written without them.

| Variable | Overrides | Example |
|---|---|---|
| `FLUID_ENV` | `environment`: `production` (default) or `development` (also `prod`, `dev`) | `development` |
| `FLUID_PROXY_ADDR` / `FLUID_WEBHOOK_ADDR` / `FLUID_ADMIN_ADDR` | `proxy_addr` / `webhook_addr` / `admin_addr` | `:9000` |
| `FLUID_PROXY_BASE_PATH` / `FLUID_WEBHOOK_BASE_PATH` / `FLUID_ADMIN_BASE_PATH` | the `*_base_path` keys | `/fluid-admin` |
| `FLUID_TRUSTED_PROXIES` | `trusted_proxies` (comma or space separated) | `10.0.1.0/24` |
| `FLUID_DYNAMIC_DIR` | `dynamic_dir` | `/app/dynamic` |
| `FLUID_DATABASE_PATH` | `database.path` | `/app/data/fluid-agent.db` |
| `FLUID_RETENTION_DAYS` | `database.retention_days` | `30` |
| `FLUID_LOG_LEVEL` | `database.log_level` | `warn` |
| `FLUID_CAPTURE_PAYLOADS` | `database.capture_payloads` | `false` |
| `FLUID_OTLP_ENDPOINT` | `telemetry.otlp_endpoint` | `http://otel-collector:4318` |
| `FLUID_OTLP_TRACES_ENDPOINT` | `telemetry.traces_endpoint` | `https://otlp.example.com/v1/traces` |
| `FLUID_OTLP_HEADERS` | `telemetry.headers` (`key=value,key2=value2`, values may be URL-encoded) | `x-api-key=abc123` |
| `FLUID_OTEL_SERVICE_NAME` | `telemetry.service_name` | `fluid-agent-mumbai` |
| `FLUID_OTEL_SAMPLE_RATIO` | `telemetry.sample_ratio` (0 to 1) | `0.25` |
| `PROXY_ADMIN_TOKEN` | adds an editor token (16+ characters) | |

Behind Coolify's Traefik with paths, for example: `FLUID_PROXY_BASE_PATH=/fluid-proxy`, `FLUID_WEBHOOK_BASE_PATH=/fluid-webhook`, `FLUID_ADMIN_BASE_PATH=/fluid-admin`, `FLUID_TRUSTED_PROXIES=<the coolify network subnet>`.

## Access: who may call what

**Each webhook and ingest rule decides who may call it**, in its own file, with `allowed_ips`:

```json
{ "id": "razorpay", "target": "https://dev.internal/cb", "allowed_ips": ["52.66.*.*", "13.232.0.0/16"] }
{ "id": "github",   "target": "https://ci.internal/hook", "allowed_ips": ["140.82.112-127.*", "192.30.252.0/22"] }
{ "id": "partner",  "target": "https://dev.internal/p",   "allowed_ips": ["*"], "auth": { "hmac": { "header": "X-Signature", "secret": "…" } } }
```

(The addresses are illustrative; use each provider's published IP ranges.)

| Rule | Matches |
|---|---|
| `*` | anyone |
| `203.0.113.7`, `2001:db8::1` | one address |
| `52.66.0.0/16`, `2001:db8::/32` | a CIDR |
| `52.66.*.*`, `52.66.*` | IPv4 wildcard octets (a trailing `*` covers the rest) |
| `140.82.112-127.*`, `52.66.10-20.0-127` | IPv4 octet ranges |

* **Restricted by default.** A route without `allowed_ips` accepts only loopback and private networks (`127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`): it works locally and inside your network, and internet senders get `403` until you list them. `["*"]` lets anyone in (pair it with `auth`).
* `source_cidrs` is accepted too (same syntax, existing files keep working); when both are set the lists are combined.
* Refusals are logged with the route, `source_ip` and `403`, before authentication or reading the body.

**The proxy and the console** have allowlists in `dynamic/access.json`, with the same rules and the same restricted default:

```json
{
  "proxy": { "allow": ["10.0.0.0/8", "203.0.113.7"] },
  "admin": { "allow": ["127.0.0.1", "::1", "10.8.0.*"] }
}
```

`"allow": []` refuses everyone. Editors change the proxy list on the console's **Access** page or with `PUT /api/access`; the **admin list is file-only**, so nobody can lock the console or open it to the internet over the API. Loopback health checks (`/healthz`, `/livez`, `/readyz`) always pass.

**Warnings.** At startup, in `fluid-agent check`, on the Status and Access pages, and again when a route or `access.json` changes, the agent explains who may call what: a route on the restricted default (`warn`: internet providers get 403), a route open to `*` without auth (`warn`), `*` on the proxy or console (`warn`), an empty list or a loopback-only console that excludes loopback (`error`), and container NAT that may hide the real client address (`warn`). Behind a reverse proxy, list it in `trusted_proxies` so the real client from `X-Forwarded-For` is checked.

The **Access** page lists every route with its allowed IPs and has an address tester; the same is available over the API:

```bash
curl -H "$A" $API/access                                          # routes, proxy and console lists, warnings
curl -H "$A" -X PATCH $API/webhooks/razorpay -d '{"allowed_ips":["52.66.*.*"]}'
curl -H "$A" -X POST $API/access/test -d '{"ip":"52.66.10.20"}'   # allowed? and which rule matched, per route
```

## Outbound: proxy, `/relay`, `/forward` and profiles

```bash
export HTTPS_PROXY=http://dev:<CLIENT_TOKEN>@agent:8080        # any SDK; username is ignored
curl -x http://dev:<CLIENT_TOKEN>@agent:8080 https://api.razorpay.com/v1/...

# JSON relay (binary-safe: body_base64 in and out)
curl -X POST http://agent:8080/forward -H "X-Agent-Key: <CLIENT_TOKEN>" \
  -d '{"method":"GET","url":"https://api.razorpay.com/v1/payments"}'

# Profile: the agent adds the provider credentials; the client never holds them
curl -X POST http://agent:8080/forward -H "X-Agent-Key: <CLIENT_TOKEN>" \
  -d '{"profile":"razorpay","method":"GET","path":"/payments?count=10"}'
```

### `/relay`: your request, unchanged

Keep the request exactly as you would send it to the provider (method, headers, body) and put the agent in front of the URL, plus your client token in `X-Agent-Key`. The answer is the provider's own status, headers and body, unwrapped.

```bash
# path form: everything after /relay/ is the target, its query string included
curl -X POST 'https://gw.example.com/fluid-proxy/relay/https://ibbs.bseindia.com/ibbsmsgapi/iBBSWebBroadcastApi.svc/v1/exchtime_new' \
  -H 'X-Agent-Key: <CLIENT_TOKEN>' \
  -H 'Content-Type: application/json' -H 'Login: ...' -H 'Membercode: ...' -H 'Token: ...' \
  -d '{"tradedate":"28 Nov 2026"}'

# query form: same call; URL-encode the target when it has its own query string
curl 'https://gw.example.com/fluid-proxy/relay?target_url=https%3A%2F%2Fapi.example.com%2Fv1%2Fitems%3Fa%3D1%26b%3D2' \
  -H 'X-Agent-Key: <CLIENT_TOKEN>'
```

* **Method, body and headers** are the caller's own. Removed before the call: `X-Agent-Key`, `Host` (set from the target), connection headers, and what a reverse proxy adds (`X-Forwarded-*`, `X-Real-IP`, `Forwarded`, `Via`), so the provider never sees internal addresses. `Authorization` and cookies are passed on: they belong to the provider call, which is why the client token goes in `X-Agent-Key` only (`Proxy-Authorization` also works).
* **The target** is the path after `/relay/` (as typed, URL-encoded, or with `//` merged by the reverse proxy) or `?target_url=`. A query form whose other parameters would be ambiguous (`?target_url=https://x/api?a=1&b=2`) is refused with `400`: encode the target or use the path form.
* **Answers** stream back unchanged, compressed bodies included. After a redirect, `X-Fluid-Final-Url` names the last URL. When the agent itself refuses or fails a call, the answer carries `X-Fluid-Error: <CODE>` (`UNAUTHORIZED`, `VALIDATION`, `HOST_NOT_ALLOWED`, `BLOCKED_ADDRESS`, `TIMEOUT`, `UPSTREAM_FAILURE`, `TOO_LARGE`) and a JSON `{"error","code"}` body; without that header the answer came from the provider.
* **Timeout**: `forward.default_timeout`, or `X-Fluid-Timeout-Ms` per call, capped by `forward.max_timeout`. Request bodies are limited by `max_body_bytes`.
* Also at `/api/v1/relay`, and under `proxy_base_path`. Logged with `kind: relay` (a filter of its own in the console and `fluid-agent logs -kind relay`); metric `fluid_relay_requests_total`.

Safety rules (proxy, `/relay` and `/forward`):

* Destinations must match `allowed_hosts` (exact or `*.domain`) **and** `allowed_ports`.
* The resolved IP is checked at connect time (also defeats DNS rebinding): loopback, private, link-local/metadata (`169.254.169.254`), CGNAT, multicast and IPv6 forms that embed them (mapped, NAT64, 6to4, Teredo) are refused unless `allow_private` or `private_allowlist` says otherwise.
* `/relay` and `/forward` follow redirects themselves, re-checking every hop, refusing https→http, and dropping profile credentials and `Authorization`/`Cookie` on cross-origin hops (a 307/308 keeps the method and body).
* Pooled connections are closed whenever the rules change, so revocations apply at once.
* CONNECT tunnels close after `tunnel_idle_timeout` without traffic.

## Inbound: webhooks and ingest rules

**Webhooks** — `POST /hooks/razorpay-dev/x?y=1` is relayed to `target + /x?y=1`.

* `async: false` (default): the target's answer is passed back to the sender.
* `async: true`: the event is stored in SQLite **before** replying `202`, then delivered in the background.
* `mirrors`: extra targets, always delivered durably in the background.

**Ingest rules** — any other path is matched against `ingest/*.json` (highest `priority` first; `exact`, `prefix`, `suffix` or `regex`), stored, acknowledged with the rule's `response` (default `200 {"status":"success"}`), and delivered to every `targets` URL with `X-Fluid-Vendor`, `X-Fluid-Event-Type` and `X-Fluid-Path` headers. An unmatched path gets `404`. If the event cannot be stored the caller gets `503`, never a false acknowledgement.

Options shared by both (all optional):

| Field | Meaning |
|---|---|
| `methods` | allowed methods (default `POST`, `*` = any) |
| `allowed_ips` | who may call this route: IPs, CIDRs, IPv4 wildcards (`52.66.*.*`, `52.66.1-5.*`) or `*`; omitted = loopback and private networks only ([Access](#access-who-may-call-what)) |
| `source_cidrs` | same as `allowed_ips` (kept for existing files); combined with it |
| `auth.token` | shared token in a header (`{"header","value"}`) |
| `auth.basic` | HTTP Basic credentials |
| `auth.hmac` | signature of the raw body: `header`, `secret`, `algorithm` sha1/sha256/sha512, `encoding` hex/base64, `prefix` (e.g. `sha256=` for GitHub). Razorpay: `{"header":"X-Razorpay-Signature","secret":"…"}` |
| `rate_limit` | per-IP token bucket (overrides `webhook_rate_limit`) |
| `target_auth` | credentials sent **to** the target: `bearer`, `basic` or `header` |
| `add_headers` | extra headers on relayed requests |
| `max_retries`, `timeout_sec` | delivery retries (default 0 sync / 8 async) and per-attempt timeout |

When several auth methods are set, all must pass. Credentials the sender used for the agent are never stored or relayed; signature headers are relayed so targets can verify them too.

Delivery: network errors, `408`, `429` and `5xx` are retried with exponential backoff and jitter (up to `outbox.max_backoff`); other `4xx` are final. Exhausted deliveries become **dead letters** and can be retried from the console or with `POST /api/deliveries/{id}/retry` / `POST /api/deliveries/retry-dead`. After a crash, in-flight async deliveries are resumed. Every request carries `X-Fluid-Event-Id` for de-duplication and `traceparent` for tracing.

Behind a reverse proxy, list it in `trusted_proxies`; `X-Forwarded-For` is then walked from the right, so senders cannot spoof an allowed IP.

## Logs (SQLite) and querying

Every proxy call, tunnel, relay, forward, webhook, ingest, delivery, admin change and system message is stored with columns for `kind`, `direction` (**`inbound`** for calls arriving at the agent, **`outbound`** for calls it makes), `client`, `route`, `method`, `host`, `url`, `status`, bytes, duration, source IP and trace id. Retention: `database.retention_days`.

```bash
fluid-agent logs -direction inbound -since 24h               # incoming calls
fluid-agent logs -direction outbound -status 5xx -since 1h   # failing outgoing calls
fluid-agent logs -kind delivery -route razorpay-dev -q timeout
fluid-agent logs -by host -direction outbound -since 7d      # summary table
fluid-agent logs -json -limit 1000 | jq .
```

The same filters are available at `GET /api/logs` (`level=` for a minimum level, `q=` to search, `f.<column>` for the rest: see [Tables](#tables-column-filters-multi-column-sort-paging-csv)) and `GET /api/logs/summary?by=kind|direction|route|client|host|status|source_ip|level|method`, and in the console's and the app's Logs page (list + summary, live updates).

### Full request and response of every API call

Every logged API call also stores what went over the wire, **in full**: request headers (**RQH**), request body (**RQB**), response headers (**RSH**) and response body (**RSB**).

| Call | What is captured |
|---|---|
| Webhook / ingest (inbound) | the request as the sender sent it, and the agent's answer (including a passed-through target answer); refused calls (auth, method, IP, rate limit) too |
| Delivery (outbound) | the request sent to the target (with `target_auth` and `add_headers`) and the target's answer, per attempt |
| `/forward` (outbound) | the request sent upstream (with profile credentials) and the upstream answer; if the upstream is never reached, the client's `/forward` call and the agent's answer |
| `/relay` (outbound) | the request sent to the target and its answer; if the target is never reached, the client's call and the agent's answer |
| HTTP proxy (outbound) | the request sent upstream and the answer, bodies copied as they stream |
| HTTPS tunnel (`CONNECT`) | the CONNECT request and answer only: the traffic inside is end-to-end encrypted |

* Headers include the request line as `:method` and `:path` and the answer's `:status`.
* Bodies are stored up to `database.capture_max_body_bytes` (default 10 MiB) each; the full size is always recorded and longer bodies are marked truncated. `capture_max_body_bytes: 0` stores headers only, `capture_payloads: false` turns capture off. Stdout logs show body sizes only.
* **Stored raw.** Editors see every value exactly as sent, credentials included. **Viewer** tokens see the same with credentials masked (`********`): `Authorization`, `Proxy-Authorization`, cookies, `X-Agent-Key`, API-key headers, each route's token header, and any value equal to a secret the agent knows (client and admin tokens, route and target credentials, profile headers). Protect the database file accordingly.
* `GET /api/logs/{id}` returns one row with its `payload` (`request`/`response`, each with `headers`, `body` or `body_base64`, `size`, `stored`, `truncated`). In the console, open a log row: RQH, RQB, RSH and RSB are shown with copy buttons; rows with a capture are marked `RQ/RS`.

### Tables: column filters, multi-column sort, paging, CSV

Every list in the API answers to one contract, and the console and the [Fluid Agent app](native/README.md) use only it: filtering, sorting and paging run in the agent, so both show the same rows and export the same CSV. Every table in the console (events, deliveries, logs, webhooks, ingest rules, profiles, proxy clients, access) has a filter under each column, sorting by several columns (click a header, Shift+click to add one), page sizes from 10 to 200 with first/previous/next/last, page numbers and jump-to-page, and **Export CSV** of every row that matches the current search, filters and sort. Dates and times are shown in your browser's time zone (named in the column header); the tooltip gives the UTC time.

The list endpoints are `GET /api/events`, `/api/deliveries`, `/api/logs`, `/api/logs/summary`, `/api/webhooks`, `/api/ingest`, `/api/profiles`, `/api/proxy/clients` and `/api/access/routes`. Each takes the same parameters and answers `{"items": […], "total": n, "offset": n, "limit": n, "sort": […]}`; an unknown column, filter or sort is a `400`:

```bash
curl -H "$A" "$API/logs?f.kind==delivery&f.status=5xx&f.ts=24h..&sort=duration_ms:desc,ts:desc&offset=50&limit=50"
curl -H "$A" "$API/events?f.route==razorpay&f.ts=2026-11-17T00:00:00Z..2026-11-18T00:00:00Z" # {items,total,offset,limit,sort}
curl -H "$A" -o events.csv "$API/events?format=csv&tz=Asia/Kolkata&f.status==failed"         # every matching row
```

| Parameter | Meaning |
|---|---|
| `q=text` | search (events: path, vendor and event type; logs: message, URL and attributes) |
| `f.<column>=value` | text columns: contains (case-insensitive), `=value` for exact; number columns: `500`, `5xx`, `>=400`, `<100`, `200-299`; time columns: `from..to` (RFC3339 or `1h`, `7d` ago), `>=…`, `<…` |
| `sort=col:desc,col2:asc` | multi-column sort |
| `offset`, `limit` | paging (limit up to 500); the response has `total` |
| `format=csv&tz=<zone>` | CSV of every matching row (up to 100,000; `offset` and `limit` are ignored), times in that zone (an IANA name, `UTC`, or an offset such as `+05:30`); cells starting with `= + - @` are prefixed with `'` so spreadsheets do not run them as formulas |
| `level=warn` | logs and the logs summary: this level and above |
| `by=route` | logs summary: the column to group by. `f.*`, `q` and `level` pick the log rows; `h.<column>` filters the groups (`key`, `count`, `errors`, `avg_ms`, `bytes_out`, `last_seen`), and `sort`, `offset` and `limit` apply to the groups (default `count:desc`) |

The columns are the ones the console shows: events `id ts source route method path vendor event_type status body_size source_ip`; deliveries `id status route target mode attempts last_status last_error created_at updated_at next_at`; logs `ts level direction kind route client method status duration_ms source_ip host msg`; webhooks `id status mode target mirrors allowed_ips auth description created_at updated_at`; ingest rules `id status priority match vendor event_type targets allowed_ips auth created_at updated_at`; profiles `name base_url headers clients allowed_methods created_at updated_at`; proxy clients `name status created_at updated_at`; route access `source id allowed_ips auth status updated_at`.

## Console and API

The console is a plain-JS single page embedded in the binary (no build step, strict CSP). It has Overview, Events (body, headers and deliveries in a side panel), Deliveries (list + Kanban board with dead-letter retry), Logs, Webhooks, Ingest rules, Forward profiles, Proxy & clients, Access (IP allowlists with an address tester), Alerts & integrations, Status and Configuration (JSON) pages, with live updates over Server-Sent Events.

* **Viewer** tokens can read everything; secrets are masked and `add_headers` values hidden.
* **Editor** tokens can also create, edit and delete webhooks, ingest rules, profiles, proxy rules and clients, and retry deliveries. Secrets are write-only: sending the mask `********` back keeps the stored value.

```bash
A="Authorization: Bearer $TOKEN"; API=http://127.0.0.1:9000/api
curl -H "$A" $API/whoami
curl -H "$A" -X POST $API/webhooks -d '{"id":"razorpay-dev","target":"https://dev.internal/cb","async":true,
  "auth":{"hmac":{"header":"X-Razorpay-Signature","secret":"…"}}}'
curl -H "$A" -X PATCH $API/webhooks/razorpay-dev -d '{"disabled":true}'
curl -H "$A" "$API/events?f.route==razorpay-dev&f.status==failed&sort=ts:desc"
curl -H "$A" "$API/proxy/clients?f.status==active"                # tokens masked
curl -H "$A" "$API/access/routes?f.auth==none"                     # who may call each webhook and ingest rule
curl -H "$A" -X POST $API/proxy/clients -d '{"name":"ci"}'          # returns the generated token once
curl -H "$A" -N "$API/stream?topics=logs,events,deliveries,health" # SSE; health: the /api/health report at once, then every 10s
curl -H "$A" http://127.0.0.1:9000/metrics                         # Prometheus
```

Health: every listener (proxy `:8080`, webhook `:8081`, console `:9000`) answers `GET`/`HEAD` on `/healthz` and `/livez` (`200 ok` while the process serves) and `/readyz` (`200 {"ready": true}` when the database answers, `503` while draining), under its base path if it has one. They need no token, and loopback callers pass the access allowlists. `fluid-agent healthcheck` probes all three with the addresses, base paths and TLS from `config.json`; the image's `HEALTHCHECK` runs it, so the container turns unhealthy when any listener stops answering:

```text
$ docker exec fluid-agent fluid-agent healthcheck -config /app/config.json
proxy    ok   http://127.0.0.1:8080/livez
webhook  ok   http://127.0.0.1:8081/livez
admin    ok   http://127.0.0.1:9000/livez
```

`GET /api/health` (viewer or editor token) runs the same checks from inside the agent and reports each one, so a console or app that reaches only the admin URL still sees the proxy and webhook listeners. The console's Status page and the Fluid Agent app (desktop, Linux, phones) show it, and the app counts a failing check as a problem. Each check shows the time it ran, and a count-up of how long ago that was. With Live on, both follow the checks over the event stream (`topics=health`): the agent sends the report as soon as the stream opens and every 10s after, and viewers within 5s of each other share one round of checks.

The **Live** indicator in the console and the app tells you what the stream is doing:

* **Connecting…** until the agent accepts the stream.
* **Live**, with a breathing green dot, while messages or the agent's 15s pings arrive.
* **Reconnecting…** with the reason and the next try in its tooltip. Retries back off up to 30s. A stream silent for 40s is treated as dead and reopened.
* **Paused** when you switch it off.

```json
{ "healthy": true, "draining": false, "checked_at": "2026-12-15T10:00:00Z",
  "database": { "ok": true, "ms": 1 },
  "listeners": [ { "name": "proxy", "addr": ":8080", "url": "http://127.0.0.1:8080", "tls": false, "live": true, "ready": true, "ms": 2 }, … ] }
```

### Graceful shutdown

On `SIGTERM` or `SIGINT` (`docker stop`, `systemctl stop`, Ctrl-C) the agent:

1. makes `/readyz` answer `503 {"draining": true}`; with `shutdown_delay` (default `0s`) it keeps serving that long so load balancers stop sending first;
2. stops accepting connections and ends console live streams, then gives in-flight work `shutdown_timeout` (default `15s`) to finish: requests (including sync webhooks waiting on their target), open `CONNECT` tunnels, and background deliveries;
3. at the deadline closes what is left; a delivery still in flight is **requeued with its attempt not counted** and resumes on the next start, so nothing is lost;
4. flushes logs and traces, closes the database, and logs `shutdown complete` with how long it took.

A second signal stops it at once. Container and service stop timeouts must be longer than `shutdown_timeout`: the provided Compose files set `stop_grace_period: 30s` (Docker's default is 10s), the systemd unit `TimeoutStopSec=30s`; in Kubernetes keep `terminationGracePeriodSeconds` above it (the default 30s is fine).

### Startup and shutdown hooks

To run your own code around startup and shutdown, fill in the blocks in [`cmd/fluid-agent/hooks.go`](cmd/fluid-agent/hooks.go) and build the agent:

| Hook | Runs | Waits for it |
|---|---|---|
| `BeforeStartup` | config loaded and logging ready, before any listener opens | startup, at most `Timeout` |
| `AfterStartup` | every listener accepts requests | nothing: runs in the background, cancelled if shutdown begins first |
| `BeforeShutdown` | a stop signal arrived and `/readyz` fails, before connections drain | shutdown, alongside `shutdown_delay` (only the part longer than the delay adds time), at most `Timeout` |
| `AfterShutdown` | listeners closed and deliveries settled, before logs are flushed and the database closes | exit, at most `Timeout` |

Hooks cannot break startup or graceful shutdown. An error or a panic is logged (`hook failed; carrying on`) and the agent continues. A hook still running at `Timeout` (default `10s`, set per build in `hooks.go`) gets its `ctx` cancelled and is left behind while the agent carries on, so watch `ctx` in slow work. Each run is logged with how long it took; `log/slog` output from a hook reaches stdout and the console's Logs page. Keep `Timeout` plus `shutdown_timeout` below your container's stop grace period.

## Alerts and integrations

The agent tells you when something happens, through **integrations**: one file per channel in `dynamic/integrations/<id>.json`, each with a `type`. Today there are two types: `smtp` (email) and `webhook` (JSON POSTed to other systems). Each integration chooses its own alerts. The console's and the app's **Alerts & integrations** pages add, edit, validate, check, test and delete integrations. They draw their forms from `GET /api/integrations/types`, so a new channel type needs no new console or app.

| Alert | When | Severity |
|---|---|---|
| `startup` | the agent has started and every listener answers | info |
| `restart` | it started again after it stopped without a clean shutdown (a crash, a kill, a power cut): says how long it was down and its last warnings | warning |
| `shutdown` | a clean stop has begun (sent before the database closes) | warning |
| `health` | a listener or the database failed `/api/health` twice in a row (about two minutes), and again when it recovers | critical / ok |
| `config_error` | a dynamic file failed validation (the previous good version keeps running) | warning |
| `dead_letters` | a delivery gave up after its last retry, at most once per route per cooldown | critical |

These names are the one list in [`internal/agent/alerttypes.go`](internal/agent/alerttypes.go): the schema, the API, the console and the app all follow it, and a test fails if they don't. An integration sends every alert unless its `alerts` map switches one off.

* **Cooldown.** The same alert (type and subject) goes at most once per `cooldown`: 15m by default, set in `alerts.json` and optionally per integration.
* **Delivery.** Alerts are queued in the database and sent in the background: retried with backoff for up to 24 hours (12 attempts), and kept in the alert history (`GET /api/alerts/history`). A failing integration doesn't block the others.
* **A stopped agent can't send anything.** A crash is reported when the agent starts again: it writes a heartbeat file next to the database every 30s and removes it on a clean shutdown, so a leftover file means the last run did not end cleanly. While the agent is down, the Fluid Agent app shows it as unreachable.
* **Master switch.** `"disabled": true` in `alerts.json` stops every alert without touching the integrations.

### Email (SMTP)

```json
{ "id": "ops-email", "type": "smtp",
  "smtp": { "host": "smtp.example.com", "security": "starttls", "username": "alerts@example.com",
            "password_env": "FLUID_SMTP_PASSWORD", "from_name": "Fluid Agent", "from_email": "alerts@example.com",
            "to": ["ops@example.com"], "cc": ["lead@example.com"], "bcc": ["audit@example.com"] } }
```

* `security` is `starttls` (default, port 587), `tls` (implicit, port 465) or `none` (port 25, which refuses a username so no password is ever sent in clear). `ca_file` trusts a private CA.
* The password goes in the file as `password` (masked in every API answer, write-only like every secret) or in an environment variable named by `password_env`.
* `from_name` defaults to `Fluid Agent`; `from_email` defaults to the username when it is an address. To, Cc and Bcc take up to 50 addresses together. Bcc addresses receive the email but never appear in its headers.
* Emails have a plain-text and an HTML part, a subject like `[fluid-agent prod-mumbai] Restarted after a crash`, and `Auto-Submitted`, `X-Fluid-Alert` and `X-Fluid-Severity` headers for mail rules.

### Webhook

```json
{ "id": "ops-hooks", "type": "webhook",
  "webhook": { "endpoints": [ { "url": "https://incidents.example.com/api/fluid", "authorization": "Bearer …" },
                              { "url": "https://chat.example.com/hooks/ops" } ] } }
```

Every alert is POSTed as JSON to each endpoint (up to 20), with that endpoint's `Authorization` header if one is set:

```json
{ "id": "5f0c…", "source": "fluid-agent", "version": "v0.6.10", "type": "restart", "severity": "warning",
  "key": "restart", "title": "Restarted after a crash", "summary": "…", "details": [["Down for", "3m12s"], …],
  "agent": "prod-mumbai", "at": "2026-12-20T10:00:00Z" }
```

* A `2xx` answer is success. If any endpoint fails, the alert is retried to every endpoint. `id` and the `X-Fluid-Alert-Id` header stay the same across retries, so a receiver can drop duplicates.
* Redirects are not followed, so an `Authorization` header never goes to a host you didn't configure.
* Authorization headers are masked like every secret, and a masked one is kept **by URL**. Reordering endpoints is safe. Change an endpoint's URL and you must type its header again.
* Check connection opens TCP (and TLS for `https`) to each URL and sends nothing. Send test posts a `test` alert to every endpoint.

### API

```bash
curl -H "$A" $API/integrations/types                     # channel types, their fields, and the alert types
curl -H "$A" -X POST "$API/integrations?dry_run" -d @ops-email.json   # validate only
curl -H "$A" -X POST $API/integrations -d @ops-email.json
curl -H "$A" $API/integrations/ops-email/check           # connect and log in, send nothing (viewer or editor)
curl -H "$A" -X POST $API/integrations/ops-email/test -d '{"to":"me@example.com"}'  # editor; one test per 10s
curl -H "$A" -X PUT $API/alerts -d '{"agent_name":"prod-mumbai","cooldown":"30m"}'
curl -H "$A" "$API/alerts/history?limit=50"
```

`/test` takes `"config"` to try settings before you save them. Every check and test answers step by step (connect, tls, ehlo, auth, rcpt, data; or each POST). `GET /api/health` lists each integration's last check (every 5 minutes); a failing one is shown, but it never makes the agent unhealthy.

## Tracing

The agent exports OpenTelemetry traces over **OTLP/HTTP** to a collector or a vendor's OTLP intake. Incoming `traceparent` headers are continued, background deliveries join the trace of the call that produced them, and log rows record the trace id. With no endpoint set, tracing is off.

```json
"telemetry": {
  "otlp_endpoint": "http://otel-collector:4318",
  "service_name": "fluid-agent-mumbai",
  "sample_ratio": 0.25,
  "headers": { "x-api-key": "…" },
  "compression": "gzip",
  "timeout": "10s"
}
```

* **Endpoint.** `otlp_endpoint` is the base URL: spans go to `<base>/v1/traces`. A URL that already ends in `/v1/traces` is used as it is. For an intake whose traces path differs, set the full URL in `traces_endpoint` instead.
* **Headers.** Sent with every export; this is where a vendor's API key goes. They are masked in every API answer.
* **Compression and timeout.** Exports are gzipped by default (`"compression": "none"` turns that off) and get 10s each (`timeout`, 1s to 1m).
* **Environment.** Every key has a `FLUID_*` variable (see [Environment variables](#environment-variables)). The standard `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_SERVICE_NAME` are used when these are empty.
* **When exports fail.** Each failure is logged as `telemetry export failed`, at most once a minute. The Status page (console and app) shows where traces go and the last failure.

## API docs (development)

Run the agent with `FLUID_ENV=development` (or `"environment": "development"` in `config.json`) and its console serves the admin API's documentation:

* `/api/docs/`: Swagger UI. Click **Authorize** and paste a viewer or editor token to try calls against this agent. Editor-only calls really change it.
* `/api/openapi.json`: the OpenAPI 3.1 document.

The console shows a **Development · API docs** link in its top bar, and the Status pages in the console and the app link to the docs. In production, the default, neither path exists (404).

The document is built from the routes the agent registers. Request and response bodies come from the same JSON Schemas editors validate with, or from the Go types the handlers use, so the docs can't drift from the code; a test fails if a route has no docs. Swagger UI (`swagger-ui-dist` 5.36.0, Apache-2.0, see `ui/swagger/VERSION`) is embedded in the binary and loads nothing from the internet. It runs under a strict content security policy, so the document is never sent to an online validator.

## Hardening checklist

* Give every webhook and ingest rule `allowed_ips` with only its provider's published ranges, and keep `access.json` tight: your application servers for `proxy`, your office/VPN for `admin`. Firewall the ports as well; keep the admin listener on localhost.
* Keep `allowed_hosts` to the providers you need; never enable `allow_private` unless required.
* Use long random tokens (`openssl rand -hex 32`); give most people **viewer** tokens. Keep the generated `admin` editor token secret (`admin.json` is created 0600), or replace it.
* Turn on `auth` for every webhook/ingest rule whose sender supports it (HMAC where offered).
* Set `trusted_proxies` to exactly your reverse proxy.
* Set `database.store_event_bodies: false` if payloads must not be kept after delivery.
* Webhook and ingest targets are trusted editor configuration and may be internal hosts, so the private-address guard does not apply to them; only give editor tokens to people who may choose delivery targets.

## Development

```bash
go test -race ./...
node --check ui/app.js
./deploy/e2e/test.sh            # behind real nginx, Traefik and Caddy (Docker or Podman)
go build -o fluid-agent ./cmd/fluid-agent
go run ./cmd/fluid-agent check -config examples/config.example.json
go run ./cmd/fluid-agent init -config /tmp/fa/config.json   # what a first start creates
```

Layout:

| Path | What it holds |
|---|---|
| `cmd/fluid-agent/` | the entry point and your [startup and shutdown hooks](#startup-and-shutdown-hooks) |
| `internal/agent/` | the agent: proxy, `/relay`, `/forward`, webhooks and ingest, outbox, access rules, dynamic config, console API, log store |
| `internal/config/` | `config.json`: loading, defaults, validation |
| `internal/database/` | SQLite: open, migrations |
| `internal/hooks/` | running hooks safely |
| `internal/hub/` | live updates for the console's streams |
| `internal/metrics/` | the Prometheus registry |
| `internal/netguard/` | the private-address guard for outbound dials |
| `internal/telemetry/` | OpenTelemetry tracing |
| `ui/`, `schema/` | the console files and the JSON Schemas, embedded in the binary |
| `examples/` | `config.example.json`, `config.docker.json` and sample dynamic files |
| `deploy/` | installer, systemd, nginx, Traefik and Caddy examples, e2e suite |
| `native/` | the [Fluid Agent app](native/README.md) (NSH): desktop and mobile, for managing many agents from one place |

## Releases

Prebuilt binaries for Linux, macOS and Windows (amd64/arm64) are on the [Releases](https://github.com/skpjr001/fluid-agent/releases) page, with `checksums.txt`. To cut a release, push a tag:

```sh
git tag vX.Y.Z && git push origin vX.Y.Z
```

`fluid-agent version` prints the version a binary was built from.
