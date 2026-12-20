// Light and dark: the app follows the system, or the choice in Settings,
// with the admin console's palettes (nsh.json "theme").
import { expect, open, test } from "nsh/test";
import tokens from "../design/tokens.json";

const A = "http://agent-a.test:9000";
const network = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: {
    body: {
      version: "v0.6.2", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
      listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "docker", systemd: false },
      config: { dir: "/app/dynamic", loaded_at: "", webhooks: 0, ingest_rules: 0, profiles: 0, clients: 0, allowed_hosts: 0, errors: {} },
      database: { path: "", retention_days: 14, size_bytes: 0 }, deliveries: { pending: 0, inflight: 0, delivered: 0, failed: 0, dead: 2 }, deployment: [],
    },
  },
  [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 30, offset: 0 } },
};
const storage = { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "t" }]) };
const bg = (app: Awaited<ReturnType<typeof open>>, sel: string) => app.viewStyle(sel)?.backgroundColor?.slice(0, 7);

// The expected colours come from the design system itself, not from copies.
const C = tokens.color;
const rgb = (hex: string) => hex.slice(0, 7);
const LIGHT = { page: C.muted.light, primary: C.primary.light, glass: rgb(C.glass.light) };
const DARK = { page: C.muted.dark, primary: C.primary.dark, glass: rgb(C.glass.dark) };

test("a phone follows the system's appearance", async () => {
  const app = await open("./App.tsx", { width: 412, height: 915, platform: "android", colorScheme: "dark", storage, network });
  await app.waitFor("v0.6.2 · up 1h 0m");
  expect(bg(app, "agents-page")).toBe(DARK.page);
  expect(bg(app, "fleet-add")).toBe(DARK.primary);
  await app.setColorScheme("light");
  expect(bg(app, "agents-page")).toBe(LIGHT.page);
  expect(bg(app, "fleet-add")).toBe(LIGHT.primary);
});

test("Settings overrides the system's appearance, and it is remembered", async () => {
  const app = await open("./App.tsx", { width: 412, height: 915, platform: "android", colorScheme: "light", storage: { ...storage, tabBar: "app" }, network });
  await app.waitFor("v0.6.2 · up 1h 0m");
  await app.press("tab-settings");
  await app.press("Dark");
  expect(bg(app, "settings-page")).toBe(DARK.page);
  expect(app.storage().appearance).toBe("dark");
  await app.setColorScheme("light"); // the system changes; the choice stays
  expect(bg(app, "settings-page")).toBe(DARK.page);
  await app.press("System");
  expect(bg(app, "settings-page")).toBe(LIGHT.page);

  const again = await open("./App.tsx", { width: 412, height: 915, platform: "android", colorScheme: "light", storage: { ...storage, appearance: "dark" }, network });
  await again.waitFor("v0.6.2 · up 1h 0m");
  expect(bg(again, "agents-page")).toBe(DARK.page);
});

// Every platform NSH builds for: the phone layout on iOS and Android, the
// desktop layout elsewhere. The system starts dark, then turns light.
const PLATFORMS = [
  { os: "android", width: 412, height: 915, page: "agents-page", surface: { light: LIGHT.page, dark: DARK.page } },
  { os: "ios", width: 390, height: 844, page: "agents-page", surface: { light: LIGHT.page, dark: DARK.page } },
  { os: "macos", width: 1280, height: 820, page: "sidebar-panel", surface: { light: LIGHT.glass, dark: DARK.glass } },
  { os: "windows", width: 1280, height: 820, page: "sidebar-panel", surface: { light: LIGHT.glass, dark: DARK.glass } },
  { os: "linux", width: 1280, height: 820, page: "sidebar-panel", surface: { light: LIGHT.glass, dark: DARK.glass } },
  { os: "web", width: 1280, height: 820, page: "sidebar-panel", surface: { light: LIGHT.glass, dark: DARK.glass } },
] as const;

// background (inputs) in each palette
const INPUT = { light: C.background.light, dark: C.background.dark };

for (const p of PLATFORMS) {
  test(`${p.os}: follows the system's light and dark`, async () => {
    const app = await open("./App.tsx", { width: p.width, height: p.height, platform: p.os, colorScheme: "dark", storage, network });
    await app.waitFor("mumbai-1");
    expect(bg(app, p.page)).toBe(p.surface.dark);
    expect(bg(app, "fleet-add")).toBe(DARK.primary);
    // a sheet (phones) or a dialog (desktops) and the native input in it
    await app.press("fleet-add");
    await app.waitFor("agent-name");
    expect(bg(app, "agent-name")).toBe(INPUT.dark);
    await app.setColorScheme("light");
    expect(bg(app, "agent-name")).toBe(INPUT.light);
    await app.press("Close");
    expect(bg(app, p.page)).toBe(p.surface.light);
    expect(bg(app, "fleet-add")).toBe(LIGHT.primary);
  });
}

test("the desktop layout follows the appearance too", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", colorScheme: "dark", storage, network });
  await app.waitFor("v0.6.2");
  expect(bg(app, "fleet-add")).toBe(DARK.primary);
  await app.setColorScheme("light");
  expect(bg(app, "fleet-add")).toBe(LIGHT.primary);
});

test("the desktop's Settings section sets light, dark or the system's", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", colorScheme: "light", storage, network });
  await app.waitFor("v0.6.2");
  await app.press("nav-settings");
  await app.waitFor("settings-screen");
  expect(app.texts()).toContain("Appearance");
  await app.press("Dark");
  expect(bg(app, "settings-add")).toBe(DARK.primary);
  expect(app.storage().appearance).toBe("dark");
  await app.press("Light");
  expect(bg(app, "settings-add")).toBe(LIGHT.primary);
  await app.press("System");
  await app.setColorScheme("dark");
  expect(bg(app, "settings-add")).toBe(DARK.primary); // follows the system again
  expect(app.storage().appearance).toBe("system");
  // the sidebar's Settings entry is selected while it shows
  expect(app.accessibility("nav-settings")?.selected).toBe(true);
});
