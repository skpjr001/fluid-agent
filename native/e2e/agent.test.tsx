// End to end: the app against a real fluid-agent, the image built from this
// repository's Dockerfile running in Podman (e2e/run.sh starts it, writes
// e2e/agent.json, runs these and cleans up). Nothing is stubbed: the app
// talks to the agent over the network (`network: "live"`), and what it
// changes is read back from the agent.
//
// Without an agent (a plain `nsh test .`) these are skipped.
import { expect, open, test } from "nsh/test";
import agent from "./agent.json";

const live = agent.url ? test : test.skip;
/** `--target macos` (TARGET=macos): the real AppKit host draws the app. Phones
 * run only on their own targets, and every desktop test runs as macOS. */
const native = !!agent.target;
const headlessOnly = agent.url && !native ? test : test.skip;
const nativeOnly = agent.url && native ? test : test.skip;
const saved = (token: string, name = "e2e") => ({ agents: JSON.stringify([{ id: "e", name, url: agent.url, token }]) });
const desktop = (storage: Record<string, string>, os: "macos" | "windows" | "linux" = "macos") =>
  open("../App.tsx", { width: 1280, height: 820, platform: os, storage, network: "live" });
const shows = (app: Awaited<ReturnType<typeof open>>, part: string) => app.texts().some((t) => t.includes(part));
const WAIT = { timeout: 15_000 };

live("adding the agent tests the connection with its editor token", async () => {
  const app = await open("../App.tsx", { width: 1280, height: 820, platform: "macos", network: "live" });
  await app.waitFor("fleet-add");
  await app.press("fleet-add");
  await app.type("agent-name", "e2e");
  await app.type("agent-url", agent.url);
  await app.type("agent-token", agent.editor);
  await app.press("agent-test");
  await app.waitUntil(() => shows(app, `(editor) · fluid-agent ${agent.version}`), WAIT);
  await app.press("agent-save");
  await app.waitFor("Added e2e");
  expect(JSON.parse(app.storage().agents)[0].url).toBe(agent.url);
});

live("a wrong token is refused by the agent, and the form says why", async () => {
  const app = await open("../App.tsx", { width: 1280, height: 820, platform: "linux", network: "live" });
  await app.press("fleet-add");
  await app.type("agent-name", "wrong");
  await app.type("agent-url", agent.url);
  await app.type("agent-token", "not-a-real-token-0000000000000000");
  await app.press("agent-test");
  await app.waitUntil(() => shows(app, "refused (401)"), WAIT);
});

live("an agent nobody answers for is unreachable and needs attention", async () => {
  const app = await desktop({
    agents: JSON.stringify([
      { id: "e", name: "e2e", url: agent.url, token: agent.editor },
      { id: "x", name: "gone", url: agent.closed, token: "t" },
    ]),
  });
  await app.waitUntil(() => shows(app, "Unreachable"), WAIT);
  await app.waitUntil(() => app.texts().includes("Connected") || shows(app, agent.version), WAIT);
  // problems first in the sidebar: the unreachable agent leads
  const order = app.texts().filter((t) => t === "gone" || t === "e2e");
  expect(order[0]).toBe("gone");
});

for (const os of ["macos", "windows", "linux"] as const) {
  live(`${os}: the menu's shortcuts open the real agent's sections`, async () => {
    const app = await desktop(saved(agent.editor), os);
    await app.waitFor("nav-agent-e2e");
    await app.waitUntil(() => shows(app, agent.version), WAIT);
    await app.keyboard.press("mod+alt+1");
    await app.waitFor("crumb-agent");
    await app.press("nav-system"); // Status: the agent's own health checks, run in the container
    await app.waitFor("health-checks", WAIT);
    await app.waitUntil(() => app.texts().includes("ALL 4 CHECKS PASS"), WAIT);
    expect(app.accessibility("check-proxy")?.label).toMatch(/^Proxy: ok, at \d\d:\d\d:\d\d$/);
    expect(app.accessibility("check-database")?.label).toMatch(/^Database: ok, at \d\d:\d\d:\d\d$/);
    expect(app.texts()).toContain("a podman container"); // the agent knows where it runs
    await app.keyboard.press("mod+0");
    await app.waitFor("text:All agents");
  });
}

