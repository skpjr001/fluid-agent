// The agent's status: version, listeners, configuration errors, deployment
// notes, and a reload of the dynamic config.
import { signal, Text, View } from "nsh";
import { type Agent, api } from "../api";
import { attempt } from "../load";
import { canEdit, check, healthOf } from "../store";
import { Btn, Card, ErrorBox, flash, fmtBytes, fmtTime, fmtUptime, KV, NoteRow, PageHeader } from "../ui";

export function System(props: { agent: Agent }) {
  const a = props.agent;
  const s = () => healthOf(a.id).status;
  const busy = signal(false);
  const reload = async () => {
    busy.set(true);
    let errors = 0;
    if (await attempt(async () => (errors = Object.keys((await api.reload(a)).errors ?? {}).length), (m) => flash(m, "bad"))) {
      flash(errors ? `Reloaded with ${errors} errors` : "Configuration reloaded", errors ? "warn" : "ok");
      void check(a);
    }
    busy.set(false);
  };
  const errors = () => Object.entries(s()?.config.errors ?? {});
  return (
    <View class="gap-4">
      <PageHeader
        title="Status"
        subtitle={a.url}
        right={
          <View class="flex-row gap-2">
            <If when={canEdit(a.id)}>
              <Btn label="Reload config" onPress={reload} busy={busy()} testID="reload" />
            </If>
            <Btn label="Refresh" onPress={() => void check(a)} />
          </View>
        }
      />
      <If when={healthOf(a.id).state === "down"}>
        <ErrorBox text={healthOf(a.id).error ?? "unreachable"} />
      </If>
      <If when={s()}>
        <Card title="Configuration errors">
          <If when={errors().length > 0} else={<Text class="text-sm text-muted-foreground">None: every file loaded.</Text>}>
            {errors().map(([file, err]) => (
              <View class="gap-0.5 border-b border-border pb-2">
                <Text class="font-mono text-xs text-foreground">{file}</Text>
                <Text class="text-sm text-red-600 dark:text-red-400">{err}</Text>
              </View>
            ))}
          </If>
        </Card>
        <Card title="Agent">
          <KV
            rows={[
              ["Version", s()?.version],
              ["Started", `${fmtTime(s()?.started_at)} (up ${fmtUptime(s()?.uptime_sec)})`],
              ["Proxy", s()?.listeners.proxy],
              ["Webhooks", s()?.listeners.webhook],
              ["Console", s()?.listeners.admin],
              ["Dynamic config", s()?.config.dir],
              ["Loaded", fmtTime(s()?.config.loaded_at)],
              ["Database", `${s()?.database.path} (${fmtBytes(s()?.database.size_bytes)}, ${s()?.database.retention_days} days kept)`],
              ["Tracing", s()?.tracing ? "on" : "off"],
              ["Log rows dropped", s()?.logs_dropped],
            ]}
          />
        </Card>
        <Card title="Deployment notes">
          {(s()?.deployment ?? []).map((n) => (
            <NoteRow level={n.level} text={`[${n.topic}] ${n.message}`} />
          ))}
        </Card>
      </If>
    </View>
  );
}
