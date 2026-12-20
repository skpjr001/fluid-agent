import { expect, open, test } from "nsh/test";

const status = (version: string, extra: Record<string, unknown> = {}) => ({
  version,
  started_at: "2026-12-14T06:00:00Z",
  uptime_sec: 3600,
  active_tunnels: 0,
  logs_dropped: 0,
  tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" },
  environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 0, profiles: 0, clients: 1, allowed_hosts: 2, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 5, failed: 0, dead: 2 },
  deployment: [{ level: "warn", topic: "proxy", message: "forward proxy is plain HTTP" }],
  ...extra,
});

const A = "http://agent-a.test:9000";
const B = "http://agent-b.test:9000";
const saved = (list: { id: string; name: string; url: string; token: string }[]) => ({ agents: JSON.stringify(list) });

const agentA = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status("v0.6.2") },
};

test("adds an agent after testing the connection", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", network: agentA });
  await app.waitFor("No agents yet. Add one with its console URL and an admin token from its admin.json.");
  await app.press("fleet-add");
  await app.type("agent-name", "mumbai-1");
  await app.type("agent-url", "agent-a.test:9000/");
  await app.type("agent-token", "secret-editor-token");
  await app.press("agent-test");
  await app.waitFor("Connected as admin (editor) · fluid-agent v0.6.2");
  await app.press("agent-save");
  await app.waitFor("Added mumbai-1");
  const list = JSON.parse(app.storage().agents);
  expect(list.length).toBe(1);
  expect(list[0].url).toBe(A); // scheme added, trailing slash removed
  expect(list[0].token).toBe("secret-editor-token");
  const auth = app.requests().find((r) => r.url === `${A}/api/whoami`)!;
  expect(auth.headers["authorization"] ?? auth.headers["Authorization"]).toBe("Bearer secret-editor-token");
});

test("the fleet shows each agent's health, unreachable ones included", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([
      { id: "a", name: "mumbai-1", url: A, token: "ta" },
      { id: "b", name: "delhi-1", url: B, token: "tb" },
    ]),
    network: { ...agentA, [`GET ${B}/api/whoami`]: { error: "connection refused" }, [`GET ${B}/api/status`]: { error: "connection refused" } },
  });
  await app.waitFor("v0.6.2");
  await app.waitFor("2 DEAD");
  await app.waitFor("1 WARNINGS");
  await app.waitUntil(() => app.texts().some((t) => t.includes("cannot reach delhi-1")));
  expect(app.texts()).toContain("1 / 2");
});

