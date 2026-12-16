// One agent at a glance: the console's Overview (the last 24 hours of
// traffic in and out, errors, deliveries, top routes and hosts, recent
// events), plus the latest warnings and where the agent runs. Every number
// opens the list it counts, filtered as the console's links are.
import { Text, View } from "nsh";
import { type Agent, api, type SummaryRow } from "../api";
import { loader } from "../load";
import { OVERVIEW_ROWS, OVERVIEW_SINCE, T } from "../constants";
import { reloadOnLive } from "../live";
import { LiveToggle } from "../LiveToggle";
import { check, go, healthOf, type Preset, type Section } from "../store";
import { Actions, Badge, Btn, Card, copy, ErrorBox, fmtAgo, fmtTime, fmtUptime, KV, levelTone, NoteRow, openLink, PageHeader, Stat, statusTone, type Tone } from "../ui";
import { rowActions } from "./Logs";

const since = { ts: OVERVIEW_SINCE };

export function Overview(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const s = () => h().status;
  const dir = loader(() => api.summary(a, "direction", { f: since }));
  const routes = loader(() => api.summary(a, "route", { f: { ...since, direction: "=inbound" }, limit: OVERVIEW_ROWS }));
  const hosts = loader(() => api.summary(a, "host", { f: { ...since, direction: "=outbound" }, limit: OVERVIEW_ROWS }));
  const kinds = loader(() => api.summary(a, "kind", { f: since, limit: OVERVIEW_ROWS }));
  const events = loader(() => api.events(a, { limit: OVERVIEW_ROWS }));
  const problems = loader(() => api.logs(a, { params: { level: "warn" }, f: since, limit: OVERVIEW_ROWS }));
  const all = [dir, routes, hosts, kinds, events, problems];
  const refresh = () => {
    void check(a);
    for (const l of all) void l.reload();
  };
  reloadOnLive(a, ["events"], refresh);
  const count = (k: string) => dir.data()?.items.find((x) => x.key === k)?.count ?? 0;
  const errors = () => (dir.data()?.items ?? []).reduce((n, x) => n + x.errors, 0);
  const open = (section: Section, p?: Preset) => go({ kind: "agent", id: a.id, section }, p);
  const cfgErrors = () => Object.entries(s()?.config.errors ?? {});
  const err = () => all.map((l) => l.error()).find(Boolean) ?? "";
  return (
    <View class="gap-5">
      <PageHeader
        title={a.name}
        subtitle={T.overview.subtitle(a.url, fmtAgo(h().checkedAt))}
        right={
          <>
            <LiveToggle agent={a} />
            <Btn label={T.common.refresh} onPress={refresh} testID="overview-refresh" />
            <Btn label={T.overview.copyUrl} onPress={() => void copy(a.url, T.agentMenu.url)} testID="overview-copy-url" />
            <Btn label={T.overview.openConsole} onPress={() => void openLink(a.url)} testID="overview-open" />
          </>
        }
      />
      <If when={h().state === "down"}>
        <ErrorBox text={h().error ?? T.health.unreachable} />
      </If>
      <If when={cfgErrors().length > 0}>
        <ErrorBox text={`${T.overview.configErrors(cfgErrors().length)}\n${cfgErrors().map(([f, e]) => `${f}: ${e}`).join("\n")}`} />
      </If>
      <If when={err()}>
        <ErrorBox text={err()} />
      </If>
      <View class="flex-row flex-wrap gap-3">
        <Stat label={T.overview.inbound} value={count("inbound")} hint={T.overview.inboundHint} testID="card-inbound" onPress={() => open("logs", { f: { direction: "=inbound", ...since } })} />
        <Stat label={T.overview.outbound} value={count("outbound")} hint={T.overview.outboundHint} testID="card-outbound" onPress={() => open("logs", { f: { direction: "=outbound", ...since } })} />
        <Stat label={T.overview.errors} value={errors()} tone={errors() ? "bad" : "muted"} hint={T.overview.errorsHint} testID="card-errors" onPress={() => open("logs", { f: { status: ">=400", ...since } })} />
        <Stat
          label={T.overview.pending}
          value={(s()?.deliveries.pending ?? 0) + (s()?.deliveries.inflight ?? 0)}
          tone={s()?.deliveries.pending ? "warn" : "muted"}
          hint={T.overview.pendingHint}
          testID="card-pending"
          onPress={() => open("deliveries", { f: { status: "=pending" } })}
        />
        <Stat
          label={T.overview.dead}
          value={(s()?.deliveries.dead ?? 0) + (s()?.deliveries.failed ?? 0)}
          tone={(s()?.deliveries.dead ?? 0) + (s()?.deliveries.failed ?? 0) ? "bad" : "muted"}
          hint={T.overview.deadHint}
          testID="card-dead"
          onPress={() => open("deliveries", { view: "board" })}
        />
        <Stat label={T.overview.tunnels} value={s()?.active_tunnels ?? 0} hint={T.overview.tunnelsHint} testID="card-tunnels" onPress={() => open("logs", { f: { kind: "=proxy_connect" } })} />
      </View>
      <View class="flex-row flex-wrap items-start gap-3">
        <Bars title={T.overview.topRoutes} items={routes.data()?.items} empty={T.overview.noInbound} onPress={(r) => open("logs", { f: { route: `=${r.key}`, direction: "=inbound", ...since } })} />
        <Bars title={T.overview.topHosts} items={hosts.data()?.items} empty={T.overview.noOutbound} onPress={(r) => open("logs", { f: { host: `=${r.key}`, direction: "=outbound", ...since } })} />
        <Bars title={T.overview.byKind} items={kinds.data()?.items} empty={T.overview.noActivity} onPress={(r) => open("logs", { f: { kind: `=${r.key}`, ...since } })} />
        <Card title={T.overview.recentEvents} class="min-w-[340px] flex-1">
          {(events.data()?.items ?? []).map((e) => (
            <View role="button" onPress={() => open("events", { f: { id: `=${e.id}` }, open: e.id })} class="flex-row items-center gap-2 rounded px-1 py-1 hover:bg-accent">
              <Text class="w-28 font-mono text-xs text-primary" style={{ numberOfLines: 1 }}>
                {e.id}
              </Text>
              <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
                {e.path}
              </Text>
              <Badge text={e.status} tone={eventTone(e.status)} />
            </View>
          ))}
          <If when={events.data() && events.data()!.items.length === 0}>
            <Text class="text-sm text-muted-foreground">{T.overview.noEvents}</Text>
          </If>
        </Card>
      </View>
      <Card title={T.overview.problems}>
        {(problems.data()?.items ?? []).map((l) => (
          <Actions title={T.logs.entry(l.id)} actions={rowActions(l)}>
            <View class="gap-0.5 border-b border-border pb-2">
              <View class="flex-row items-center gap-2">
                <Badge text={l.level} tone={levelTone(l.level)} />
                <Badge text={l.kind} />
                {l.status ? <Badge text={String(l.status)} tone={statusTone(l.status)} /> : null}
                <Text class="flex-1 text-xs text-muted-foreground">{fmtTime(l.ts)}</Text>
              </View>
              <Text class="text-sm text-foreground" style={{ numberOfLines: 2 }}>
                {[l.msg, l.url, typeof l.attrs?.err === "string" ? l.attrs.err : ""].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </Actions>
        ))}
        <If when={problems.data() && problems.data()!.items.length === 0}>
          <Text class="text-sm text-muted-foreground">{T.overview.noProblems}</Text>
        </If>
      </Card>
      <If when={s()}>
        <Card title={T.overview.agent}>
          <KV
            rows={[
              [T.overview.version, `${s()?.version ?? ""} (${T.overview.up(fmtUptime(s()?.uptime_sec))})`],
              [T.overview.signedInAs, `${h().principal ?? ""} (${h().role ?? ""})`],
              [T.overview.started, fmtTime(s()?.started_at)],
              [T.overview.consoleUrl, a.url, "open"],
              [T.overview.proxyListener, s()?.listeners.proxy, "copy"],
              [T.overview.webhookListener, s()?.listeners.webhook, "copy"],
              [T.overview.consoleListener, s()?.listeners.admin, "copy"],
              [T.overview.runsIn, s()?.environment.container || (s()?.environment.systemd ? T.overview.systemd : T.overview.hostProcess)],
            ]}
          />
          {(s()?.deployment ?? [])
            .filter((n) => n.level !== "info")
            .map((n) => (
              <NoteRow level={n.level} text={n.message} />
            ))}
        </Card>
      </If>
    </View>
  );
}

const eventTone = (s: string): Tone => (s === "delivered" ? "ok" : s === "failed" ? "bad" : s === "partial" || s === "pending" ? "warn" : "muted");

/** The console's bar panels: a row a key, its bar against the top one, its count. */
function Bars(props: { title: string; items?: SummaryRow[]; empty: string; onPress: (r: SummaryRow) => void }) {
  const max = () => Math.max(1, props.items?.[0]?.count ?? 1);
  return (
    <Card title={props.title} class="min-w-[340px] flex-1">
      {(props.items ?? []).map((r) => (
        <View role="button" onPress={() => props.onPress(r)} class="flex-row items-center gap-3 rounded px-1 py-1 hover:bg-accent">
          <Text class="w-32 text-sm text-foreground" style={{ numberOfLines: 1 }}>
            {r.key || "—"}
          </Text>
          <View class="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <View class={`h-2 rounded-full ${r.errors > r.count / 2 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.max(2, (r.count / max()) * 100)}%` }} />
          </View>
          <Text class="w-12 text-right text-xs text-muted-foreground">{String(r.count)}</Text>
        </View>
      ))}
      <If when={props.items && props.items.length === 0}>
        <Text class="text-sm text-muted-foreground">{props.empty}</Text>
      </If>
    </Card>
  );
}
