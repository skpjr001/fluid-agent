// The phone layout: a native navigation stack (the system header, swipe
// back on iOS, predictive back on Android). Agents → an agent's page of
// sections → a section. Every page pulls to refresh.
import { safeArea, Scroll, signal, Text, View, type JSX } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import type { Agent } from "./api";
import { reloadAll } from "./load";
import { Access } from "./screens/Access";
import { Logs } from "./screens/Logs";
import { Overview } from "./screens/Overview";
import { Proxy } from "./screens/Proxy";
import { Resources } from "./screens/Resources";
import { System } from "./screens/System";
import { Deliveries, Events } from "./screens/Traffic";
import { agentById, agents, check, checkAll, editing, go, healthOf, nav, type Route, type Section, SECTIONS } from "./store";
import { Badge, Btn, Dot, ErrorBox, fmtAgo, fmtUptime, plural, type Tone } from "./ui";

/** A text button in the system header. */
function HeaderButton(props: { label: string; onPress: () => void; testID?: string }) {
  return (
    <View role="button" accessibilityLabel={props.label} testID={props.testID} onPress={props.onPress} hitSlop={10} class="px-1 py-1">
      <Text class="text-[17px] font-medium text-primary">{props.label}</Text>
    </View>
  );
}

/** A page's scrolling content: grouped background, pull to refresh, room
 * for the home indicator. */
function Page(props: { onRefresh: () => Promise<unknown>; children?: JSX.Element; testID?: string }) {
  const refreshing = signal(false);
  return (
    <Scroll
      testID={props.testID}
      class="flex-1 bg-muted"
      refreshing={refreshing()}
      onRefresh={() => {
        refreshing.set(true);
        void props.onRefresh().finally(() => refreshing.set(false));
      }}
    >
      <View class="gap-6 px-4 pt-3" style={{ paddingBottom: safeArea().bottom + 32 }}>
        {props.children}
      </View>
    </Scroll>
  );
}

/** A group of rows under a small caps label, on a rounded surface. */
function Group(props: { title?: string; children?: JSX.Element; footer?: string }) {
  return (
    <View class="gap-2">
      {props.title ? <Text class="px-4 text-[13px] font-semibold uppercase text-muted-foreground">{props.title}</Text> : null}
      <View class="gap-px overflow-hidden rounded-2xl bg-border">{props.children}</View>
      {props.footer ? <Text class="px-4 text-[13px] text-muted-foreground">{props.footer}</Text> : null}
    </View>
  );
}

/** A tappable row: a leading view, a title and a line under it, a value or
 * badge, and a chevron. */
function Row(props: { title: string; detail?: string; leading?: JSX.Element; value?: string; badge?: { text: string; tone: Tone }; onPress: () => void; testID?: string }) {
  return (
    <View role="button" testID={props.testID} accessibilityLabel={props.title} onPress={props.onPress} class="min-h-[52px] flex-row items-center gap-3 bg-card px-4 py-2.5 active:bg-secondary">
      {props.leading}
      <View class="flex-1 gap-0.5">
        <Text class="text-[16px] text-card-foreground" style={{ numberOfLines: 1 }}>
          {props.title}
        </Text>
        {props.detail ? (
          <Text class="text-[13px] text-muted-foreground" style={{ numberOfLines: 1 }}>
            {props.detail}
          </Text>
        ) : null}
      </View>
      {props.badge ? <Badge text={props.badge.text} tone={props.badge.tone} /> : null}
      {props.value ? <Text class="text-[15px] text-muted-foreground">{props.value}</Text> : null}
      <Text class="text-xl text-muted-foreground/50">›</Text>
    </View>
  );
}

