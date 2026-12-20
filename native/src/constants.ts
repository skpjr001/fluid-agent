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
/** A pause before a live stream reconnects. */
export const RECONNECT_MS = 3000;
/** Reconnecting waits twice as long each time, up to this. */
export const RECONNECT_MAX_MS = 30_000;
/** The agent pings its stream every 15s: nothing for this long means the
 * connection is dead (a sleeping laptop, a dropped NAT), so reconnect. */
export const STREAM_STALE_MS = 40_000;
/** The Deliveries board: the newest deliveries it shows, and per column. */
export const BOARD_MAX = 500;
export const BOARD_PER_COLUMN = 60;
/** Live updates: how long a list waits after the last change before it reloads. */
export const LIVE_DEBOUNCE_MS = 800;
/** Activity tab: warnings per agent, of the last `ACTIVITY_SINCE`, `ACTIVITY_MAX` in all. */
export const ACTIVITY_PER_AGENT = 30;
export const ACTIVITY_MAX = 100;
export const ACTIVITY_SINCE = "24h";
/** Overview: the window it sums up, and how many rows each panel shows. */
export const OVERVIEW_SINCE = "24h..";
export const OVERVIEW_ROWS = 8;
/** Where the share sheet (nsh-extra) is linked: nsh.json "dependencies"
 * "targets" lists the same. */
export const SHARE_TARGETS: string[] = ["android", "ios", "macos"];
/** The most text handed to the share sheet (it takes 1 MiB). */
export const SHARE_MAX_CHARS = 60_000;
/** How long a call to an agent may take. */
export const REQUEST_TIMEOUT_MS = 15_000;
/** Logs open on the last hour unless a link sets filters. */
export const LOGS_SINCE = "1h..";
/** Rows per page a list offers (the console's), and the time ranges its time filters offer. */
export const PAGE_SIZES = [10, 25, 50, 100, 200];
export const TIME_PRESETS: [value: string, label: string][] = [
  ["", "Any time"],
  ["15m..", "Last 15 min"],
  ["1h..", "Last hour"],
  ["24h..", "Last 24 h"],
  ["7d..", "Last 7 days"],
  ["30d..", "Last 30 days"],
];
/** The proxy port assumed when the agent does not say. */
export const DEFAULT_PROXY_PORT = "8080";

/** Keys in the app's storage. */
export const STORAGE = { agents: "agents", appearance: "appearance", sidebar: "sidebar", live: "live", notify: "notify", tabBar: "tabBar" } as const;
/** `STORAGE.tabBar` set to this gives a phone the app's own glass tab bar in
 * place of the system's: what headless tests drive, since the system's bar
 * is drawn by the platform and has no views a test can press. */
export const APP_TAB_BAR = "app";

/** The status dot's colours (the admin console's green and yellow). */
export const DOT_CLASS = {
  up: "bg-success-icon",
  down: "bg-destructive",
  checking: "bg-warning-icon",
  unknown: "bg-muted-foreground/40",
} as const;

/** The kinds of log entries the agent writes. */
export const LOG_KINDS = ["proxy_http", "proxy_connect", "proxy_denied", "forward", "relay", "webhook", "ingest", "delivery", "auth", "admin", "config", "system", "alert", "app"];
/** Summary keys left out of the overview's traffic (not traffic). */
export const NOT_TRAFFIC = ["deploy", "system", "config"];

// ---------------------------------------------------------------- platform

/** The hidden title bar's height on the desktops: the window's controls
 * (macOS's traffic lights, Windows' caption buttons, GTK's buttons) are
 * centred in it, over the sidebar's top and level with the top bar. */
export const TITLE_BAR_HEIGHT = 52;
/** Where macOS's traffic lights go, from the window's top left corner:
 * inside the sidebar's glass panel (which starts SIDEBAR_INSET in), clear
 * of its rounded corner, rather than on its edge. Windows' caption buttons
 * and GTK's keep the platform's place. */
export const MAC_CONTROLS_OFFSET = { x: 26, y: 24 };
/** The sidebar panel's distance from the window's edges. */
export const SIDEBAR_INSET = 10;
/** The folded sidebar's width; on macOS it widens to hold the traffic
 * lights. */
export const RAIL_WIDTH = 56;
/** The system material behind the window (macOS's sidebar vibrancy,
 * Windows 11's Mica Alt): the sidebar's glass floats on it. */
export const WINDOW_BACKDROP = "sidebar" as const;
/** The desktop window's size when it first opens, and the least it takes. */
export const WINDOW_SIZE = { width: 1280, height: 820 };
export const WINDOW_MIN_SIZE = { width: 960, height: 600 };

/** Keyboard shortcuts of the application menu (`mod` is ⌘ on macOS, Ctrl
 * elsewhere). Sections take mod+1 … mod+9 in the sidebar's order, and
 * agents mod+alt+1 … mod+alt+9 in the sidebar's order (not shift: on macOS
 * ⇧⌘1 types "!", which AppKit's menus never match to 1). */
export const SHORTCUT = {
  settings: "mod+,",
  addAgent: "mod+n",
  refresh: "mod+r",
  fleet: "mod+0",
  live: "mod+l",
  sidebar: "mod+alt+s",
  editAgent: "mod+e",
  nextAgent: "mod+]",
  previousAgent: "mod+[",
  section: (i: number) => `mod+${i + 1}`,
  agent: (i: number) => `mod+alt+${i + 1}`,
} as const;
/** How many sections and agents get a numbered shortcut. */
export const NUMBERED_SHORTCUTS = 9;

