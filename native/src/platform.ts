// The app as part of its platform: the application menu with its shortcuts,
// the Dock's menu, the tray (menu bar) icon, the app icon's badge, system
// notifications when an agent's health changes, and launching at login.
//
// Each piece goes where its platform has it and does nothing elsewhere:
// - macOS: menu bar, Dock menu and badge, menu bar status item, notifications,
//   login item; the app stays in the menu bar when its window closes.
// - Windows: the menu's shortcuts (its bar hides with the hidden title bar),
//   taskbar badge, notification-area icon, toasts, login item; it stays in
//   the notification area when its window closes.
// - Linux: the menu's shortcuts, a StatusNotifierItem, notifications, login
//   item; closing the window quits (GNOME shows no tray without an extension).
// - iOS and Android: notifications and the home screen badge (iOS), while
//   the app runs; no menus, tray or login item.
import { effect, Notifications, openUrl, platform, signal, Storage, token, untracked } from "nsh";
import { Application, isAvailable, Menu, type MenuItem, Tray, Window } from "nsh/desktop";
import logo from "../assets/logo.svg";
import trayTemplate from "../assets/tray.svg";
import type { Agent } from "./api";
import { LINKS, MENU_SYMBOL, NOTIFY_SECTION, type NotifyKind, NUMBERED_SHORTCUTS, SHORTCUT, STORAGE, T } from "./constants";
import {
  agentById,
  agents,
  appearance,
  checkAll,
  editing,
  failingChecks,
  go,
  type Health,
  health,
  liveOn,
  SECTIONS,
  setAppearance,
  setLive,
  setSidebar,
  sidebar,
  toggleAgentOpen,
  view,
} from "./store";
import { byCondition, type Condition, condition } from "./visual";

const mac = platform.os === "macos";
/** The tray keeps the app running with no window where the platform always
 * shows it: macOS's menu bar and Windows' notification area. */
const keepsRunning = mac || platform.os === "windows";

// ---------------------------------------------------------------- the window

/** Whether the main window is open: closing it leaves the app in the tray
 * (macOS, Windows); the tray, the Dock and the menu open it again. */
export const mainOpen = signal(true);

/** Opens the main window, or brings it to the front. */
export function showMain() {
  mainOpen.set(true);
  const w = Window.get("main");
  w?.show();
  w?.focus();
}

// ---------------------------------------------------------------- summary

/** The agents that need you: unreachable, dead deliveries, config errors or
 * failing health checks. */
export const needingAttention = () => agents().filter((a) => condition(a) === "down" || condition(a) === "attention");

export function summary(): string {
  if (!agents().length) return T.tray.none;
  const n = needingAttention().length;
  return n ? T.tray.attention(n) : T.tray.healthy;
}

const stateText = (c: Condition) => ({ ok: T.health.up, attention: T.mobile.needsAttention, down: T.health.down, checking: T.health.checking })[c];
const stateSymbol = (c: Condition) => ({ ok: MENU_SYMBOL.up, attention: MENU_SYMBOL.attention, down: MENU_SYMBOL.down, checking: MENU_SYMBOL.checking })[c];

/** Opens an agent in the window (its sections shown in the sidebar). */
function openAgent(a: Agent, section: (typeof SECTIONS)[number]["key"] = "overview") {
  showMain();
  toggleAgentOpen(a.id, true);
  go({ kind: "agent", id: a.id, section });
}

/** One line per agent, problems first, each opening it. */
const agentItems = (numbered: boolean): MenuItem[] =>
  byCondition(agents()).map((a, i) => ({
    label: T.menu.agentLine(a.name, stateText(condition(a))),
    symbol: stateSymbol(condition(a)),
    checked: view().kind === "agent" && (view() as { id: string }).id === a.id,
    shortcut: numbered && i < NUMBERED_SHORTCUTS ? SHORTCUT.agent(i) : undefined,
    onSelect: () => openAgent(a),
  }));

