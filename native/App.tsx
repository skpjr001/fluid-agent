// Fluid Agent: one app for many fluid-agents. On a desktop the sidebar
// (src/Sidebar.tsx) lists the agents and the open one's sections; on a
// phone the mobile layout (src/mobile.tsx) shows the same screens.
import { mount, platform, safeArea, Scroll, Text, untracked, View } from "nsh";
import { Window } from "nsh/desktop";
import { MAC_CONTROLS_OFFSET, T, TITLE_BAR_HEIGHT, WINDOW_BACKDROP, WINDOW_MIN_SIZE, WINDOW_SIZE } from "./src/constants";
import { AgentForm } from "./src/screens/AgentForm";
import { Access } from "./src/screens/Access";
import { Fleet } from "./src/screens/Fleet";
import { Logs } from "./src/screens/Logs";
import { Overview } from "./src/screens/Overview";
import { Proxy } from "./src/screens/Proxy";
import { Resources } from "./src/screens/Resources";
import { Settings } from "./src/screens/Settings";
import { System } from "./src/screens/System";
import { ConfigJson } from "./src/screens/ConfigJson";
import { Alerts } from "./src/screens/Alerts";
import { Deliveries, Events } from "./src/screens/Traffic";
import { MobileApp } from "./src/mobile";
import { Sidebar, TopBar } from "./src/Sidebar";
import { pageBackground } from "./src/design";
import { mainOpen, startPlatform } from "./src/platform";
import { agentById, loadAgents, loadTabBar, loadAppearance, loadLive, loadSidebar, loaded, startPolling, view } from "./src/store";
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
    case "alerts":
      return <Alerts agent={a} />;
    case "config":
      return <ConfigJson agent={a} />;
  }
}

/** The desktop layout: the sidebar's glass floating on the window's system
 * material (macOS's vibrancy, Windows' Mica; the theme's surface where there
 * is none), beside the content pane. The title bar is hidden: its controls
 * sit over the sidebar and the top bar (src/Sidebar.tsx). */
function DesktopApp() {
  return (
    <View
      testID="desktop"
      class="flex-1 flex-row"
      style={{ paddingTop: safeArea().top, paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right }}
    >
      <Sidebar />
      <View testID="content-pane" class="flex-1 bg-muted" style={pageBackground()}>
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

/** Loads what is kept and starts watching the agents: once, whether or not
 * a window is open (the app keeps running in the tray). */
function start() {
  void loadAgents().then(startPolling);
  void loadAppearance();
  void loadSidebar();
  void loadLive();
  void loadTabBar();
  void startPlatform();
}

export function App() {
  return (
    <View class={`flex-1 ${compact() ? "bg-background" : ""}`}>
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

mount(() => {
  start();
  return (
    <Window
      id="main"
      title={T.app.name}
      defaultSize={WINDOW_SIZE}
      minSize={WINDOW_MIN_SIZE}
      restoreBounds
      titleBar={{ style: "hidden", height: TITLE_BAR_HEIGHT, controlsOffset: platform.os === "macos" ? MAC_CONTROLS_OFFSET : null }}
      backdrop={WINDOW_BACKDROP}
      open={mainOpen()}
      onOpenChange={(e) => mainOpen.set(e.open)}
    >
      {App}
    </Window>
  );
});
