// Copying (buttons, and the menu a right click or a held finger opens) and
// sharing (phones, where the platform has a share sheet).
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const status = {
  version: "v0.6.2", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" },
  environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 0, profiles: 0, clients: 1, allowed_hosts: 2, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 5, failed: 0, dead: 0 },
  deployment: [],
};
const storage = { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]) };
const log = {
  id: 30, ts: "2026-12-14T12:02:49.056+05:30", level: "warn", kind: "relay", direction: "outbound", msg: "relay failed",
  client: "app1", method: "POST", url: "https://nope.test/v1/orders", status: 403, has_payload: true,
};
const network = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status },
  [`GET ${A}/api/logs/summary*`]: { body: { by: "kind", items: [] } },
  [`GET ${A}/api/logs?*`]: { body: { items: [log], total: 1, limit: 100, offset: 0 } },
  [`GET ${A}/api/logs/30`]: {
    body: {
      log,
      masked: false,
      payload: {
        request: { headers: { ":authority": ["nope.test"], "Content-Type": ["application/json"], "X-Note": ["it's"] }, body: '{"qty":1}', size: 9, stored: 9 },
        response: { headers: { ":status": ["403"] }, body: '{"code":"HOST_NOT_ALLOWED"}', size: 27, stored: 27 },
      },
    },
  },
  [`GET ${A}/api/proxy`]: { body: { allowed_hosts: [], allowed_ports: [443], allow_private: false, private_allowlist: [] } },
  [`GET ${A}/api/proxy/clients*`]: { body: { items: [], total: 0, offset: 0, limit: 25 } },
  [`POST ${A}/api/proxy/clients`]: { status: 201, body: { name: "billing", token: "f".repeat(64), disabled: false } },
};

test("a log entry copies as JSON, as cURL and by its parts", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-logs");
  await app.press("relay failed · POST · https://nope.test/v1/orders");
  await app.waitFor("log-copy-json");
  await app.press("log-copy-json");
  expect(JSON.parse(app.clipboard()!).log.msg).toBe("relay failed");
  await app.waitFor("Log entry copied");
  await app.press("log-copy-curl");
  expect(app.clipboard()).toBe(
    ["curl -X POST 'https://nope.test/v1/orders'", "-H 'Content-Type: application/json'", `-H 'X-Note: it'\\''s'`, `--data-raw '{"qty":1}'`].join(" \\\n  "),
  );
  await app.press("log-copy-url");
  expect(app.clipboard()).toBe("https://nope.test/v1/orders");
  await app.press("log-res-body-copy");
  expect(app.clipboard()).toBe('{\n  "code": "HOST_NOT_ALLOWED"\n}');
  // no share sheet on Linux: no Share button
  expect(app.texts()).not.toContain("Share…");
});

test("a right click on an agent copies its URL", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network });
  await app.waitFor("agent-card-mumbai-1");
  await app.rightClick("agent-card-mumbai-1");
  await app.press("Copy URL");
  expect(app.clipboard()).toBe(A);
  await app.waitFor("Agent URL copied");
});

test("a new client's token copies as a proxy URL", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-proxy");
  await app.press("client-create");
  await app.type("client-name", "billing");
  await app.press("client-add");
  await app.waitFor("secret-proxy-url-copy");
  await app.press("secret-proxy-url-copy");
  expect(app.clipboard()).toBe(`http://billing:${"f".repeat(64)}@agent-a.test:8080`);
  await app.press("secret-header-copy");
  expect(app.clipboard()).toBe(`X-Agent-Key: ${"f".repeat(64)}`);
});

test("on a phone a held row offers copying, and the agent page copies its URL", async () => {
  const app = await open("./App.tsx", { width: 412, height: 915, platform: "android", storage, network });
  await app.waitFor("nav-agent-mumbai-1");
  await app.longPress("nav-agent-mumbai-1");
  await app.press("Copy URL");
  expect(app.clipboard()).toBe(A);
  await app.press("nav-agent-mumbai-1");
  await app.press("agent-copy-url");
  expect(app.clipboard()).toBe(A);
  // The share sheet (nsh-extra) is linked into the Android, iOS and macOS
  // builds only, not into headless runs: here Share stays hidden.
  expect(app.shows("agent-share")).toBe(false);
  await app.press("nav-logs");
  await app.waitFor("relay failed · POST · https://nope.test/v1/orders");
  await app.longPress("relay failed · POST · https://nope.test/v1/orders");
  await app.press("Copy URL");
  expect(app.clipboard()).toBe("https://nope.test/v1/orders");
});