live("a proxy client created in the app is kept by the agent", async () => {
  const name = `e2e-${Date.now().toString(36)}`;
  const app = await desktop(saved(agent.editor), "linux");
  await app.waitFor("nav-agent-e2e");
  await app.press("nav-agent-e2e");
  await app.press("nav-proxy");
  await app.waitFor("client-create", WAIT);
  await app.press("client-create");
  await app.type("client-name", name);
  await app.press("client-add");
  await app.waitFor(`Client ${name} created`, WAIT);
  // a fresh app reads it back from the agent
  const again = await desktop(saved(agent.editor), "linux");
  await again.waitFor("nav-agent-e2e");
  await again.press("nav-agent-e2e");
  await again.press("nav-proxy");
  await again.waitFor(name, WAIT);
});

live("the configuration JSON is the real agent's, with its secrets masked", async () => {
  const app = await desktop(saved(agent.editor), "linux");
  await app.waitFor("nav-agent-e2e");
  await app.press("nav-agent-e2e");
  await app.press("nav-config");
  await app.waitFor("config-json", WAIT);
  const all = app.texts().join("\n");
  expect(all).toContain('"admin.json"');
  expect(all).toContain("FLUID_ADMIN_ADDR"); // run.sh sets it
  expect(all).not.toContain(agent.editor);
  expect(all).not.toContain(agent.viewer);
  await app.press("config-file-admin.json");
  expect(app.texts().join("\n")).toContain('"********"');
});

live("Validate asks the real agent and saves nothing", async () => {
  const app = await desktop(saved(agent.editor), "linux");
  await app.waitFor("nav-agent-e2e");
  await app.press("nav-agent-e2e");
  await app.press("nav-access");
  await app.waitFor("access-edit", WAIT);
  await app.press("access-edit");
  await app.clear("access-proxy");
  await app.type("access-proxy", "not-an-address");
  await app.press("access-validate");
  await app.waitUntil(() => shows(app, "not-an-address"), WAIT);
  expect(app.shows("access-valid")).toBe(false);
  await app.clear("access-proxy");
  await app.type("access-proxy", "10.0.0.0/8");
  await app.press("access-validate");
  await app.waitFor("access-valid", WAIT);
  // nothing was written: the agent still has its own list
  await app.press("Cancel");
  await app.press("nav-config");
  await app.waitFor("config-json", WAIT);
  await app.press("config-file-access.json");
  expect(app.texts().join("\n")).not.toContain("not-an-address");
});

live("the agent's viewer token gives a read-only console", async () => {
  const app = await desktop(saved(agent.viewer), "linux");
  await app.waitFor("VIEWER", WAIT);
  await app.press("nav-agent-e2e");
  await app.press("nav-proxy");
  await app.waitUntil(() => shows(app, "Proxy"), WAIT);
  expect(app.shows("client-create")).toBe(false);
});

for (const os of ["ios", "android"] as const) {
  headlessOnly(`${os}: a phone opens the real agent and its Activity`, async () => {
    const app = await open("../App.tsx", { width: 390, height: 844, platform: os, storage: { ...saved(agent.editor), tabBar: "app" }, network: "live" });
    await app.waitUntil(() => shows(app, agent.version), WAIT);
    await app.press("e2e");
    await app.waitUntil(() => shows(app, `Connected · ${agent.version}`), WAIT);
    await app.press("tab-activity");
    await app.waitFor("text:Activity", WAIT);
    await app.press("tab-settings");
    await app.waitFor("settings-notify");
  });
}

