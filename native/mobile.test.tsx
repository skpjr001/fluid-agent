// The phone's fleet summary, problem-first order, the agent page's stats and
// the Activity feed's severity filter.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const B = "http://agent-b.test:9000";
const C = "http://agent-c.test:9000";
const status = (extra: Record<string, unknown> = {}) => ({
  version: "v0.6.4", started_at: "2026-12-14T06:00:00Z", uptime_sec: 7200, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 3, ingest_rules: 0, profiles: 0, clients: 2, allowed_hosts: 1, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 4, inflight: 0, delivered: 5, failed: 0, dead: 0 },
  deployment: [],
  ...extra,
});
const now = new Date().toISOString();
const logs = { items: [
  { id: 2, ts: now, level: "error", kind: "relay", direction: "outbound", msg: "upstream timed out", method: "POST", url: "https://api.example.com/v1/pay", status: 504 },
  { id: 1, ts: now, level: "warn", kind: "auth", direction: "inbound", msg: "proxy auth failed", status: 407 },
], total: 2, limit: 30, offset: 0 };
const agents = [
  { id: "a", name: "alpha", url: A, token: "ta" },
  { id: "b", name: "bravo", url: B, token: "tb" },
  { id: "c", name: "charlie", url: C, token: "tc" },
];
const network = {
  [`GET ${A}/api/whoami`]: { body: { name: "viewer", role: "viewer" } },
  [`GET ${A}/api/status`]: { body: status() },
  [`GET ${A}/api/logs*`]: { body: logs },
  [`GET ${A}/api/deliveries*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
  [`GET ${B}/api/whoami`]: { error: "connection refused" },
  [`GET ${B}/api/status`]: { error: "connection refused" },
  [`GET ${B}/api/logs*`]: { error: "connection refused" },
  [`GET ${C}/api/whoami`]: { body: { name: "viewer", role: "viewer" } },
  [`GET ${C}/api/status`]: { body: status({ deliveries: { pending: 0, inflight: 0, delivered: 1, failed: 0, dead: 3 } }) },
  [`GET ${C}/api/logs*`]: { body: { items: [], total: 0, limit: 30, offset: 0 } },
};
const phone = () => open("./App.tsx", { width: 390, height: 844, platform: "ios", storage: { agents: JSON.stringify(agents), tabBar: "app" }, network: network as never });

test("the fleet leads with what is wrong, and lists problems first", async () => {
  const app = await phone();
  await app.waitFor("1 agent unreachable");
  await app.waitFor("3 DEAD");
  // bravo is down, charlie has dead deliveries, alpha is fine
  const y = (name: string) => app.layout(`nav-agent-${name}`)!.y;
  expect(y("bravo")).toBeLessThan(y("charlie"));
  expect(y("charlie")).toBeLessThan(y("alpha"));
  expect(app.texts()).toContain("agent-a.test:9000");
  expect(app.texts().some((t) => t.startsWith("Updated "))).toBe(true);
});

test("an agent's stats open their sections", async () => {
  const app = await phone();
  await app.waitFor("v0.6.4 · up 2h 0m");
  await app.press("nav-agent-alpha");
  await app.waitFor("stat-pending");
  expect(app.accessibility("stat-pending")?.label).toBe("Pending: 4");
  expect(app.accessibility("stat-webhooks")?.label).toBe("Webhooks: 3");
  await app.press("stat-pending");
  await app.waitFor("Nothing matches these filters.");
  expect(app.texts()).toContain("Status: Pending");
  const q = app.requests().find((r) => r.url.includes("/api/deliveries?"))!;
  expect(decodeURIComponent(q.url)).toContain("f.status==pending");
});

test("Activity filters by severity and groups by day", async () => {
  const app = await phone();
  await app.waitFor("1 agent unreachable");
  await app.press("tab-activity");
  await app.waitFor("upstream timed out · POST · https://api.example.com/v1/pay");
  expect(app.texts()).toContain("TODAY");
  expect(app.texts()).toContain("proxy auth failed");
  await app.press("text:Errors");
  await app.waitUntil(() => !app.texts().includes("proxy auth failed"));
  expect(app.texts()).toContain("upstream timed out · POST · https://api.example.com/v1/pay");
  await app.press("text:Warnings");
  await app.waitFor("proxy auth failed");
  expect(app.texts()).not.toContain("upstream timed out · POST · https://api.example.com/v1/pay");
  // problems across agents, as cards
  expect(app.texts()).toContain("bravo is unreachable");
});
