// HTTP client for one fluid-agent console API (the admin listener), with the
// agent's own token. Every call carries `Authorization: Bearer <token>`.
import { localeSettings } from "nsh";
import { REQUEST_TIMEOUT_MS, T } from "./constants";

export interface Agent {
  id: string;
  name: string;
  /** The console's base URL, e.g. http://10.0.0.5:9000 or https://gw.example.com/fluid-admin */
  url: string;
  token: string;
}

export type Role = "editor" | "viewer";
export interface WhoAmI { name: string; role: Role }

export interface Note { level: "info" | "warn" | "error"; topic: string; message: string }

export interface Status {
  version: string;
  started_at: string;
  uptime_sec: number;
  active_tunnels: number;
  logs_dropped: number;
  tracing: boolean;
  /** FLUID_ENV: development also serves the API docs at /api/docs/ (v0.6.11+). */
  env?: "production" | "development";
  /** Where traces go over OTLP/HTTP, and the last export failure (v0.6.11+). */
  telemetry?: { tracing: boolean; endpoint?: string; service_name?: string; sample_ratio?: number; last_error?: string; last_error_at?: string };
  listeners: Record<string, string>;
  environment: { container: string; systemd: boolean };
  config: {
    dir: string;
    loaded_at: string;
    webhooks: number;
    ingest_rules: number;
    profiles: number;
    clients: number;
    allowed_hosts: number;
    errors: Record<string, string>;
  };
  database: { path: string; retention_days: number; size_bytes: number };
  deliveries: { pending: number; inflight: number; delivered: number; failed: number; dead: number };
  deployment: Note[];
}

/** Every list's answer: one page of the matching rows, and how many match. */
export interface Page<T> { items: T[]; total: number; limit: number; offset: number; sort: string[] }

/** One request for a list, in the agent's list API (the console sends the
 * same): column filters, a search, a sort, a page.
 *   f: { route: "=pay", status: ">=400", ts: "24h.." } → f.route==pay&f.status=>=400&f.ts=24h..
 * Text: contains, or "=exact"; numbers: 500, 5xx, >=400, 200-299; times:
 * "from..to" (RFC3339 or 1h, 7d ago). */
export interface ListQuery {
  q?: string;
  f?: Record<string, string>;
  /** The logs summary's own filters (its groups). */
  h?: Record<string, string>;
  /** "col:desc,col2:asc" */
  sort?: string;
  offset?: number;
  limit?: number;
  /** A list's own parameters: level (logs), by (summary). */
  params?: Record<string, string>;
}

/** The agent's lists and where they are. */
export const LISTS = {
  events: "/api/events",
  deliveries: "/api/deliveries",
  logs: "/api/logs",
  summary: "/api/logs/summary",
  webhooks: "/api/webhooks",
  ingest: "/api/ingest",
  profiles: "/api/profiles",
  clients: "/api/proxy/clients",
  routes: "/api/access/routes",
} as const;
export type ListName = keyof typeof LISTS;

export function listParams(q: ListQuery): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q.params ?? {})) if (v) p.set(k, v);
  if (q.q) p.set("q", q.q);
  for (const [k, v] of Object.entries(q.f ?? {})) if (v) p.set("f." + k, v);
  for (const [k, v] of Object.entries(q.h ?? {})) if (v) p.set("h." + k, v);
  if (q.sort) p.set("sort", q.sort);
  if (q.offset) p.set("offset", String(q.offset));
  if (q.limit) p.set("limit", String(q.limit));
  return p;
}

