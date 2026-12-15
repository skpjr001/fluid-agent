// Every agent at a glance: reachable or not, version, uptime, deliveries
// waiting or dead, configuration errors.
import { Text, View } from "nsh";
import type { Agent } from "../api";
import { T } from "../constants";
import { agents, checkAll, editing, go, healthOf } from "../store";
import { Actions, Badge, Btn, Dot, Empty, fmtAgo, fmtUptime, PageHeader, plural, Stat } from "../ui";
import { agentActions } from "../actions";

export function Fleet() {
  const totals = () => {
    let up = 0, down = 0, dead = 0, pending = 0, errors = 0;
    for (const a of agents()) {
      const h = healthOf(a.id);
      if (h.state === "up") up++;
      if (h.state === "down") down++;
      dead += h.status?.deliveries.dead ?? 0;
      pending += (h.status?.deliveries.pending ?? 0) + (h.status?.deliveries.failed ?? 0);
      errors += Object.keys(h.status?.config.errors ?? {}).length;
    }
    return { up, down, dead, pending, errors };
  };
  return (
    <View class="gap-5">
      <PageHeader
        title={T.fleet.title}
        subtitle={plural(agents().length, "agent")}
        right={
          <View class="flex-row gap-2">
            <Btn label={T.common.refresh} onPress={() => void checkAll()} testID="fleet-refresh" />
            <Btn label={T.fleet.add} variant="primary" onPress={() => editing.set({ mode: "add" })} testID="fleet-add" />
          </View>
        }
      />
      <If
        when={agents().length > 0}
        else={
          <Empty text={T.fleet.empty}>
            <Btn label={T.fleet.add} variant="primary" onPress={() => editing.set({ mode: "add" })} />
          </Empty>
        }
      >
        <View class="flex-row flex-wrap gap-3">
          <Stat label={T.fleet.reachable} value={`${totals().up} / ${agents().length}`} tone={totals().down ? "warn" : "ok"} />
          <Stat label={T.fleet.unreachable} value={totals().down} tone={totals().down ? "bad" : "muted"} />
          <Stat label={T.fleet.deadDeliveries} value={totals().dead} tone={totals().dead ? "bad" : "muted"} />
          <Stat label={T.fleet.waitingDeliveries} value={totals().pending} tone={totals().pending ? "warn" : "muted"} />
          <Stat label={T.fleet.configErrors} value={totals().errors} tone={totals().errors ? "bad" : "muted"} />
        </View>
        <View class="flex-row flex-wrap gap-3">
          {agents().map((a) => (
            <AgentCard agent={a} />
          ))}
        </View>
      </If>
    </View>
  );
}

function AgentCard(props: { agent: Agent }) {
  const a = props.agent;
  const h = () => healthOf(a.id);
  const s = () => h().status;
  return (
    <Actions title={a.name} actions={agentActions(a)}>
    <View
      role="button"
      testID={`agent-card-${a.name}`}
      onPress={() => go({ kind: "agent", id: a.id, section: "overview" })}
      class="w-[320px] gap-3 rounded-lg border border-border bg-card p-4 hover:border-ring"
    >
      <View class="flex-row items-center gap-2">
        <Dot state={h().state} />
        <Text class="flex-1 text-base font-semibold text-card-foreground" style={{ numberOfLines: 1 }}>
          {a.name}
        </Text>
        <If when={h().role}>
          <Badge text={h().role ?? ""} tone={h().role === "editor" ? "info" : "muted"} />
        </If>
      </View>
      <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
        {a.url}
      </Text>
      <If
        when={h().state !== "down"}
        else={
          <Text class="text-sm text-danger-foreground" style={{ numberOfLines: 3 }}>
            {h().error ?? T.health.unreachable}
          </Text>
        }
      >
        <If when={s()} else={<Text class="text-sm text-muted-foreground">{T.health.checking}</Text>}>
          <View class="gap-1.5">
            <Row k={T.fleet.version} v={s()?.version ?? ""} />
            <Row k={T.fleet.uptime} v={fmtUptime(s()?.uptime_sec)} />
            <Row k={T.fleet.routes} v={T.fleet.routesValue(s()?.config.webhooks ?? 0, s()?.config.ingest_rules ?? 0, s()?.config.profiles ?? 0)} />
            <Row k={T.fleet.proxyClients} v={String(s()?.config.clients ?? 0)} />
          </View>
          <View class="flex-row flex-wrap gap-1.5">
            <If when={(s()?.deliveries.dead ?? 0) > 0}>
              <Badge text={T.fleet.dead(s()?.deliveries.dead ?? 0)} tone="bad" />
            </If>
            <If when={(s()?.deliveries.pending ?? 0) + (s()?.deliveries.failed ?? 0) > 0}>
              <Badge text={T.fleet.waiting((s()?.deliveries.pending ?? 0) + (s()?.deliveries.failed ?? 0))} tone="warn" />
            </If>
            <If when={Object.keys(s()?.config.errors ?? {}).length > 0}>
              <Badge text={T.fleet.configErrorsBadge(Object.keys(s()?.config.errors ?? {}).length)} tone="bad" />
            </If>
            <If when={(s()?.deployment ?? []).some((n) => n.level === "warn")}>
              <Badge text={T.fleet.warnings((s()?.deployment ?? []).filter((n) => n.level === "warn").length)} tone="warn" />
            </If>
          </View>
        </If>
      </If>
      <Text class="text-xs text-muted-foreground">{T.fleet.checked(fmtAgo(h().checkedAt))}</Text>
    </View>
    </Actions>
  );
}

function Row(props: { k: string; v: string }) {
  return (
    <View class="flex-row gap-2">
      <Text class="w-24 text-xs text-muted-foreground">{props.k}</Text>
      <Text class="flex-1 text-xs text-card-foreground" style={{ numberOfLines: 1 }}>
        {props.v}
      </Text>
    </View>
  );
}