/** The app's home page and docs (Help menu). */
export const LINKS = { repo: "https://github.com/skpjr001/fluid-agent", docs: "https://github.com/skpjr001/fluid-agent#readme" } as const;

/** Notification ids: `<kind>:<agent id>`, so a press opens the agent's
 * section for it (`kind` → section). */
export const NOTIFY_SECTION = { down: "system", up: "overview", dead: "deliveries", checks: "system" } as const;
export type NotifyKind = keyof typeof NOTIFY_SECTION;

/** The phone tab bar's icons: SF Symbols on iOS, these SVGs on Android
 * (the bar tints them). */
export const TAB_ICON = {
  agents: {
    symbol: "server.rack",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  },
  activity: {
    symbol: "waveform.path.ecg",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  },
  settings: {
    symbol: "gearshape",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  },
} as const;

/** macOS menu icons (SF Symbols) of the application, Dock and tray menus. */
export const MENU_SYMBOL = {
  settings: "gearshape",
  add: "plus",
  refresh: "arrow.clockwise",
  fleet: "square.grid.2x2",
  sidebar: "sidebar.left",
  edit: "pencil",
  open: "macwindow",
  help: "book",
  repo: "chevron.left.forwardslash.chevron.right",
  up: "checkmark.circle",
  attention: "exclamationmark.triangle",
  down: "xmark.octagon",
  checking: "clock",
} as const;

/** iOS menu icons (SF Symbols). */
export const ICON = { copy: "doc.on.doc", json: "curlybraces", open: "safari", share: "square.and.arrow.up" } as const;

/** Starting points for new resources (edited as JSON). */
export const TEMPLATES = {
  webhooks: { id: "new-webhook", target: "http://app.internal:8000/webhooks/provider", async: true, allowed_ips: ["203.0.113.0/24"] },
  ingest: { id: "new-rule", match: { type: "suffix", value: "/callbacks/provider" }, targets: ["http://app.internal:8000/callbacks"], allowed_ips: ["203.0.113.0/24"] },
  profiles: { name: "provider", base_url: "https://api.example.com/v1", headers: { Authorization: "Bearer CHANGE-ME" }, allowed_methods: ["GET", "POST"] },
} as Record<"webhooks" | "ingest" | "profiles", Record<string, unknown>>;

/** What the agent sends instead of a stored secret; sent back, it keeps the stored value. */
export const MASK = "********";

/** A field of the resource form (the console's): its JSON path, label and kind. */
export type FormField = {
  k: string;
  label: string;
  type: "text" | "number" | "list" | "kv" | "textarea" | "select" | "secret" | "bool";
  help?: string;
  placeholder?: string;
  options?: [string, string][];
  /** Set only when creating (the file's id). */
  create?: boolean;
  /** kv values are write-only secrets. */
  secret?: boolean;
};
export type FormGroup = { legend: string; fields: FormField[] };

const IP_HELP = "One per line: * (anyone), an IP, a CIDR (52.66.0.0/16) or an IPv4 wildcard (52.66.*.*, 52.66.*, 52.66.1-5.*).";
const ROUTE_FIELDS: FormGroup[] = [
  {
    legend: "Who can call it",
    fields: [
      { k: "allowed_ips", label: "Allowed IPs", type: "list", help: `${IP_HELP} Empty: loopback and private networks only (restricted default), so internet senders get 403.` },
      { k: "source_cidrs", label: "Source CIDRs (same as allowed IPs)", type: "list", help: "Kept for existing files; combined with Allowed IPs." },
    ],
  },
  {
    legend: "Inbound checks",
    fields: [
      { k: "methods", label: "Allowed methods", type: "list", help: "One per line. Default POST; * allows any." },
      { k: "rate_limit.requests_per_minute", label: "Rate limit (requests / minute / IP)", type: "number", help: "Empty uses the global limit; 0 disables." },
      { k: "rate_limit.burst", label: "Rate limit burst", type: "number" },
    ],
  },
  {
    legend: "Authentication (optional)",
    fields: [
      { k: "auth.token.header", label: "Token header", type: "text", placeholder: "X-Callback-Token" },
      { k: "auth.token.value", label: "Token value", type: "secret" },
      { k: "auth.basic.username", label: "Basic auth username", type: "text" },
      { k: "auth.basic.password", label: "Basic auth password", type: "secret" },
      { k: "auth.hmac.header", label: "HMAC signature header", type: "text", placeholder: "X-Razorpay-Signature" },
      { k: "auth.hmac.secret", label: "HMAC secret", type: "secret" },
      { k: "auth.hmac.algorithm", label: "HMAC algorithm", type: "select", options: [["", "sha256 (default)"], ["sha1", "sha1"], ["sha512", "sha512"]] },
      { k: "auth.hmac.encoding", label: "Signature encoding", type: "select", options: [["", "hex (default)"], ["base64", "base64"]] },
      { k: "auth.hmac.prefix", label: "Signature prefix", type: "text", placeholder: "sha256=" },
    ],
  },
  {
    legend: "Delivery",
    fields: [
      { k: "target_auth.type", label: "Credentials sent to the target", type: "select", options: [["", "None"], ["bearer", "Bearer token"], ["basic", "Basic auth"], ["header", "Custom header"]] },
      { k: "target_auth.token", label: "Bearer token", type: "secret" },
      { k: "target_auth.username", label: "Basic username", type: "text" },
      { k: "target_auth.password", label: "Basic password", type: "secret" },
      { k: "target_auth.header", label: "Header name", type: "text" },
      { k: "target_auth.value", label: "Header value", type: "secret" },
      { k: "add_headers", label: "Extra headers", type: "kv", help: "One per line: Header-Name: value" },
      { k: "max_retries", label: "Max retries", type: "number", help: "Default 0 for sync, 8 for async." },
      { k: "timeout_sec", label: "Timeout per attempt (seconds)", type: "number" },
    ],
  },
];

