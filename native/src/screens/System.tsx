// The agent's status: version, listeners, configuration errors, deployment
// notes, and a reload of the dynamic config.
import { signal, Text, View } from "nsh";
import { type Agent, api, normalizeUrl, type Status } from "../api";
import { attempt } from "../load";
import { T } from "../constants";
import { canEdit, check, healthOf } from "../store";
import { HealthChecks } from "./HealthChecks";
import { Actions, Btn, Card, copy, copyAction, ErrorBox, flash, fmtBytes, fmtTime, fmtUptime, KV, NoteRow, PageHeader, ShareButton } from "../ui";

export function System(props: { agent: Agent }) {
  const a = props.agent;
  const s = () => healthOf(a.id).status;
  const busy = signal(false);
  const reload = async () => {
    busy.set(true);
    let errors = 0;
    if (await attempt(async () => (errors = Object.keys((await api.reload(a)).errors ?? {}).length), (m) => flash(m, "bad"))) {
      flash(errors ? T.status.reloadedErrors(errors) : T.status.reloaded, errors ? "warn" : "ok");
      void check(a);
    }
    busy.set(false);
  };
  const errors = () => Object.entries(s()?.config.errors ?? {});
  return (
    <View class="gap-4">
      <PageHeader
        title={T.status.title}
        subtitle={a.url}
        right={
          <>
            <If when={canEdit(a.id)}>
              <Btn label={T.status.reload} onPress={reload} busy={busy()} testID="reload" />
            </If>
            <Btn label={T.common.refresh} onPress={() => void check(a)} />
            <If when={s()}>
              <Btn label={T.status.copy} onPress={() => void copy(JSON.stringify(s(), null, 2), T.status.what.status)} testID="status-copy" />
              <ShareButton title={T.status.shareTitle(a.name)} text={statusText(a.name, a.url, s()!)} />
            </If>
          </>
        }
      />
      <If when={healthOf(a.id).state === "down"}>
        <ErrorBox text={healthOf(a.id).error ?? T.health.unreachable} />
      </If>
      <If when={s()}>
        <HealthChecks agent={a} />
        <Card title={T.status.configErrors}>
          <If when={errors().length > 0} else={<Text class="text-sm text-muted-foreground">{T.status.noErrors}</Text>}>
            {errors().map(([file, err]) => (
              <Actions title={file} actions={[copyAction(`${file}: ${err}`, T.status.what.error), copyAction(file, T.status.what.file)]}>
              <View class="gap-0.5 border-b border-border pb-2">
                <Text class="font-mono text-xs text-foreground">{file}</Text>
                <Text class="text-sm text-danger-foreground">{err}</Text>
              </View>
              </Actions>
            ))}
          </If>
        </Card>
        <Card title={T.status.agent}>
          <KV
            rows={[
              [T.status.version, s()?.version],
              [T.status.started, T.status.startedValue(fmtTime(s()?.started_at), fmtUptime(s()?.uptime_sec))],
              [T.status.proxy, s()?.listeners.proxy, "copy"],
              [T.status.webhooks, s()?.listeners.webhook, "copy"],
              [T.status.console, s()?.listeners.admin, "copy"],
              [T.status.dynamicConfig, s()?.config.dir, "copy"],
              [T.status.loaded, fmtTime(s()?.config.loaded_at)],
              [T.status.databaseFile, s()?.database.path, "copy"],
              [T.status.database, T.status.databaseValue(s()?.database.path ?? "", fmtBytes(s()?.database.size_bytes), s()?.database.retention_days ?? 0)],
              ...(s()?.env ? [[T.status.environment, s()!.env] as [string, string]] : []),
              // development only: the agent's OpenAPI document in Swagger UI
              ...(s()?.env === "development" ? [[T.status.apiDocs, normalizeUrl(a.url) + "/api/docs/", "open"] as [string, string, "open"]] : []),
              [
                T.status.tracing,
                s()?.telemetry?.endpoint
                  ? T.status.tracingTo(s()!.telemetry!.endpoint!, s()!.telemetry!.service_name ?? "", s()!.telemetry!.sample_ratio ?? 1)
                  : s()?.tracing
                    ? T.status.on
                    : T.status.off,
              ],
              ...(s()?.telemetry?.last_error
                ? [[T.status.exportFailed, T.status.exportFailedValue(fmtTime(s()!.telemetry!.last_error_at), s()!.telemetry!.last_error!)] as [string, string]]
                : []),
              [T.status.dropped, s()?.logs_dropped],
            ]}
          />
        </Card>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title={T.status.configuration} class="min-w-[320px] flex-1">
            <KV
              rows={[
                [T.status.cWebhooks, s()?.config.webhooks],
                [T.status.cIngest, s()?.config.ingest_rules],
                [T.status.cProfiles, s()?.config.profiles],
                [T.status.cClients, s()?.config.clients],
                [T.status.cHosts, s()?.config.allowed_hosts],
                [T.status.cAdmin, T.status.cAdminValue],
              ]}
            />
          </Card>
          <Card title={T.status.runtime} class="min-w-[320px] flex-1">
            <KV
              rows={[
                [T.status.tunnels, s()?.active_tunnels],
                [T.status.deliveries, Object.entries(s()?.deliveries ?? {}).map(([k, v]) => `${k} ${v}`).join(" · ")],
                [T.status.signedInAs, `${healthOf(a.id).principal ?? ""} (${healthOf(a.id).role ?? ""})`],
                [T.status.runsIn, s()?.environment.container ? T.status.inContainer(s()!.environment.container) : s()?.environment.systemd ? T.status.hostSystemd : T.status.host],
              ]}
            />
          </Card>
        </View>
        <Card title={T.status.notes}>
          {["error", "warn", "info"].flatMap((lv) => (s()?.deployment ?? []).filter((n) => n.level === lv)).map((n) => (
            <NoteRow level={n.level} text={`[${n.topic}] ${n.message}`} />
          ))}
        </Card>
        <Text class="text-xs text-muted-foreground">{T.status.metricsNote}</Text>
      </If>
    </View>
  );
}

/** The status as plain text, to share or paste into a ticket. */
function statusText(name: string, url: string, s: Status): string {
  const errs = Object.entries(s.config.errors ?? {});
  return [
    `${name} (${url})`,
    `fluid-agent ${s.version}, up ${fmtUptime(s.uptime_sec)}`,
    `deliveries: ${s.deliveries.pending} pending, ${s.deliveries.failed} retrying, ${s.deliveries.dead} dead`,
    errs.length ? `config errors:\n${errs.map(([f, e]) => `  ${f}: ${e}`).join("\n")}` : "config: every file loaded",
    ...(s.deployment ?? []).filter((n) => n.level !== "info").map((n) => `${n.level}: [${n.topic}] ${n.message}`),
  ].join("\n");
}
