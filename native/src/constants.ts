// Every text the app shows and every value it is tuned by, in one place.
// Screens import `T` (texts, grouped by screen; a function for a text with
// values in it) and the constants below; nothing else hard-codes them.

// ---------------------------------------------------------------- values

/** How often every agent is checked while the app is open. */
export const POLL_MS = 15_000;
/** Narrower than this (points): the phone layout. */
export const COMPACT_WIDTH = 760;
/** How long a message stays; a "copied" note goes sooner. */
export const TOAST_MS = 4000;
export const TOAST_COPIED_MS = 2000;
/** Log rows kept on screen while following the live stream. */
export const MAX_LOG_ROWS = 300;
/** A pause before the live log stream reconnects. */
export const RECONNECT_MS = 3000;
/** Activity tab: warnings per agent, of the last `ACTIVITY_SINCE`, `ACTIVITY_MAX` in all. */
export const ACTIVITY_PER_AGENT = 30;
export const ACTIVITY_MAX = 100;
export const ACTIVITY_SINCE = "24h";
/** Overview: the latest warnings shown, and the summary's window. */
export const OVERVIEW_PROBLEMS = 8;
export const OVERVIEW_SINCE = "24h";
/** Where the share sheet (nsh-extra) is linked: nsh.json "dependencies"
 * "targets" lists the same. */
export const SHARE_TARGETS: string[] = ["android", "ios", "macos"];
/** The most text handed to the share sheet (it takes 1 MiB). */
export const SHARE_MAX_CHARS = 60_000;
/** How long a call to an agent may take. */
export const REQUEST_TIMEOUT_MS = 15_000;
/** Log rows asked for per page. */
export const LOG_PAGE = 100;
/** The proxy port assumed when the agent does not say. */
export const DEFAULT_PROXY_PORT = "8080";

/** Keys in the app's storage. */
export const STORAGE = { agents: "agents", appearance: "appearance" } as const;

/** The status dot's colours (the admin console's green and yellow). */
export const DOT_CLASS = {
  up: "bg-[#22a06b]",
  down: "bg-destructive",
  checking: "bg-[#e2b203]",
  unknown: "bg-muted-foreground/40",
} as const;

/** The kinds of log entries the agent writes. */
export const LOG_KINDS = ["proxy_http", "proxy_connect", "proxy_denied", "forward", "relay", "webhook", "ingest", "delivery", "auth", "admin", "config", "system", "app"];
/** Summary keys left out of the overview's traffic (not traffic). */
export const NOT_TRAFFIC = ["deploy", "system", "config"];

/** iOS menu icons (SF Symbols). */
export const ICON = { copy: "doc.on.doc", json: "curlybraces", open: "safari", share: "square.and.arrow.up" } as const;

/** Starting points for new resources (edited as JSON). */
export const TEMPLATES = {
  webhooks: { id: "new-webhook", target: "http://app.internal:8000/webhooks/provider", async: true, allowed_ips: ["203.0.113.0/24"] },
  ingest: { id: "new-rule", match: { type: "suffix", value: "/callbacks/provider" }, targets: ["http://app.internal:8000/callbacks"], allowed_ips: ["203.0.113.0/24"] },
  profiles: { name: "provider", base_url: "https://api.example.com/v1", headers: { Authorization: "Bearer CHANGE-ME" }, allowed_methods: ["GET", "POST"] },
} as Record<"webhooks" | "ingest" | "profiles", Record<string, unknown>>;

// ---------------------------------------------------------------- texts

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
/** "Message" → "message", but "URL" and "ID" stay as they are. */
const lower = (s: string) => (s.length > 1 && s[1] === s[1].toUpperCase() ? s : s[0].toLowerCase() + s.slice(1));

