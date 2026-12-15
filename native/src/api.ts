// HTTP client for one fluid-agent console API (the admin listener), with the
// agent's own token. Every call carries `Authorization: Bearer <token>`.
import { LOG_PAGE, REQUEST_TIMEOUT_MS, T } from "./constants";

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

export interface Page<T> { items: T[]; total: number; limit: number; offset: number }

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
  source_ip: string;
  body_size: number;
  status: string;
}
export interface EventDetail extends EventRow {
  headers: Record<string, string[]> | null;
  body?: string;
  body_base64?: string;
  deliveries?: DeliveryRow[];
}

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
  updated_at: string;
}

export interface ProxyClient { name: string; token: string; disabled: boolean; created_at?: string; updated_at?: string }
export interface ProxyRules {
  clients: ProxyClient[];
  allowed_hosts: string[];
  allowed_ports: number[];
  allow_private: boolean;
  private_allowlist: string[];
}

export interface AccessView {
  proxy: string[];
  admin: string[];
  default: string[];
  routes: { source: string; id: string; allowed_ips: string[]; default: boolean; auth: boolean }[];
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
  checked_at: string;
}

export const api = {
  whoami: (a: Agent) => call<WhoAmI>(a, "GET", "/api/whoami"),
  status: (a: Agent) => call<Status>(a, "GET", "/api/status"),
  health: (a: Agent) => call<HealthReport>(a, "GET", "/api/health"),
  reload: (a: Agent) => call<{ reloaded: boolean; errors: Record<string, string> }>(a, "POST", "/api/reload"),

  logs: (a: Agent, f: { kind?: string; level?: string; q?: string; since?: string; offset?: number; limit?: number }) =>
    call<Page<LogRow>>(a, "GET", "/api/logs" + qs({ kind: f.kind, level: f.level, q: f.q, since: f.since, offset: f.offset, limit: f.limit ?? LOG_PAGE })),
  log: (a: Agent, id: number) => call<LogDetail>(a, "GET", `/api/logs/${id}`),
  summary: (a: Agent, by: string, since?: string) =>
    call<{ items: { key: string; count: number; errors: number; avg_ms: number }[] }>(a, "GET", "/api/logs/summary" + qs({ by, since })),

  events: (a: Agent, f: { route?: string; status?: string; q?: string; offset?: number }) =>
    call<Page<EventRow>>(a, "GET", "/api/events" + qs({ route: f.route, status: f.status, q: f.q, offset: f.offset, limit: 100 })),
  event: (a: Agent, id: string) => call<EventDetail>(a, "GET", `/api/events/${encodeURIComponent(id)}`),
  deliveries: (a: Agent, f: { status?: string; route?: string; offset?: number }) =>
    call<Page<DeliveryRow>>(a, "GET", "/api/deliveries" + qs({ status: f.status, route: f.route, offset: f.offset, limit: 100 })),
  retryDelivery: (a: Agent, id: number) => call<{ queued: number }>(a, "POST", `/api/deliveries/${id}/retry`),
  retryDead: (a: Agent) => call<{ queued: number }>(a, "POST", "/api/deliveries/retry-dead"),

  list: (a: Agent, kind: ResourceKind) => call<Record<string, unknown>[]>(a, "GET", `/api/${kind}`),
  create: (a: Agent, kind: ResourceKind, obj: unknown) => call<Record<string, unknown>>(a, "POST", `/api/${kind}`, obj),
  update: (a: Agent, kind: ResourceKind, id: string, obj: unknown) =>
    call<Record<string, unknown>>(a, "PUT", `/api/${kind}/${encodeURIComponent(id)}`, obj),
  remove: (a: Agent, kind: ResourceKind, id: string) => call<void>(a, "DELETE", `/api/${kind}/${encodeURIComponent(id)}`),

  proxy: (a: Agent) => call<ProxyRules>(a, "GET", "/api/proxy"),
  putProxy: (a: Agent, r: Omit<ProxyRules, "clients">) => call<ProxyRules>(a, "PUT", "/api/proxy", r),
  addClient: (a: Agent, name: string) => call<ProxyClient>(a, "POST", "/api/proxy/clients", { name }),
  setClientDisabled: (a: Agent, name: string, disabled: boolean) =>
    call<ProxyClient>(a, "PATCH", `/api/proxy/clients/${encodeURIComponent(name)}`, { disabled }),
  rotateClient: (a: Agent, name: string) => call<ProxyClient>(a, "POST", `/api/proxy/clients/${encodeURIComponent(name)}/rotate`),
  deleteClient: (a: Agent, name: string) => call<void>(a, "DELETE", `/api/proxy/clients/${encodeURIComponent(name)}`),

  access: (a: Agent) => call<AccessView>(a, "GET", "/api/access"),
  putAccess: (a: Agent, proxy: string[]) => call<AccessView>(a, "PUT", "/api/access", { proxy }),
  testAccess: (a: Agent, ip: string) => call<AccessTest>(a, "POST", "/api/access/test", { ip }),
};

export type StreamTopic = "logs" | "events" | "deliveries";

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
): Promise<void> {
  const res = await fetch(normalizeUrl(agent.url) + "/api/stream?topics=" + topics.join(","), {
    headers: { Authorization: `Bearer ${agent.token}`, Accept: "text/event-stream" },
    signal,
  });
  if (!res.ok || !res.body) throw new ApiError(`stream: HTTP ${res.status}`, res.status);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  let topic = "";
  let data = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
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
