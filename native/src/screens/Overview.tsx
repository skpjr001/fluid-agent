// One agent's health and the last 24 hours of traffic, by kind.
import { Text, View } from "nsh";
import { type Agent, api } from "../api";
import { loader } from "../load";
import { check, healthOf, view } from "../store";
import { Badge, Btn, Card, ErrorBox, fmtAgo, fmtTime, fmtUptime, KV, levelTone, NoteRow, PageHeader, Stat, statusTone } from "../ui";

export function Overview(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const s = () => h().status;
  const summary = loader(() => api.summary(a, "kind", "24h"));
  const problems = loader(() => api.logs(a, { level: "warn", since: "24h", limit: 8 }));
  const refresh = () => {
    void check(a);
    void summary.reload();
    void problems.reload();
  };
  return (
    <View class="gap-5">
      <PageHeader
        title={a.name}
        subtitle={`${a.url} · checked ${fmtAgo(h().checkedAt)}`}
        right={<Btn label="Refresh" onPress={refresh} testID="overview-refresh" />}
      />
      <If when={h().state === "down"}>
        <ErrorBox text={h().error ?? "unreachable"} />
      </If>
      <If when={s()}>
        <View class="flex-row flex-wrap gap-3">
          <Stat label="Version" value={s()?.version ?? ""} hint={`up ${fmtUptime(s()?.uptime_sec)}`} />
          <Stat label="Pending" value={(s()?.deliveries.pending ?? 0) + (s()?.deliveries.inflight ?? 0)} tone={(s()?.deliveries.pending ?? 0) ? "warn" : "muted"} />
          <Stat label="Retrying" value={s()?.deliveries.failed ?? 0} tone={(s()?.deliveries.failed ?? 0) ? "warn" : "muted"} />
          <Stat label="Dead" value={s()?.deliveries.dead ?? 0} tone={(s()?.deliveries.dead ?? 0) ? "bad" : "muted"} hint="deliveries out of retries" />
          <Stat label="Delivered" value={s()?.deliveries.delivered ?? 0} tone="ok" />
          <Stat label="Open tunnels" value={s()?.active_tunnels ?? 0} />
        </View>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title="Last 24 hours by kind" class="min-w-[340px] flex-1">
            <If when={summary.error()}>
              <ErrorBox text={summary.error()} />
            </If>
            {(summary.data()?.items ?? [])
              .filter((i) => !["deploy", "system", "config"].includes(i.key))
              .map((i) => (
                <View
                  role="button"
                  onPress={() => view.set({ kind: "agent", id: a.id, section: "logs" })}
                  class="flex-row items-center gap-3 rounded px-1 py-1 hover:bg-accent"
                >
                  <Text class="w-28 text-sm text-foreground">{i.key}</Text>
                  <Text class="flex-1 text-sm text-muted-foreground">{`${i.count} calls · ${i.avg_ms} ms avg`}</Text>
                  {i.errors ? <Badge text={`${i.errors} errors`} tone="bad" /> : null}
                </View>
              ))}
            <If when={summary.data() && (summary.data()?.items ?? []).filter((i) => !["deploy", "system", "config"].includes(i.key)).length === 0}>
              <Text class="text-sm text-muted-foreground">No traffic in the last 24 hours.</Text>
            </If>
          </Card>
          <Card title="Recent warnings and errors" class="min-w-[340px] flex-1">
            {(problems.data()?.items ?? []).map((l) => (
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
            ))}
            <If when={problems.data() && (problems.data()?.items ?? []).length === 0}>
              <Text class="text-sm text-muted-foreground">Nothing in the last 24 hours.</Text>
            </If>
          </Card>
        </View>
        <Card title="Agent">
          <KV
            rows={[
              ["Signed in as", `${h().principal ?? ""} (${h().role ?? ""})`],
              ["Started", fmtTime(s()?.started_at)],
              ["Proxy listener", s()?.listeners.proxy],
              ["Webhook listener", s()?.listeners.webhook],
              ["Console listener", s()?.listeners.admin],
              ["Runs in", s()?.environment.container || (s()?.environment.systemd ? "systemd" : "a host process")],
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
