// Alerts & integrations: the form is drawn from the agent's channel types
// and alert catalog, switches are kept as set, Validate uses ?dry_run, and
// email tests, webhook endpoints and connection checks reach the agent.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const saved = { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]), tabBar: "app" };

const status = {
  version: "v0.6.10",
  started_at: "2026-12-14T06:00:00Z",
  uptime_sec: 3600,
  active_tunnels: 0,
  logs_dropped: 0,
  tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" },
  environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 0, ingest_rules: 0, profiles: 0, clients: 0, allowed_hosts: 0, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 0, failed: 0, dead: 0 },
  deployment: [],
};

const health = {
  healthy: true,
  draining: false,
  checked_at: "2026-12-14T06:00:00Z",
  database: { ok: true, ms: 1 },
  listeners: [{ name: "admin", addr: ":9000", url: "http://127.0.0.1:9000", tls: false, live: true, ready: true, ms: 1 }],
  integrations: [
    { id: "ops-email", type: "smtp", ok: true, checked: true, ms: 40, last_sent_at: "2026-12-14T05:00:00Z" },
    { id: "pager", type: "webhook", ok: false, checked: true, ms: 9, error: "connect https://pager.example/h: connection refused" },
  ],
};

const types = {
  types: [
    {
      type: "smtp",
      label: "Email (SMTP)",
      template: { id: "", type: "smtp", smtp: { host: "", security: "starttls", username: "", to: [] } },
      fields: [
        { key: "smtp.host", label: "Server host", type: "text", group: "Server" },
        { key: "smtp.security", label: "Security", type: "select", group: "Server", options: ["starttls", "tls", "none"] },
        { key: "smtp.username", label: "Username", type: "text", group: "Server" },
        { key: "smtp.password", label: "Password", type: "secret", group: "Server" },
        { key: "smtp.from_name", label: "From name", type: "text", group: "Sender" },
        { key: "smtp.to", label: "To", type: "list", group: "Recipients" },
        { key: "smtp.cc", label: "Cc", type: "list", group: "Recipients" },
      ],
    },
    {
      type: "webhook",
      label: "Webhook (HTTP POST)",
      template: { id: "", type: "webhook", webhook: { endpoints: [{ url: "https://" }] } },
      fields: [
        { key: "webhook.endpoints", label: "Endpoints", type: "endpoints", group: "Endpoints" },
        { key: "webhook.timeout", label: "Timeout", type: "duration", group: "Endpoints" },
      ],
    },
  ],
  alerts: [
    { type: "startup", label: "Startup", description: "The agent has started.", default: true, severity: "info" },
    { type: "restart", label: "Restart after a crash", description: "Started again after a crash.", default: true, severity: "warning" },
    { type: "health", label: "Health", description: "A self-check failed.", default: true, severity: "critical" },
  ],
};

const list = {
  items: [
    { id: "ops-email", type: "smtp", alerts: { startup: false }, smtp: { host: "smtp.example.com", username: "a@example.com", password: "********", to: ["ops@example.com"] } },
    { id: "pager", type: "webhook", webhook: { endpoints: [{ url: "https://pager.example/h", authorization: "********" }] } },
  ],
  total: 2,
  offset: 0,
  limit: 500,
};

const network = (extra: Record<string, unknown> = {}) => ({
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status },
  [`GET ${A}/api/health`]: { body: health },
  [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
  [`GET ${A}/api/integrations/types`]: { body: types },
  [`GET ${A}/api/integrations?limit=500`]: { body: list },
  [`GET ${A}/api/alerts`]: {
    body: { settings: { agent_name: "prod-mumbai" }, agent_name: "prod-mumbai", cooldown: "15m0s", default_cooldown: "15m0s", alerts: types.alerts, integrations: 2 },
  },
  [`GET ${A}/api/alerts/history*`]: {
    body: { items: [{ id: 1, integration: "ops-email", type: "health", severity: "critical", title: "Health check failing: database", status: "sent", attempts: 1, created_at: "2026-12-14T05:00:00Z" }] },
  },
  ...extra,
});

const openAlerts = async (extra: Record<string, unknown> = {}) => {
  const app = await open("./App.tsx", { width: 1280, height: 900, platform: "linux", storage: saved, network: network(extra) });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-alerts");
  await app.waitFor("integration-ops-email");
  return app;
};

test("integrations show their health, alerts and history; a failing one is a failing health check", async () => {
  const app = await openAlerts();
  const texts = app.texts();
  expect(texts).toContain("CONNECTED"); // badges show in capitals
  expect(texts).toContain("FAILING");
  expect(texts).toContain("Restart after a crash · Health"); // startup switched off
  expect(texts).toContain("Health check failing: database");
  expect(texts.join("\n")).toContain("connection refused");
  await app.press("nav-system");
  await app.waitFor("check-integration-pager");
  expect(app.texts()).toContain("1 OF 4 FAILING");
});

