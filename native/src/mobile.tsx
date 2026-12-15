// The phone layout: a native navigation stack (the system header, swipe
// back on iOS, predictive back on Android). Agents → an agent's page of
// sections → a section. Every page pulls to refresh.
import { appInfo, Image, platform, safeArea, Scroll, signal, Text, token, View, type JSX } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Haptics } from "nsh/mobile";
import logo from "../assets/logo.svg";
import tabActivity from "../assets/tab-activity.svg";
import tabAgents from "../assets/tab-agents.svg";
import tabSettings from "../assets/tab-settings.svg";
import { type Agent, api, type LogRow } from "./api";
import { ACTIVITY_MAX, ACTIVITY_PER_AGENT, ACTIVITY_SINCE, T } from "./constants";
import { loader, reloadAll } from "./load";
import { Access } from "./screens/Access";
import { LogPanel, Logs } from "./screens/Logs";
import { Overview } from "./screens/Overview";
import { Proxy } from "./screens/Proxy";
import { Resources } from "./screens/Resources";
import { System } from "./screens/System";
import { Deliveries, Events } from "./screens/Traffic";
import { agentById, agents, appearance, check, checkAll, editing, go, healthOf, nav, type Route, type Section, SECTIONS, setAppearance, tab } from "./store";
import { agentActions } from "./actions";
import { Actions, Badge, Btn, copy, Dot, ErrorBox, fmtAgo, fmtTime, fmtUptime, levelTone, openLink, plural, Segmented, share, canShare, refreshShare, statusTone, type Tone } from "./ui";
import { rowActions } from "./screens/Logs";

/** The root pages' header title: the logo and the app's name. */
function BrandTitle() {
  return (
    <View class="flex-row items-center gap-2.5">
      <Image src={logo} accessibilityLabel="" style={{ width: 28, height: 28 }} />
      <Text class="text-[18px] font-bold text-foreground">{T.app.name}</Text>
    </View>
  );
}