// ---------------------------------------------------------------- native

nativeOnly("the native window: glass sidebar on the system backdrop, light and dark", async () => {
  const app = await open("../App.tsx", {
    width: 1280,
    height: 820,
    platform: "macos",
    colorScheme: "light",
    storage: {
      agents: JSON.stringify([
        { id: "e", name: "e2e", url: agent.url, token: agent.editor },
        { id: "x", name: "gone", url: agent.closed, token: "t" },
      ]),
    },
    network: "live",
  });
  await app.waitUntil(() => shows(app, agent.version) && shows(app, "Unreachable"), WAIT);
  await app.screenshot(`${agent.shots}/fleet-light.png`);
  await app.press("sidebar-toggle"); // the folded rail holds the traffic lights too
  await app.wait(300);
  await app.screenshot(`${agent.shots}/rail-light.png`);
  await app.press("sidebar-toggle");
  await app.wait(300);
  await app.setColorScheme("dark");
  await app.wait(300);
  await app.screenshot(`${agent.shots}/fleet-dark.png`);
  await app.press("nav-agent-e2e");
  await app.press("nav-system");
  await app.waitUntil(() => app.texts().includes("ALL 4 CHECKS PASS"), WAIT);
  await app.screenshot(`${agent.shots}/status-dark.png`);
  await app.press("nav-settings");
  await app.waitFor("settings-notify");
  await app.setColorScheme("light");
  await app.wait(300);
  await app.screenshot(`${agent.shots}/settings-light.png`);
  // the window reports itself as the platform has it
  expect(app.window("main").state()?.visible ?? true).toBe(true);
});

live("an email integration made in the app sends a real test email (run.sh checks Mailpit)", async () => {
  const app = await desktop(saved(agent.editor));
  await app.waitFor("nav-agent-e2e");
  await app.press("nav-agent-e2e");
  await app.press("nav-alerts");
  await app.waitFor("integration-add", WAIT);
  await app.press("integration-add");
  await app.press("integration-type-smtp");
  await app.press("JSON");
  const [host, port] = agent.smtp.split(":");
  const config = {
    id: "e2e-mail",
    type: "smtp",
    description: "Mailpit",
    smtp: { host, port: Number(port), security: "none", from_name: "Fluid E2E", from_email: "agent@e2e.test", to: ["ops@e2e.test"], cc: ["lead@e2e.test"], bcc: ["audit@e2e.test"] },
  };
  await app.clear("integration-json");
  await app.type("integration-json", JSON.stringify(config));
  await app.press("integration-validate");
  await app.waitFor("integration-valid", WAIT);
  await app.press("integration-save");
  await app.waitFor("integration-e2e-mail", WAIT);

  await app.press("integration-check-e2e-mail");
  await app.waitFor("step-ehlo", WAIT);
  await app.press("check-close");

  await app.press("integration-test-e2e-mail");
  await app.press("test-send");
  await app.waitFor("test-result", WAIT);
  expect(app.texts()).toContain("Test sent: check the inbox.");

  // e2e/run.sh then reads Mailpit's inbox: From, To, Cc, the Bcc copy and no Bcc header
  await app.press("Close");
  app.onDialog(() => "Delete");
  await app.press("integration-delete-e2e-mail");
  await app.waitFor("Deleted e2e-mail", WAIT);
});

live("the real agent streams its health checks (SSE), each with the time it ran", async () => {
  const app = await desktop(saved(agent.editor));
  await app.waitFor("nav-agent-e2e");
  await app.press("nav-agent-e2e");
  await app.press("nav-system");
  await app.waitUntil(() => app.texts().includes("· Live: the agent sends its checks every 10s"), WAIT);
  expect(app.texts().some((t) => t.startsWith("Checked "))).toBe(true);
  expect(app.accessibility("check-proxy")?.label).toMatch(/^Proxy: ok, at \d\d:\d\d:\d\d$/);
});
