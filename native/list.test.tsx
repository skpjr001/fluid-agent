// The lists share the console's API: filters, sort and pages go to the agent
// (f.<column>, sort, offset, limit), Export CSV saves what the agent writes
// (format=csv), and the overview's numbers open their lists filtered.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const status = {
  version: "v0.6.2", started_at: "2026-12-14T06:00:00Z", uptime_sec: 3600, active_tunnels: 0, logs_dropped: 0, tracing: false,
  listeners: { proxy: ":8080", webhook: ":8081", admin: ":9000" }, environment: { container: "", systemd: true },
  config: { dir: "/app/dynamic", loaded_at: "2026-12-14T06:00:00Z", webhooks: 1, ingest_rules: 0, profiles: 0, clients: 1, allowed_hosts: 2, errors: {} },
  database: { path: "/app/data/fluid-agent.db", retention_days: 14, size_bytes: 4096 },
  deliveries: { pending: 0, inflight: 0, delivered: 5, failed: 0, dead: 2 }, deployment: [],
};
const storage = { agents: JSON.stringify([{ id: "a", name: "mumbai-1", url: A, token: "ta" }]) };
const page = (items: unknown[], total = items.length) => ({ body: { items, total, offset: 0, limit: 25 } });
const ev = (i: number) => ({ id: `ev_${i}`, ts: "2026-12-14T06:00:00Z", source: "webhook", route: "rzp", method: "POST", path: "/hooks/rzp", source_ip: "52.66.10.20", body_size: 10, status: "failed" });
const base = {
  [`GET ${A}/api/whoami`]: { body: { name: "admin", role: "editor" } },
  [`GET ${A}/api/status`]: { body: status },
  [`GET ${A}/api/webhooks*`]: page([{ id: "rzp", target: "http://app/in" }]),
  [`GET ${A}/api/ingest*`]: page([]),
};
/** The query of the app's requests to `path`, decoded, newest last. */
const queries = (app: { requests(): { url: string }[] }, path: string) =>
  app
    .requests()
    .filter((r) => r.url.startsWith(`${A}${path}?`))
    .map((r) => new URLSearchParams(r.url.split("?")[1]));

test("events: filters and sort from the sheet, then pages, go to the agent", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: { ...base, [`GET ${A}/api/events*`]: page([ev(1), ev(2)], 60) },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-events");
  await app.waitFor("1–25 of 60");
  let q = queries(app, "/api/events").at(-1)!;
  expect(q.get("sort")).toBe("ts:desc");
  expect(q.get("limit")).toBe("25");

  await app.press("list-filter");
  await app.press("filter-status");
  await app.press("text:Failed");
  await app.type("filter-path", "/hooks");
  await app.press("sort-add"); // then by…
  await app.press("filter-apply");
  await app.waitFor("Status: Failed");
  q = queries(app, "/api/events").at(-1)!;
  expect(q.get("f.status")).toBe("=failed");
  expect(q.get("f.path")).toBe("/hooks");
  expect(q.get("sort")).toBe("ts:desc,id:asc");
  expect(q.get("offset") ?? "0").toBe("0"); // page 1 (offset 0 is left out)

  await app.press("pager-next");
  await app.waitFor("26–50 of 60");
  expect(queries(app, "/api/events").at(-1)!.get("offset")).toBe("25");
  await app.press("pager-last");
  await app.waitFor("51–60 of 60");

  await app.press("chip-x-status"); // a chip's ✕ drops its filter and goes back to page 1
  await app.waitFor("1–25 of 60");
  q = queries(app, "/api/events").at(-1)!;
  expect(q.has("f.status")).toBe(false);
  expect(q.get("f.path")).toBe("/hooks");
});