/** A section's initial on a tinted tile: a quiet leading mark for its row. */
function Tile(props: { text: string; tone?: "blue" | "green" | "purple" | "gray" }) {
  const t = props.tone ?? "blue";
  const box = { blue: "bg-info", green: "bg-success", purple: "bg-[#f3f0ff] dark:bg-[#352c63]", gray: "bg-secondary" }[t];
  const txt = { blue: "text-info-foreground", green: "text-success-foreground", purple: "text-[#5e4db2] dark:text-[#b8acf6]", gray: "text-muted-foreground" }[t];
  return (
    <View class={`h-8 w-8 items-center justify-center rounded-lg ${box}`}>
      <Text class={`text-sm font-bold ${txt}`}>{props.text}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- agents

function AgentsPage() {
  const list = agents;
  const up = () => list().filter((a) => healthOf(a.id).state === "up").length;
  const dead = () => list().reduce((n, a) => n + (healthOf(a.id).status?.deliveries.dead ?? 0), 0);
  const cfgErrors = () => list().reduce((n, a) => n + Object.keys(healthOf(a.id).status?.config.errors ?? {}).length, 0);
  return (
    <NavPage title="Agents" headerLargeTitle headerRight={<HeaderButton label="Add" testID="fleet-add" onPress={() => editing.set({ mode: "add" })} />}>
      <Page onRefresh={checkAll} testID="agents-page">
        <If
          when={list().length > 0}
          else={
            <View class="items-center gap-4 rounded-2xl bg-card px-6 py-10">
              <Text class="text-center text-[15px] text-muted-foreground">No agents yet. Add one with its console URL and an admin token from its admin.json.</Text>
              <Btn label="Add agent" variant="primary" onPress={() => editing.set({ mode: "add" })} />
            </View>
          }
        >
          <View class="flex-row gap-3">
            <Tally label="Reachable" value={`${up()} / ${list().length}`} tone={up() === list().length ? "ok" : "bad"} />
            <Tally label="Dead" value={String(dead())} tone={dead() ? "bad" : "muted"} />
            <Tally label="Config errors" value={String(cfgErrors())} tone={cfgErrors() ? "warn" : "muted"} />
          </View>
          <Group title={plural(list().length, "agent")}>
            {list().map((a) => (
              <AgentRow agent={a} />
            ))}
          </Group>
        </If>
      </Page>
    </NavPage>
  );
}

function Tally(props: { label: string; value: string; tone: Tone }) {
  const color = { ok: "text-success-foreground", bad: "text-danger-foreground", warn: "text-warning-foreground", info: "text-info-foreground", muted: "text-card-foreground" }[props.tone];
  return (
    <View class="flex-1 gap-0.5 rounded-2xl bg-card px-3.5 py-3">
      <Text class={`text-[22px] font-semibold ${color}`}>{props.value}</Text>
      <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
        {props.label}
      </Text>
    </View>
  );
}

function AgentRow(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const detail = () =>
    h().state === "down" ? (h().error ?? "unreachable") : h().status ? `${h().status!.version} · up ${fmtUptime(h().status!.uptime_sec)}` : a.url;
  const badge = (): { text: string; tone: Tone } | undefined => {
    const s = h().status;
    if (h().state === "down") return { text: "down", tone: "bad" };
    if (s?.deliveries.dead) return { text: `${s.deliveries.dead} dead`, tone: "bad" };
    if (s && Object.keys(s.config.errors).length) return { text: "config", tone: "warn" };
    return undefined;
  };
  return (
    <Row
      testID={`nav-agent-${a.name}`}
      title={a.name}
      detail={detail()}
      leading={<Dot state={h().state} />}
      badge={badge()}
      onPress={() => go({ kind: "agent", id: a.id, section: "overview" })}
    />
  );
}

// ---------------------------------------------------------------- one agent

const TILE: Record<Section, { text: string; tone: "blue" | "green" | "purple" | "gray" }> = {
  overview: { text: "O", tone: "blue" },
  events: { text: "E", tone: "blue" },
  deliveries: { text: "D", tone: "blue" },
  logs: { text: "L", tone: "blue" },
  webhooks: { text: "W", tone: "purple" },
  ingest: { text: "I", tone: "purple" },
  profiles: { text: "F", tone: "purple" },
  proxy: { text: "P", tone: "purple" },
  access: { text: "A", tone: "purple" },
  system: { text: "S", tone: "gray" },
};

function AgentPage(props: { id: string }) {
  const a = () => agentById(props.id);
  const h = () => healthOf(props.id);
  const s = () => h().status;
  const value = (k: Section): string | undefined => {
    const st = s();
    if (!st) return undefined;
    if (k === "webhooks") return String(st.config.webhooks);
    if (k === "ingest") return String(st.config.ingest_rules);
    if (k === "profiles") return String(st.config.profiles);
    if (k === "proxy") return plural(st.config.clients, "client");
    return undefined;
  };
  const badge = (k: Section): { text: string; tone: Tone } | undefined => {
    const st = s();
    if (!st) return undefined;
    if (k === "deliveries" && st.deliveries.dead) return { text: `${st.deliveries.dead} dead`, tone: "bad" };
    if (k === "deliveries" && st.deliveries.failed) return { text: `${st.deliveries.failed} retrying`, tone: "warn" };
    if (k === "system" && Object.keys(st.config.errors).length) return { text: plural(Object.keys(st.config.errors).length, "error"), tone: "bad" };
    return undefined;
  };
  const groups = ["Traffic", "Configuration", "Agent"] as const;
  return (
    <NavPage
      title={a()?.name ?? "Agent"}
      headerRight={
        <If when={a()}>
          <HeaderButton label="Edit" testID="agent-edit" onPress={() => editing.set({ mode: "edit", agent: a()! })} />
        </If>
      }
    >
      <Page onRefresh={() => (a() ? check(a()!) : Promise.resolve())}>
        <View class="gap-3 rounded-2xl bg-card p-4">
          <View class="flex-row items-center gap-2.5">
            <Dot state={h().state} />
            <Text class="flex-1 text-[17px] font-semibold text-card-foreground">
              {h().state === "up" ? "Connected" : h().state === "down" ? "Unreachable" : "Checking…"}
            </Text>
            {h().role ? <Badge text={h().role!} tone={h().role === "editor" ? "info" : "muted"} /> : null}
          </View>
          <Text class="text-[13px] text-muted-foreground" style={{ numberOfLines: 1 }}>
            {a()?.url ?? ""}
          </Text>
          <If when={h().state === "down"}>
            <ErrorBox text={h().error ?? "unreachable"} />
          </If>
          <If when={s()}>
            <View class="flex-row border-t border-border pt-3">
              <Fact label="Version" value={s()?.version ?? ""} />
              <Fact label="Uptime" value={fmtUptime(s()?.uptime_sec)} />
              <Fact label="Checked" value={fmtAgo(h().checkedAt)} />
            </View>
          </If>
        </View>
        {groups.map((g) => (
          <Group title={g}>
            {SECTIONS.filter((x) => x.group === g).map((x) => (
              <Row
                testID={`nav-${x.key}`}
                title={x.label}
                leading={<Tile text={TILE[x.key].text} tone={TILE[x.key].tone} />}
                value={value(x.key)}
                badge={badge(x.key)}
                onPress={() => go({ kind: "agent", id: props.id, section: x.key })}
              />
            ))}
          </Group>
        ))}
      </Page>
    </NavPage>
  );
}

function Fact(props: { label: string; value: string }) {
  return (
    <View class="flex-1 gap-0.5">
      <Text class="text-xs text-muted-foreground">{props.label}</Text>
      <Text class="text-[15px] font-medium text-card-foreground" style={{ numberOfLines: 1 }}>
        {props.value}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- a section

function SectionPage(props: { id: string; section: Section }) {
  const a = agentById(props.id);
  const label = SECTIONS.find((x) => x.key === props.section)?.label ?? "";
  const body = () => {
    if (!a) return <Text class="text-muted-foreground">This agent was removed.</Text>;
    switch (props.section) {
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
        return <Resources agent={a} kind={props.section} />;
      case "proxy":
        return <Proxy agent={a} />;
      case "access":
        return <Access agent={a} />;
      case "system":
        return <System agent={a} />;
    }
  };
  return (
    <NavPage title={label}>
      <Page onRefresh={() => Promise.all([reloadAll(), a ? check(a) : undefined])}>
        <View class="gap-5">{body()}</View>
      </Page>
    </NavPage>
  );
}

// ---------------------------------------------------------------- stack

export function MobileApp() {
  return (
    <NavStack state={nav} testID="stack" class="flex-1">
      {(route: Route) => {
        if (route.name === "agent") return <AgentPage id={route.id} />;
        if (route.name === "section") return <SectionPage id={route.id} section={route.section} />;
        return <AgentsPage />;
      }}
    </NavStack>
  );
}
