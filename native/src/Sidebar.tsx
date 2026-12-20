// The desktop sidebar (Linux, macOS, Windows): every agent with its health,
// and the open agent's sections grouped as in the agent's console. It folds
// to an icon rail; each agent's sections and each section group fold too.
// What is folded is kept in storage.
import { appInfo, Image, type JSX, Scroll, Text, View } from "nsh";
import { titleBar } from "nsh/desktop";
import logo from "../assets/logo.svg";
import chevron from "../assets/icons/chevron.svg";
import chevronDown from "../assets/icons/chevron-down.svg";
import icOverview from "../assets/icons/overview.svg";
import icSystem from "../assets/icons/system.svg";
import pencil from "../assets/icons/pencil.svg";
import plus from "../assets/icons/plus.svg";
import sidebarIcon from "../assets/icons/sidebar.svg";
import type { Agent } from "./api";
import { RAIL_WIDTH, SIDEBAR_INSET, T } from "./constants";
import { agents, editing, failingChecks, go, healthOf, SECTIONS, type Section, setSidebar, sidebar, toggleAgentOpen, toggleGroup, view } from "./store";
import { Badge } from "./ui";
import { GLASS, glass } from "./design";
import { byCondition, condition, hostOf, Icon, type IconAsset, SECTION_ICON, StatusIcon } from "./visual";

const openId = () => {
  const v = view();
  return v.kind === "agent" ? v.id : null;
};
const section = () => {
  const v = view();
  return v.kind === "agent" ? v.section : null;
};
/** Opens an agent's section and shows its sections in the sidebar. */
const openAgent = (a: Agent, s: Section = "overview") => {
  toggleAgentOpen(a.id, true);
  go({ kind: "agent", id: a.id, section: s });
};
const problems = () => agents().filter((a) => condition(a) === "down" || condition(a) === "attention").length;
const shown = (a: Agent) => sidebar().open.includes(a.id);

/** Room for the window's controls where they sit at the top left (macOS's
 * traffic lights, a GTK layout with its buttons on the left): the hidden
 * title bar's height, less the sidebar's inset. It drags the window. */
function ControlsSpace() {
  return (
    <If when={titleBar().left > 0}>
      <View testID="window-controls-space" desktop={{ windowDrag: true }} style={{ height: Math.max(0, titleBar().height - SIDEBAR_INSET), alignSelf: "stretch" }} />
    </If>
  );
}

export function Sidebar() {
  return (
    <If when={sidebar().collapsed} else={<FullSidebar />}>
      <Rail />
    </If>
  );
}

function FullSidebar() {
  return (
    <View testID="sidebar" class="py-2.5 pl-2.5">
    <View testID="sidebar-panel" class={`w-[256px] flex-1 overflow-hidden ${GLASS}`} style={glass("panel")}>
      <ControlsSpace />
      <View desktop={{ windowDrag: true }} class={`flex-row items-center gap-2.5 px-4 pb-3 ${titleBar().left > 0 ? "pt-1" : "pt-4"}`}>
        <Image src={logo} accessibilityLabel="" style={{ width: 26, height: 26 }} />
        <Text class="flex-1 text-base font-semibold text-foreground">{T.app.name}</Text>
        <IconButton src={sidebarIcon} label={T.nav.collapse} onPress={() => setSidebar({ collapsed: true })} testID="sidebar-toggle" />
      </View>
      <Scroll class="flex-1">
        <View class="gap-0.5 px-2.5 pb-4">
          <Item
            label={T.nav.allAgents}
            icon={icOverview}
            selected={view().kind === "fleet"}
            onPress={() => go({ kind: "fleet" })}
            testID="nav-fleet"
            trailing={problems() ? <Badge text={String(problems())} tone="bad" /> : undefined}
          />
          <View class="flex-row items-center px-2 pb-1 pt-5">
            <Text class="flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{T.nav.agentsHeading}</Text>
            <Text class="text-[11px] text-muted-foreground">{String(agents().length)}</Text>
          </View>
          {byCondition(agents()).map((a) => (
            <AgentEntry agent={a} />
          ))}
          <View
            role="button"
            testID="nav-add"
            accessibilityLabel={T.nav.addAgent}
            onPress={() => editing.set({ mode: "add" })}
            class="mt-2 flex-row items-center gap-2 rounded-lg border border-dashed border-glass-edge px-2.5 py-2 hover:bg-sidebar-accent/60"
          >
            <Icon src={plus} color="muted-foreground" size={16} />
            <Text class="text-sm text-muted-foreground">{T.nav.addAgent.replace(/^\+\s*/, "")}</Text>
          </View>
        </View>
      </Scroll>
      <View testID="sidebar-footer" class="gap-1 border-t border-glass-edge px-2.5 pb-3 pt-2">
        <Item label={T.nav.settings} icon={icSystem} selected={view().kind === "settings"} onPress={() => go({ kind: "settings" })} testID="nav-settings" />
        <Text testID="app-version" class="px-2.5 text-[11px] text-muted-foreground">
          {T.app.version(appInfo().version ?? "dev", appInfo().build)}
        </Text>
      </View>
    </View>
    </View>
  );
}