test("Export CSV saves every matching row, as the agent writes it, to Downloads", async () => {
  const writes: [string, string][] = [];
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    modules: {
      "fs/promises": { mkdir: () => undefined, writeFile: (path: string, data: string) => void writes.push([path, data]) },
      os: { homedir: "/home/ops" },
    },
    network: {
      ...base,
      [`GET ${A}/api/events?*format=csv*`]: { body: "id,route\nev_1,rzp\nev_2,rzp\n", headers: { "Content-Type": "text/csv" } },
      [`GET ${A}/api/events*`]: page([ev(1), ev(2)]),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-events");
  await app.waitFor("ev_1");
  await app.type("events-search", "rzp");
  await app.submit("events-search");
  await app.press("list-export");
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Exported 2 rows to /home/ops/Downloads/fluid-events-")));
  expect(writes.length).toBe(1);
  expect(writes[0][0]).toMatch(/^\/home\/ops\/Downloads\/fluid-events-\d{8}-\d{6}\.csv$/);
  expect(writes[0][1]).toBe("id,route\nev_1,rzp\nev_2,rzp\n");
  const q = queries(app, "/api/events").find((x) => x.get("format") === "csv")!;
  expect(q.get("q")).toBe("rzp");
  expect(q.get("sort")).toBe("ts:desc");
  expect(q.has("tz")).toBe(true);
  expect(q.has("limit")).toBe(false); // every row, not the page
});

test("the overview's numbers open their lists filtered, and a summary group drills down", async () => {
  const summary = (by: string) => (by === "direction" ? [{ key: "inbound", count: 12, errors: 3, avg_ms: 20, bytes_out: 1, last_seen: "2026-12-14T06:00:00Z" }] : [{ key: "relay", count: 9, errors: 0, avg_ms: 5, bytes_out: 1, last_seen: "2026-12-14T06:00:00Z" }]);
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: {
      ...base,
      [`GET ${A}/api/logs/summary*`]: (req: { url: string }) => {
        const by = new URLSearchParams(req.url.split("?")[1]).get("by")!;
        return { body: { items: summary(by), total: 1, offset: 0, limit: 25 } };
      },
      [`GET ${A}/api/logs*`]: page([]),
      [`GET ${A}/api/events*`]: page([ev(1)]),
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.waitFor("card-errors");
  await app.press("card-errors");
  await app.waitFor("Status: >=400");
  let q = queries(app, "/api/logs").at(-1)!;
  expect(q.get("f.status")).toBe(">=400");
  expect(q.get("f.ts")).toBe("24h..");

  await app.press("text:Summary");
  await app.waitFor("group-relay");
  const s = queries(app, "/api/logs/summary").at(-1)!;
  expect(s.get("by")).toBe("kind");
  expect(s.get("f.status")).toBe(">=400"); // the list's filters pick the rows the summary groups
  expect(s.get("sort")).toBe("count:desc");
  await app.press("group-relay");
  await app.waitFor("Kind: relay");
  q = queries(app, "/api/logs").at(-1)!;
  expect(q.get("f.kind")).toBe("=relay");
});

test("access: routes list on its own endpoint and the tester runs for this address", async () => {
  const app = await open("./App.tsx", {
    width: 1280,
    height: 820,
    platform: "linux",
    storage,
    network: {
      ...base,
      [`GET ${A}/api/logs*`]: page([]),
      [`GET ${A}/api/access/routes*`]: page([{ source: "webhook", id: "rzp", allowed_ips: ["127.0.0.0/8"], default: true, auth: false }]),
      [`GET ${A}/api/access`]: { body: { proxy: ["*"], admin: ["127.0.0.0/8"], default: ["127.0.0.0/8"], client_ip: "10.0.4.12", admin_locked: true, trusted_proxies: [], notes: [] } },
      [`POST ${A}/api/access/test`]: { body: { ip: "10.0.4.12", proxy: { allowed: true, rule: "*" }, admin: { allowed: false }, routes: [{ source: "webhook", id: "rzp", allowed: true, rule: "10.0.0.0/8" }] } },
      [`PUT ${A}/api/access`]: { body: {} },
    },
  });
  await app.press("nav-agent-mumbai-1");
  await app.press("nav-access");
  await app.waitFor("route-rzp");
  expect(app.texts()).toContain("PRIVATE ONLY");
  expect(app.texts()).toContain("EVERYONE"); // the proxy list lets anyone in
  expect(app.texts()).toContain("RESTRICTED DEFAULT");
  await app.waitFor("text:matched 10.0.0.0/8");
  const test = app.requests().find((r) => r.method === "POST")!;
  expect(JSON.parse(test.body!)).toEqual({ ip: "10.0.4.12" });
  await app.press("access-edit");
  await app.press("access-reset");
  await app.waitFor("Proxy allowlist saved");
  const put = app.requests().find((r) => r.method === "PUT")!;
  expect(JSON.parse(put.body!)).toEqual({ proxy: ["127.0.0.0/8"] });
});
