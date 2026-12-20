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
const storage = { agents: JSON.stringify([{ id: "a", name: "alpha", url: A, token: "t" }]) };

test("the Status screen lists every check", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: net({ body: healthy }) as never });
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("health-checks");
  expect(app.texts()).toContain("ALL 4 CHECKS PASS");
  expect(app.accessibility("check-proxy")?.label).toBe("Proxy: ok");
  expect(app.accessibility("check-database")?.label).toBe("Database: ok");
  expect(app.texts()).toContain("http://127.0.0.1:8081");
});

test("a failing listener shows on the desktop fleet and Status", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: net({ body: proxyDown }) as never });
  await app.waitFor("1 CHECK FAILING");
  await app.press("nav-agent-alpha");
  await app.press("nav-system");
  await app.waitFor("text:connect: connection refused");
  expect(app.texts()).toContain("1 OF 4 FAILING");
  expect(app.accessibility("check-proxy")?.label).toBe("Proxy: down");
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
