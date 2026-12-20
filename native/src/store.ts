// App state: the agents (saved in the app's storage), which screen is shown,
// and each agent's health, polled in the background.
import { setColorScheme, signal, Storage, windowSize } from "nsh";
import { createNavStack } from "nsh/base";
import { type Agent, api, ApiError, errText, type HealthReport, type Role, type Status } from "./api";
import { APP_TAB_BAR, COMPACT_WIDTH, POLL_MS, STORAGE, T } from "./constants";

export { POLL_MS };

export type Section =
  | "overview"
  | "events"
  | "deliveries"
  | "logs"
  | "webhooks"
  | "ingest"
  | "profiles"
  | "proxy"
  | "access"
  | "system"
  | "alerts"
  | "config";

const GROUP: Record<Section, keyof typeof T.groups> = {
  overview: "Traffic",
  events: "Traffic",
  deliveries: "Traffic",
  logs: "Traffic",
  webhooks: "Configuration",
  ingest: "Configuration",
  profiles: "Configuration",
  proxy: "Configuration",
  access: "Configuration",
  system: "Agent",
  alerts: "Agent",
  config: "Agent",
};
export const SECTIONS: { key: Section; label: string; group: keyof typeof T.groups }[] = (Object.keys(GROUP) as Section[]).map((key) => ({
  key,
  label: T.sections[key],
  group: GROUP[key],
}));

/** What the content pane shows: every agent, or one agent's section. */
export type View = { kind: "fleet" } | { kind: "settings" } | { kind: "agent"; id: string; section: Section };

export interface Health {
  state: "unknown" | "checking" | "up" | "down";
  status?: Status;
  role?: Role;
  principal?: string;
  error?: string;
  checkedAt?: number;
  /** When the checks last came over the live stream (not polled). */
  streamedAt?: number;
  /** The agent's own health checks; null: the agent is too old to report them. */
  checks?: HealthReport | null;
}

/** The failing checks' names (listeners, "database"), empty when all pass or unknown. */
export function failingChecks(h: Health): string[] {
  const c = h.checks;
  if (!c) return [];
  // a malformed report (a proxy's error page, an odd agent) counts as no checks
  const out = (Array.isArray(c.listeners) ? c.listeners : []).filter((l) => !l.live || !l.ready).map((l) => l.name);
  if (c.database && !c.database.ok) out.push("database");
  for (const i of Array.isArray(c.integrations) ? c.integrations : []) if (i.checked && !i.ok) out.push(`integration-${i.id}`);
  return out;
}

export const agents = signal<Agent[]>([]);
export const view = signal<View>({ kind: "fleet" });
export const health = signal<Record<string, Health>>({});
export const loaded = signal(false);
/** The agent form: closed, adding, or editing an agent. */
export const editing = signal<{ mode: "add" } | { mode: "edit"; agent: Agent } | null>(null);

/** Phones and narrow windows (below 760 points wide): the mobile layout. */
export const compact = () => windowSize().width < COMPACT_WIDTH;

/** The mobile layout's pages: the agents, one agent, one of its sections. */
export type Route = { name: "agents" } | { name: "agent"; id: string } | { name: "section"; id: string; section: Section };
export const nav = createNavStack<Route>([{ name: "agents" }]);
/** The mobile layout's tab: 0 Agents, 1 Activity, 2 Settings. */
export const tab = signal(0);

/** Live updates (the agents' event streams): on unless turned off, kept. */
export const liveOn = signal(true);
/** Phones: the system's tab bar, unless storage asks for the app's own
 * (`APP_TAB_BAR`). Read once, at startup. */
export const appTabBar = signal(false);
export async function loadTabBar() {
  appTabBar.set((await Storage.getItem(STORAGE.tabBar)) === APP_TAB_BAR);
}

export async function loadLive() {
  if ((await Storage.getItem(STORAGE.live)) === "0") liveOn.set(false);
}
export function setLive(on: boolean) {
  liveOn.set(on);
  void Storage.setItem(STORAGE.live, on ? "1" : "0");
}

export type Appearance = "system" | "light" | "dark";
/** Light, dark or the system's: the user's choice, kept in storage. */
export const appearance = signal<Appearance>("system");
export async function loadAppearance() {
  const v = await Storage.getItem(STORAGE.appearance);
  if (v === "light" || v === "dark") setAppearance(v);
}
export function setAppearance(v: Appearance) {
  appearance.set(v);
  setColorScheme(v);
  void Storage.setItem(STORAGE.appearance, v);
}

/** The desktop sidebar: a full list or an icon rail, which agents show their
 * sections, and which section groups are folded. Kept in storage. */
