// Fluid Agent: one app for many fluid-agents. The sidebar lists the
// agents (each with its own console URL and token) and, for the one open,
// the same sections as the agent's built-in console.
import { appInfo, Image, mount, safeArea, Scroll, Text, untracked, View } from "nsh";
import logo from "./assets/logo.svg";
import { Window } from "nsh/desktop";
import { T } from "./src/constants";
import { AgentForm } from "./src/screens/AgentForm";
import { Access } from "./src/screens/Access";
import { Fleet } from "./src/screens/Fleet";
import { Logs } from "./src/screens/Logs";
import { Overview } from "./src/screens/Overview";
import { Proxy } from "./src/screens/Proxy";
import { Resources } from "./src/screens/Resources";
import { Settings } from "./src/screens/Settings";
import { System } from "./src/screens/System";
import { Deliveries, Events } from "./src/screens/Traffic";
import { MobileApp } from "./src/mobile";
import { agentById, agents, editing, go, healthOf, loadAgents, loadAppearance, loaded, SECTIONS, startPolling, view } from "./src/store";
import { Badge, compact, Dot, SheetHost, Toaster } from "./src/ui";

function Sidebar() {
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
    <View testID="sidebar" class="w-[248px] border-r border-sidebar-border bg-sidebar">
      <View class="flex-row items-center gap-2 px-4 pb-2 pt-4">
        <Image src={logo} accessibilityLabel="" style={{ width: 24, height: 24 }} />
        <Text class="flex-1 text-base font-semibold text-foreground">{T.app.name}</Text>
      </View>
      <Scroll class="flex-1">
        <View class="gap-0.5 px-2 pb-4">
          <Item label={T.nav.allAgents} selected={isFleet()} onPress={() => go({ kind: "fleet" })} testID="nav-fleet" />
          <Text class="px-2 pb-1 pt-4 text-xs font-medium text-muted-foreground">{T.nav.agentsHeading}</Text>
          {agents().map((a) => (
            <View class="gap-0.5">
              <View
                role="button"
                testID={`nav-agent-${a.name}`}
                onPress={() => go({ kind: "agent", id: a.id, section: "overview" })}
                class={`flex-row items-center gap-2 rounded-md px-2 py-1.5 ${openId() === a.id ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}
              >
                <Dot state={healthOf(a.id).state} />
                <Text class="flex-1 text-sm font-medium text-sidebar-foreground" style={{ numberOfLines: 1 }}>
                  {a.name}
                </Text>
                <If when={(healthOf(a.id).status?.deliveries.dead ?? 0) > 0}>
                  <Badge text={String(healthOf(a.id).status?.deliveries.dead)} tone="bad" />
                </If>
                <View role="button" accessibilityLabel={T.nav.editAgent(a.name)} onPress={() => editing.set({ mode: "edit", agent: a })} class="rounded px-1 hover:bg-sidebar">
                  <Text class="text-xs text-muted-foreground">{T.common.edit}</Text>
                </View>
              </View>
              <If when={openId() === a.id}>
                <View class="gap-0.5 pb-1 pl-4">
                  {SECTIONS.map((s, i) => (
                    <>
                      {i === 0 || SECTIONS[i - 1].group !== s.group ? <Text class="px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground">{T.groups[s.group]}</Text> : null}
                      <Item label={s.label} selected={section() === s.key} onPress={() => go({ kind: "agent", id: a.id, section: s.key })} testID={`nav-${s.key}`} />
                    </>
                  ))}
                </View>
              </If>
            </View>
          ))}
          <View role="button" testID="nav-add" onPress={() => editing.set({ mode: "add" })} class="mt-2 rounded-md border border-dashed border-sidebar-border px-2 py-1.5 hover:bg-sidebar-accent/60">
            <Text class="text-sm text-muted-foreground">{T.nav.addAgent}</Text>
          </View>
        </View>
      </Scroll>
      <View testID="sidebar-footer" class="gap-1 border-t border-sidebar-border px-2 pb-3 pt-2">
        <Item label={T.nav.settings} selected={view().kind === "settings"} onPress={() => go({ kind: "settings" })} testID="nav-settings" />
        <Text testID="app-version" class="px-2 text-[11px] text-muted-foreground">
          {T.app.version(appInfo().version ?? "dev", appInfo().build)}
        </Text>
      </View>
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
  if (v.kind === "settings") return <Settings />;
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

/** The desktop layout: the sidebar and the content pane. */
function DesktopApp() {
  return (
    <View
      class="flex-1 flex-row bg-background"
      style={{ paddingTop: safeArea().top, paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right }}
    >
      <Sidebar />
      <View class="flex-1">
        <If when={loaded()} else={<Text class="p-6 text-sm text-muted-foreground">{T.app.loading}</Text>}>
          <Scroll class="flex-1">
            <View class="gap-4 p-6">{Content()}</View>
          </Scroll>
        </If>
      </View>
    </View>
  );
}

export function App() {
  void loadAgents().then(startPolling);
  void loadAppearance();
  return (
    <View class="flex-1 bg-background">
      <If when={compact()} else={<DesktopApp />}>
        <If when={loaded()} else={<Text class="p-6 text-sm text-muted-foreground">{T.app.loading}</Text>}>
          <MobileApp />
        </If>
      </If>
      <AgentForm />
      <If when={compact()}>
        <SheetHost />
      </If>
      <Toaster />
    </View>
  );
}

mount(() => (
  <Window id="main" title={T.app.name} defaultSize={{ width: 1280, height: 820 }} minSize={{ width: 960, height: 600 }}>
    {App}
  </Window>
));
