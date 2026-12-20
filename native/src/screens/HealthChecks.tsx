// The agent's own health checks (GET /api/health): each listener's /livez
// and /readyz probed from inside the agent, and the database. Shown on the
// Status screen on every platform.
import { Text, View } from "nsh";
import type { HealthReport } from "../api";
import { T } from "../constants";
import { failingChecks, healthOf } from "../store";
import { Badge, Card, copy } from "../ui";

type Line = { key: string; name: string; where: string; ok: boolean; state: string; ms: number; error?: string };

export function checkLines(c: HealthReport): Line[] {
  return [
    ...c.listeners.map((l) => ({
      key: l.name,
      name: T.checks.names[l.name] ?? l.name,
      where: l.url + (l.tls ? " (TLS)" : ""),
      ok: l.live && l.ready,
      state: !l.live ? T.checks.down : !l.ready ? T.checks.notReady : T.checks.ok,
      ms: l.ms,
      error: l.error,
    })),
    {
      key: "database",
      name: T.checks.names.database,
      where: T.checks.sqlite,
      ok: c.database.ok,
      state: c.database.ok ? T.checks.ok : T.checks.down,
      ms: c.database.ms,
      error: c.database.error,
    },
    ...(c.integrations ?? []).map((i) => ({
      key: `integration-${i.id}`,
      name: T.checks.integration(i.id),
      where: i.type,
      ok: !i.checked || i.ok,
      state: !i.checked ? T.checks.notChecked : i.ok ? T.checks.ok : T.checks.failingOne,
      ms: i.ms,
      error: i.checked ? i.error : undefined,
    })),
  ];
}

/** "All 4 checks pass" or "1 of 4 failing". */
export function checksSummary(c: HealthReport): string {
  const lines = checkLines(c);
  const bad = lines.filter((l) => !l.ok).length;
  return bad ? T.checks.failing(bad, lines.length) : T.checks.allPass(lines.length);
}

export function HealthChecks(props: { agentId: string }) {
  const h = () => healthOf(props.agentId);
  const c = () => h().checks;
  return (
    <Card
      title={T.checks.title}
      right={c() ? <Badge text={checksSummary(c()!)} tone={failingChecks(h()).length ? "bad" : "ok"} /> : undefined}
    >
      <If when={c() !== null} else={<Text class="text-sm text-muted-foreground">{T.checks.unsupported}</Text>}>
        <If when={c()} else={<Text class="text-sm text-muted-foreground">{T.health.checking}</Text>}>
          <View testID="health-checks" class="gap-2.5">
            <If when={c()?.draining}>
              <Text class="text-sm font-medium text-warning-foreground">{T.checks.draining}</Text>
            </If>
            {(c() ? checkLines(c()!) : []).map((l) => (
              <View testID={`check-${l.key}`} accessibilityLabel={`${l.name}: ${l.state}`} class="flex-row items-start gap-3 border-b border-border pb-2.5">
                <View class={`mt-1 h-2.5 w-2.5 rounded-full ${l.ok ? "bg-success-icon" : "bg-destructive"}`} />
                <View class="flex-1 gap-0.5">
                  <Text class="text-sm font-medium text-foreground">{l.name}</Text>
                  <Text role="button" onPress={() => void copy(l.where, T.checks.names[l.key] ?? l.key)} class="font-mono text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                    {l.where}
                  </Text>
                  {l.error ? <Text class="text-xs text-danger-foreground">{l.error}</Text> : null}
                </View>
                <View class="items-end gap-1">
                  <Badge text={l.state} tone={l.ok ? "ok" : "bad"} />
                  <Text class="text-xs text-muted-foreground">{T.checks.ms(l.ms)}</Text>
                </View>
              </View>
            ))}
            <Text class="text-xs text-muted-foreground">{T.checks.how}</Text>
          </View>
        </If>
      </If>
    </Card>
  );
}
