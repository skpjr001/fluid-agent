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
  await app.waitFor("2 dead");
  await app.waitFor("1 warnings");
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
  const rules = { clients: [{ name: "app1", token: "1cdf…bc", disabled: false }], allowed_hosts: ["*.example.com"], allowed_ports: [443], allow_private: false, private_allowlist: [] };
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: {
      ...agentA,
      [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
      [`GET ${A}/api/proxy`]: { body: rules },
      [`POST ${A}/api/proxy/clients`]: (req) => ({ status: 201, body: { name: JSON.parse(req.body!).name, token: "f".repeat(64), disabled: false } }),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-proxy");
  await app.waitFor("app1");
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
      [`GET ${A}/api/webhooks`]: { body: [{ id: "demo", target: "http://app/in", async: true }] },
      [`PUT ${A}/api/webhooks/demo`]: () => (++puts === 1 ? { status: 400, body: { error: "target: must be an absolute http(s) URL" } } : { body: { id: "demo" } }),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-webhooks");
  await app.waitFor("demo");
  await app.press("demo");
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
      [`GET ${A}/api/webhooks`]: { body: [{ id: "demo", target: "http://app/in" }] },
    },
  });
  await app.waitFor("viewer");
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-webhooks");
  await app.waitFor("demo");
  expect(app.shows("new-webhooks")).toBe(false);
  await app.press("demo");
  await app.waitFor("Read only: this agent's token is a viewer token.");
  expect(app.shows("resource-save")).toBe(false);
});

test("on a phone the sidebar is a menu", async () => {
  const app = await open("./App.tsx", {
    width: 412,
    height: 915,
    platform: "android",
    storage: saved([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]),
    network: { ...agentA, [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } } },
  });
  await app.waitFor("v0.6.2");
  expect(app.shows("nav-agent-mumbai-1")).toBe(false);
  await app.press("nav-menu");
  await app.press("nav-agent-mumbai-1"); // opens the agent; the menu stays for its sections
  await app.press("nav-logs");
  await app.waitFor("mumbai-1 · Logs");
  await app.waitFor("No log entries match.");
  expect(app.shows("nav-logs")).toBe(false);
});