test("a new email integration: the form comes from the agent, switches are kept, Validate is a dry run", async () => {
  const app = await openAlerts({
    [`POST ${A}/api/integrations?dry_run`]: { body: { valid: true, config: {} } },
    [`POST ${A}/api/integrations`]: { status: 201, body: { id: "ops" } },
  });
  await app.press("integration-add");
  await app.press("integration-type-smtp");
  await app.type("field-id", "ops");
  await app.type("field-smtp.host", "smtp.example.com");
  await app.type("field-smtp.username", "alerts@example.com");
  await app.type("field-smtp.password", "pw");
  await app.type("field-smtp.from_name", "Fluid Agent – Mumbai");
  await app.type("field-smtp.to", "ops@example.com\nteam@example.com");
  await app.type("field-smtp.cc", "lead@example.com");
  await app.press("field-alerts.startup"); // off
  await app.press("integration-validate");
  await app.waitFor("integration-valid");
  await app.press("integration-save");
  await app.waitFor("Created ops");
  const [dry, save] = app.requests().filter((r) => r.method === "POST");
  expect(dry.url).toBe(`${A}/api/integrations?dry_run`);
  expect(JSON.parse(save.body!)).toEqual({
    id: "ops",
    type: "smtp",
    alerts: { startup: false, restart: true, health: true },
    smtp: { host: "smtp.example.com", security: "starttls", username: "alerts@example.com", password: "pw", from_name: "Fluid Agent – Mumbai", to: ["ops@example.com", "team@example.com"], cc: ["lead@example.com"] },
  });
});

test("a webhook integration takes many URLs, each with an optional Authorization header", async () => {
  const app = await openAlerts({ [`POST ${A}/api/integrations`]: { status: 201, body: { id: "hooks" } } });
  await app.press("integration-add");
  await app.press("integration-type-webhook");
  await app.type("field-id", "hooks");
  await app.clear("endpoint-url-0"); // the template starts it with https://
  await app.type("endpoint-url-0", "https://ops.example.com/hooks/fluid");
  await app.type("endpoint-auth-0", "Bearer abc");
  await app.press("endpoint-add");
  await app.type("endpoint-url-1", "https://chat.example.com/notify");
  await app.press("integration-save");
  await app.waitFor("Created hooks");
  const body = JSON.parse(app.requests().find((r) => r.method === "POST")!.body!);
  expect(body.webhook.endpoints).toEqual([{ url: "https://ops.example.com/hooks/fluid", authorization: "Bearer abc" }, { url: "https://chat.example.com/notify" }]);
});

test("editing keeps a stored webhook header masked, so the agent keeps it", async () => {
  const app = await openAlerts({ [`PUT ${A}/api/integrations/pager`]: { body: { id: "pager" } } });
  await app.press("integration-edit-pager");
  await app.press("integration-save");
  await app.waitFor("Saved pager");
  const body = JSON.parse(app.requests().find((r) => r.method === "PUT")!.body!);
  expect(body.webhook.endpoints).toEqual([{ url: "https://pager.example/h", authorization: "********" }]);
});

test("Send test to one address shows each step; Check connection shows the steps too", async () => {
  const app = await openAlerts({
    [`POST ${A}/api/integrations/ops-email/test`]: {
      body: { ok: true, steps: [{ name: "connect", ok: true, ms: 5, detail: "smtp.example.com:587" }, { name: "auth", ok: true, ms: 9 }, { name: "data", ok: true, ms: 3 }] },
    },
    [`GET ${A}/api/integrations/pager/check`]: {
      body: { id: "pager", type: "webhook", ok: false, checked: true, ms: 9, steps: [{ name: "connect https://pager.example/h", ok: false, ms: 9, error: "connection refused" }] },
    },
  });
  await app.press("integration-test-ops-email");
  await app.type("test-to", "me@example.com");
  await app.press("test-send");
  await app.waitFor("test-result");
  expect(app.texts()).toContain("Test sent: check the inbox.");
  await app.waitFor("step-auth");
  const t = app.requests().find((r) => r.method === "POST")!;
  expect(JSON.parse(t.body!)).toEqual({ to: "me@example.com" });
  await app.press("Close");

  await app.press("integration-check-pager");
  await app.waitFor("step-connect https://pager.example/h");
  expect(app.texts()).toContain("connection refused");
});

for (const platform of ["ios", "android"] as const) {
  test(`alerts & integrations on ${platform}`, async () => {
    const app = await open("./App.tsx", { width: 390, height: 844, platform, storage: saved, network: network() });
    await app.press("mumbai-1");
    await app.press("nav-alerts");
    await app.waitFor("integration-pager");
    expect(app.texts()).toContain("FAILING");
  });
}
