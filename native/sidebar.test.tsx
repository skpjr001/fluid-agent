// The desktop sidebar (Linux, macOS, Windows): it folds to an icon rail,
// each agent's sections and each section group fold, and the app remembers.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const B = "http://agent-b.test:9000";
const status = (dead: number) => ({
  version: "v0.6.5", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 0, ingest_rules: 0, profiles: 0, clients: 0, allowed_hosts: 0, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 0 },
  deliveries: { pending: 0, inflight: 0, delivered: 0, failed: 0, dead }, deployment: [],
});
const network = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status(0) },
  [`GET ${A}/api/health`]: { status: 404, body: { error: "not found" } },
  [`GET ${B}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${B}/api/status`]: { body: status(3) },
  [`GET ${B}/api/health`]: { status: 404, body: { error: "not found" } },
  [`GET ${A}/api/*`]: { body: { items: [], total: 0, limit: 30, offset: 0 } },
  [`GET ${B}/api/*`]: { body: { items: [], total: 0, limit: 30, offset: 0 } },
};
const agents = JSON.stringify([
  { id: "a", name: "alpha", url: A, token: "t" },
  { id: "b", name: "bravo", url: B, token: "t" },
]);
const desktop = (storage: Record<string, string> = {}) =>
  open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage: { agents, ...storage }, network: network as never });

test("agents with problems come first and the fleet counts them", async () => {
  const app = await desktop();
  await app.waitFor("1 agent needs attention");
  const y = (id: string) => app.layout(id)!.y;
  expect(y("nav-agent-bravo")).toBeLessThan(y("nav-agent-alpha"));
  expect(app.accessibility("nav-fleet")).toBeTruthy();
});

test("an agent's sections and the section groups fold", async () => {
  const app = await desktop();
  await app.press("nav-agent-alpha");
  await app.waitFor("nav-sections-alpha");
  expect(app.accessibility("nav-overview")?.selected).toBe(true);
  expect(app.texts()).toContain("alpha");

  // fold the Configuration group: its sections go, the others stay
  await app.press("nav-group-alpha-Configuration");
  expect(app.shows("nav-webhooks")).toBe(false);
  expect(app.shows("nav-logs")).toBe(true);
  // a folded group still shows the section that is open
  await app.press("nav-group-alpha-Configuration");
  await app.press("nav-proxy");
  await app.press("nav-group-alpha-Configuration");
  expect(app.shows("nav-proxy")).toBe(true);
  expect(app.shows("nav-webhooks")).toBe(false);

  // the agent's chevron hides its sections without leaving the screen
  await app.press("nav-toggle-alpha");
  expect(app.shows("nav-sections-alpha")).toBe(false);
  expect(app.shows("crumb-agent")).toBe(true);
  await app.press("nav-toggle-alpha");
  expect(app.shows("nav-sections-alpha")).toBe(true);

  const saved = JSON.parse(app.storage().sidebar);
  expect(saved.open).toEqual(["a"]);
  expect(saved.closedGroups).toEqual(["Configuration"]);
});

test("the sidebar folds to an icon rail and is remembered", async () => {
  const app = await desktop();
  await app.waitFor("nav-agent-alpha");
  const wide = app.layout("sidebar")!.width;
  await app.press("sidebar-toggle");
  const narrow = app.layout("sidebar")!.width;
  expect(narrow).toBeLessThan(80);
  expect(wide).toBeGreaterThan(200);
  expect(app.accessibility("sidebar-toggle")?.label).toBe("Expand sidebar");

  // the rail still navigates: agent, then a section by its icon
  await app.press("nav-agent-alpha");
  await app.waitFor("nav-sections-alpha");
  await app.press("nav-logs");
  expect(app.accessibility("nav-logs")?.selected).toBe(true);
  expect(app.accessibility("nav-logs")?.label).toBe("Logs");
  expect(JSON.parse(app.storage().sidebar).collapsed).toBe(true);

  // a new start opens folded
  const again = await desktop({ sidebar: app.storage().sidebar });
  await again.waitFor("nav-agent-alpha");
  expect(again.layout("sidebar")!.width).toBeLessThan(80);
  await again.press("sidebar-toggle");
  expect(again.layout("sidebar")!.width).toBeGreaterThan(200);
});
