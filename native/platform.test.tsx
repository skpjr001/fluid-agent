// The app as part of each platform: the application menu's shortcuts on the
// desktops, closing the window to the tray (macOS, Windows) or quitting
// (Linux), the settings each platform offers, the system tab bar on phones,
// and which health changes notify.
import { expect, open, test } from "nsh/test";
import { changes } from "./src/platform";
import type { Health } from "./src/store";

const A = "http://agent-a.test:9000";
const B = "http://agent-b.test:9000";
const status = (dead = 0) => ({
  version: "v0.6.6", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "", webhooks: 0, ingest_rules: 0, profiles: 0, clients: 0, allowed_hosts: 0, errors: {} },
  database: { path: "", retention_days: 14, size_bytes: 0 }, deliveries: { pending: 0, inflight: 0, delivered: 0, failed: 0, dead }, deployment: [],
});
const empty = { body: { items: [], total: 0, limit: 50, offset: 0 } };
const network = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status() },
  [`GET ${B}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${B}/api/status`]: { body: status() },
  "GET *api/health": { status: 404, body: { error: "not found" } }, // an agent too old for health checks
  "GET *": empty,
};
const storage = {
  agents: JSON.stringify([
    { id: "a", name: "alpha", url: A, token: "t" },
    { id: "b", name: "bravo", url: B, token: "t" },
  ]),
};
const desktop = (os: "macos" | "windows" | "linux") => open("./App.tsx", { width: 1280, height: 820, platform: os, storage, network: network as never });

for (const os of ["macos", "windows", "linux"] as const) {
  test(`${os}: the application menu's shortcuts move around the app`, async () => {
    const app = await desktop(os);
    await app.waitFor("nav-agent-alpha");
    await app.keyboard.press("mod+alt+1"); // the first agent in the sidebar's order
    await app.waitFor("crumb-agent");
    expect(app.texts()).toContain("alpha");
    await app.keyboard.press("mod+2"); // its second section
    await app.waitFor("text:Events");
    await app.keyboard.press("mod+]"); // the next agent, same section
    await app.waitUntil(() => app.texts().includes("bravo") && app.texts().includes("Events"));
    await app.keyboard.press("mod+0");
    await app.waitFor("text:All agents");
    await app.keyboard.press("mod+,");
    await app.waitFor("settings-screen");
    await app.keyboard.press("mod+n");
    await app.waitFor("agent-name");
  });

  test(`${os}: the menu toggles the sidebar and live updates, and they are kept`, async () => {
    const app = await desktop(os);
    await app.waitFor("nav-agent-alpha");
    await app.keyboard.press("mod+alt+s");
    await app.waitUntil(() => JSON.parse(app.storage().sidebar ?? "{}").collapsed === true);
    await app.keyboard.press("mod+alt+s");
    await app.waitUntil(() => JSON.parse(app.storage().sidebar ?? "{}").collapsed === false);
    await app.keyboard.press("mod+l");
    await app.waitUntil(() => app.storage().live === "0");
  });

  test(`${os}: Settings offers notifications and opening at login`, async () => {
    const app = await desktop(os);
    await app.waitFor("nav-settings");
    await app.press("nav-settings");
    await app.waitFor("settings-notify");
    expect(app.texts()).toContain("Notify me about my agents");
    expect(app.texts()).toContain("Open Fluid Agent when I log in");
  });
}

for (const os of ["macos", "windows"] as const) {
  test(`${os}: closing the window keeps the app running in the tray`, async () => {
    const app = await desktop(os);
    await app.waitFor("nav-agent-alpha");
    await app.window("main").pressClose();
    expect(app.windowIds()).toEqual([]);
    expect(app.quit()).toBe(false);
  });
}

test("linux: closing the window quits (GNOME shows no tray without an extension)", async () => {
  const app = await desktop("linux");
  await app.waitFor("nav-agent-alpha");
  await app.window("main").pressClose();
  expect(app.quit()).toBe(true);
});

test("web: no login item, but notifications", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "web", storage, network: network as never });
  await app.waitFor("nav-settings");
  await app.press("nav-settings");
  await app.waitFor("settings-notify");
  expect(app.texts()).not.toContain("Open Fluid Agent when I log in");
});

for (const os of ["ios", "android"] as const) {
  test(`${os}: phones use the system tab bar, with notifications in Settings`, async () => {
    const app = await open("./App.tsx", { width: 390, height: 844, platform: os, storage, network: network as never });
    await app.waitFor("alpha");
    expect(app.layout("tab-activity")).toBe(null); // the app's own bar is not drawn
    const own = await open("./App.tsx", { width: 390, height: 844, platform: os, storage: { ...storage, tabBar: "app" }, network: network as never });
    await own.waitFor("alpha");
    await own.press("tab-settings");
    await own.waitFor("settings-notify");
    expect(own.texts()).toContain("Notify me about my agents");
    expect(own.texts()).not.toContain("Open Fluid Agent when I log in");
  });
}

test("a narrow desktop window has the app's glass tab bar (no system bar there)", async () => {
  const app = await open("./App.tsx", { width: 600, height: 800, platform: "macos", storage, network: network as never });
  await app.waitFor("tab-activity");
  await app.press("tab-activity");
  await app.waitFor("text:Activity");
});

// ---------------------------------------------------------------- notifications

const agent = { id: "a", name: "alpha", url: A, token: "t" };
const up = (dead = 0, failing: string[] = []): Health => ({
  state: "up",
  status: status(dead) as never,
  checks: {
    listeners: ["proxy", "webhook", "admin"].map((name) => ({ name, live: !failing.includes(name), ready: !failing.includes(name) })),
    database: { ok: true },
  } as never,
});
const down: Health = { state: "down", error: "connection refused" };
const seen = (state: "up" | "down", dead = 0, failing: string[] = []) => ({ state, dead, failing });

test("the first report only sets the baseline", () => {
  expect(changes(agent, undefined, down)).toEqual([]);
  expect(changes(agent, undefined, up(5, ["proxy"]))).toEqual([]);
});

test("an agent going down, and coming back, notifies", () => {
  expect(changes(agent, seen("up"), down)).toEqual([{ kind: "down", title: "alpha is unreachable", body: "connection refused" }]);
  expect(changes(agent, seen("down"), up())).toEqual([{ kind: "up", title: "alpha is back", body: "The agent is answering again." }]);
});

test("new dead deliveries and newly failing checks notify; old ones do not", () => {
  expect(changes(agent, seen("up", 2), up(5))).toEqual([{ kind: "dead", title: "3 new dead deliveries on alpha", body: "Out of retries: retry them from Deliveries." }]);
  expect(changes(agent, seen("up", 5), up(5))).toEqual([]);
  expect(changes(agent, seen("up", 5), up(2))).toEqual([]); // retried: fewer is good news
  expect(changes(agent, seen("up", 0, ["proxy"]), up(0, ["proxy"]))).toEqual([]);
  expect(changes(agent, seen("up", 0, ["proxy"]), up(0, ["proxy", "webhook"]))).toEqual([{ kind: "checks", title: "Health check failing on alpha", body: "Not answering: proxy, webhook" }]);
});

test("checking is not a change", () => {
  expect(changes(agent, seen("up"), { state: "checking" })).toEqual([]);
});