/** The agent shown now, or null. */
const current = () => {
  const v = view();
  return v.kind === "agent" ? (agentById(v.id) ?? null) : null;
};

/** Moves to the next (1) or previous (-1) agent in the sidebar's order. */
function stepAgent(by: 1 | -1) {
  const list = byCondition(agents());
  if (!list.length) return;
  const at = list.findIndex((a) => a.id === current()?.id);
  const next = list[(at + by + list.length) % list.length] ?? list[0];
  openAgent(next, view().kind === "agent" ? (view() as { section: (typeof SECTIONS)[number]["key"] }).section : "overview");
}

// ---------------------------------------------------------------- menus

/** The application menu: macOS's menu bar; on Windows and Linux its
 * shortcuts (the bar itself hides with the hidden title bar). */
export function applicationMenu(): MenuItem[] {
  const a = current();
  const settings: MenuItem = { label: T.menu.settings, shortcut: SHORTCUT.settings, symbol: MENU_SYMBOL.settings, onSelect: () => (showMain(), go({ kind: "settings" })) };
  const sep: MenuItem = { type: "separator" };
  return [
    mac && {
      label: T.app.name,
      submenu: [{ role: "about" }, sep, settings, sep, { role: "hide" }, { role: "hideOthers" }, { role: "showAll" }, sep, { role: "quit" }],
    },
    {
      label: T.menu.file,
      submenu: [
        { label: T.menu.addAgent, shortcut: SHORTCUT.addAgent, symbol: MENU_SYMBOL.add, onSelect: () => (showMain(), editing.set({ mode: "add" })) },
        { label: T.menu.refresh, shortcut: SHORTCUT.refresh, symbol: MENU_SYMBOL.refresh, onSelect: () => void checkAll() },
        sep,
        !mac && settings,
        !mac && sep,
        { role: "close" },
        !mac && { role: "quit", label: T.menu.quit },
      ],
    },
    {
      label: T.menu.edit,
      submenu: [{ role: "undo" }, { role: "redo" }, sep, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
    },
    {
      label: T.menu.view,
      submenu: [
        { label: T.menu.fleet, shortcut: SHORTCUT.fleet, symbol: MENU_SYMBOL.fleet, checked: view().kind === "fleet", onSelect: () => (showMain(), go({ kind: "fleet" })) },
        {
          label: T.menu.sections,
          inline: true,
          submenu: SECTIONS.map((s, i) => ({
            label: s.label,
            shortcut: i < NUMBERED_SHORTCUTS ? SHORTCUT.section(i) : undefined,
            disabled: !a,
            checked: view().kind === "agent" && (view() as { section: string }).section === s.key,
            onSelect: () => a && openAgent(a, s.key),
          })),
        },
        sep,
        { label: T.menu.toggleSidebar, shortcut: SHORTCUT.sidebar, symbol: MENU_SYMBOL.sidebar, onSelect: () => setSidebar({ collapsed: !sidebar().collapsed }) },
        { label: T.menu.live, shortcut: SHORTCUT.live, checked: liveOn(), onSelect: () => setLive(!liveOn()) },
        {
          label: T.menu.appearance,
          submenu: (["system", "light", "dark"] as const).map((v) => ({ label: T.settings[v], checked: appearance() === v, onSelect: () => setAppearance(v) })),
        },
        sep,
        { role: "toggleFullScreen" },
      ],
    },
    {
      label: T.menu.agents,
      submenu: [
        ...(agents().length ? agentItems(true) : [{ label: T.menu.noAgents, disabled: true }]),
        sep,
        { label: T.menu.nextAgent, shortcut: SHORTCUT.nextAgent, disabled: !agents().length, onSelect: () => stepAgent(1) },
        { label: T.menu.previousAgent, shortcut: SHORTCUT.previousAgent, disabled: !agents().length, onSelect: () => stepAgent(-1) },
        { label: T.menu.editAgent, shortcut: SHORTCUT.editAgent, symbol: MENU_SYMBOL.edit, disabled: !a, onSelect: () => a && (showMain(), editing.set({ mode: "edit", agent: a })) },
      ],
    },
    {
      label: T.menu.window,
      submenu: [{ role: "minimize" }, { role: "zoom" }, sep, { label: T.menu.showWindow(T.app.name), symbol: MENU_SYMBOL.open, onSelect: showMain }],
    },
    {
      label: T.menu.help,
      submenu: [
        { label: T.menu.docs, symbol: MENU_SYMBOL.help, onSelect: () => void openUrl(LINKS.docs) },
        { label: T.menu.repo, symbol: MENU_SYMBOL.repo, onSelect: () => void openUrl(LINKS.repo) },
      ],
    },
  ].filter(Boolean) as MenuItem[];
}

/** The Dock icon's menu (macOS): the agents, and adding one. */
export function dockMenu(): MenuItem[] {
  return [...agentItems(false), agents().length && { type: "separator" }, { label: T.menu.addAgent, onSelect: () => (showMain(), editing.set({ mode: "add" })) }].filter(Boolean) as MenuItem[];
}

/** The tray icon's menu: the fleet's state, each agent, and the app. */
export function trayMenu(): MenuItem[] {
  return [
    { label: summary(), disabled: true },
    { type: "separator" },
    ...agentItems(false),
    agents().length && { type: "separator" },
    { label: T.tray.open, symbol: MENU_SYMBOL.open, onSelect: showMain },
    { label: T.menu.addAgent, symbol: MENU_SYMBOL.add, onSelect: () => (showMain(), editing.set({ mode: "add" })) },
    { label: T.menu.refresh, symbol: MENU_SYMBOL.refresh, onSelect: () => void checkAll() },
    { label: T.menu.settings, symbol: MENU_SYMBOL.settings, onSelect: () => (showMain(), go({ kind: "settings" })) },
    { type: "separator" },
    { role: "quit", label: T.menu.quit },
  ].filter(Boolean) as MenuItem[];
}

// ---------------------------------------------------------------- notifications

/** Notify about agents' health changes: the user's choice, kept. */
export const notifyOn = signal(false);

/** Turns notifications on (asking the system first) or off. Resolves with
 * an explanation when the system would not let them on. */
export async function setNotify(on: boolean): Promise<string | null> {
  if (on) {
    let p: string;
    try {
      p = await Notifications.requestPermission();
    } catch {
      p = "unavailable";
    }
    if (p !== "granted") {
      notifyOn.set(false);
      return p === "denied" ? T.platform.notifyDenied : T.platform.notifyUnavailable;
    }
  }
  notifyOn.set(on);
  await Storage.setItem(STORAGE.notify, on ? "1" : "0");
  void updateBadge(true);
  return null;
}

/** What was last known of each agent, to tell what changed. */
interface Seen {
  state: "up" | "down";
  dead: number;
  failing: string[];
}
const seen = new Map<string, Seen>();

/** What changed between two settled health reports: the notifications due. */
export function changes(a: Agent, before: Seen | undefined, h: Health): { kind: NotifyKind; title: string; body: string }[] {
  if (h.state !== "up" && h.state !== "down") return [];
  if (!before) return []; // the first report sets the baseline
  if (before.state === "up" && h.state === "down") return [{ kind: "down", title: T.notify.down(a.name), body: T.notify.downBody(h.error ?? "") }];
  if (before.state === "down" && h.state === "up") return [{ kind: "up", title: T.notify.up(a.name), body: T.notify.upBody }];
  if (h.state !== "up") return [];
  const out: { kind: NotifyKind; title: string; body: string }[] = [];
  const dead = h.status?.deliveries.dead ?? 0;
  if (dead > before.dead) out.push({ kind: "dead", title: T.notify.dead(dead - before.dead, a.name), body: T.notify.deadBody });
  const newly = failingChecks(h).filter((n) => !before.failing.includes(n));
  if (newly.length) out.push({ kind: "checks", title: T.notify.checks(a.name), body: T.notify.checksBody(failingChecks(h).join(", ")) });
  return out;
}

function watchHealth() {
  effect(() => {
    const all = health();
    untracked(() => {
      for (const a of agents()) {
        const h = all[a.id];
        if (!h || (h.state !== "up" && h.state !== "down")) continue;
        const before = seen.get(a.id);
        const due = changes(a, before, h);
        seen.set(a.id, {
          state: h.state,
          dead: h.state === "up" ? (h.status?.deliveries.dead ?? 0) : (before?.dead ?? 0),
          failing: h.state === "up" ? failingChecks(h) : (before?.failing ?? []),
        });
        if (due.some((d) => d.kind === "down") && isAvailable) Window.get("main")?.requestAttention();
        if (!notifyOn()) continue;
        for (const d of due) void Notifications.show({ id: `${d.kind}:${a.id}`, title: d.title, body: d.body }).catch(() => {});
      }
    });
  });
}

/** Opens what a pressed notification is about. */
function onNotificationPress(id: string) {
  const [kind, agentId] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  const a = agentById(agentId);
  if (!a) return showMain();
  openAgent(a, NOTIFY_SECTION[kind as NotifyKind] ?? "overview");
}

// ---------------------------------------------------------------- badge

let badge = -1;
/** The app icon's badge: the agents needing attention (the Dock, the
 * taskbar, iOS's home screen once notifications are allowed). */
async function updateBadge(force = false) {
  const n = needingAttention().length;
  if (n === badge && !force) return;
  badge = n;
  try {
    await Notifications.setBadge(n);
  } catch {
    // no badge here (Linux, a build without the permission)
  }
}

// ---------------------------------------------------------------- login item

/** Whether the app opens at login (desktops); null where it cannot. */
export const launchAtLogin = signal<boolean | null>(null);
export const canLaunchAtLogin = isAvailable;

export async function readLaunchAtLogin() {
  if (!canLaunchAtLogin) return;
  try {
    launchAtLogin.set(await Application.launchAtLogin());
  } catch {
    launchAtLogin.set(null);
  }
}

export async function setLaunchAtLogin(on: boolean): Promise<string | null> {
  try {
    await Application.setLaunchAtLogin(on);
    launchAtLogin.set(on);
    return null;
  } catch (e) {
    void readLaunchAtLogin();
    return T.platform.launchAtLoginFailed(e instanceof Error ? e.message : String(e));
  }
}

// ---------------------------------------------------------------- start

/** Sets the app into its platform: once, at startup. */
export async function startPlatform() {
  if ((await Storage.getItem(STORAGE.notify)) === "1") {
    // granted earlier: on again, without asking (a revoked permission shows
    // nothing and Settings says so when turned on again)
    notifyOn.set(true);
  }
  watchHealth();
  effect(() => void updateBadge());
  try {
    Notifications.on("press", (p) => onNotificationPress(p.id));
  } catch {
    // no notifications on this platform
  }
  if (!isAvailable) return;

  if (keepsRunning) Application.setQuitMode("explicit");
  Application.on("reopen", showMain);
  void readLaunchAtLogin();

  effect(() => Menu.setApplicationMenu(applicationMenu()));
  effect(() => Menu.setDockMenu(dockMenu()));
  effect(() => {
    const n = needingAttention().length;
    Tray.set({
      // a template on macOS (drawn in the menu bar's colour); the logo elsewhere
      icon: mac ? trayTemplate : logo,
      tooltip: T.tray.tooltip(summary()),
      title: n ? [{ text: String(n), color: String(token("danger-bold")) }] : undefined,
      menu: trayMenu(),
      // Windows and Linux: a click opens the window, the menu is a right-click;
      // macOS: a click opens the menu, as status items do
      onClick: mac ? undefined : showMain,
    });
  });
}