test("logs list calls and open the captured exchange", async () => {
  const log = {
    id: 30, ts: "2026-12-14T12:02:49.056+05:30", level: "warn", kind: "relay", direction: "outbound", msg: "relay failed",
    client: "app1", method: "POST", url: "https://nope.test/", status: 403, attrs: { code: "HOST_NOT_ALLOWED" }, has_payload: true,
  };
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs/summary*`]: { body: { by: "kind", items: [] } },
      [`GET ${A}/api/logs?*`]: { body: { items: [log], total: 1, limit: 100, offset: 0 } },
      [`GET ${A}/api/logs/30`]: {
        body: {
          log,
          masked: false,
          payload: { response: { headers: { ":status": ["403"], "X-Fluid-Error": ["HOST_NOT_ALLOWED"] }, body: '{"code":"HOST_NOT_ALLOWED"}', size: 27, stored: 27 } },
        },
      },
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-logs");
  await app.waitFor("relay failed · POST · https://nope.test/");
  await app.press("relay failed · POST · https://nope.test/");
  await app.waitFor("Log #30");
  await app.waitUntil(() => app.texts().some((t) => t.includes("X-Fluid-Error: HOST_NOT_ALLOWED")));
  expect(app.texts().some((t) => t.includes('"code": "HOST_NOT_ALLOWED"'))).toBe(true);
});

test("creating a proxy client shows its token once", async () => {
  const rules = { allowed_hosts: ["*.example.com"], allowed_ports: [443], allow_private: false, private_allowlist: [] };
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
      [`GET ${A}/api/proxy`]: { body: rules },
      [`GET ${A}/api/proxy/clients*`]: { body: { items: [{ name: "app1", token: "1cdf…bc", disabled: false }], total: 1, offset: 0, limit: 25 } },
      [`POST ${A}/api/proxy/clients`]: (req) => ({ status: 201, body: { name: JSON.parse(req.body!).name, token: "f".repeat(64), disabled: false } }),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-proxy");
  await app.waitFor("app1");
  await app.press("client-create");
  await app.type("client-name", "billing");
  await app.press("client-add");
  await app.waitFor("Client billing created");
  expect(app.texts()).toContain("f".repeat(64));
  const post = app.requests().find((r) => r.method === "POST")!;
  expect(JSON.parse(post.body!)).toEqual({ name: "billing" });
});

test("a webhook is saved with PUT and the agent's validation error is shown", async () => {
  let puts = 0;
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
      [`GET ${A}/api/webhooks*`]: { body: { items: [{ id: "demo", target: "http://app/in", async: true }], total: 1, offset: 0, limit: 25 } },
      [`PUT ${A}/api/webhooks/demo`]: () => (++puts === 1 ? { status: 400, body: { error: "target: must be an absolute http(s) URL" } } : { body: { id: "demo" } }),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-webhooks");
  await app.waitFor("demo");
  await app.press("demo");
  await app.press("resource-edit");
  await app.press("resource-save");
  await app.waitFor("text:target: must be an absolute http(s) URL");
  await app.press("resource-save");
  await app.waitFor("Saved webhook demo");
  const put = app.requests().filter((r) => r.method === "PUT")[0];
  expect(JSON.parse(put.body!)).toEqual({ id: "demo", target: "http://app/in", async: true });
});

test("a viewer token gets a read-only console", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      [`GET ${A}/api/whoami`]: { body: { name: "ops", role: "viewer" } },
      [`GET ${A}/api/status`]: { body: status("v0.6.2") },
      [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
      [`GET ${A}/api/webhooks*`]: { body: { items: [{ id: "demo", target: "http://app/in" }], total: 1, offset: 0, limit: 25 } },
    },
  });
  await app.waitFor("VIEWER");
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-webhooks");
  await app.waitFor("demo");
  expect(app.shows("new-webhooks")).toBe(false);
  await app.press("demo");
  await app.waitFor("resource-copy");
  expect(app.shows("resource-edit")).toBe(false);
  expect(app.shows("resource-delete")).toBe(false);
});

test("on a phone agents and their sections open as pages", async () => {
  const app = await open("./App.tsx", {
    width: 412,
    height: 915,
    platform: "android",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: { ...agentA, [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } } },
  });
  await app.waitFor("v0.6.2 · up 1h 0m"); // the agent's row on the Agents page
  expect(app.shows("nav-fleet")).toBe(false); // no desktop sidebar
  await app.press("nav-agent-mumbai-1");
  await app.waitFor("Connected"); // the agent's page: its status and its sections
  await app.waitFor("2 DEAD"); // the Deliveries row's badge
  await app.press("nav-logs");
  await app.waitFor("No log entries: try a wider time range or fewer filters.");
  await app.back();
  await app.waitFor("Connected");
  await app.back();
  await app.waitFor("v0.6.2 · up 1h 0m");
});

test("on a phone a long log entry scrolls", async () => {
  const lines = Array.from({ length: 120 }, (_, i) => `line ${i}`).join("\n") + "\nEND-OF-BODY";
  const log = { id: 7, ts: "2026-12-14T12:00:00Z", level: "info", kind: "relay", direction: "outbound", msg: "relay ok", method: "GET", url: "https://api.test/x", status: 200 };
  const app = await open("./App.tsx", {
    width: 412,
    height: 915,
    platform: "android",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs/summary*`]: { body: { by: "kind", items: [] } },
      [`GET ${A}/api/logs?*`]: { body: { items: [log], total: 1, limit: 100, offset: 0 } },
      [`GET ${A}/api/logs/7`]: { body: { log, masked: false, payload: { response: { headers: { ":status": ["200"] }, body: lines, size: lines.length, stored: lines.length } } } },
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-logs");
  await app.press("relay ok · GET · https://api.test/x");
  await app.waitFor("Log #7");
  const close = app.layout("label:Close")!;
  expect(close.clipped).toBe(false); // the header stays on screen
  const body = app.layout("modal-body")!;
  expect(body.y + body.height).toBeLessThanOrEqual(915);
  await app.scroll("modal-body", 5000);
  const end = app.layout("modal-end")!;
  expect(end.clipped).toBe(false);
  expect(end.y + end.height).toBeLessThanOrEqual(915);
});

