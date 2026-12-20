// The read-only configuration JSON (GET /api/config) and Validate in the
// editors (?dry_run: the agent checks, nothing is saved), on every platform.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const saved = { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]), tabBar: "app" };

const status = {
  version: "v0.6.8",
  started_at: "2026-12-14T06:00:00Z",
  uptime_sec: 3600,
  active_tunnels: 0,
  logs_dropped: 0,
  tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" },
  environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 0, profiles: 0, clients: 1, allowed_hosts: 1, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 0, failed: 0, dead: 0 },
  deployment: [],
};

const config = (errors: Record<string, string> = {}) => ({
  static: { path: "/app/config.json", from_env: ["FLUID_ADMIN_ADDR"], config: { admin_addr: ":9000", dynamic_dir: "/app/dynamic", reload_interval: "2s" } },
  dynamic: {
    dir: "/app/dynamic",
    loaded_at: "2026-12-14T06:00:00Z",
    files: {
      "proxy.json": { clients: [{ name: "dev", token: "********" }], allowed_hosts: ["api.example.com"], allowed_ports: [443] },
      "access.json": { proxy: { allow: ["10.0.0.0/8"] }, admin: { allow: ["*"] } },
      "webhooks/demo.json": { id: "demo", target: "http://app/in" },
    },
  },
  errors,
});

const network = (extra: Record<string, unknown> = {}) => ({
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status },
  [`GET ${A}/api/health`]: { status: 404, body: { error: "not found" } },
  [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
  [`GET ${A}/api/config`]: { body: config() },
  ...extra,
});

const desktop = (extra: Record<string, unknown> = {}) =>
  open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage: saved, network: network(extra) });

test("the configuration section shows every file as JSON, one at a time or all together", async () => {
  const app = await desktop();
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-config");
  await app.waitFor("config-json");
  expect(app.texts().join("\n")).toContain('"from_env": [');
  await app.waitFor("text:Set by environment variables: FLUID_ADMIN_ADDR override config.json, so editing those fields in the file has no effect.");
  await app.waitFor("config-valid");

  await app.press("config-file-proxy.json");
  const json = app.texts().join("\n");
  expect(json).toContain('"api.example.com"');
  expect(json).toContain('"********"');
  expect(json).not.toContain('"from_env"');

  await app.press("config-file-config.json");
  expect(app.texts().join("\n")).toContain('"reload_interval": "2s"');
  await app.waitFor("text:config.json (/app/config.json) is read at startup: changes need a restart.");
});

test("files the agent could not load are listed above the JSON", async () => {
  const app = await desktop({ [`GET ${A}/api/config`]: { body: config({ "/app/dynamic/webhooks/bad.json": "unexpected EOF" }) } });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-config");
  await app.waitFor("config-errors");
  expect(app.texts().join("\n")).toContain("/app/dynamic/webhooks/bad.json: unexpected EOF");
});

test("Validate in the webhook editor asks the agent with ?dry_run and saves nothing", async () => {
  let checks = 0;
  const app = await desktop({
    [`GET ${A}/api/webhooks*`]: { body: { items: [{ id: "demo", target: "http://app/in" }], total: 1, offset: 0, limit: 25 } },
    [`PUT ${A}/api/webhooks/demo?dry_run`]: () =>
      ++checks === 1 ? { status: 400, body: { error: "target: must be an absolute http(s) URL" } } : { body: { valid: true, config: { id: "demo" } } },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-webhooks");
  await app.waitFor("demo");
  await app.press("demo");
  await app.press("resource-edit");
  await app.press("resource-validate");
  await app.waitFor("text:target: must be an absolute http(s) URL");
  await app.press("resource-validate");
  await app.waitFor("resource-valid");
  expect(app.texts()).toContain("Valid: saving this would succeed.");
  const writes = app.requests().filter((r) => r.method !== "GET");
  expect(writes.length).toBe(2);
  expect(writes.every((r) => r.url.endsWith("?dry_run"))).toBe(true);
  expect(JSON.parse(writes[1].body!)).toEqual({ id: "demo", target: "http://app/in" });
});

test("Validate in the proxy rules and proxy allowlist editors", async () => {
  const app = await desktop({
    [`GET ${A}/api/proxy`]: { body: { allowed_hosts: ["api.example.com"], allowed_ports: [443], allow_private: false, private_allowlist: [] } },
    [`GET ${A}/api/proxy/clients*`]: { body: { items: [], total: 0, offset: 0, limit: 25 } },
    [`PUT ${A}/api/proxy?dry_run`]: { body: { valid: true, config: {} } },
    [`GET ${A}/api/access`]: {
      body: { proxy: ["10.0.0.0/8"], admin: ["*"], default: ["127.0.0.0/8"], client_ip: "127.0.0.1", admin_locked: true, trusted_proxies: [], notes: [] },
    },
    [`GET ${A}/api/access/routes*`]: { body: { items: [], total: 0, offset: 0, limit: 10 } },
    [`PUT ${A}/api/access?dry_run`]: { status: 400, body: { error: 'proxy.allow[0]: "nope" is not an IP, CIDR or wildcard' } },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-proxy");
  await app.press("rules-edit");
  await app.press("rules-validate");
  await app.waitFor("rules-valid");
  const put = app.requests().find((r) => r.method === "PUT")!;
  expect(put.url).toBe(`${A}/api/proxy?dry_run`);
  expect(JSON.parse(put.body!)).toEqual({ allowed_hosts: ["api.example.com"], allowed_ports: [443], allow_private: false, private_allowlist: [] });

  await app.press("Cancel");
  await app.press("nav-access");
  await app.press("access-edit");
  await app.press("access-validate");
  await app.waitFor('text:proxy.allow[0]: "nope" is not an IP, CIDR or wildcard');
  expect(app.requests().filter((r) => r.method === "PUT").map((r) => r.url)).toEqual([`${A}/api/proxy?dry_run`, `${A}/api/access?dry_run`]);
});

for (const platform of ["ios", "android"] as const) {
  test(`the configuration JSON on ${platform}`, async () => {
    const app = await open("./App.tsx", { width: 390, height: 844, platform, storage: saved, network: network() });
    await app.press("mumbai-1");
    await app.press("nav-config");
    await app.waitFor("config-json");
    await app.press("config-file-access.json");
    expect(app.texts().join("\n")).toContain('"10.0.0.0/8"');
  });
}