export const RESOURCE_FIELDS: Record<"webhooks" | "ingest" | "profiles", FormGroup[]> = {
  webhooks: [
    {
      legend: "Webhook",
      fields: [
        { k: "id", label: "ID", type: "text", create: true, help: "Lowercase letters, digits, - and _. Public URL: /hooks/<id>" },
        { k: "description", label: "Description", type: "text" },
        { k: "target", label: "Target URL", type: "text", placeholder: "https://dev.internal/callback" },
        { k: "mirrors", label: "Mirror URLs", type: "list", help: "Extra targets, always delivered durably in the background." },
        { k: "async", label: "Async: reply 202 once stored and deliver in the background", type: "bool" },
        { k: "disabled", label: "Disabled (answer 404)", type: "bool" },
      ],
    },
    ...ROUTE_FIELDS,
  ],
  ingest: [
    {
      legend: "Rule",
      fields: [
        { k: "id", label: "ID", type: "text", create: true },
        { k: "description", label: "Description", type: "text" },
        { k: "priority", label: "Priority", type: "number", help: "Higher is tried first." },
        { k: "match.type", label: "Match type", type: "select", options: [["exact", "Exact path"], ["prefix", "Path prefix"], ["suffix", "Path suffix"], ["regex", "Regular expression"]] },
        { k: "match.value", label: "Match value", type: "text", placeholder: "/v1/apppaystatus" },
        { k: "vendor", label: "Vendor label", type: "text", placeholder: "NSE" },
        { k: "event_type", label: "Event type label", type: "text", placeholder: "APP_PAY_STATUS" },
        { k: "targets", label: "Targets", type: "list", help: "One URL per line." },
        { k: "disabled", label: "Disabled", type: "bool" },
      ],
    },
    {
      legend: "Acknowledgement",
      fields: [
        { k: "response.status", label: "Status code", type: "number" },
        { k: "response.content_type", label: "Content type", type: "text" },
        { k: "response.body", label: "Body", type: "textarea" },
      ],
    },
    ...ROUTE_FIELDS,
  ],
  profiles: [
    {
      legend: "Profile",
      fields: [
        { k: "name", label: "Name", type: "text", create: true },
        { k: "description", label: "Description", type: "text" },
        { k: "base_url", label: "Base URL", type: "text", placeholder: "https://api.razorpay.com/v1" },
        { k: "headers", label: "Headers added to every request", type: "kv", secret: true, help: "One per line: Header-Name: value. Values are write-only." },
        { k: "allowed_methods", label: "Allowed methods", type: "list", help: "Empty allows any." },
        { k: "clients", label: "Allowed clients", type: "list", help: "Client names; empty allows every client." },
        { k: "timeout_sec", label: "Timeout (seconds)", type: "number" },
      ],
    },
  ],
};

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

  live: {
    on: "Live",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    paused: "Paused",
    toggle: "Live updates",
    /** The toggle's hint: what the state means, and since when. */
    hintOn: (since: string, last: string) => `Live updates from the agent's event stream, connected ${since}; last message ${last}. Press to pause.`,
    hintConnecting: "Opening the agent's event stream…",
    hintReconnecting: (why: string, retry: string) => `The event stream dropped (${why}). Trying again ${retry}. Press to pause.`,
    hintPaused: "Live updates are paused: screens change only when you refresh. Press to resume.",
    inSeconds: (s: number) => (s <= 0 ? "now" : `in ${s}s`),
    stale: (s: number) => `no message for ${s}s`,
  },

  list: {
    filterSort: (n: number) => (n ? `Filter & sort (${n})` : "Filter & sort"),
    filterSortTitle: "Filter & sort",
    filters: "Filters",
    sort: "Sort",
    sortBy: "Sort by…",
    thenBy: "Then by…",
    asc: "Ascending",
    desc: "Descending",
    apply: "Apply",
    clearAll: "Clear all",
    all: "All",
    custom: "Custom range…",
    from: "From",
    to: "To",
    start: "…",
    now: "now",
    range: (a: string, b: string) => `${a} → ${b}`,
    timeHint: "2026-12-15 09:30",
    numHint: "200, 5xx, >=400, 200-299",
    textHint: "Contains… (=exact)",
    removeFilter: (label: string) => `Remove the ${label} filter`,
    sortedBy: (s: string) => `Sorted by ${s}`,
    export: "Export CSV",
    saved: (n: number, path: string) => `Exported ${n} rows to ${path}`,
    exportFailed: (msg: string) => `Couldn't export: ${msg}`,
    showing: (a: number, b: number, n: number) => `${a.toLocaleString()}–${b.toLocaleString()} of ${n.toLocaleString()}`,
    noResults: "No results",
    rowsPerPage: "Rows per page",
    pageOf: (p: number, n: number) => `${p} / ${n}`,
    goTo: "Page",
    noMatch: "Nothing matches these filters.",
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
    alerts: "Alerts & integrations",
    config: "Configuration (JSON)",
  },
  groups: { Traffic: "Traffic", Configuration: "Configuration", Agent: "Agent" },

  nav: {
    collapse: "Collapse sidebar",
    expand: "Expand sidebar",
    showSections: (name: string) => `Show ${name}'s sections`,
    hideSections: (name: string) => `Hide ${name}'s sections`,
    toggleGroup: (group: string) => `Show or hide ${group}`,
    problems: (n: number) => (n === 1 ? "1 needs attention" : `${n} need attention`),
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
    subtitle: (url: string, ago: string) => `${url} · checked ${ago} · traffic of the last 24 hours`,
    copyUrl: "Copy URL",
    openConsole: "Open console",
    configErrors: (n: number) => `${n} config file(s) failed validation: the previous version is still in use`,
    inbound: "Inbound calls",
    inboundHint: "webhooks + ingest, 24h",
    outbound: "Outbound calls",
    outboundHint: "proxy, relay, forward, deliveries",
    errors: "Errors",
    errorsHint: "status ≥ 400 or level error",
    pending: "Pending deliveries",
    pendingHint: "queued or in flight",
    dead: "Dead letters",
    deadHint: "need attention",
    tunnels: "Active tunnels",
    tunnelsHint: "CONNECT sessions",
    version: "Version",
    up: (t: string) => `up ${t}`,
    topRoutes: "Top inbound routes",
    noInbound: "No inbound calls yet.",
    topHosts: "Top outbound hosts",
    noOutbound: "No outbound calls yet.",
    byKind: "Activity by kind",
    noActivity: "No activity yet.",
    recentEvents: "Recent events",
    noEvents: "No events yet.",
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
    subtitle: "Every proxy call, relay, forward, webhook, ingest and delivery. Incoming calls are marked IN, outgoing calls OUT",
    list: "List",
    summary: "Summary",
    all: "All",
    incoming: "↓ Incoming",
    outgoing: "↑ Outgoing",
    anyLevel: "Any level",
    infoUp: "Info+",
    warnUp: "Warn+",
    errors: "Error",
    groupBy: "Group by",
    by: [["kind", "Kind"], ["direction", "Direction"], ["route", "Route"], ["client", "Client"], ["host", "Host"], ["status", "Status"], ["source_ip", "Source IP"], ["level", "Level"], ["method", "Method"]] as [string, string][],
    search: "Search message, URL, attributes… (Enter)",
    empty: "No log entries: try a wider time range or fewer filters.",
    summaryNote: "A summary of the entries the list's filters pick. Tap a group to list its entries.",
    summaryEmpty: "Nothing to summarize: no log entries match these filters.",
    count: "Count",
    errorsCol: "Errors",
    avgMs: "Avg ms",
    bytesOut: "Bytes out",
    lastSeen: "Last seen",
    calls: (n: number, avg: number) => `${n.toLocaleString()} calls · ${Math.round(avg)} ms avg`,
    errorsN: (n: number) => `${n} errors`,
    in: "IN",
    out: "OUT",
    entry: (id: number) => `Log #${id}`,
    entryOf: (agent: string, id: number) => `${agent} · log #${id}`,
    masked: "credentials masked (viewer)",
    maskedNote: "Credentials are masked for viewer tokens: Authorization, cookies, tokens and other known secrets show as ********. Editors see the exact values.",
    tunnelNote: "HTTPS tunnel: the traffic inside a CONNECT tunnel is encrypted end to end; only the CONNECT request and its answer are recorded.",
    exchangeIn: "Request received and response sent",
    exchangeOut: "Request sent and response received",
    noResponse: "No response was received (see the error above).",
    noPayload: "No request or response was captured for this entry.",
    attributes: "Attributes",
    openEvent: (id: string) => `Open event ${id}`,
    time: "Time",
    level: "Level",
    dir: "Direction",
    kind: "Kind",
    direction: "Direction",
    request: "Request",
    method: "Method",
    status: "Status",
    duration: "Duration",
    host: "Host",
    client: "Client",
    route: "Route",
    message: "URL / message",
    sourceIp: "Source IP",
    bytes: "Bytes in / out",
    trace: "Trace",
    reqHeaders: "Request headers (RQH)",
    reqBody: "Request body (RQB)",
    resHeaders: "Response headers (RSH)",
    resBody: "Response body (RSB)",
    noHeaders: "(no headers)",
    stored: (stored: string, size: string) => `\n… (${stored} of ${size} stored)`,
    ms: (n: number) => `${n} ms`,
    statusN: (n: number) => `status ${n}`,
    clientOf: (c: string) => `client ${c}`,
    levels: [["debug", "debug"], ["info", "info"], ["warn", "warn"], ["error", "error"]] as [string, string][],
    directions: [["inbound", "IN"], ["outbound", "OUT"]] as [string, string][],
    // what a copy is called in its "copied" note
    what: { entry: "Log entry", message: "Message", url: "URL", client: "Client", trace: "Trace ID", curl: "cURL command" },
  },

  events: {
    title: "Events",
    subtitle: "Every inbound call (webhook or ingest), stored before it is acknowledged",
    search: "Search path, vendor, type… (Enter)",
    total: (n: number) => `${n} total`,
    empty: "No events yet: calls to /hooks/<id> and ingest paths appear here.",
    entry: (id: string) => `Event ${id}`,
    copyBody: "Copy body",
    id: "ID",
    received: "Received",
    source: "Source",
    route: "Route",
    request: "Request",
    method: "Method",
    path: "Path",
    query: "Query",
    vendor: "Vendor",
    eventType: "Event type",
    sender: "Sender",
    from: "From",
    size: "Size",
    trace: "Trace",
    status: "Status",
    headers: "Headers",
    body: (size: string) => `Body (${size})`,
    noHeaders: "(none stored)",
    noBody: "(empty or not stored)",
    purged: "(body removed after delivery)",
    deliveries: (n: number) => `Deliveries (${n})`,
    noDeliveries: "No deliveries.",
    open: (id: string) => `Open event ${id}`,
    sources: [["webhook", "Webhook"], ["ingest", "Ingest"]] as [string, string][],
    statuses: [["pending", "Pending"], ["delivered", "Delivered"], ["partial", "Partial"], ["failed", "Failed"]] as [string, string][],
    what: { event: "Event", id: "Event ID", request: "Request", sender: "Sender IP", body: "Body" },
  },

  deliveries: {
    title: "Deliveries",
    subtitle: "Each event is sent to its targets with retries and exponential backoff; deliveries that give up become dead letters",
    retryDead: "Retry all dead",
    retryDeadOf: (route: string) => `Retry dead of ${route}`,
    queuedDead: (n: number) => `Queued ${n} dead deliveries again`,
    queuedOne: (id: number) => `Delivery DL-${id} queued again`,
    list: "List",
    board: "Board",
    empty: "No deliveries: one is created for every target of an event.",
    entry: (id: number) => `Delivery DL-${id}`,
    key: "Key",
    status: "Status",
    route: "Route",
    target: "Target",
    mode: "Mode",
    attempts: "Attempts",
    lastHttp: "Last HTTP",
    lastError: "Last error",
    created: "Created",
    updatedCol: "Updated",
    nextAt: "Next attempt",
    attemptsOf: (a: number, max: number, mode: string) => `${mode} · attempt ${a}/${max}`,
    http: (n: number) => `HTTP ${n}`,
    ms: (n: number) => `${n} ms`,
    updated: (t: string) => `updated ${t}`,
    next: (t: string) => `next ${t}`,
    boardNote: (n: number) => `The board shows the newest ${n} deliveries matching the route filter.`,
    statuses: [["pending", "Pending"], ["inflight", "In flight"], ["delivered", "Delivered"], ["failed", "Failed (sync)"], ["dead", "Dead letter"]] as [string, string][],
    modes: [["sync", "sync"], ["async", "async"]] as [string, string][],
    what: { target: "Target URL", error: "Error", id: "Delivery ID", delivery: "Delivery" },
  },

  resources: {
    webhooks: { title: "Webhooks", singular: "webhook", subtitle: "Public endpoints at /hooks/<id> relayed to your targets. Sync webhooks pass the target's answer back; async ones reply 202 once stored." },
    ingest: { title: "Ingest rules", singular: "ingest rule", subtitle: "Callbacks on any other path are matched against these rules (highest priority first), stored, acknowledged, then delivered to every target." },
    profiles: { title: "Forward profiles", singular: "profile", subtitle: "Named upstreams for POST /forward. The agent adds the profile's headers (usually provider credentials), so clients never hold them." },
    add: (singular: string) => `New ${singular}`,
    create: "Create",
    edit: "Edit",
    editTitle: (singular: string, id: string) => `Edit ${singular} ${id}`,
    viewActivity: "View activity",
    none: (title: string) => `No ${title.toLowerCase()} yet: they are stored as JSON files in the dynamic directory.`,
    disabled: "disabled",
    active: "active",
    async: "async",
    sync: "sync",
    privateOnly: "private only",
    anyone: "anyone",
    privateOnlyLong: "private only: loopback and private networks (restricted default)",
    noAuth: "none",
    mirrors: (n: number) => `+${n} mirrors`,
    mirrorsCol: "Mirrors",
    targetsCol: "Targets",
    stamps: (c: string, u: string) => `Created ${c} · updated ${u}`,
    item: (singular: string, id: string) => `${singular} ${id}`,
    copyId: (singular: string) => `Copy ${singular} ID`,
    notJson: (e: string) => `JSON: ${e}`,
    saved: (singular: string, id: string) => `Saved ${singular} ${id}`,
    created: (singular: string, id: string) => `Created ${singular} ${id}`,
    deleted: (singular: string, id: string) => `Deleted ${singular} ${id}`,
    confirmDelete: (singular: string, id: string) => `Delete ${singular} ${id}?`,
    confirmDeleteText: "This removes the JSON file from the dynamic directory. Stored events and logs are kept.",
    form: "Form",
    json: "JSON",
    jsonHelp: "The full object as stored in the file, validated against the JSON Schema on save.",
    schema: "Open the JSON Schema",
    file: "File",
    usage: "Usage",
    secretKept: "Stored secret is hidden. Leave it empty to keep it.",
    unchanged: "unchanged",
    what: { id: "ID", url: "URL", targets: "Targets", usage: "Usage" },
    // the detail's rows
    publicPath: "Public path",
    target: "Target",
    mode: "Mode",
    modeAsync: "async (202, durable)",
    modeSync: "sync (passthrough)",
    methods: "Methods",
    allowedIps: "Allowed IPs",
    inboundAuth: "Inbound auth",
    targetAuth: "Target auth",
    retries: "Retries",
    timeout: "Timeout",
    seconds: (n: number) => `${n} s`,
    byDefault: "default",
    description: "Description",
    match: "Match",
    priority: "Priority",
    vendor: "Vendor",
    eventType: "Event type",
    ack: "Ack",
    ackBody: "Ack body",
    baseUrl: "Base URL",
    headers: "Injected headers",
    clients: "Clients",
    all: "all",
    any: "any",
    created_: "Created",
    updated_: "Updated",
    status: "Status",
    id: "ID",
    name: "Name",
    curl: (name: string) => `curl -X POST http://<agent>:8080/forward \\\n  -H "X-Agent-Key: <client token>" \\\n  -d '{"profile":"${name}","method":"GET","path":"/..."}'`,
  },


  proxy: {
    title: "Proxy & clients",
    subtitle: "Outbound traffic (HTTP/CONNECT proxy, /relay and /forward) may only reach these destinations, using one of these client tokens.",
    clients: "Clients",
    noClients: "No clients: create one to let applications use the proxy.",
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
    hosts: "Allowed hosts (exact host or *.domain, one per line)",
    ports: "Allowed ports (one per line)",
    allowPrivate: "Allow private / loopback / metadata destinations",
    privateList: "Allowed private CIDRs (one per line)",
    badPorts: "Ports must be numbers from 1 to 65535.",
    saved: "Proxy destinations saved",
    what: { name: "Client name", token: "Token", howTo: "Examples" },
    editRules: "Edit rules",
    editRulesTitle: "Edit destination rules",
    createClient: "Create client",
    nameLabel: "Name",
    nameHelp: "A token is generated for you.",
    noneDenied: "none: every request is denied",
    allowedLabel: "allowed",
    blockedLabel: "blocked",
    privateAddresses: "Private addresses",
    portsLabel: "Ports",
    hostsLabel: "Hosts",
    privateAllowlist: "Private allowlist",
    howTo: "How to connect",
    howToText:
      "export HTTPS_PROXY=http://any:<TOKEN>@<agent>:8080\n\n# or your request unchanged, with the agent in front of the URL\ncurl -X POST http://<agent>:8080/relay/https://api.example.com/x \\\n  -H 'X-Agent-Key: <TOKEN>' -H 'Content-Type: application/json' -d '{\"a\":1}'\n\n# or the JSON relay\ncurl -X POST http://<agent>:8080/forward \\\n  -H 'X-Agent-Key: <TOKEN>' \\\n  -d '{\"method\":\"GET\",\"url\":\"https://api.example.com/x\"}'",
    created_: "Created",
    updated_: "Updated",
    status: "Status",
  },

  access: {
    title: "Access",
    subtitle: "Who may call each webhook and ingest rule (its Allowed IPs), and who may use the proxy and this console. Anything else gets 403 before authentication, and the refusal is logged.",
    editProxy: "Edit proxy allowlist",
    resetDefault: "Reset to restricted default",
    proxyCard: "Forward proxy, /relay & /forward",
    proxyWhat: "Applications that send outbound traffic through this agent.",
    proxyHelp: "One per line: * (anyone), an IP, a CIDR (52.66.0.0/16) or an IPv4 wildcard (52.66.*.*, 52.66.*, 52.66.1-5.*). Empty refuses everyone.",
    proxyEditNote: "The console & API list is file-only. Webhooks and ingest rules have their own Allowed IPs in their edit form.",
    saved: "Proxy allowlist saved",
    consoleCard: "Console & API",
    consoleWhat: "People and tools using this console, the API and /metrics.",
    fileOnly: "File-only: change it in access.json in the dynamic config directory, so nobody can lock the console or open it to the internet from here.",
    emptyList: "Empty list: every client is refused.",
    nobody: "Nobody",
    everyone: "Everyone",
    restrictedDefault: "Restricted default",
    restricted: "Restricted",
    connectsFrom: (ip: string) => `You are connecting from ${ip}`,
    viaTrusted: (l: string) => `Addresses are taken from X-Forwarded-For when the request comes through a trusted proxy (${l}).`,
    noTrusted: "No reverse proxy is trusted, so the connecting address is what is checked.",
    testCard: "Test an address",
    ipPlaceholder: "52.66.10.20",
    check: "Check",
    allowed: "allowed",
    refused: "refused",
    by: (rule: string) => `matched ${rule}`,
    routeLabel: (source: string, id: string) => `${source === "webhook" ? "webhook" : "ingest rule"} ${id}`,
    routes: "Webhooks & ingest rules",
    routesHelp: "Each route has its own Allowed IPs (allowed_ips, or source_cidrs, in its file). Without any, only loopback and private networks may call it.",
    noRoutes: "No webhooks or ingest rules: create one to set who can call it.",
    privateOnly: "private only",
    anyone: "anyone",
    required: "required",
    none: "none",
    active: "active",
    disabled: "disabled",
    type: "Type",
    route: "Route",
    whoCanCall: "Who can call it",
    authCol: "Auth",
    statusCol: "Status",
    updatedCol: "Updated",
    syntax: "Rule syntax",
    syntaxRows: (def: string): [string, string][] => [
      ["*", "anyone"],
      ["203.0.113.7", "one address (IPv4 or IPv6)"],
      ["10.0.0.0/8", "CIDR (IPv4 or IPv6)"],
      ["52.66.*.*  or  52.66.*", "IPv4 wildcard octets"],
      ["192.168.1-5.*", "IPv4 octet range"],
      ["(none)", `restricted default: ${def}`],
    ],
    what: { route: "Route ID", ips: "Allowed IPs" },
  },

  checks: {
    title: "Health checks",
    names: { proxy: "Proxy", webhook: "Webhooks & ingest", admin: "Console & API", database: "Database" } as Record<string, string>,
    live: "live",
    ready: "ready",
    notReady: "not ready",
    down: "down",
    ok: "ok",
    ms: (n: number) => `${n} ms`,
    allPass: (n: number) => `All ${n} checks pass`,
    failing: (bad: number, all: number) => `${bad} of ${all} failing`,
    draining: "Shutting down: not ready for new requests",
    how: "Checked by the agent itself, as a container health check would: GET /livez and /readyz on each listener, and a database ping.",
    unsupported: "This agent doesn't report health checks. Update it to v0.6.5 or later.",
    badge: (n: number) => (n === 1 ? "1 check failing" : `${n} checks failing`),
    sqlite: "SQLite",
    integration: (id: string) => `Integration ${id}`,
    notChecked: "not checked yet",
    failingOne: "failing",
    /** When the report was made: "Checked 15:42:10 · 8s ago". */
    checkedAt: (time: string, ago: string) => `Checked ${time} · ${ago}`,
    /** How it keeps fresh: over the live stream, or by polling. */
    streamed: "Live: the agent sends its checks every 10s",
    polled: (s: number) => `Refreshed every ${s}s`,
    at: (time: string) => `at ${time}`,
  },
  /** Alerts & integrations. Channel types, their fields and the alert types
   * come from the agent; these are only the screen's own words. */
  alerts: {
    title: "Alerts & integrations",
    subtitle: "Where this agent sends alerts: startup, restarts after a crash, shutdown, failing health checks, config errors and dead letters. Each integration chooses its own alerts.",
    add: "Add integration",
    addTitle: (label: string) => `Add ${label} integration`,
    editTitle: (label: string, id: string) => `Edit ${label} ${id}`,
    chooseType: "How should this agent send alerts?",
    settings: "Alert settings",
    settingsHelp: "Shared by every integration (alerts.json). The cooldown sends the same alert at most once in that time.",
    agentName: "Agent name in alerts",
    agentNameHelp: "Empty: the host name.",
    cooldown: "Default cooldown",
    cooldownHelp: "The same alert at most once in this time, unless an integration sets its own.",
    allOff: "Switch every alert off",
    off: "Alerts are switched off: alerts.json has disabled set, so no integration sends anything.",
    on: "on",
    switchedOff: "switched off",
    none: "No integrations yet. Add one to get alerts by email when this agent starts, restarts after a crash, stops or has a problem.",
    integrations: "Integrations",
    recent: "Recent alerts",
    noRecent: "No alerts yet.",
    integration: "Integration",
    name: "Name (file name)",
    namePlaceholder: "ops-email",
    description: "Description",
    disabled: "Disabled (send nothing, keep the settings)",
    integrationCooldown: "Cooldown",
    integrationCooldownHelp: (d: string) => `Empty: the alert settings' (${d}).`,
    alertsToSend: "Alerts to send",
    noAlerts: "none",
    connected: "connected",
    failing: "failing",
    notChecked: "not checked",
    disabledBadge: "disabled",
    lastSent: (when: string) => `last sent ${when}`,
    neverSent: "never sent",
    check: "Check connection",
    checkTitle: (id: string) => `Check ${id}`,
    test: "Send test",
    testTitle: "Send a test alert",
    testTitleUnsaved: "Send a test alert (unsaved settings)",
    testTo: "Send to",
    testToHelp: "One address to send only to it, or empty for every configured recipient.",
    testToPlaceholder: "Empty: the configured To, Cc and Bcc",
    testAllEndpoints: "The test alert is posted to every endpoint.",
    endpointUrl: (n: number) => `URL ${n}`,
    endpointUrlPlaceholder: "https://ops.example.com/hooks/fluid",
    endpointAuth: "Authorization header (optional)",
    endpointAuthPlaceholder: "e.g. Bearer abc",
    endpointAuthKept: "Stored header hidden: leave empty to keep it",
    addEndpoint: "Add URL",
    removeEndpoint: "Remove URL",
    sending: "Sending…",
    testSent: "Test sent: check the inbox.",
    testFailed: "Test failed: see the step that failed below.",
    saveFirst: "Save the integration first, then send a test (Validate checks the settings now).",
    deleteTitle: (id: string) => `Delete integration ${id}?`,
    deleteText: "This removes its JSON file from the dynamic directory. Alerts already sent stay in the history.",
    deleted: (id: string) => `Deleted ${id}`,
    created: (id: string) => `Created ${id}`,
    saved: (id: string) => `Saved ${id}`,
    settingsSaved: "Alert settings saved",
    schema: "JSON Schema",
    status: { pending: "pending", sent: "sent", failed: "failed", dropped: "dropped" } as Record<string, string>,
  },

  /** Validating a change in an editor (the agent's ?dry_run). */
  validate: {
    label: "Validate",
    ok: "Valid: saving this would succeed.",
  },

  /** The read-only JSON of every config file (GET /api/config). */
  config: {
    title: "Configuration",
    subtitle: "Every setting this agent runs with, as JSON: config.json (read at startup) and each file in the dynamic directory as loaded, with defaults filled in. Secrets are masked. Read-only: change things on the other pages, or in the files.",
    everything: "Everything",
    staticFile: "config.json",
    restartNote: (path: string) => `config.json${path ? ` (${path})` : ""} is read at startup: changes need a restart.`,
    fromEnv: (vars: string[]) => `Set by environment variables: ${vars.join(", ")} override config.json, so editing those fields in the file has no effect.`,
    errors: "Invalid config files (the previous version is still in use)",
    allValid: (dir: string, at: string) => `All config files are valid. Loaded ${at} from ${dir}.`,
    files: "Files",
    what: "configuration",
    copy: "Copy JSON",
  },

  status: {
    configuration: "Configuration",
    cWebhooks: "Webhooks",
    cIngest: "Ingest rules",
    cProfiles: "Profiles",
    cClients: "Clients",
    cHosts: "Allowed hosts",
    cAdmin: "Admin tokens",
    cAdminValue: "admin.json (file only, not editable here)",
    runtime: "Runtime",
    tunnels: "Active tunnels",
    deliveries: "Deliveries",
    signedInAs: "Signed in as",
    runsIn: "Runs in",
    inContainer: (c: string) => `a ${c} container`,
    hostSystemd: "host, systemd",
    host: "host",
    metricsNote: "Prometheus metrics: GET /metrics with a viewer or editor token.",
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
    tracingTo: (url: string, service: string, ratio: number) => `OTLP to ${url} (${service}, ${Math.round(ratio * 100)}% sampled)`,
    exportFailed: "Last trace export failed",
    exportFailedValue: (when: string, err: string) => `${when}: ${err}`,
    environment: "Environment",
    apiDocs: "API docs (Swagger)",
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

  menu: {
    settings: "Settings…",
    file: "File",
    addAgent: "Add Agent…",
    refresh: "Check All Agents Now",
    edit: "Edit",
    view: "View",
    fleet: "All Agents",
    sections: "Sections",
    toggleSidebar: "Toggle Sidebar",
    live: "Live Updates",
    appearance: "Appearance",
    agents: "Agents",
    editAgent: "Edit Agent…",
    nextAgent: "Next Agent",
    previousAgent: "Previous Agent",
    noAgents: "No agents yet",
    window: "Window",
    showWindow: (app: string) => `Show ${app}`,
    help: "Help",
    docs: "Fluid Agent Documentation",
    repo: "Fluid Agent on GitHub",
    quit: "Quit",
    agentLine: (name: string, state: string) => `${name} — ${state}`,
  },

  tray: {
    tooltip: (summary: string) => `Fluid Agent: ${summary}`,
    healthy: "All agents healthy",
    none: "No agents",
    attention: (n: number) => (n === 1 ? "1 agent needs attention" : `${n} agents need attention`),
    open: "Open Fluid Agent",
  },

  notify: {
    down: (name: string) => `${name} is unreachable`,
    downBody: (err: string) => err || "The agent stopped answering its console API.",
    up: (name: string) => `${name} is back`,
    upBody: "The agent is answering again.",
    dead: (n: number, name: string) => `${plural(n, "new dead delivery", "new dead deliveries")} on ${name}`,
    deadBody: "Out of retries: retry them from Deliveries.",
    checks: (name: string) => `Health check failing on ${name}`,
    checksBody: (names: string) => `Not answering: ${names}`,
  },

  platform: {
    notifications: "Notifications",
    notify: "Notify me about my agents",
    notifyHelp: "A notification when an agent becomes unreachable or comes back, gets new dead deliveries, or starts failing a health check, while the app runs. The app's icon shows how many agents need attention.",
    notifyDenied: "Notifications are turned off for Fluid Agent in the system's settings.",
    notifyUnavailable: "This system or build cannot show notifications.",
    startup: "Startup",
    launchAtLogin: "Open Fluid Agent when I log in",
    launchAtLoginHelp: "Starts the app in the background when you log in, so it keeps watching your agents.",
    launchAtLoginFailed: (msg: string) => `Could not change the login item: ${msg}`,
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
    checksOn: (n: number, name: string) => `${n === 1 ? "1 health check" : `${n} health checks`} failing on ${name}`,
    checksHint: (names: string) => `not answering: ${names}`,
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
