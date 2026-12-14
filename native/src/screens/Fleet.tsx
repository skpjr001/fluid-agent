// Every agent at a glance: reachable or not, version, uptime, deliveries
// waiting or dead, configuration errors.
import { Text, View } from "nsh";
import type { Agent } from "../api";
import { agents, checkAll, editing, healthOf, view } from "../store";
import { Badge, Btn, Dot, Empty, fmtAgo, fmtUptime, PageHeader, plural, Stat } from "../ui";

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
        title="All agents"
        subtitle={plural(agents().length, "agent")}
        right={
          <View class="flex-row gap-2">
            <Btn label="Refresh" onPress={() => void checkAll()} testID="fleet-refresh" />
            <Btn label="Add agent" variant="primary" onPress={() => editing.set({ mode: "add" })} testID="fleet-add" />
          </View>
        }
      />
      <If
        when={agents().length > 0}
        else={
          <Empty text="No agents yet. Add one with its console URL and an admin token from its admin.json.">
            <Btn label="Add agent" variant="primary" onPress={() => editing.set({ mode: "add" })} />
          </Empty>
        }
      >
        <View class="flex-row flex-wrap gap-3">
          <Stat label="Reachable" value={`${totals().up} / ${agents().length}`} tone={totals().down ? "warn" : "ok"} />
          <Stat label="Unreachable" value={totals().down} tone={totals().down ? "bad" : "muted"} />
          <Stat label="Dead deliveries" value={totals().dead} tone={totals().dead ? "bad" : "muted"} />
          <Stat label="Waiting deliveries" value={totals().pending} tone={totals().pending ? "warn" : "muted"} />
          <Stat label="Config errors" value={totals().errors} tone={totals().errors ? "bad" : "muted"} />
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
    <View
      role="button"
      testID={`agent-card-${a.name}`}
      onPress={() => view.set({ kind: "agent", id: a.id, section: "overview" })}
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
          <Text class="text-sm text-red-600 dark:text-red-400" style={{ numberOfLines: 3 }}>
            {h().error ?? "unreachable"}
          </Text>
        }
      >
        <If when={s()} else={<Text class="text-sm text-muted-foreground">Checking…</Text>}>
          <View class="gap-1.5">
            <Row k="Version" v={s()?.version ?? ""} />
            <Row k="Uptime" v={fmtUptime(s()?.uptime_sec)} />
            <Row k="Routes" v={`${s()?.config.webhooks ?? 0} webhooks · ${s()?.config.ingest_rules ?? 0} ingest · ${s()?.config.profiles ?? 0} profiles`} />
            <Row k="Proxy clients" v={String(s()?.config.clients ?? 0)} />
          </View>
          <View class="flex-row flex-wrap gap-1.5">
            <If when={(s()?.deliveries.dead ?? 0) > 0}>
              <Badge text={`${s()?.deliveries.dead} dead`} tone="bad" />
            </If>
            <If when={(s()?.deliveries.pending ?? 0) + (s()?.deliveries.failed ?? 0) > 0}>
              <Badge text={`${(s()?.deliveries.pending ?? 0) + (s()?.deliveries.failed ?? 0)} waiting`} tone="warn" />
            </If>
            <If when={Object.keys(s()?.config.errors ?? {}).length > 0}>
              <Badge text={`${Object.keys(s()?.config.errors ?? {}).length} config errors`} tone="bad" />
            </If>
            <If when={(s()?.deployment ?? []).some((n) => n.level === "warn")}>
              <Badge text={`${(s()?.deployment ?? []).filter((n) => n.level === "warn").length} warnings`} tone="warn" />
            </If>
          </View>
        </If>
      </If>
      <Text class="text-xs text-muted-foreground">checked {fmtAgo(h().checkedAt)}</Text>
    </View>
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