export interface SidebarState {
  collapsed: boolean;
  open: string[]; // agent ids whose sections are shown
  closedGroups: string[]; // section groups folded away (monitor, configure, system)
}
export const sidebar = signal<SidebarState>({ collapsed: false, open: [], closedGroups: [] });
export async function loadSidebar() {
  try {
    const v = JSON.parse((await Storage.getItem(STORAGE.sidebar)) ?? "null");
    if (v && typeof v === "object")
      sidebar.set({ collapsed: !!v.collapsed, open: Array.isArray(v.open) ? v.open : [], closedGroups: Array.isArray(v.closedGroups) ? v.closedGroups : [] });
  } catch {
    // unreadable: keep the defaults
  }
}
export function setSidebar(patch: Partial<SidebarState>) {
  sidebar.set({ ...sidebar(), ...patch });
  void Storage.setItem(STORAGE.sidebar, JSON.stringify(sidebar()));
}
const toggled = (list: string[], v: string, on?: boolean) => {
  const has = list.includes(v);
  const want = on ?? !has;
  return want === has ? list : want ? [...list, v] : list.filter((x) => x !== v);
};
/** Shows or hides an agent's sections in the sidebar (`on` forces a state). */
export const toggleAgentOpen = (id: string, on?: boolean) => setSidebar({ open: toggled(sidebar().open, id, on) });
export const toggleGroup = (g: string) => setSidebar({ closedGroups: toggled(sidebar().closedGroups, g) });

/** What a section opens with when another screen sends you there with
 * filters (the console's filtered links): its column filters, a search, a
 * view (Logs: summary; Deliveries: board). Taken once, by the section. */
export interface Preset { f?: Record<string, string>; q?: string; view?: string; open?: string }
let preset: { id: string; section: Section; p: Preset } | null = null;
export function takePreset(id: string, section: Section): Preset | null {
  if (!preset || preset.id !== id || preset.section !== section) return null;
  const p = preset.p;
  preset = null;
  return p;
}

/** Goes to `v`: the desktop's content pane, or the mobile layout's pages
 * (an agent opens its page of sections; a section is pushed over it).
 * `p` presets the section's filters. */
export function go(v: View, p?: Preset) {
  preset = p && v.kind === "agent" ? { id: v.id, section: v.section, p } : null;
  view.set(v);
  if (!compact()) return;
  if (v.kind === "settings") return tab.set(2);
  tab.set(0);
  if (v.kind === "fleet") return nav.popToRoot();
  if (v.section === "overview" && nav.routes().length <= 1) return nav.push({ name: "agent", id: v.id });
  nav.setRoutes([nav.routes()[0], { name: "agent", id: v.id }, { name: "section", id: v.id, section: v.section }]);
}

export const agentById = (id: string) => agents().find((a) => a.id === id);
export const healthOf = (id: string): Health => health()[id] ?? { state: "unknown" };
export const canEdit = (id: string) => healthOf(id).role === "editor";

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function loadAgents(): Promise<void> {
  try {
    const raw = await Storage.getItem(STORAGE.agents);
    const list = raw ? (JSON.parse(raw) as Agent[]) : [];
    agents.set(Array.isArray(list) ? list.filter((a) => a && a.id && a.url) : []);
  } catch (e) {
    console.warn("could not read saved agents:", errText(e));
    agents.set([]);
  }
  loaded.set(true);
}

async function save(list: Agent[]): Promise<void> {
  agents.set(list);
  await Storage.setItem(STORAGE.agents, JSON.stringify(list));
}

export async function saveAgent(a: Agent): Promise<void> {
  const list = agents();
  const i = list.findIndex((x) => x.id === a.id);
  await save(i >= 0 ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a]);
  void check(a);
}

export async function removeAgent(id: string): Promise<void> {
  await save(agents().filter((a) => a.id !== id));
  const h = { ...health() };
  delete h[id];
  health.set(h);
  const v = view();
  if (v.kind === "agent" && v.id === id) go({ kind: "fleet" });
}

export function setHealth(id: string, h: Health) {
  health.set({ ...health(), [id]: h });
}

/** Asks one agent who we are and how it is doing. */
export async function check(a: Agent): Promise<void> {
  const prev = healthOf(a.id);
  setHealth(a.id, { ...prev, state: prev.state === "up" ? "up" : "checking" });
  try {
    // health checks are optional: an older agent answers 404 (null), a
    // failed probe keeps the previous result rather than failing the agent
    const [who, status, checks] = await Promise.all([
      api.whoami(a),
      api.status(a),
      api.health(a).catch((e) => (e instanceof ApiError && e.status === 404 ? null : prev.checks)),
    ]);
    setHealth(a.id, { state: "up", status, role: who.role, principal: who.name, checkedAt: Date.now(), checks });
  } catch (e) {
    setHealth(a.id, { ...prev, state: "down", error: errText(e), checkedAt: Date.now() });
  }
}

export function checkAll(): Promise<void[]> {
  return Promise.all(agents().map((a) => check(a)));
}

let timer: ReturnType<typeof setInterval> | undefined;
/** Polls every agent every POLL_MS (and once now). */
export function startPolling(): void {
  if (timer) return;
  void checkAll();
  timer = setInterval(() => void checkAll(), POLL_MS);
}
