// One agent's health and the last 24 hours of traffic, by kind.
import { Text, View } from "nsh";
import { type Agent, api } from "../api";
import { loader } from "../load";
import { NOT_TRAFFIC, OVERVIEW_PROBLEMS, OVERVIEW_SINCE, T } from "../constants";
import { check, go, healthOf } from "../store";
import { Actions, Badge, Btn, Card, copy, ErrorBox, fmtAgo, fmtTime, fmtUptime, KV, levelTone, NoteRow, openLink, PageHeader, Stat, statusTone } from "../ui";
import { rowActions } from "./Logs";

export function Overview(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const s = () => h().status;
  const summary = loader(() => api.summary(a, "kind", OVERVIEW_SINCE));
  const problems = loader(() => api.logs(a, { level: "warn", since: OVERVIEW_SINCE, limit: OVERVIEW_PROBLEMS }));
  const refresh = () => {
    void check(a);
    void summary.reload();
    void problems.reload();
  };
  return (
    <View class="gap-5">
      <PageHeader
        title={a.name}
        subtitle={T.overview.subtitle(a.url, fmtAgo(h().checkedAt))}
        right={
          <>
            <Btn label={T.common.refresh} onPress={refresh} testID="overview-refresh" />
            <Btn label={T.overview.copyUrl} onPress={() => void copy(a.url, T.agentMenu.url)} testID="overview-copy-url" />
            <Btn label={T.overview.openConsole} onPress={() => void openLink(a.url)} testID="overview-open" />
          </>
        }
      />
      <If when={h().state === "down"}>
        <ErrorBox text={h().error ?? T.health.unreachable} />
      </If>
      <If when={s()}>
        <View class="flex-row flex-wrap gap-3">
          <Stat label={T.overview.version} value={s()?.version ?? ""} hint={T.overview.up(fmtUptime(s()?.uptime_sec))} />
          <Stat label={T.overview.pending} value={(s()?.deliveries.pending ?? 0) + (s()?.deliveries.inflight ?? 0)} tone={(s()?.deliveries.pending ?? 0) ? "warn" : "muted"} />
          <Stat label={T.overview.retrying} value={s()?.deliveries.failed ?? 0} tone={(s()?.deliveries.failed ?? 0) ? "warn" : "muted"} />
          <Stat label={T.overview.dead} value={s()?.deliveries.dead ?? 0} tone={(s()?.deliveries.dead ?? 0) ? "bad" : "muted"} hint={T.overview.deadHint} />
          <Stat label={T.overview.delivered} value={s()?.deliveries.delivered ?? 0} tone="ok" />
          <Stat label={T.overview.tunnels} value={s()?.active_tunnels ?? 0} />
        </View>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title={T.overview.byKind} class="min-w-[340px] flex-1">
            <If when={summary.error()}>
              <ErrorBox text={summary.error()} />
            </If>
            {(summary.data()?.items ?? [])
              .filter((i) => !NOT_TRAFFIC.includes(i.key))
              .map((i) => (
                <View
                  role="button"
                  onPress={() => go({ kind: "agent", id: a.id, section: "logs" })}
                  class="flex-row items-center gap-3 rounded px-1 py-1 hover:bg-accent"
                >
                  <Text class="w-28 text-sm text-foreground">{i.key}</Text>
                  <Text class="flex-1 text-sm text-muted-foreground">{T.overview.kindLine(i.count, i.avg_ms)}</Text>
                  {i.errors ? <Badge text={T.overview.errors(i.errors)} tone="bad" /> : null}
                </View>
              ))}
            <If when={summary.data() && (summary.data()?.items ?? []).filter((i) => !NOT_TRAFFIC.includes(i.key)).length === 0}>
              <Text class="text-sm text-muted-foreground">{T.overview.noTraffic}</Text>
            </If>
          </Card>
          <Card title={T.overview.problems} class="min-w-[340px] flex-1">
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
            <If when={problems.data() && (problems.data()?.items ?? []).length === 0}>
              <Text class="text-sm text-muted-foreground">{T.overview.noProblems}</Text>
            </If>
          </Card>
        </View>
        <Card title={T.overview.agent}>
          <KV
            rows={[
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
