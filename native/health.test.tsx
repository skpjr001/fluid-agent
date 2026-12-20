// The agent's own health checks (GET /api/health) on the Status screen,
// the desktop fleet, the phone's agent page and Activity; and an older
// agent that does not report them.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const status = {
  version: "v0.6.5", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 0, profiles: 0, clients: 1, allowed_hosts: 1, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 5, failed: 0, dead: 0 },
  deployment: [],
};
const listener = (name: string, port: number, extra: Record<string, unknown> = {}) => ({
  name, addr: `:${port}`, url: `http://127.0.0.1:${port}`, tls: false, live: true, ready: true, ms: 2, ...extra,
});
const healthy = { healthy: true, draining: false, database: { ok: true, ms: 1 }, checked_at: "2026-12-15T10:00:00Z",
  listeners: [listener("proxy", 8080), listener("webhook", 8081), listener("admin", 9000)] };
const proxyDown = { ...healthy, healthy: false,
  listeners: [listener("proxy", 8080, { live: false, ready: false, error: "connect: connection refused" }), listener("webhook", 8081), listener("admin", 9000)] };
const net = (health: unknown) => ({
  [`GET ${A}/api/whoami`]: { body: { name: "viewer", role: "viewer" } },
  [`GET ${A}/api/status`]: { body: status },
  [`GET ${A}/api/health`]: health,
  [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 30, offset: 0 } },
});
/** The app shows times in local time: "15:30:00", with the date when not today. */
const clock = (ts: string) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  const t = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  return d.toDateString() === new Date().toDateString() ? t : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${t}`;
};
const storage = { agents: JSON.stringify([{ id: "a", name: "alpha", url: A, token: "t" }]) };

test("the Status screen lists every check", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: net({ body: healthy }) as never });
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("health-checks");
  expect(app.texts()).toContain("ALL 4 CHECKS PASS");
  expect(app.accessibility("check-proxy")?.label).toBe(`Proxy: ok, at ${clock(healthy.checked_at)}`);
  expect(app.accessibility("check-database")?.label).toBe(`Database: ok, at ${clock(healthy.checked_at)}`);
  // when the checks ran, and that they are polled (no stream here)
  expect(app.texts().filter((t) => t === clock(healthy.checked_at)).length).toBe(4); // one per check
  expect(app.texts().some((t) => t.startsWith(`Checked ${clock(healthy.checked_at)} · `))).toBe(true);
  expect(app.texts()).toContain("· Refreshed every 15s");
  expect(app.texts()).toContain("http://127.0.0.1:8081");
});

test("a failing listener shows on the desktop fleet and Status", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: net({ body: proxyDown }) as never });
  await app.waitFor("1 CHECK FAILING");
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("text:connect: connection refused");
  expect(app.texts()).toContain("1 OF 4 FAILING");
  expect(app.accessibility("check-proxy")?.label).toBe(`Proxy: down, at ${clock(healthy.checked_at)}`);
});

test("with Live on, the checks come over the agent's event stream (SSE) and say so", async () => {
  // the poll says healthy; the stream says the proxy is down, checked later
  const streamed = { ...proxyDown, checked_at: "2026-12-15T10:00:30Z" };
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: {
      ...net({ body: healthy }),
      [`GET ${A}/api/stream?topics=logs,events,deliveries,health`]: {
        headers: { "content-type": "text/event-stream" },
        body: `: connected\n\nevent: health\ndata: ${JSON.stringify(streamed)}\n\n`,
        parts: [{ body: ": ping\n\n", delay: 3_600_000 }], // stays open
      },
    } as never,
  });
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("text:connect: connection refused");
  expect(app.texts()).toContain(clock(streamed.checked_at));
  expect(app.texts()).toContain("· Live: the agent sends its checks every 10s");
  expect(app.requests().some((r) => r.url.endsWith("/api/stream?topics=logs,events,deliveries,health"))).toBe(true);
});

test("an older agent that refuses the health topic still streams the rest", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: {
      ...net({ body: healthy }),
      [`GET ${A}/api/stream?topics=logs,events,deliveries,health`]: { status: 400, body: { error: "topics must be logs, events and/or deliveries" } },
      [`GET ${A}/api/stream?topics=logs,events,deliveries`]: { headers: { "content-type": "text/event-stream" }, body: ": connected\n\n", parts: [{ body: ": ping\n\n", delay: 3_600_000 }] },
    } as never,
  });
  await app.press("nav-agent-alpha");
  await app.press("nav-logs");
  await app.waitFor("text:Live");
  expect(app.requests().some((r) => r.url.endsWith("/api/stream?topics=logs,events,deliveries"))).toBe(true);
});

test("on a phone a failing check is a problem, on the agent page and in Activity", async () => {
  const app = await open("./App.tsx", { width: 390, height: 844, platform: "android", storage: { ...storage, tabBar: "app" }, network: net({ body: proxyDown }) as never });
  await app.waitFor("1 agent needs attention");
  expect(app.texts()).toContain("1 CHECK FAILING");
  await app.press("nav-agent-alpha");
  await app.waitFor("check-row-proxy");
  expect(app.texts()).toContain("connect: connection refused");
  await app.press("tab-activity");
  await app.waitFor("1 health check failing on alpha");
  expect(app.texts()).toContain("not answering: Proxy");
});

test("an agent without /api/health says so and is still healthy", async () => {
  const app = await open("./App.tsx", { width: 390, height: 844, platform: "android", storage, network: net({ status: 404, body: { error: "not found" } }) as never });
  await app.waitFor("All agents healthy");
  await app.press("nav-agent-alpha");
  await app.waitFor("Connected · v0.6.5");
  expect(app.shows("check-row-proxy")).toBe(false);
  await app.press("nav-system");
  await app.waitFor("This agent doesn't report health checks. Update it to v0.6.5 or later.");
});

test("in development the Status screen shows the environment, the API docs link and where traces go", async () => {
  const dev = {
    ...status,
    env: "development",
    tracing: true,
    telemetry: { tracing: true, endpoint: "http://otel-collector:4318/v1/traces", service_name: "edge", sample_ratio: 0.25, last_error: "connection refused", last_error_at: "2026-12-15T10:00:00Z" },
  };
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: { ...net({ body: healthy }), [`GET ${A}/api/status`]: { body: dev } } as never,
  });
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("text:API docs (Swagger)");
  const texts = app.texts();
  expect(texts).toContain("development");
  expect(texts).toContain(`${A}/api/docs/`);
  expect(texts).toContain("OTLP to http://otel-collector:4318/v1/traces (edge, 25% sampled)");
  expect(texts).toContain("Last trace export failed");
});
