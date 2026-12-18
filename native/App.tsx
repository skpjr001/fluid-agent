// Fluid Agent: one app for many fluid-agents. On a desktop the sidebar
// (src/Sidebar.tsx) lists the agents and the open one's sections; on a
// phone the mobile layout (src/mobile.tsx) shows the same screens.
import { mount, safeArea, Scroll, Text, untracked, View } from "nsh";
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
import { Sidebar, TopBar } from "./src/Sidebar";
import { pageBackground } from "./src/design";
import { agentById, loadAgents, loadAppearance, loadLive, loadSidebar, loaded, startPolling, view } from "./src/store";
import { compact, SheetHost, Toaster } from "./src/ui";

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
      class="flex-1 flex-row bg-muted"
      style={{ ...pageBackground(), paddingTop: safeArea().top, paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right }}
    >
      <Sidebar />
      <View class="flex-1">
        <TopBar />
        <If when={loaded()} else={<Text class="p-6 text-sm text-muted-foreground">{T.app.loading}</Text>}>
          <Scroll class="flex-1">
            <View class="gap-4 px-7 py-6">{Content()}</View>
          </Scroll>
        </If>
      </View>
    </View>
  );
}

export function App() {
  void loadAgents().then(startPolling);
  void loadAppearance();
  void loadSidebar();
  void loadLive();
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