function AgentEntry(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const dead = () => h().status?.deliveries.dead ?? 0;
  const failing = () => failingChecks(h()).length;
  const selected = () => openId() === a.id;
  return (
    <View class="gap-0.5">
      <View
        role="button"
        testID={`nav-agent-${a.name}`}
        accessibilityState={{ selected: selected() }}
        onPress={() => openAgent(a)}
        class={`flex-row items-center gap-2 rounded-lg py-1.5 pl-1 pr-1.5 ${selected() ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
      >
        <View
          role="button"
          testID={`nav-toggle-${a.name}`}
          accessibilityLabel={shown(a) ? T.nav.hideSections(a.name) : T.nav.showSections(a.name)}
          accessibilityState={{ expanded: shown(a) }}
          onPress={() => toggleAgentOpen(a.id)}
          class="h-6 w-6 items-center justify-center rounded-md hover:bg-sidebar"
        >
          <Icon src={shown(a) ? chevronDown : chevron} color="muted-foreground" size={14} />
        </View>
        <StatusIcon condition={condition(a)} size={22} />
        <View class="flex-1 gap-0">
          <Text class={`text-sm text-sidebar-foreground ${selected() ? "font-semibold" : "font-medium"}`} style={{ numberOfLines: 1 }}>
            {a.name}
          </Text>
          <Text class="text-[11px] text-muted-foreground" style={{ numberOfLines: 1 }}>
            {hostOf(a.url)}
          </Text>
        </View>
        <If when={dead() > 0}>
          <Badge text={String(dead())} tone="bad" />
        </If>
        <If when={failing() > 0}>
          <Badge text={T.checks.badge(failing())} tone="bad" />
        </If>
        <View role="button" accessibilityLabel={T.nav.editAgent(a.name)} onPress={() => editing.set({ mode: "edit", agent: a })} class="h-6 w-6 items-center justify-center rounded-md hover:bg-sidebar">
          <Icon src={pencil} color="muted-foreground" size={14} />
        </View>
      </View>
      <If when={shown(a)}>
        <View testID={`nav-sections-${a.name}`} class="gap-0.5 pb-1.5 pl-5">
          {groupsOf().map((g) => (
            <Group agent={a} group={g} />
          ))}
        </View>
      </If>
    </View>
  );
}

const groupsOf = () => [...new Set(SECTIONS.map((s) => s.group))];

function Group(props: { agent: Agent; group: string }) {
  const a = props.agent;
  const g = props.group;
  const closed = () => sidebar().closedGroups.includes(g);
  // a folded group still shows the open section, so you can see where you are
  const items = () => SECTIONS.filter((s) => s.group === g && (!closed() || (openId() === a.id && section() === s.key)));
  return (
    <View class="gap-0.5">
      <View
        role="button"
        testID={`nav-group-${a.name}-${g}`}
        accessibilityLabel={T.nav.toggleGroup(T.groups[g as keyof typeof T.groups])}
        accessibilityState={{ expanded: !closed() }}
        onPress={() => toggleGroup(g)}
        class="flex-row items-center gap-1 rounded-md px-2 pb-0.5 pt-2 hover:bg-sidebar-accent/40"
      >
        <Text class="flex-1 text-[11px] font-medium text-muted-foreground">{T.groups[g as keyof typeof T.groups]}</Text>
        <Icon src={closed() ? chevron : chevronDown} color="muted-foreground" size={12} />
      </View>
      {items().map((s) => (
        <Item
          label={s.label}
          icon={SECTION_ICON[s.key]}
          selected={openId() === a.id && section() === s.key}
          onPress={() => openAgent(a, s.key)}
          testID={`nav-${s.key}`}
        />
      ))}
    </View>
  );
}

function Item(props: { label: string; icon?: IconAsset; selected: boolean; onPress: () => void; testID?: string; trailing?: JSX.Element }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      class={`flex-row items-center gap-2.5 rounded-lg px-2.5 py-1.5 ${props.selected ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
    >
      {props.icon ? <Icon src={props.icon} color={props.selected ? "primary" : "muted-foreground"} size={17} /> : null}
      <Text class={`flex-1 text-sm ${props.selected ? "font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground"}`}>{props.label}</Text>
      {props.trailing}
    </View>
  );
}

function IconButton(props: { src: IconAsset; label: string; onPress: () => void; testID?: string; selected?: boolean; size?: number }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityState={props.selected === undefined ? undefined : { selected: props.selected }}
      onPress={props.onPress}
      class={`h-8 w-8 items-center justify-center rounded-lg ${props.selected ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
    >
      <Icon src={props.src} color={props.selected ? "primary" : "muted-foreground"} size={props.size ?? 18} />
    </View>
  );
}

/** The rail's width: wide enough for the window's controls where they sit
 * at its top (`titleBar().left` is the width they take from the window's
 * edge, the system's margin after them included). */
const railWidth = () => Math.max(RAIL_WIDTH, titleBar().left - SIDEBAR_INSET);

/** The folded sidebar: icons only, each with its name for screen readers. */
function Rail() {
  return (
    <View testID="sidebar" class="py-2.5 pl-2.5">
    <View testID="sidebar-panel" class={`flex-1 items-center overflow-hidden ${GLASS}`} style={{ ...glass("panel"), width: railWidth() }}>
      <ControlsSpace />
      <View desktop={{ windowDrag: true }} class={`items-center gap-2 pb-2 ${titleBar().left > 0 ? "pt-1" : "pt-4"}`}>
        <Image src={logo} accessibilityLabel="" style={{ width: 26, height: 26 }} />
        <IconButton src={sidebarIcon} label={T.nav.expand} onPress={() => setSidebar({ collapsed: false })} testID="sidebar-toggle" />
      </View>
      <Scroll class="flex-1 self-stretch">
        <View class="items-center gap-1 pb-4">
          <IconButton src={icOverview} label={T.nav.allAgents} selected={view().kind === "fleet"} onPress={() => go({ kind: "fleet" })} testID="nav-fleet" />
          <View class="my-1.5 h-px w-8 bg-sidebar-border" />
          {byCondition(agents()).map((a) => (
            <View class="items-center gap-1">
              <View
                role="button"
                testID={`nav-agent-${a.name}`}
                accessibilityLabel={`${a.name}, ${T.health[healthOf(a.id).state === "down" ? "down" : healthOf(a.id).state === "up" ? "up" : "checking"]}`}
                accessibilityState={{ selected: openId() === a.id }}
                onPress={() => openAgent(a)}
                class={`h-10 w-10 items-center justify-center rounded-xl ${openId() === a.id ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
              >
                <StatusIcon condition={condition(a)} size={26} />
              </View>
              <If when={openId() === a.id}>
                <View testID={`nav-sections-${a.name}`} class="items-center gap-0.5 rounded-xl bg-sidebar-accent/40 py-1">
                  {SECTIONS.map((s) => (
                    <IconButton src={SECTION_ICON[s.key]} label={s.label} selected={section() === s.key} onPress={() => openAgent(a, s.key)} testID={`nav-${s.key}`} size={17} />
                  ))}
                </View>
              </If>
            </View>
          ))}
          <IconButton src={plus} label={T.nav.addAgent.replace(/^\+\s*/, "")} onPress={() => editing.set({ mode: "add" })} testID="nav-add" />
        </View>
      </Scroll>
      <View testID="sidebar-footer" class="items-center border-t border-glass-edge pb-3 pt-2">
        <IconButton src={icSystem} label={T.nav.settings} selected={view().kind === "settings"} onPress={() => go({ kind: "settings" })} testID="nav-settings" />
      </View>
    </View>
    </View>
  );
}