export const T = {
  app: {
    name: "Fluid Agent",
    about: "Runs your fluid-agents through their console API.",
    version: (v: string, build?: number | null) => (build ? `Version ${v} (build ${build})` : `Version ${v}`),
    loading: "Loading…",
  },

  api: {
    unreachable: (name: string, msg: string) => `cannot reach ${name}: ${msg}`,
    refused: "the token was refused (401): check it in the agent's admin.json",
    forbidden: "forbidden (403): a viewer token, or this address is not in the console's allowlist",
    http: (status: number) => `HTTP ${status}`,
    notConsole: (type: string) => `not a fluid-agent console API (got ${type}): check the URL`,
    noContentType: "no content type",
  },

  common: {
    refresh: "Refresh",
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    delete: "Delete",
    remove: "Remove",
    edit: "Edit",
    done: "Done",
    retry: "Retry",
    test: "Test",
    copy: "Copy",
    share: "Share…",
    shareShort: "Share",
    copyJson: "Copy JSON",
    copyUrl: "Copy URL",
    openInBrowser: "Open in browser",
    sheetHeight: "Sheet height",
    readOnly: "Read only: this agent's token is a viewer token.",
    none: "none",
    never: "never",
    justNow: "just now",
    ago: (n: number, unit: string) => `${n}${unit} ago`,
    plural,
  },

  copy: {
    copied: (what: string) => `${what} copied`,
    failed: (what: string) => `Couldn't copy ${lower(what)}`,
    error: (msg: string) => `Couldn't copy: ${msg}`,
    action: (what: string) => `Copy ${lower(what)}`,
    labelled: (k: string) => `Copy "${k}: …"`,
    asJson: "Copy as JSON",
    asCurl: "Copy as cURL",
    noApp: (url: string) => `No app opens ${url}`,
    openFailed: (url: string, msg: string) => `Couldn't open ${url}: ${msg}`,
    shareFailed: (msg: string) => `Couldn't share: ${msg}`,
    text: "Text",
    json: "JSON",
  },

  sections: {
    overview: "Overview",
    events: "Events",
    deliveries: "Deliveries",
    logs: "Logs",
    webhooks: "Webhooks",
    ingest: "Ingest rules",
    profiles: "Forward profiles",
    proxy: "Proxy & clients",
    access: "Access",
    system: "Status",
  },
  groups: { Traffic: "Traffic", Configuration: "Configuration", Agent: "Agent" },

  nav: {
    allAgents: "All agents",
    settings: "Settings",
    agentsHeading: "AGENTS",
    addAgent: "+ Add agent",
    editAgent: (name: string) => `Edit ${name}`,
  },

  health: { up: "Connected", down: "Unreachable", checking: "Checking…", unreachable: "unreachable" },

  agentMenu: {
    copyUrl: "Copy URL",
    copyName: "Copy name",
    url: "Agent URL",
    name: "Agent name",
    openStatus: "Open status",
    edit: "Edit…",
  },

  fleet: {
    title: "All agents",
    add: "Add agent",
    empty: "No agents yet. Add one with its console URL and an admin token from its admin.json.",
    reachable: "Reachable",
    unreachable: "Unreachable",
    deadDeliveries: "Dead deliveries",
    waitingDeliveries: "Waiting deliveries",
    configErrors: "Config errors",
    version: "Version",
    uptime: "Uptime",
    routes: "Routes",
    proxyClients: "Proxy clients",
    routesValue: (w: number, i: number, p: number) => `${w} webhooks · ${i} ingest · ${p} profiles`,
    dead: (n: number) => `${n} dead`,
    waiting: (n: number) => `${n} waiting`,
    configErrorsBadge: (n: number) => `${n} config errors`,
    warnings: (n: number) => `${n} warnings`,
    checked: (ago: string) => `checked ${ago}`,
  },

  overview: {
    subtitle: (url: string, ago: string) => `${url} · checked ${ago}`,
    copyUrl: "Copy URL",
    openConsole: "Open console",
    version: "Version",
    up: (t: string) => `up ${t}`,
    pending: "Pending",
    retrying: "Retrying",
    dead: "Dead",
    deadHint: "deliveries out of retries",
    delivered: "Delivered",
    tunnels: "Open tunnels",
    byKind: "Last 24 hours by kind",
    kindLine: (count: number, avg: number) => `${count} calls · ${avg} ms avg`,
    errors: (n: number) => `${n} errors`,
    noTraffic: "No traffic in the last 24 hours.",
    problems: "Recent warnings and errors",
    noProblems: "Nothing in the last 24 hours.",
    agent: "Agent",
    signedInAs: "Signed in as",
    started: "Started",
    consoleUrl: "Console URL",
    proxyListener: "Proxy listener",
    webhookListener: "Webhook listener",
    consoleListener: "Console listener",
    runsIn: "Runs in",
    systemd: "systemd",
    hostProcess: "a host process",
  },

  logs: {
    title: "Logs",
    subtitle: "Proxy calls, relays, forwards, webhooks, deliveries and admin changes",
    liveOn: "Live: on",
    liveOff: "Live: off",
    allKinds: "All kinds",
    anyLevel: "Any level",
    infoUp: "Info+",
    warnUp: "Warn+",
    errors: "Errors",
    search: "Search message, URL, host… (Enter)",
    matching: (n: number) => `${n} matching`,
    empty: "No log entries match.",
    interrupted: (msg: string) => `live stream interrupted: ${msg}; reconnecting`,
    in: "IN",
    out: "OUT",
    entry: (id: number) => `Log #${id}`,
    entryOf: (agent: string, id: number) => `${agent} · log #${id}`,
    masked: "credentials masked (viewer)",
    noPayload: "No request or response was captured for this entry.",
    time: "Time",
    direction: "Direction",
    request: "Request",
    host: "Host",
    client: "Client",
    route: "Route",
    sourceIp: "Source IP",
    duration: "Duration",
    bytes: "Bytes in / out",
    trace: "Trace",
    reqHeaders: "Request headers",
    reqBody: "Request body",
    resHeaders: "Response headers",
    resBody: "Response body",
    noHeaders: "(no headers)",
    stored: (stored: string, size: string) => `\n… (${stored} of ${size} stored)`,
    ms: (n: number) => `${n} ms`,
    status: (n: number) => `status ${n}`,
    clientOf: (c: string) => `client ${c}`,
    // what a copy is called in its "copied" note
    what: { entry: "Log entry", message: "Message", url: "URL", client: "Client", trace: "Trace ID", curl: "cURL command" },
  },

  events: {
    title: "Events",
    subtitle: "Webhooks and callbacks the agent received",
    all: "All",
    pending: "Pending",
    delivered: "Delivered",
    failed: "Failed",
    dead: "Dead",
    search: "Search route, path, body… (Enter)",
    total: (n: number) => `${n} total`,
    empty: "No events match.",
    entry: (id: string) => `Event ${id}`,
    copyBody: "Copy body",
    id: "ID",
    received: "Received",
    route: "Route",
    request: "Request",
    sender: "Sender",
    status: "Status",
    headers: "Headers",
    body: (size: string) => `Body (${size})`,
    noHeaders: "(none stored)",
    noBody: "(empty or not stored)",
    deliveries: "Deliveries",
    what: { event: "Event", id: "Event ID", request: "Request", sender: "Sender IP", body: "Body" },
  },

  deliveries: {
    title: "Deliveries",
    subtitle: "Calls the agent makes to webhook targets, with retries",
    retryDead: "Retry all dead",
    queuedDead: (n: number) => `Queued ${n} dead deliveries again`,
    queuedOne: (id: number) => `Delivery ${id} queued again`,
    all: "All",
    pending: "Pending",
    inflight: "In flight",
    retrying: "Retrying",
    dead: "Dead",
    delivered: "Delivered",
    empty: "No deliveries match.",
    entry: (id: number) => `Delivery ${id}`,
    attempts: (a: number, max: number, mode: string) => `${a}/${max} · ${mode}`,
    updated: (t: string) => `updated ${t}`,
    next: (t: string) => `next ${t}`,
    what: { target: "Target URL", error: "Error", id: "Delivery ID", delivery: "Delivery" },
  },

  resources: {
    webhooks: { title: "Webhooks", singular: "webhook", subtitle: "Relayed from /hooks/<id> to a target (sync, or stored and delivered with retries)" },
    ingest: { title: "Ingest rules", singular: "ingest rule", subtitle: "Callbacks matched by path and delivered to targets" },
    profiles: { title: "Forward profiles", singular: "profile", subtitle: "Named upstreams for POST /forward; the agent adds their credentials" },
    add: (singular: string) => `New ${singular}`,
    none: (title: string) => `No ${title.toLowerCase()} on this agent.`,
    disabled: "disabled",
    async: "async",
    ipRules: (n: number) => `${n} IP rules`,
    defaultIps: "default IPs",
    mirrors: (n: number) => `+${n} mirrors`,
    match: (m: string) => `match ${m}`,
    item: (singular: string, id: string) => `${singular} ${id}`,
    copyId: (singular: string) => `Copy ${singular} ID`,
    notJson: (e: string) => `Not valid JSON: ${e}`,
    saved: (singular: string, id: string) => `Saved ${singular} ${id}`,
    created: (singular: string) => `Created ${singular}`,
    deleted: (singular: string, id: string) => `Deleted ${singular} ${id}`,
    confirmDelete: (singular: string, id: string) => `Delete ${singular} ${id}?`,
    confirmDeleteText: "Its file is removed from the agent's dynamic config. This cannot be undone.",
    what: { id: "ID", url: "URL", targets: "Targets" },
  },

  proxy: {
    title: "Proxy & clients",
    subtitle: "Who may send outbound traffic through this agent, and where to",
    clients: "Clients",
    noClients: "No clients: the proxy, /relay and /forward refuse every request.",
    newClient: "New client",
    newClientPlaceholder: "billing-service",
    addClient: "Add client",
    created: (name: string) => `Client ${name} created`,
    newToken: (name: string) => `New token for ${name}`,
    confirmRotate: (name: string) => `Rotate ${name}'s token?`,
    confirmRotateText: "The current token stops working at once; give the new one to the application.",
    rotate: "Rotate",
    enable: "Enable",
    disable: "Disable",
    enabled: (name: string) => `${name} enabled`,
    disabledNow: (name: string) => `${name} disabled`,
    confirmDelete: (name: string) => `Delete client ${name}?`,
    confirmDeleteText: "Its token stops working at once. This cannot be undone.",
    deleted: (name: string) => `Deleted ${name}`,
    active: "active",
    disabled: "disabled",
    client: (name: string) => `Client ${name}`,
    copyOnce: "Copy the token now: the agent shows it only once.",
    token: "Token",
    proxyUrl: "Proxy URL",
    header: "Header for /relay and /forward",
    headerWhat: "Header",
    secretHelp: "The proxy URL goes in HTTP_PROXY / HTTPS_PROXY; the header authenticates calls to /relay and /forward.",
    copyTokenShown: "Copy token (as shown)",
    destinations: "Destinations",
    hosts: "Allowed hosts (one per line; *.domain allowed)",
    ports: "Allowed ports (comma separated)",
    allowPrivate: "Allow private and loopback addresses",
    privateList: "Private allowlist (one per line)",
    badPorts: "Ports must be numbers from 1 to 65535.",
    saved: "Proxy destinations saved",
    what: { name: "Client name", token: "Token" },
  },

  access: {
    title: "Access",
    subtitle: "Which client addresses may use the proxy, the console and each route",
    proxyCard: "Proxy, /relay and /forward",
    proxyHelp: "IPs, CIDRs or wildcards (10.0.*.*), one per line. Empty refuses everyone.",
    saved: "Proxy allowlist saved",
    consoleCard: "Console and API",
    fileOnly: "File only: edit access.json on the agent, so a token cannot lock others out.",
    connectsFrom: "This app connects from",
    trustedProxies: "Trusted proxies",
    testCard: "Test an address",
    ipPlaceholder: "52.66.10.20",
    proxy: "Proxy",
    console: "Console",
    allowed: "allowed",
    refused: "refused",
    by: (rule: string) => `by ${rule}`,
    routes: "Routes",
    noRoutes: "No routes.",
    default: "default",
    auth: "auth",
    notes: "Notes",
    what: { route: "Route ID", ips: "Allowed IPs" },
  },

  status: {
    title: "Status",
    reload: "Reload config",
    reloadedErrors: (n: number) => `Reloaded with ${n} errors`,
    reloaded: "Configuration reloaded",
    copy: "Copy status JSON",
    shareTitle: (name: string) => `${name} status`,
    configErrors: "Configuration errors",
    noErrors: "None: every file loaded.",
    agent: "Agent",
    version: "Version",
    started: "Started",
    startedValue: (t: string, up: string) => `${t} (up ${up})`,
    proxy: "Proxy",
    webhooks: "Webhooks",
    console: "Console",
    dynamicConfig: "Dynamic config",
    loaded: "Loaded",
    databaseFile: "Database file",
    database: "Database",
    databaseValue: (path: string, size: string, days: number) => `${path} (${size}, ${days} days kept)`,
    tracing: "Tracing",
    on: "on",
    off: "off",
    dropped: "Log rows dropped",
    notes: "Deployment notes",
    what: { status: "Status", error: "Error", file: "File path" },
  },

  form: {
    addTitle: "Add an agent",
    editTitle: (name: string) => `Edit ${name}`,
    name: "Name",
    namePlaceholder: "prod-mumbai-1",
    url: "Console URL",
    urlPlaceholder: "http://10.0.0.5:9000 or https://gw.example.com/fluid-admin",
    urlHelp: "The agent's admin listener (admin_addr), including admin_base_path when it is behind a reverse proxy.",
    token: "Admin token",
    tokenPlaceholder: "from dynamic/admin.json on the agent",
    tokenHelp: "An editor token can change configuration; a viewer token can only read (credentials masked).",
    test: "Test connection",
    add: "Add agent",
    connected: (who: string, role: string, version: string) => `Connected as ${who} (${role}) · fluid-agent ${version}`,
    ok: "ok",
    failed: "failed",
    required: "The console URL and the token are required.",
    saved: (name: string) => `Saved ${name}`,
    added: (name: string) => `Added ${name}`,
    confirmRemove: (name: string) => `Remove ${name}?`,
    confirmRemoveText: "Its URL and token are deleted from this app. The agent itself is not changed.",
    removed: (name: string) => `Removed ${name}`,
    storageNote: "Tokens are kept in this app's storage file on this computer (storage.json in its data directory), readable by your user account.",
  },

  settings: {
    title: "Settings",
    subtitle: "Appearance, your agents, and where their tokens are kept",
    appearance: "Appearance",
    appearanceHelp: "System follows your desktop's light or dark style and switches with it. Light and Dark keep the app in that style; the choice is remembered.",
    system: "System",
    light: "Light",
    dark: "Dark",
    agents: "Agents",
    agentsHelp: "Agents are checked every 15 seconds while the app is open. Right-click an agent anywhere to copy its URL or open its console.",
    noAgents: "No agents yet.",
    addAgent: "Add agent",
    security: "Security",
    securityText:
      "Each agent's admin token is kept in this app's storage file on this computer (storage.json in its data directory), readable by your user account. Prefer viewer tokens where you only watch, and rotate a token in the agent's admin.json if this computer is lost.",
    about: "About",
  },

  mobile: {
    tabs: { agents: "Agents", activity: "Activity", settings: "Settings" },
    needAttention: (title: string, n: string) => `${title}, ${n} need attention`,
    addAgent: "Add agent",
    emptyAgents: "No agents yet. Add one with its console URL and an admin token from its admin.json.",
    reachable: "Reachable",
    dead: "Dead",
    configErrors: "Config errors",
    agents: (n: number) => plural(n, "agent"),
    agentDetail: (version: string, up: string) => `${version} · up ${up}`,
    down: "down",
    deadBadge: (n: number) => `${n} dead`,
    retryingBadge: (n: number) => `${n} retrying`,
    config: "config",
    errorsBadge: (n: number) => plural(n, "error"),
    clients: (n: number) => plural(n, "client"),
    connectedVersion: (v: string) => `Connected · ${v}`,
    agent: "Agent",
    version: "Version",
    uptime: "Uptime",
    checked: "Checked",
    removed: "This agent was removed.",
    activity: "Activity",
    activitySubtitle: "Every agent, last 24 hours",
    needsAttention: "Needs attention",
    healthy: "All agents are healthy",
    warnings: "Warnings and errors",
    nothing: "Nothing in the last 24 hours.",
    isDown: (name: string) => `${name} is unreachable`,
    deadOn: (n: number, name: string) => `${plural(n, "dead delivery", "dead deliveries")} on ${name}`,
    deadHint: "out of retries: retry them from Deliveries",
    configOn: (n: number, name: string) => `${plural(n, "config error")} on ${name}`,
    configHint: "a file did not load",
    settings: "Settings",
    appearance: "Appearance",
    system: "System",
    light: "Light",
    dark: "Dark",
    agentsGroup: "Agents",
    agentsFooter: "Agents are checked every 15 seconds while the app is open. Hold an agent, a log or any value to copy or share it.",
    security: "Security",
    tokensStay: "Tokens stay on this device",
    tokensText:
      "Each agent's admin token is kept in this app's storage, in plain text. Prefer viewer tokens where you only watch, and rotate a token in the agent's admin.json if the device is lost.",
    // fleet summary
    heroHealthy: "All agents healthy",
    heroChecking: "Checking agents…",
    heroDown: (n: number) => (n === 1 ? "1 agent unreachable" : `${n} agents unreachable`),
    heroAttention: (n: number) => (n === 1 ? "1 agent needs attention" : `${n} agents need attention`),
    updated: (ago: string) => `Updated ${ago}`,
    // agent page
    open: "Open",
    pending: "Pending",
    deadShort: "Dead",
    webhooksStat: "Webhooks",
    clientsStat: "Clients",
    // activity
    all: "All",
    errors: "Errors",
    warningsOnly: "Warnings",
    today: "Today",
    yesterday: "Yesterday",
    noMatch: "Nothing at this level in the last 24 hours.",
  },
};