/** The device's zone for CSV times: an IANA name, or an offset (GMT+01:00). */
export const timeZone = () => {
  try {
    return localeSettings().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export interface LogRow {
  id: number;
  ts: string;
  level: string;
  kind: string;
  direction?: string;
  msg: string;
  client?: string;
  route?: string;
  method?: string;
  host?: string;
  url?: string;
  status?: number;
  bytes_in?: number;
  bytes_out?: number;
  duration_ms?: number;
  source_ip?: string;
  trace_id?: string;
  attrs?: Record<string, unknown>;
  has_payload?: boolean;
}

export interface Exchange {
  headers?: Record<string, string[]>;
  body?: string;
  body_base64?: string;
  size?: number;
  stored?: number;
}
export interface LogDetail { log: LogRow; masked: boolean; payload?: { request?: Exchange; response?: Exchange } }

export interface EventRow {
  id: string;
  ts: string;
  source: string;
  route: string;
  method: string;
  path: string;
  query?: string;
  vendor?: string;
  event_type?: string;
  source_ip: string;
  body_size: number;
  status: string;
  traceparent?: string;
}
export interface EventDetail extends EventRow {
  headers: Record<string, string[]> | null;
  body?: string;
  body_base64?: string;
  body_purged?: boolean;
  deliveries?: DeliveryRow[];
}

export interface SummaryRow { key: string; count: number; errors: number; avg_ms: number; bytes_out: number; last_seen: string }

export interface DeliveryRow {
  id: number;
  event_id: string;
  route: string;
  target: string;
  mode: string;
  status: string;
  attempts: number;
  max_attempts: number;
  last_status?: number;
  last_error?: string;
  duration_ms?: number;
  next_at: string;
  created_at?: string;
  updated_at: string;
}

export interface ProxyClient { name: string; token: string; disabled: boolean; created_at?: string; updated_at?: string }
/** The proxy's destination rules (its clients are a list: LISTS.clients). */
export interface ProxyRules {
  allowed_hosts: string[];
  allowed_ports: number[];
  allow_private: boolean;
  private_allowlist: string[];
}

export interface RouteAccess { source: string; id: string; allowed_ips: string[]; default: boolean; auth: boolean; disabled?: boolean; updated_at?: string }
export interface AccessView {
  proxy: string[];
  admin: string[];
  default: string[];
  client_ip: string;
  admin_locked: boolean;
  trusted_proxies: string[];
  notes: Note[];
}
export interface AccessVerdict { allowed: boolean; rule?: string; source?: string; id?: string }
export interface AccessTest { ip: string; proxy: AccessVerdict; admin: AccessVerdict; routes: AccessVerdict[] }

/** The three file-backed resources the console edits as JSON. */
export type ResourceKind = "webhooks" | "ingest" | "profiles";
export const RESOURCE_ID: Record<ResourceKind, string> = { webhooks: "id", ingest: "id", profiles: "name" };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The base URL without a trailing slash, with http:// added when no scheme is given. */
export function normalizeUrl(raw: string): string {
  let u = raw.trim().replace(/\/+$/, "");
  if (u && !/^https?:\/\//i.test(u)) u = "http://" + u;
  return u;
}

export async function call<T>(agent: Agent, method: string, path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${agent.token}`, Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(normalizeUrl(agent.url) + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ApiError(T.api.unreachable(agent.name, errText(e)), 0);
  }
  const text = await res.text();
  if (!res.ok) {
    let msg = text.trim();
    try {
      const j = JSON.parse(text);
      if (j && typeof j.error === "string") msg = j.error;
    } catch {
      // not JSON: keep the text
    }
    if (res.status === 401) msg = T.api.refused;
    if (res.status === 403 && !msg) msg = T.api.forbidden;
    throw new ApiError(msg || T.api.http(res.status), res.status);
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(T.api.notConsole(res.headers.get("content-type") || T.api.noContentType), res.status);
  }
}

export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

const qs = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? "?" + s : "";
};

/** One listener probed by the agent itself over loopback (GET /api/health). */
export interface ListenerHealth {
  name: string; // proxy | webhook | admin
  addr: string;
  url: string;
  tls: boolean;
  live: boolean;
  ready: boolean;
  ms: number;
  error?: string;
}

/** The agent's own health checks: every listener and the database (v0.6.5+). */
export interface HealthReport {
  healthy: boolean;
  draining: boolean;
  database: { ok: boolean; ms: number; error?: string };
  listeners: ListenerHealth[];
  /** Alert channels' last connection checks (v0.6.10+); they never make the agent unhealthy. */
  integrations?: IntegrationHealth[];
  checked_at: string;
}

// ---------------------------------------------------------------- alerts & integrations
// The channel types, their fields and the alert types come from the agent
// (GET /api/integrations/types): the app hard-codes none of them.

export interface IntegrationHealth {
  id: string;
  type: string;
  ok: boolean;
  checked: boolean;
  checked_at?: string;
  ms: number;
  error?: string;
  steps?: Step[];
  last_sent_at?: string;
  last_error?: string;
}
export interface Step {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
  error?: string;
}
export interface FieldDef {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "secret" | "list" | "duration" | "endpoints";
  group: string;
  options?: string[];
  help?: string;
  placeholder?: string;
}
export interface ChannelType {
  type: string;
  label: string;
  fields: FieldDef[];
  template: Record<string, unknown>;
}
export interface AlertInfo {
  type: string;
  label: string;
  description: string;
  default: boolean;
  severity: "info" | "ok" | "warning" | "critical";
}
export interface Integration {
  id: string;
  type: string;
  description?: string;
  disabled?: boolean;
  alerts?: Record<string, boolean>;
  cooldown?: string;
  [settings: string]: unknown;
}
export interface AlertsView {
  settings: { agent_name?: string; disabled?: boolean; cooldown?: string };
  agent_name: string;
  cooldown: string;
  default_cooldown: string;
  alerts: AlertInfo[];
  integrations: number;
}
export interface AlertRecord {
  id: number;
  integration: string;
  type: string;
  severity: string;
  title: string;
  status: "pending" | "sent" | "failed" | "dropped";
  attempts: number;
  last_error?: string;
  created_at: string;
  sent_at?: string;
}

/** A GET whose answer is text (CSV), with the same errors as `call`. */
async function text(agent: Agent, path: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(normalizeUrl(agent.url) + path, { headers: { Authorization: `Bearer ${agent.token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 4) });
  } catch (e) {
    throw new ApiError(T.api.unreachable(agent.name, errText(e)), 0);
  }
  const body = await res.text();
  if (!res.ok) {
    let msg = body.trim();
    try {
      const j = JSON.parse(body);
      if (j && typeof j.error === "string") msg = j.error;
    } catch {
      // not JSON
    }
    throw new ApiError(res.status === 401 ? T.api.refused : msg || T.api.http(res.status), res.status);
  }
  return body;
}