/** A header title with a line under it: where you are, and in what. */
function HeaderTitle(props: { title: string; subtitle?: string; dot?: "unknown" | "checking" | "up" | "down" }) {
  return (
    <View class="gap-px">
      <Text class="text-[17px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
        {props.title}
      </Text>
      {props.subtitle ? (
        <View class="flex-row items-center gap-1.5">
          {props.dot ? <Dot state={props.dot} /> : null}
          <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
            {props.subtitle}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A round, filled header button (the page's main action). */
function HeaderAction(props: { label: string; glyph: string; onPress: () => void; testID?: string }) {
  return (
    <View role="button" accessibilityLabel={props.label} testID={props.testID} onPress={props.onPress} hitSlop={10} class="h-9 w-9 items-center justify-center rounded-full bg-primary active:bg-primary/80">
      <Text class="text-[22px] font-medium text-primary-foreground" style={{ marginTop: -2 }}>
        {props.glyph}
      </Text>
    </View>
  );
}

/** The system header's look on every page: the page's background, the
 * admin blue for its buttons. */
const headerLook = { headerClass: "bg-background text-foreground tint-primary", headerShadowVisible: true } as const;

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
      <View class="gap-6 px-4 pb-8 pt-3">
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
    <NavPage
      title={T.mobile.tabs.agents}
      {...headerLook}
      headerTitle={<BrandTitle />}
      headerRight={<HeaderAction label={T.mobile.addAgent} glyph="+" testID="fleet-add" onPress={() => editing.set({ mode: "add" })} />}
    >
      <Page onRefresh={checkAll} testID="agents-page">
        <If
          when={list().length > 0}
          else={
            <View class="items-center gap-4 rounded-2xl bg-card px-6 py-10">
              <Image src={logo} accessibilityLabel={T.app.name} style={{ width: 64, height: 64 }} />
              <Text class="text-center text-[15px] text-muted-foreground">{T.mobile.emptyAgents}</Text>
              <Btn label={T.mobile.addAgent} variant="primary" onPress={() => editing.set({ mode: "add" })} />
            </View>
          }
        >
          <View class="flex-row gap-3">
            <Tally label={T.mobile.reachable} value={`${up()} / ${list().length}`} tone={up() === list().length ? "ok" : "bad"} />
            <Tally label={T.mobile.dead} value={String(dead())} tone={dead() ? "bad" : "muted"} />
            <Tally label={T.mobile.configErrors} value={String(cfgErrors())} tone={cfgErrors() ? "warn" : "muted"} />
          </View>
          <Group title={T.mobile.agents(list().length)}>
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
    h().state === "down" ? (h().error ?? T.health.unreachable) : h().status ? T.mobile.agentDetail(h().status!.version, fmtUptime(h().status!.uptime_sec)) : a.url;
  const badge = (): { text: string; tone: Tone } | undefined => {
    const s = h().status;
    if (h().state === "down") return { text: T.mobile.down, tone: "bad" };
    if (s?.deliveries.dead) return { text: T.mobile.deadBadge(s.deliveries.dead), tone: "bad" };
    if (s && Object.keys(s.config.errors).length) return { text: T.mobile.config, tone: "warn" };
    return undefined;
  };
  return (
    <Actions title={a.name} actions={agentActions(a)}>
    <Row
      testID={`nav-agent-${a.name}`}
      title={a.name}
      detail={detail()}
      leading={<Dot state={h().state} />}
      badge={badge()}
      onPress={() => go({ kind: "agent", id: a.id, section: "overview" })}
    />
    </Actions>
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
  refreshShare();
  const a = () => agentById(props.id);
  const h = () => healthOf(props.id);
  const s = () => h().status;
  const value = (k: Section): string | undefined => {
    const st = s();
    if (!st) return undefined;
    if (k === "webhooks") return String(st.config.webhooks);
    if (k === "ingest") return String(st.config.ingest_rules);
    if (k === "profiles") return String(st.config.profiles);
    if (k === "proxy") return T.mobile.clients(st.config.clients);
    return undefined;
  };
  const badge = (k: Section): { text: string; tone: Tone } | undefined => {
    const st = s();
    if (!st) return undefined;
    if (k === "deliveries" && st.deliveries.dead) return { text: T.mobile.deadBadge(st.deliveries.dead), tone: "bad" };
    if (k === "deliveries" && st.deliveries.failed) return { text: T.mobile.retryingBadge(st.deliveries.failed), tone: "warn" };
    if (k === "system" && Object.keys(st.config.errors).length) return { text: T.mobile.errorsBadge(Object.keys(st.config.errors).length), tone: "bad" };
    return undefined;
  };
  const groups = Object.keys(T.groups) as (keyof typeof T.groups)[];
  return (
    <NavPage
      title={a()?.name ?? T.mobile.agent}
      {...headerLook}
      headerTitle={
        <HeaderTitle
          title={a()?.name ?? T.mobile.agent}
          dot={h().state}
          subtitle={h().state === "up" ? T.mobile.connectedVersion(s()?.version ?? "") : h().state === "down" ? T.health.down : T.health.checking}
        />
      }
      headerRight={
        <If when={a()}>
          <HeaderButton label={T.common.edit} testID="agent-edit" onPress={() => editing.set({ mode: "edit", agent: a()! })} />
        </If>
      }
    >
      <Page onRefresh={() => (a() ? check(a()!) : Promise.resolve())}>
        <View class="gap-3 rounded-2xl bg-card p-4">
          <View class="flex-row items-center gap-2.5">
            <Dot state={h().state} />
            <Text class="flex-1 text-[17px] font-semibold text-card-foreground">
              {h().state === "up" ? T.health.up : h().state === "down" ? T.health.down : T.health.checking}
            </Text>
            {h().role ? <Badge text={h().role!} tone={h().role === "editor" ? "info" : "muted"} /> : null}
          </View>
          <Text class="text-[13px] text-muted-foreground" style={{ numberOfLines: 1 }}>
            {a()?.url ?? ""}
          </Text>
          <If when={a()}>
            <View class="flex-row flex-wrap gap-2">
              <Pill label={T.common.copyUrl} testID="agent-copy-url" onPress={() => void copy(a()!.url, T.agentMenu.url)} />
              <Pill label={T.common.openInBrowser} testID="agent-open" onPress={() => void openLink(a()!.url)} />
              <If when={canShare()}>
                <Pill label={T.common.shareShort} testID="agent-share" onPress={() => void share({ title: a()!.name, text: `${a()!.name}: ${a()!.url}` })} />
              </If>
            </View>
          </If>
          <If when={h().state === "down"}>
            <ErrorBox text={h().error ?? T.health.unreachable} />
          </If>
          <If when={s()}>
            <View class="flex-row border-t border-border pt-3">
              <Fact label={T.mobile.version} value={s()?.version ?? ""} />
              <Fact label={T.mobile.uptime} value={fmtUptime(s()?.uptime_sec)} />
              <Fact label={T.mobile.checked} value={fmtAgo(h().checkedAt)} />
            </View>
          </If>
        </View>
        {groups.map((g) => (
          <Group title={T.groups[g]}>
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

/** A small rounded action under a card's text. */
function Pill(props: { label: string; onPress: () => void; testID?: string }) {
  return (
    <View role="button" testID={props.testID} onPress={props.onPress} hitSlop={4} class="h-8 items-center justify-center rounded-full bg-secondary px-3 active:bg-accent">
      <Text class="text-[13px] font-medium text-primary">{props.label}</Text>
    </View>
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
    if (!a) return <Text class="text-muted-foreground">{T.mobile.removed}</Text>;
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
    <NavPage title={label} {...headerLook} headerTitle={<HeaderTitle title={label} subtitle={a?.name} dot={a ? healthOf(a.id).state : undefined} />}>
      <Page onRefresh={() => Promise.all([reloadAll(), a ? check(a) : undefined])}>
        <View class="gap-5">{body()}</View>
      </Page>
    </NavPage>
  );
}

// ---------------------------------------------------------------- activity

type Problem = { agent: Agent; title: string; detail: string; tone: Tone; section: Section };

/** What needs attention across the agents: down, dead deliveries, config errors. */
const problems = (): Problem[] =>
  agents().flatMap((a) => {
    const h = healthOf(a.id);
    const st = h.status;
    const out: Problem[] = [];
    if (h.state === "down") out.push({ agent: a, title: T.mobile.isDown(a.name), detail: h.error ?? "", tone: "bad", section: "system" });
    if (st?.deliveries.dead) out.push({ agent: a, title: T.mobile.deadOn(st.deliveries.dead, a.name), detail: T.mobile.deadHint, tone: "bad", section: "deliveries" });
    const errs = Object.keys(st?.config.errors ?? {}).length;
    if (errs) out.push({ agent: a, title: T.mobile.configOn(errs, a.name), detail: T.mobile.configHint, tone: "warn", section: "system" });
    return out;
  });

function ActivityPage() {
  const shown = signal<{ agent: Agent; id: number } | null>(null);
  const feed = loader(async () => {
    const lists = await Promise.all(
      agents().map(async (agent) => {
        try {
          return (await api.logs(agent, { level: "warn", since: ACTIVITY_SINCE, limit: ACTIVITY_PER_AGENT })).items.map((l) => ({ agent, l }));
        } catch {
          return [] as { agent: Agent; l: LogRow }[];
        }
      }),
    );
    return lists
      .flat()
      .sort((x, y) => Date.parse(y.l.ts) - Date.parse(x.l.ts))
      .slice(0, ACTIVITY_MAX);
  });
  return (
    <NavPage title={T.mobile.activity} {...headerLook} headerTitle={<HeaderTitle title={T.mobile.activity} subtitle={T.mobile.activitySubtitle} />}>
      <Page onRefresh={() => Promise.all([feed.reload(), checkAll()])} testID="activity-page">
        <Group title={T.mobile.needsAttention}>
          <If
            when={problems().length > 0}
            else={
              <View class="flex-row items-center gap-3 bg-card px-4 py-3.5">
                <Dot state="up" />
                <Text class="flex-1 text-[15px] text-card-foreground">{T.mobile.healthy}</Text>
              </View>
            }
          >
            {problems().map((p) => (
              <Row
                title={p.title}
                detail={p.detail}
                leading={<Dot state={p.tone === "bad" ? "down" : "checking"} />}
                onPress={() => go({ kind: "agent", id: p.agent.id, section: p.section })}
              />
            ))}
          </If>
        </Group>
        <Group title={T.mobile.warnings}>
          <If when={(feed.data() ?? []).length === 0}>
            <View class="bg-card px-4 py-3.5">
              <Text class="text-[15px] text-muted-foreground">{feed.loading() && !feed.data() ? T.app.loading : T.mobile.nothing}</Text>
            </View>
          </If>
          {(feed.data() ?? []).map(({ agent, l }) => (
            <Actions title={T.logs.entryOf(agent.name, l.id)} actions={rowActions(l)}>
            <View role="button" onPress={() => shown.set({ agent, id: l.id })} class="flex-row items-center gap-3 bg-card px-4 py-3 active:bg-secondary">
              <View class="flex-1 gap-1.5">
                <View class="flex-row flex-wrap items-center gap-1.5">
                  <Badge text={l.level} tone={levelTone(l.level)} />
                  <Badge text={l.kind} />
                  {l.status ? <Badge text={String(l.status)} tone={statusTone(l.status)} /> : null}
                  <Text class="flex-1 text-right text-xs text-muted-foreground">{fmtTime(l.ts).slice(5, 16)}</Text>
                </View>
                <Text class="text-[15px] text-foreground" style={{ numberOfLines: 2 }}>
                  {[l.msg, l.method, l.url].filter(Boolean).join(" · ")}
                </Text>
                <Text class="text-[13px] font-medium text-primary">{agent.name}</Text>
              </View>
              <Text class="text-xl text-muted-foreground/50">›</Text>
            </View>
            </Actions>
          ))}
        </Group>
      </Page>
      <If when={shown()}>
        <LogPanel agent={shown()!.agent} id={shown()!.id} onClose={() => shown.set(null)} />
      </If>
    </NavPage>
  );
}

// ---------------------------------------------------------------- settings

function SettingsPage() {
  return (
    <NavPage title={T.mobile.settings} {...headerLook} headerTitle={<HeaderTitle title={T.mobile.settings} />}>
      <Page onRefresh={checkAll} testID="settings-page">
        <View class="items-center gap-2 rounded-2xl bg-card px-4 py-6">
          <Image src={logo} accessibilityLabel={T.app.name} style={{ width: 72, height: 72 }} />
          <Text class="text-xl font-bold text-card-foreground">{T.app.name}</Text>
          <Text class="text-[13px] text-muted-foreground">{T.app.version(appInfo().version ?? "dev", appInfo().build)}</Text>
          <Text class="text-center text-[13px] text-muted-foreground">{T.app.about}</Text>
        </View>
        <View class="gap-2">
          <Text class="px-4 text-[13px] font-semibold uppercase text-muted-foreground">{T.mobile.appearance}</Text>
          <View class="rounded-2xl bg-card p-3">
            <Segmented
              value={appearance()}
              onChange={setAppearance}
              options={[
                { value: "system", label: T.mobile.system },
                { value: "light", label: T.mobile.light },
                { value: "dark", label: T.mobile.dark },
              ]}
            />
          </View>
        </View>
        <Group title={T.mobile.agentsGroup} footer={T.mobile.agentsFooter}>
          {agents().map((a) => (
            <Actions title={a.name} actions={agentActions(a)}>
              <Row title={a.name} detail={a.url} leading={<Dot state={healthOf(a.id).state} />} value={T.common.edit} onPress={() => editing.set({ mode: "edit", agent: a })} />
            </Actions>
          ))}
          <View role="button" testID="settings-add" onPress={() => editing.set({ mode: "add" })} class="min-h-[52px] flex-row items-center bg-card px-4 active:bg-secondary">
            <Text class="text-[16px] font-medium text-primary">{T.mobile.addAgent}</Text>
          </View>
        </Group>
        <Group title={T.mobile.security}>
          <View class="gap-1 bg-card px-4 py-3">
            <Text class="text-[15px] text-card-foreground">{T.mobile.tokensStay}</Text>
            <Text class="text-[13px] text-muted-foreground">
              {T.mobile.tokensText}
            </Text>
          </View>
        </Group>
      </Page>
    </NavPage>
  );
}

// ---------------------------------------------------------------- tabs

const activityNav = createNavStack<"activity">(["activity"]);
const settingsNav = createNavStack<"settings">(["settings"]);

// ---------------------------------------------------------------- stack

type TabItem = { key: string; title: string; icon: typeof tabAgents; badge?: string };

/** The bottom navigation bar: an icon in a pill that fills when selected,
 * its label under it, a badge; clear of the gesture bar. */
function BottomBar(props: { items: TabItem[]; selected: number; onSelect: (i: number) => void }) {
  return (
    <View role="tablist" class="flex-row border-t border-border bg-background" style={{ paddingBottom: Math.max(safeArea().bottom, 6) }}>
      {props.items.map((it, i) => (
        <View
          role="tab"
          testID={`tab-${it.key}`}
          accessibilityLabel={it.badge ? T.mobile.needAttention(it.title, it.badge) : it.title}
          accessibilityState={{ selected: props.selected === i }}
          onPress={() => props.onSelect(i)}
          class="flex-1 items-center gap-1 pb-1 pt-2"
        >
          <View class={`h-8 w-16 items-center justify-center rounded-full ${props.selected === i ? "bg-accent" : ""}`}>
            <Image
              src={it.icon}
              accessibilityLabel=""
              style={{ width: 24, height: 24, tintColor: props.selected === i ? token("primary") : token("muted-foreground") }}
            />
            {it.badge ? (
              <View class="absolute right-2 top-0 h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1">
                <Text class="text-[10px] font-bold text-primary-foreground">{it.badge}</Text>
              </View>
            ) : null}
          </View>
          <Text class={`text-xs ${props.selected === i ? "font-semibold text-primary" : "font-medium text-muted-foreground"}`}>{it.title}</Text>
        </View>
      ))}
    </View>
  );
}

/** Three tabs, each its own stack (kept while another shows),  over the bottom bar. */
export function MobileApp() {
  const pane = (i: number) => ({ flex: 1, display: tab() === i ? ("flex" as const) : ("none" as const) });
  const count = () => problems().length;
  return (
    <View class="flex-1 bg-background">
      <View style={pane(0)}>
        <NavStack state={nav} testID="stack" class="flex-1">
          {(route: Route) => {
            if (route.name === "agent") return <AgentPage id={route.id} />;
            if (route.name === "section") return <SectionPage id={route.id} section={route.section} />;
            return <AgentsPage />;
          }}
        </NavStack>
      </View>
      <View style={pane(1)}>
        <NavStack state={activityNav} class="flex-1">
          {() => <ActivityPage />}
        </NavStack>
      </View>
      <View style={pane(2)}>
        <NavStack state={settingsNav} class="flex-1">
          {() => <SettingsPage />}
        </NavStack>
      </View>
      <BottomBar
        selected={tab()}
        onSelect={(i) => {
          // The tab shown again: back to its first page, as the platforms do.
          if (i === tab()) [nav, activityNav, settingsNav][i].popToRoot();
          else if (platform.os === "ios" || platform.os === "android") Haptics.selection();
          tab.set(i);
        }}
        items={[
          { key: "agents", title: T.mobile.tabs.agents, icon: tabAgents },
          { key: "activity", title: T.mobile.tabs.activity, icon: tabActivity, badge: count() ? String(count()) : undefined },
          { key: "settings", title: T.mobile.tabs.settings, icon: tabSettings },
        ]}
      />
    </View>
  );
}
