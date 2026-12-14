// App state: the agents (saved in the app's storage), which screen is shown,
// and each agent's health, polled in the background.
import { setColorScheme, signal, Storage, windowSize } from "nsh";
import { createNavStack } from "nsh/base";
import { type Agent, api, errText, type Role, type Status } from "./api";

const KEY = "agents";
export const POLL_MS = 15_000;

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
  | "system";

export const SECTIONS: { key: Section; label: string; group: "Traffic" | "Configuration" | "Agent" }[] = [
  { key: "overview", label: "Overview", group: "Traffic" },
  { key: "events", label: "Events", group: "Traffic" },
  { key: "deliveries", label: "Deliveries", group: "Traffic" },
  { key: "logs", label: "Logs", group: "Traffic" },
  { key: "webhooks", label: "Webhooks", group: "Configuration" },
  { key: "ingest", label: "Ingest rules", group: "Configuration" },
  { key: "profiles", label: "Forward profiles", group: "Configuration" },
  { key: "proxy", label: "Proxy & clients", group: "Configuration" },
  { key: "access", label: "Access", group: "Configuration" },
  { key: "system", label: "Status", group: "Agent" },
];

/** What the content pane shows: every agent, or one agent's section. */
export type View = { kind: "fleet" } | { kind: "agent"; id: string; section: Section };

export interface Health {
  state: "unknown" | "checking" | "up" | "down";
  status?: Status;
  role?: Role;
  principal?: string;
  error?: string;
  checkedAt?: number;
}

export const agents = signal<Agent[]>([]);
export const view = signal<View>({ kind: "fleet" });
export const health = signal<Record<string, Health>>({});
export const loaded = signal(false);
/** The agent form: closed, adding, or editing an agent. */
export const editing = signal<{ mode: "add" } | { mode: "edit"; agent: Agent } | null>(null);

/** Phones and narrow windows (below 760 points wide): the mobile layout. */
export const compact = () => windowSize().width < 760;

/** The mobile layout's pages: the agents, one agent, one of its sections. */
export type Route = { name: "agents" } | { name: "agent"; id: string } | { name: "section"; id: string; section: Section };
export const nav = createNavStack<Route>([{ name: "agents" }]);
/** The mobile layout's tab: 0 Agents, 1 Activity, 2 Settings. */
export const tab = signal(0);

export type Appearance = "system" | "light" | "dark";
/** Light, dark or the system's: the user's choice, kept in storage. */
export const appearance = signal<Appearance>("system");
export async function loadAppearance() {
  const v = await Storage.getItem("appearance");
  if (v === "light" || v === "dark") setAppearance(v);
}
export function setAppearance(v: Appearance) {
  appearance.set(v);
  setColorScheme(v);
  void Storage.setItem("appearance", v);
}

/** Goes to `v`: the desktop's content pane, or the mobile layout's pages
 * (an agent opens its page of sections; a section is pushed over it). */
export function go(v: View) {
  view.set(v);
  if (!compact()) return;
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
    const raw = await Storage.getItem(KEY);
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
  await Storage.setItem(KEY, JSON.stringify(list));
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

function setHealth(id: string, h: Health) {
  health.set({ ...health(), [id]: h });
}

/** Asks one agent who we are and how it is doing. */
export async function check(a: Agent): Promise<void> {
  const prev = healthOf(a.id);
  setHealth(a.id, { ...prev, state: prev.state === "up" ? "up" : "checking" });
  try {
    const [who, status] = await Promise.all([api.whoami(a), api.status(a)]);
    setHealth(a.id, { state: "up", status, role: who.role, principal: who.name, checkedAt: Date.now() });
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