/** `?dry_run`: the agent runs every check a save runs and writes nothing. */
const dry = (check?: boolean) => (check ? "?dry_run" : "");

/** GET /api/config: config.json after FLUID_* overrides, and each dynamic file as loaded. */
export interface ConfigView {
  static: { path?: string; from_env: string[]; config: Record<string, unknown> };
  dynamic: { dir: string; loaded_at: string; files: Record<string, unknown> };
  errors: Record<string, string>;
}

export const api = {
  whoami: (a: Agent) => call<WhoAmI>(a, "GET", "/api/whoami"),
  status: (a: Agent) => call<Status>(a, "GET", "/api/status"),
  health: (a: Agent) => call<HealthReport>(a, "GET", "/api/health"),
  reload: (a: Agent) => call<{ reloaded: boolean; errors: Record<string, string> }>(a, "POST", "/api/reload"),

  /** One page of a list. */
  page: <T>(a: Agent, list: ListName, q: ListQuery = {}) => {
    const p = listParams(q).toString();
    return call<Page<T>>(a, "GET", LISTS[list] + (p ? "?" + p : ""));
  },
  /** Every row of a list that matches `q` (paging ignored), as CSV with times in this device's zone. */
  csv: (a: Agent, list: ListName, q: ListQuery = {}) => {
    const p = listParams({ ...q, offset: undefined, limit: undefined });
    p.set("format", "csv");
    p.set("tz", timeZone());
    return text(a, LISTS[list] + "?" + p);
  },
  logs: (a: Agent, q: ListQuery = {}) => api.page<LogRow>(a, "logs", q),
  log: (a: Agent, id: number) => call<LogDetail>(a, "GET", `/api/logs/${id}`),
  summary: (a: Agent, by: string, q: ListQuery = {}) => api.page<SummaryRow>(a, "summary", { ...q, params: { ...q.params, by } }),

  events: (a: Agent, q: ListQuery = {}) => api.page<EventRow>(a, "events", q),
  event: (a: Agent, id: string) => call<EventDetail>(a, "GET", `/api/events/${encodeURIComponent(id)}`),
  deliveries: (a: Agent, q: ListQuery = {}) => api.page<DeliveryRow>(a, "deliveries", q),
  retryDelivery: (a: Agent, id: number) => call<{ queued: number }>(a, "POST", `/api/deliveries/${id}/retry`),
  /** Queues every dead delivery again, of one route or all. */
  retryDead: (a: Agent, route?: string) => call<{ queued: number }>(a, "POST", "/api/deliveries/retry-dead" + qs({ route })),

  list: (a: Agent, kind: ResourceKind, q: ListQuery = {}) => api.page<Record<string, unknown>>(a, kind, q),
  get: (a: Agent, kind: ResourceKind, id: string) => call<Record<string, unknown>>(a, "GET", `/api/${kind}/${encodeURIComponent(id)}`),
  create: (a: Agent, kind: ResourceKind, obj: unknown, check?: boolean) => call<Record<string, unknown>>(a, "POST", `/api/${kind}` + dry(check), obj),
  update: (a: Agent, kind: ResourceKind, id: string, obj: unknown, check?: boolean) =>
    call<Record<string, unknown>>(a, "PUT", `/api/${kind}/${encodeURIComponent(id)}` + dry(check), obj),
  remove: (a: Agent, kind: ResourceKind, id: string) => call<void>(a, "DELETE", `/api/${kind}/${encodeURIComponent(id)}`),

  proxy: (a: Agent) => call<ProxyRules>(a, "GET", "/api/proxy"),
  clients: (a: Agent, q: ListQuery = {}) => api.page<ProxyClient>(a, "clients", q),
  putProxy: (a: Agent, r: ProxyRules, check?: boolean) => call<ProxyRules>(a, "PUT", "/api/proxy" + dry(check), r),
  addClient: (a: Agent, name: string) => call<ProxyClient>(a, "POST", "/api/proxy/clients", { name }),
  setClientDisabled: (a: Agent, name: string, disabled: boolean) =>
    call<ProxyClient>(a, "PATCH", `/api/proxy/clients/${encodeURIComponent(name)}`, { disabled }),
  rotateClient: (a: Agent, name: string) => call<ProxyClient>(a, "POST", `/api/proxy/clients/${encodeURIComponent(name)}/rotate`),
  deleteClient: (a: Agent, name: string) => call<void>(a, "DELETE", `/api/proxy/clients/${encodeURIComponent(name)}`),

  /** Every webhook's and ingest rule's id, for route filters. */
  routeIds: async (a: Agent) => {
    const [w, i] = await Promise.all([api.list(a, "webhooks", { limit: 500 }), api.list(a, "ingest", { limit: 500 })]);
    return [...w.items, ...i.items].map((x) => String(x.id)).sort();
  },
  access: (a: Agent) => call<AccessView>(a, "GET", "/api/access"),
  routes: (a: Agent, q: ListQuery = {}) => api.page<RouteAccess>(a, "routes", q),
  putAccess: (a: Agent, proxy: string[], check?: boolean) => call<AccessView>(a, "PUT", "/api/access" + dry(check), { proxy }),

  integrationTypes: (a: Agent) => call<{ types: ChannelType[]; alerts: AlertInfo[] }>(a, "GET", "/api/integrations/types"),
  integrations: (a: Agent) => call<Page<Integration>>(a, "GET", "/api/integrations?limit=500"),
  saveIntegration: (a: Agent, obj: unknown, id: string | null, check?: boolean) =>
    id === null
      ? call<Integration>(a, "POST", "/api/integrations" + dry(check), obj)
      : call<Integration>(a, "PUT", `/api/integrations/${encodeURIComponent(id)}` + dry(check), obj),
  deleteIntegration: (a: Agent, id: string) => call<void>(a, "DELETE", `/api/integrations/${encodeURIComponent(id)}`),
  /** Connects and authenticates with the saved settings; sends nothing. */
  checkIntegration: (a: Agent, id: string) => call<IntegrationHealth>(a, "GET", `/api/integrations/${encodeURIComponent(id)}/check`),
  /** Sends a test alert, to `to` only if given, with unsaved settings if given. */
  testIntegration: (a: Agent, id: string, to?: string, config?: unknown) =>
    call<{ ok: boolean; steps: Step[] }>(a, "POST", `/api/integrations/${encodeURIComponent(id)}/test`, { ...(to ? { to } : {}), ...(config ? { config } : {}) }),
  alerts: (a: Agent) => call<AlertsView>(a, "GET", "/api/alerts"),
  putAlerts: (a: Agent, s: AlertsView["settings"], check?: boolean) => call<AlertsView>(a, "PUT", "/api/alerts" + dry(check), s),
  alertHistory: (a: Agent) => call<{ items: AlertRecord[] }>(a, "GET", "/api/alerts/history?limit=30"),

  /** Every config the agent runs with, secrets masked (read-only). */
  config: (a: Agent) => call<ConfigView>(a, "GET", "/api/config"),
  testAccess: (a: Agent, ip: string) => call<AccessTest>(a, "POST", "/api/access/test", { ip }),
};

