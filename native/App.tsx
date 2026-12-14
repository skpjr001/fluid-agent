// Fluid Client: one window for many fluid-agents. The sidebar lists the
// agents (each with its own console URL and token) and, for the one open,
// the same sections as the agent's built-in console.
import { effect, mount, safeArea, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import { Window } from "nsh/desktop";
import { AgentForm } from "./src/screens/AgentForm";
import { Access } from "./src/screens/Access";
import { Fleet } from "./src/screens/Fleet";
import { Logs } from "./src/screens/Logs";
import { Overview } from "./src/screens/Overview";
import { Proxy } from "./src/screens/Proxy";
import { Resources } from "./src/screens/Resources";
import { System } from "./src/screens/System";
import { Deliveries, Events } from "./src/screens/Traffic";
import { agentById, agents, editing, healthOf, loadAgents, loaded, SECTIONS, startPolling, view } from "./src/store";
import { Badge, Dot, Toaster } from "./src/ui";

/** Phones and narrow windows: the sidebar becomes a menu behind ☰. */
const compact = () => windowSize().width < 760;
const menuOpen = signal(false);

function Sidebar(props: { full?: boolean }) {
  const isFleet = () => view().kind === "fleet";
  const openId = () => {
    const v = view();
    return v.kind === "agent" ? v.id : null;
  };
  const section = () => {
    const v = view();
    return v.kind === "agent" ? v.section : null;
  };
  return (
    <View class={props.full ? "flex-1 bg-sidebar" : "w-[248px] border-r border-sidebar-border bg-sidebar"}>
      <View class="flex-row items-center gap-2 px-4 pb-2 pt-4">
        <Text class="flex-1 text-base font-semibold text-sidebar-foreground">Fluid Client</Text>
      </View>
      <Scroll class="flex-1">
        <View class="gap-0.5 px-2 pb-4">
          <Item label="All agents" selected={isFleet()} onPress={() => view.set({ kind: "fleet" })} testID="nav-fleet" />
          <Text class="px-2 pb-1 pt-4 text-xs font-medium text-muted-foreground">AGENTS</Text>
          {agents().map((a) => (
            <View class="gap-0.5">
              <View
                role="button"
                testID={`nav-agent-${a.name}`}
                onPress={() => view.set({ kind: "agent", id: a.id, section: "overview" })}
                class={`flex-row items-center gap-2 rounded-md px-2 py-1.5 ${openId() === a.id ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
              >
                <Dot state={healthOf(a.id).state} />
                <Text class="flex-1 text-sm font-medium text-sidebar-foreground" style={{ numberOfLines: 1 }}>
                  {a.name}
                </Text>
                <If when={(healthOf(a.id).status?.deliveries.dead ?? 0) > 0}>
                  <Badge text={String(healthOf(a.id).status?.deliveries.dead)} tone="bad" />
                </If>
                <View role="button" accessibilityLabel={`Edit ${a.name}`} onPress={() => editing.set({ mode: "edit", agent: a })} class="rounded px-1 hover:bg-sidebar">
                  <Text class="text-xs text-muted-foreground">Edit</Text>
                </View>
              </View>
              <If when={openId() === a.id}>
                <View class="gap-0.5 pb-1 pl-4">
                  {SECTIONS.map((s, i) => (
                    <>
                      {i === 0 || SECTIONS[i - 1].group !== s.group ? <Text class="px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground">{s.group}</Text> : null}
                      <Item label={s.label} selected={section() === s.key} onPress={() => view.set({ kind: "agent", id: a.id, section: s.key })} testID={`nav-${s.key}`} />
                    </>
                  ))}
                </View>
              </If>
            </View>
          ))}
          <View role="button" testID="nav-add" onPress={() => editing.set({ mode: "add" })} class="mt-2 rounded-md border border-dashed border-sidebar-border px-2 py-1.5 hover:bg-sidebar-accent/60">
            <Text class="text-sm text-muted-foreground">+ Add agent</Text>
          </View>
        </View>
      </Scroll>
    </View>
  );
}

function Item(props: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      class={`rounded-md px-2 py-1.5 ${props.selected ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
    >
      <Text class={`text-sm ${props.selected ? "font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground"}`}>{props.label}</Text>
    </View>
  );
}

/** The screen for the current view. It reads only `view()`, so a health
 * update does not remount the screen (and lose its filters). */
function Content() {
  const v = view();
  if (v.kind === "fleet") return <Fleet />;
  const a = untracked(() => agentById(v.id));
  if (!a) return <Fleet />;
  switch (v.section) {
    case "overview":
      return <Overview agent={a} />;
    case "events":
      return <Events agent={a} />;
    case "deliveries":
      return <Deliveries agent={a} />;
    case "logs":
      return <Logs agent={a} />;
    case "webhooks":
    case "ingest":
    case "profiles":
      return <Resources agent={a} kind={v.section} />;
    case "proxy":
      return <Proxy agent={a} />;
    case "access":
      return <Access agent={a} />;
    case "system":
      return <System agent={a} />;
  }
}

/** The compact top bar: ☰ and where you are. */
function TopBar() {
  const where = () => {
    const v = view();
    if (v.kind === "fleet") return "All agents";
    const a = agentById(v.id);
    return `${a?.name ?? ""} · ${SECTIONS.find((s) => s.key === v.section)?.label ?? ""}`;
  };
  return (
    <View class="flex-row items-center gap-3 border-b border-border bg-sidebar px-3 py-2">
      <View role="button" accessibilityLabel="Menu" testID="nav-menu" onPress={() => menuOpen.set(!menuOpen())} class="rounded-md px-2 py-1 active:bg-sidebar-accent">
        <Text class="text-lg text-sidebar-foreground">{menuOpen() ? "✕" : "☰"}</Text>
      </View>
      <Text class="flex-1 text-sm font-medium text-sidebar-foreground" style={{ numberOfLines: 1 }}>
        {menuOpen() ? "Fluid Client" : where()}
      </Text>
    </View>
  );
}

export function App() {
  void loadAgents().then(startPolling);
  // Choosing a place in the menu closes it; opening an agent keeps it open
  // so its sections can be picked.
  let last = untracked(view);
  effect(() => {
    const v = view();
    const prev = last;
    last = v;
    if (prev.kind === "agent" && v.kind === "agent" && prev.id !== v.id) return;
    if (prev.kind === "fleet" && v.kind === "agent") return;
    menuOpen.set(false);
  });
  const pad = () => (compact() ? "gap-4 p-4" : "gap-4 p-6");
  return (
    <View
      class={`flex-1 bg-background ${compact() ? "" : "flex-row"}`}
      style={{ paddingTop: safeArea().top, paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right }}
    >
      <If when={compact()} else={<Sidebar />}>
        <TopBar />
      </If>
      <View class="flex-1">
        <If when={compact() && menuOpen()} else={
          <If when={loaded()} else={<Text class="p-6 text-sm text-muted-foreground">Loading…</Text>}>
            <Scroll class="flex-1">
              <View class={pad()}>{Content()}</View>
            </Scroll>
          </If>
        }>
          <Sidebar full />
        </If>
      </View>
      <AgentForm />
      <Toaster />
    </View>
  );
}

mount(() => (
  <Window id="main" title="Fluid Client" defaultSize={{ width: 1280, height: 820 }} minSize={{ width: 960, height: 600 }}>
    {App}
  </Window>
));