test("on a phone the proxy screen fits the width", async () => {
  const clients = [
    { name: "billing-service-prod", token: "1cdf…a9bc", disabled: false, updated_at: "2026-12-14T06:00:00Z" },
    { name: "app1", token: "77aa…01ff", disabled: true },
  ];
  const rules = {
    allowed_hosts: ["*.example.com"],
    allowed_ports: [443],
    allow_private: false,
    private_allowlist: [],
  };
  const W = 412;
  const app = await open("./App.tsx", {
    width: W,
    height: 915,
    platform: "android",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
      [`GET ${A}/api/proxy`]: { body: rules },
      [`GET ${A}/api/proxy/clients*`]: { body: { items: clients, total: clients.length, offset: 0, limit: 25 } },
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-proxy");
  await app.waitFor("billing-service-prod");
  const bad: string[] = [];
  const fits = (sel: string) => {
    const l = app.layout(sel);
    if (!l) return bad.push(`${sel}: not on screen`);
    // Horizontal fit only: what is below the fold scrolls into view.
    if (l.width < 8 || l.x < 0 || l.x + l.width > W + 0.5) bad.push(`${sel}: x=${l.x} w=${l.width}`);
  };
  for (const s of ["text:billing-service-prod", "text:1cdf…a9bc", "text:77aa…01ff", "client-rotate-billing-service-prod", "client-delete-app1", "proxy-howto"]) fits(s);
  await app.press("client-create");
  for (const s of ["client-name", "client-add"]) fits(s);
  await app.press("text:Cancel");
  await app.press("rules-edit");
  for (const s of ["rules-save", "rules-hosts", "rules-ports", "rules-private", "text:Allow private / loopback / metadata destinations"]) fits(s);
  expect(bad).toEqual([]);
});

test("on a phone an agent is added in a sheet and opens its page", async () => {
  const app = await open("./App.tsx", { width: 412, height: 915, platform: "android", network: agentA });
  await app.waitFor("No agents yet. Add one with its console URL and an admin token from its admin.json.");
  await app.press("fleet-add"); // the header's Add
  await app.type("agent-name", "mumbai-1");
  await app.type("agent-url", "agent-a.test:9000");
  await app.type("agent-token", "secret-editor-token");
  await app.press("agent-test");
  await app.waitFor("Connected as admin (editor) · fluid-agent v0.6.2");
  await app.press("agent-save");
  await app.waitFor("Added mumbai-1");
  await app.waitFor("Connected"); // the new agent's page, pushed over Agents
  expect(app.shows("nav-logs")).toBe(true);
  await app.back();
  await app.waitFor("v0.6.2 · up 1h 0m");
});

test("on a phone the tab bar has Activity across agents and Settings", async () => {
  const warn = (id: number, ts: string, msg: string) => ({ id, ts, level: "warn", kind: "relay", direction: "outbound", msg, method: "POST", url: "https://x.test/", status: 502 });
  const app = await open("./App.tsx", {
    width: 412,
    height: 915,
    platform: "android",
    // the app's own tab bar: the system's has no views a test can press
    storage: { ...saved([
      { id: "a", name: "mumbai-1", url: A, token: "ta" },
      { id: "b", name: "delhi-1", url: B, token: "tb" },
    ]), tabBar: "app" },
    network: {
      ...agentA,
      [`GET ${A}/api/logs?*`]: { body: { items: [warn(1, "2026-12-14T10:00:00Z", "older relay failure")], total: 1, limit: 30, offset: 0 } },
      [`GET ${B}/api/whoami`]: { body: { name: "ops", role: "viewer" } },
      [`GET ${B}/api/status`]: { body: status("v0.6.2", { deliveries: { pending: 0, inflight: 0, delivered: 1, failed: 0, dead: 0 } }) },
      [`GET ${B}/api/logs?*`]: { body: { items: [warn(2, "2026-12-14T11:00:00Z", "newer relay failure")], total: 1, limit: 30, offset: 0 } },
    },
  });
  await app.waitFor("v0.6.2 · up 1h 0m");
  await app.press("tab-activity");
  await app.waitFor("2 dead deliveries on mumbai-1"); // needs attention
  await app.waitFor("newer relay failure · POST · https://x.test/");
  const texts = app.texts();
  expect(texts.indexOf("newer relay failure · POST · https://x.test/")).toBeLessThan(texts.indexOf("older relay failure · POST · https://x.test/"));
  await app.press("2 dead deliveries on mumbai-1"); // opens the agent's Deliveries, back on the Agents tab
  await app.waitFor("Retry all dead");
  expect(app.accessibility("tab-agents")?.selected).toBe(true); // going to an agent shows the Agents tab
  await app.press("tab-settings");
  await app.waitFor("Tokens stay on this device");
  await app.press("Dark");
  expect(app.storage().appearance).toBe("dark");
});