export type StreamTopic = "logs" | "events" | "deliveries" | "health";

/**
 * Follows the agent's server-sent event stream until `signal` aborts. Each
 * `event: <topic>` / `data: <json>` pair is handed to `onEvent`. Returns
 * when the stream ends or fails (the caller decides whether to reconnect).
 */
export async function stream(
  agent: Agent,
  topics: StreamTopic[],
  onEvent: (topic: StreamTopic, data: unknown) => void,
  signal: AbortSignal,
  /** onOpen: the agent accepted the stream; onData: any bytes, pings included. */
  hooks: { onOpen?: () => void; onData?: () => void } = {},
): Promise<void> {
  const res = await fetch(normalizeUrl(agent.url) + "/api/stream?topics=" + topics.join(","), {
    headers: { Authorization: `Bearer ${agent.token}`, Accept: "text/event-stream" },
    signal,
  });
  if (!res.ok || !res.body) throw new ApiError(`stream: HTTP ${res.status}`, res.status);
  hooks.onOpen?.();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let topic = "";
  let data = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    hooks.onData?.();
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, "");
      buf = buf.slice(nl + 1);
      if (line === "") {
        if (topic && data) {
          try {
            onEvent(topic as StreamTopic, JSON.parse(data));
          } catch {
            // a malformed frame: skip it
          }
        }
        topic = "";
        data = "";
      } else if (line.startsWith("event:")) {
        topic = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        data += (data ? "\n" : "") + line.slice(5).trimStart();
      }
    }
  }
}
