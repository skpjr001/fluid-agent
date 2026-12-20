// Every screen at phone widths: nothing runs off the right edge or is
// squeezed to nothing, nor the list's filter sheet, the board, a detail or
// the resource editor.
import { expect, open, test } from "nsh/test";
const A = "http://agent-a.test:9000";
const st = { version: "v0.6.2", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: "127.0.0.1:9000" }, environment: { container: "docker", systemd: false },
  config: { dir: "/app/dynamic/very/long/path/to/config", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 1, profiles: 1, clients: 1, allowed_hosts: 2, errors: { "webhooks/broken-file-name.json": "target: must be an absolute http(s) URL" } },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 }, deliveries: { pending: 1, inflight: 0, delivered: 5, failed: 1, dead: 2 },
  deployment: [{ level: "warn", topic: "proxy", message: "forward proxy is plain HTTP and that is a long message to wrap" }] };
const ev = { id: "ev_01JABCDEF", ts: "2026-12-14T06:00:00Z", source: "webhook", route: "razorpay-payments-prod", method: "POST", path: "/hooks/razorpay-payments-prod", source_ip: "52.66.10.20", body_size: 2048, status: "dead" };
const dl = { id: 9, event_id: ev.id, route: "razorpay-payments-prod", target: "https://core.example.internal/api/callbacks/razorpay", mode: "async", status: "dead", attempts: 8, max_attempts: 8, last_status: 502, last_error: "upstream returned 502 Bad Gateway after 30s", next_at: "", created_at: "", updated_at: "2026-12-14T06:00:00Z" };
const net: Record<string, unknown> = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: st },
  [`GET ${A}/api/health`]: { body: { healthy: false, draining: false, database: { ok: true, ms: 1 }, checked_at: "2026-12-14T06:00:00Z", listeners: [
    { name: "proxy", addr: ":8080", url: "http://127.0.0.1:8080", tls: false, live: false, ready: false, ms: 3001, error: "Get \"http://127.0.0.1:8080/livez\": dial tcp 127.0.0.1:8080: connect: connection refused" },
    { name: "webhook", addr: ":8081", url: "https://127.0.0.1:8081", tls: true, live: true, ready: true, ms: 2 },
    { name: "admin", addr: "127.0.0.1:9000", url: "http://127.0.0.1:9000/very/long/admin/base/path", tls: false, live: true, ready: true, ms: 1 } ] } },
  [`GET ${A}/api/logs/summary*`]: { body: { by: "kind", items: [{ key: "relay", count: 1234, errors: 12, avg_ms: 85, bytes_out: 1, last_seen: "" }] } },
  [`GET ${A}/api/logs*`]: { body: { items: [{ id: 1, ts: "2026-12-14T06:00:00Z", level: "error", kind: "proxy_connect", direction: "outbound", msg: "tunnel failed", url: "https://very-long-host-name.example.com:443", status: 502, client: "billing", duration_ms: 1234 }], total: 1, limit: 100, offset: 0 } },
  [`GET ${A}/api/events*`]: { body: { items: [ev], total: 1, limit: 100, offset: 0 } },
  [`GET ${A}/api/deliveries*`]: { body: { items: [dl], total: 1, limit: 100, offset: 0 } },
  [`GET ${A}/api/webhooks*`]: { body: { items: [{ id: "razorpay-payments-prod", target: "https://core.example.internal/api/callbacks/razorpay", async: true, allowed_ips: ["52.66.0.0/16"], auth: { hmac: { header: "X-Razorpay-Signature", secret: "********" } } }], total: 1, offset: 0, limit: 25 } },
  [`GET ${A}/api/ingest*`]: { body: { items: [{ id: "nse-pay-status", match: { type: "suffix", value: "/v1/apppaystatus" }, targets: ["https://core.example.internal/api/callbacks/nse"] }], total: 1, offset: 0, limit: 25 } },
  [`GET ${A}/api/profiles*`]: { body: { items: [{ name: "razorpay", base_url: "https://api.razorpay.com/v1", headers: { Authorization: "********" }, description: "Razorpay API with the agent holding the key" }], total: 1, offset: 0, limit: 25 } },
  [`GET ${A}/api/proxy/clients*`]: { body: { items: [{ name: "app1", token: "1cdf…bc", disabled: false }], total: 1, offset: 0, limit: 25 } },
  [`GET ${A}/api/proxy`]: { body: { allowed_hosts: ["*.example.com"], allowed_ports: [443], allow_private: false, private_allowlist: [] } },
  [`GET ${A}/api/access/routes*`]: { body: { items: [{ source: "webhook", id: "razorpay-payments-prod", allowed_ips: ["52.66.0.0/16", "13.232.0.0/16"], default: false, auth: true }], total: 1, offset: 0, limit: 25 } },
  [`GET ${A}/api/access`]: { body: { proxy: ["10.0.0.0/8"], admin: ["127.0.0.0/8"], default: ["127.0.0.0/8"], client_ip: "10.0.4.12", admin_locked: true, trusted_proxies: [], notes: [{ level: "warn", message: "a note" }] } },
  [`POST ${A}/api/access/test`]: { body: { ip: "10.0.4.12", proxy: { allowed: true, rule: "10.0.0.0/8" }, admin: { allowed: false }, routes: [{ source: "webhook", id: "razorpay-payments-prod", allowed: false }] } },
};
for (const W of [360, 412]) test(`every screen fits a ${W}pt-wide phone`, async () => {
  const app = await open("./App.tsx", { width: W, height: 800, platform: "android", storage: { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "t" }]), tabBar: "app" }, network: net as never });
  const report: string[] = [];
  const scan = (where: string) => {
    for (const t of new Set(app.texts())) {
      if (!t.trim()) continue;
      let l;
      try { l = app.layout("text:" + t); } catch { continue; }
      if (!l) continue;
      if (l.x + l.width > W + 0.5 || l.x < -0.5 || (l.width < 6 && t.length > 1)) report.push(`${where}: "${t.slice(0, 50)}" x=${Math.round(l.x)} w=${Math.round(l.width)}`);
    }
  };
  await app.waitFor("v0.6.2 · up 1h 0m");
  scan("agents");
  await app.press("nav-agent-mumbai-1");
  await app.waitFor("Connected");
  scan("agent");
  for (const s of ["overview", "events", "deliveries", "logs", "webhooks", "ingest", "profiles", "proxy", "access", "system"]) {
    await app.press(`nav-${s}`);
    await app.wait(50);
    scan(s);
    if (s === "deliveries") {
      await app.press("text:Board");
      await app.wait(50);
      scan("deliveries board");
      await app.press("list-filter");
      await app.wait(50);
      scan("filter & sort");
      await app.press("text:Cancel");
    }
    if (s === "webhooks") {
      await app.press("res-razorpay-payments-prod");
      await app.wait(50);
      scan("webhook detail");
      await app.press("resource-edit");
      await app.waitFor("resource-save");
      scan("webhook editor");
      await app.press("text:Cancel");
    }
    await app.back();
  }
  await app.press("tab-activity");
  await app.waitFor("WARNINGS AND ERRORS");
  scan("activity");
  await app.press("tab-settings");
  await app.waitFor("Tokens stay on this device");
  scan("settings");
  expect(report).toEqual([]);
});