/** Above the content: where you are (agent, with its health, then section). */
export function TopBar() {
  const crumb = () => {
    const v = view();
    if (v.kind === "fleet") return { icon: icOverview, label: T.nav.allAgents };
    if (v.kind === "settings") return { icon: icSystem, label: T.nav.settings };
    const s = SECTIONS.find((x) => x.key === v.section);
    return { icon: SECTION_ICON[v.section], label: s?.label ?? v.section, agent: agents().find((a) => a.id === v.id) };
  };
  return (
    // drags the window as its title bar would; clear of the window's controls
    // where they sit at the top right (Windows' caption buttons, GTK's)
    <View desktop={{ windowDrag: true }} class="pl-7 pt-2.5" style={{ paddingRight: 28 + titleBar().right }}>
    <View testID="top-bar" class={`h-11 flex-row items-center gap-2 px-4 ${GLASS}`} style={glass("bar", { shape: "control" })}>
      <If when={crumb().agent}>
        <View role="button" testID="crumb-agent" onPress={() => openAgent(crumb().agent!)} class="flex-row items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent">
          <StatusIcon condition={condition(crumb().agent!)} size={18} />
          <Text class="text-sm font-medium text-foreground">{crumb().agent?.name ?? ""}</Text>
        </View>
        <Icon src={chevron} color="muted-foreground" size={14} />
      </If>
      <Icon src={crumb().icon} color="muted-foreground" size={16} />
      <Text class="text-sm text-subtle">{crumb().label}</Text>
    </View>
    </View>
  );
}
