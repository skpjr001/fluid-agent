// Alerts & integrations: where the agent sends alerts. The channel types,
// their form fields and the alert types all come from the agent (GET
// /api/integrations/types), so a new channel or alert type shows up here
// without a new app. Each integration is a file in the agent's dynamic
// directory; editors add, edit, check, test and delete them.
import { signal, Text, View } from "nsh";
import { type Agent, type AlertInfo, type AlertsView, api, type ChannelType, type Integration, type IntegrationHealth, type Step } from "../api";
import { attempt, loader } from "../load";
import { type FormField, MASK, T } from "../constants";
import { canEdit, check, healthOf } from "../store";
import { Badge, Btn, Card, Code, confirm, Empty, ErrorBox, Field, flash, fmtAgo, fmtTime, KV, Modal, PageHeader, Segmented, type Tone } from "../ui";
import { FormInput, getPath, prune, setPath } from "./Resources";

const L = T.alerts;
type Item = Record<string, unknown>;
type Meta = { types: ChannelType[]; alerts: AlertInfo[] };

const severityTone: Record<string, Tone> = { critical: "bad", warning: "warn", info: "info", ok: "ok" };
const statusTone: Record<string, Tone> = { sent: "ok", failed: "bad", pending: "warn", dropped: "muted" };

/** Whether an integration sends alert `a`: its switch, or the alert's default. */
const sends = (it: Integration, a: AlertInfo) => (it.alerts && a.type in it.alerts ? it.alerts[a.type] : a.default);

export function Alerts(props: { agent: Agent }) {
  const a = props.agent;
  const meta = loader(() => api.integrationTypes(a));
  const list = loader(() => api.integrations(a));
  const settings = loader(() => api.alerts(a));
  const history = loader(() => api.alertHistory(a));
  const editing = signal<{ type: string; item: Integration | null } | null>(null);
  const choosing = signal(false);
  const editingSettings = signal(false);
  const testing = signal<{ id: string; config?: unknown } | null>(null);
  const checked = signal<{ id: string; steps: Step[] } | null>(null);
  const reload = () => {
    void list.reload();
    void settings.reload();
    void history.reload();
    void check(a);
  };
  const health = (id: string): IntegrationHealth | undefined => healthOf(a.id).checks?.integrations?.find((x) => x.id === id);
  const typeOf = (t: string) => meta.data()?.types.find((x) => x.type === t);
  const add = () => {
    const types = meta.data()?.types ?? [];
    if (types.length === 1) editing.set({ type: types[0].type, item: null });
    else choosing.set(true);
  };
  const runCheck = async (id: string) => {
    let res: IntegrationHealth | undefined;
    if (await attempt(async () => (res = await api.checkIntegration(a, id)), (m) => flash(m, "bad"))) {
      checked.set({ id, steps: res!.steps ?? [] });
      void check(a);
    }
  };
  const remove = async (id: string) => {
    if (!(await confirm(L.deleteTitle(id), L.deleteText))) return;
    if (await attempt(() => api.deleteIntegration(a, id), (m) => flash(m, "bad"))) {
      flash(L.deleted(id));
      reload();
    }
  };

  return (
    <View class="gap-4">
      <PageHeader
        title={L.title}
        subtitle={L.subtitle}
        right={
          <>
            <If when={canEdit(a.id) && settings.data()}>
              <Btn label={L.settings} onPress={() => editingSettings.set(true)} testID="alerts-settings-edit" />
            </If>
            <If when={canEdit(a.id) && meta.data()}>
              <Btn label={L.add} variant="primary" onPress={add} testID="integration-add" />
            </If>
            <Btn label={T.common.refresh} onPress={reload} />
          </>
        }
      />
      <If when={meta.error() || list.error()}>
        <ErrorBox text={meta.error() || list.error()} />
      </If>
      <If when={settings.data()?.settings.disabled}>
        <ErrorBox tone="warn" text={L.off} testID="alerts-off" />
      </If>
      <Card title={L.integrations}>
        <If when={(list.data()?.items.length ?? 0) > 0} else={<Empty text={L.none} />}>
          <View class="gap-3">
            {(list.data()?.items ?? []).map((it) => {
              const h = health(it.id);
              const [state, tone]: [string, Tone] = it.disabled
                ? [L.disabledBadge, "muted"]
                : !h?.checked
                  ? [L.notChecked, "muted"]
                  : h.ok
                    ? [L.connected, "ok"]
                    : [L.failing, "bad"];
              const on = (meta.data()?.alerts ?? []).filter((x) => sends(it, x)).map((x) => x.label);
              return (
                <View testID={`integration-${it.id}`} class="gap-2 border-b border-border pb-3">
                  <View class="flex-row flex-wrap items-center gap-2">
                    <Text class="font-mono text-sm font-semibold text-foreground">{it.id}</Text>
                    <Text class="text-sm text-muted-foreground">{typeOf(it.type)?.label ?? it.type}</Text>
                    <Badge text={state} tone={tone} />
                    <View class="flex-1" />
                    <Text class="text-xs text-muted-foreground">{h?.last_sent_at ? L.lastSent(fmtAgo(Date.parse(h.last_sent_at))) : L.neverSent}</Text>
                  </View>
                  {it.description ? <Text class="text-sm text-foreground">{it.description}</Text> : null}
                  <Text class="text-xs text-muted-foreground">{on.length ? on.join(" · ") : L.noAlerts}</Text>
                  {h?.checked && !h.ok && h.error ? <Text class="text-xs text-danger-foreground">{h.error}</Text> : null}
                  {h?.last_error ? <Text class="text-xs text-warning-foreground">{h.last_error}</Text> : null}
                  <View class="flex-row flex-wrap gap-2">
                    <Btn small label={L.check} onPress={() => void runCheck(it.id)} testID={`integration-check-${it.id}`} />
                    <If when={canEdit(a.id)}>
                      <Btn small label={T.common.edit} onPress={() => editing.set({ type: it.type, item: it })} testID={`integration-edit-${it.id}`} />
                      <Btn small label={L.test} onPress={() => testing.set({ id: it.id })} testID={`integration-test-${it.id}`} />
                      <Btn small label={T.common.delete} variant="ghost" onPress={() => void remove(it.id)} testID={`integration-delete-${it.id}`} />
                    </If>
                  </View>
                </View>
              );
            })}
          </View>
        </If>
      </Card>
      <If when={settings.data()}>
        <Card title={L.settings}>
          <KV
            rows={[
              [L.agentName, settings.data()!.agent_name],
              [L.cooldown, settings.data()!.cooldown],
              [L.title, settings.data()!.settings.disabled ? L.switchedOff : L.on],
            ]}
          />
          <Text class="text-xs text-muted-foreground">{L.settingsHelp}</Text>
        </Card>
      </If>
      <Card title={L.recent}>
        <If when={(history.data()?.items.length ?? 0) > 0} else={<Text class="text-sm text-muted-foreground">{L.noRecent}</Text>}>
          <View testID="alert-history" class="gap-2">
            {(history.data()?.items ?? []).map((r) => (
              <View class="flex-row flex-wrap items-center gap-2 border-b border-border pb-2">
                <Badge text={L.status[r.status] ?? r.status} tone={statusTone[r.status] ?? "muted"} />
                <View class="h-2 w-2 rounded-full" />
                <Text class="flex-1 text-sm text-foreground">{r.title}</Text>
                <Text class="font-mono text-xs text-muted-foreground">{r.integration}</Text>
                <Badge text={r.severity} tone={severityTone[r.severity] ?? "muted"} />
                <Text class="text-xs text-muted-foreground">{fmtTime(r.created_at)}</Text>
                {r.last_error ? <Text class="w-full text-xs text-danger-foreground">{r.last_error}</Text> : null}
              </View>
            ))}
          </View>
        </If>
      </Card>

      <If when={choosing()}>
        <Modal open title={L.add} onClose={() => choosing.set(false)} width={420} footer={<Btn label={T.common.cancel} onPress={() => choosing.set(false)} />}>
          <Text class="text-sm text-foreground">{L.chooseType}</Text>
          {(meta.data()?.types ?? []).map((t) => (
            <Btn label={t.label} onPress={() => { choosing.set(false); editing.set({ type: t.type, item: null }); }} testID={`integration-type-${t.type}`} />
          ))}
        </Modal>
      </If>
      <If when={editing() && meta.data()}>
        <IntegrationEditor
          agent={a}
          meta={meta.data()!}
          type={editing()!.type}
          item={editing()!.item}
          cooldown={settings.data()?.cooldown ?? ""}
          onTest={(id, config) => testing.set({ id, config })}
          onClose={() => editing.set(null)}
          onSaved={() => {
            editing.set(null);
            reload();
          }}
        />
      </If>
      <If when={testing()}>
        <TestDialog agent={a} id={testing()!.id} config={testing()!.config} email={(list.data()?.items.find((x) => x.id === testing()!.id)?.type ?? "smtp") === "smtp"} onClose={() => { testing.set(null); void history.reload(); }} />
      </If>
      <If when={checked()}>
        <Modal open title={L.checkTitle(checked()!.id)} onClose={() => checked.set(null)} width={560} footer={<Btn label={T.common.close} variant="primary" onPress={() => checked.set(null)} testID="check-close" />}>
          <Steps steps={checked()!.steps} />
        </Modal>
      </If>
      <If when={editingSettings() && settings.data()}>
        <SettingsEditor agent={a} view={settings.data()!} onClose={() => editingSettings.set(false)} onSaved={() => { editingSettings.set(false); reload(); }} />
      </If>
    </View>
  );
}

/** Each stage of a check or test: connect, tls, auth, rcpt, data. */
function Steps(props: { steps: Step[] }) {
  return (
    <View testID="steps" class="gap-2">
      {props.steps.map((s) => (
        <View testID={`step-${s.name}`} class="flex-row items-start gap-2 border-b border-border pb-2">
          <Badge text={s.ok ? "ok" : "failed"} tone={s.ok ? "ok" : "bad"} />
          <View class="flex-1 gap-0.5">
            <Text class="text-sm font-medium text-foreground">{s.name}</Text>
            {s.detail ? <Text class="font-mono text-xs text-muted-foreground">{s.detail}</Text> : null}
            {s.error ? <Text class="text-xs text-danger-foreground">{s.error}</Text> : null}
          </View>
          <Text class="text-xs text-muted-foreground">{T.checks.ms(s.ms)}</Text>
        </View>
      ))}
    </View>
  );
}

function TestDialog(props: { agent: Agent; id: string; config?: unknown; email: boolean; onClose: () => void }) {
  const to = signal("");
  const busy = signal(false);
  const result = signal<{ ok: boolean; steps: Step[] } | null>(null);
  const error = signal("");
  const send = async () => {
    busy.set(true);
    error.set("");
    result.set(null);
    let r: { ok: boolean; steps: Step[] } | undefined;
    if (await attempt(async () => (r = await api.testIntegration(props.agent, props.id, to().trim() || undefined, props.config)), (m) => error.set(m))) result.set(r!);
    busy.set(false);
  };
  return (
    <Modal
      open
      title={props.config ? L.testTitleUnsaved : L.testTitle}
      onClose={props.onClose}
      width={560}
      footer={
        <>
          <View class="flex-1" />
          <Btn label={T.common.close} onPress={props.onClose} />
          <Btn label={L.test} variant="primary" onPress={send} busy={busy()} testID="test-send" />
        </>
      }
    >
      <If when={props.email} else={<Text class="text-sm text-foreground">{L.testAllEndpoints}</Text>}>
        <Field label={L.testTo} help={L.testToHelp} placeholder={L.testToPlaceholder} value={to()} onChange={to.set} testID="test-to" />
      </If>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={result()}>
        <ErrorBox tone={result()?.ok ? "ok" : "bad"} text={result()?.ok ? L.testSent : L.testFailed} testID="test-result" />
        <Steps steps={result()?.steps ?? []} />
      </If>
    </Modal>
  );
}

/** The form is built from the type's fields and the alert catalog the agent serves. */
function IntegrationEditor(props: {
  agent: Agent;
  meta: Meta;
  type: string;
  item: Integration | null;
  cooldown: string;
  onTest: (id: string, config: unknown) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = props.meta.types.find((x) => x.type === props.type)!;
  const original = props.item;
  const isNew = !original;
  const start = JSON.parse(JSON.stringify(original ?? t.template)) as Item;
  for (const k of ["created_at", "updated_at", "$schema"]) delete start[k];
  start.type = props.type;
  const al: Record<string, boolean> = { ...((start.alerts as Record<string, boolean> | undefined) ?? {}) };
  for (const x of props.meta.alerts) if (!(x.type in al)) al[x.type] = x.default;
  start.alerts = al;
  const obj = signal<Item>(start);
  const tab = signal<"form" | "json">("form");
  const json = signal("");
  const error = signal("");
  const valid = signal(false);
  const busy = signal(false);
  const set = (k: string, v: unknown) => {
    const o = JSON.parse(JSON.stringify(obj())) as Item;
    setPath(o, k, v);
    obj.set(o);
  };
  // prune() drops false: the alert switches are kept as set, or "off" would fall back to the default (on)
  const clean = (): Item => ({ ...((prune(obj()) as Item | undefined) ?? {}), alerts: { ...(obj().alerts as Record<string, boolean>) } });
  const fields: (FormField & { group: string; endpoints?: boolean })[] = t.fields.map((f) => ({
    k: f.key,
    label: f.label,
    type: f.type === "duration" || f.type === "endpoints" ? "text" : f.type,
    endpoints: f.type === "endpoints",
    help: f.help,
    placeholder: f.placeholder,
    options: (f.options ?? []).map((o) => [o, o] as [string, string]),
    group: f.group,
  }));
  const groups = [...new Set(fields.map((f) => f.group))];
  const showTab = (x: "form" | "json") => {
    error.set("");
    if (x === "json") json.set(JSON.stringify(clean(), null, 2));
    else {
      try {
        obj.set(JSON.parse(json() || "{}") as Item);
      } catch (e) {
        error.set(T.resources.notJson(String(e)));
        return;
      }
    }
    tab.set(x);
  };
  const payload = (): Item | null => {
    if (tab() !== "json") return clean();
    try {
      return JSON.parse(json()) as Item;
    } catch (e) {
      error.set(T.resources.notJson(String(e)));
      return null;
    }
  };
  const run = async (check: boolean) => {
    error.set("");
    valid.set(false);
    const p = payload();
    if (!p) return;
    busy.set(true);
    const ok = await attempt(() => api.saveIntegration(props.agent, p, isNew ? null : original!.id, check), (m) => error.set(m));
    busy.set(false);
    if (!ok) return;
    if (check) valid.set(true);
    else {
      flash(isNew ? L.created(String(p.id ?? "")) : L.saved(original!.id));
      props.onSaved();
    }
  };
  const test = () => {
    if (isNew) {
      error.set(L.saveFirst);
      return;
    }
    const p = payload();
    if (p) props.onTest(original!.id, p);
  };
  const field = (f: FormField & { endpoints?: boolean }) =>
    f.endpoints ? (
      <Endpoints label={f.label} help={f.help} value={(getPath(obj(), f.k) as Endpoint[] | undefined) ?? []} onChange={(v) => set(f.k, v)} />
    ) : (
      <FormInput f={f} value={getPath(obj(), f.k)} disabled={!!f.create && !isNew} onChange={(v) => set(f.k, v)} />
    );
  return (
    <Modal
      open
      title={isNew ? L.addTitle(t.label) : L.editTitle(t.label, original!.id)}
      onClose={props.onClose}
      width={760}
      footer={
        <>
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.validate.label} onPress={() => void run(true)} disabled={busy()} testID="integration-validate" />
          <If when={!isNew}>
            <Btn label={L.test} onPress={test} disabled={busy()} testID="integration-editor-test" />
          </If>
          <Btn label={isNew ? T.resources.create : T.common.save} variant="primary" onPress={() => void run(false)} busy={busy()} testID="integration-save" />
        </>
      }
    >
      <Segmented
        value={tab()}
        onChange={showTab}
        options={[
          { value: "form", label: T.resources.form },
          { value: "json", label: T.resources.json },
        ]}
      />
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={valid()}>
        <ErrorBox tone="ok" text={T.validate.ok} testID="integration-valid" />
      </If>
      <If
        when={tab() === "json"}
        else={
          <View class="gap-5">
            <View class="gap-3">
              <Text class="text-sm font-semibold text-foreground">{L.integration}</Text>
              {field({ k: "id", label: L.name, type: "text", placeholder: L.namePlaceholder, create: true })}
              {field({ k: "description", label: L.description, type: "text" })}
              {field({ k: "disabled", label: L.disabled, type: "bool" })}
              {field({ k: "cooldown", label: L.integrationCooldown, type: "text", help: L.integrationCooldownHelp(props.cooldown) })}
            </View>
            {groups.map((g) => (
              <View class="gap-3">
                <Text class="text-sm font-semibold text-foreground">{g}</Text>
                {fields.filter((f) => f.group === g).map(field)}
              </View>
            ))}
            <View class="gap-3">
              <Text class="text-sm font-semibold text-foreground">{L.alertsToSend}</Text>
              {props.meta.alerts.map((x) => (
                <View class="gap-0.5">
                  {field({ k: `alerts.${x.type}`, label: x.label, type: "bool" })}
                  <Text class="text-xs text-muted-foreground">{x.description}</Text>
                </View>
              ))}
            </View>
          </View>
        }
      >
        <Code text={json()} copy={false} />
        <Field label={T.resources.json} value={json()} onChange={json.set} multiline rows={22} mono testID="integration-json" />
      </If>
    </Modal>
  );
}

function SettingsEditor(props: { agent: Agent; view: AlertsView; onClose: () => void; onSaved: () => void }) {
  const name = signal(props.view.settings.agent_name ?? "");
  const cooldown = signal(props.view.settings.cooldown ?? "");
  const off = signal(!!props.view.settings.disabled);
  const error = signal("");
  const valid = signal(false);
  const busy = signal(false);
  const body = () => ({ ...(name().trim() ? { agent_name: name().trim() } : {}), ...(cooldown().trim() ? { cooldown: cooldown().trim() } : {}), ...(off() ? { disabled: true } : {}) });
  const run = async (check: boolean) => {
    error.set("");
    valid.set(false);
    busy.set(true);
    const ok = await attempt(() => api.putAlerts(props.agent, body(), check), (m) => error.set(m));
    busy.set(false);
    if (!ok) return;
    if (check) valid.set(true);
    else {
      flash(L.settingsSaved);
      props.onSaved();
    }
  };
  return (
    <Modal
      open
      title={L.settings}
      onClose={props.onClose}
      width={520}
      footer={
        <>
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.validate.label} onPress={() => void run(true)} disabled={busy()} testID="alerts-settings-validate" />
          <Btn label={T.common.save} variant="primary" onPress={() => void run(false)} busy={busy()} testID="alerts-settings-save" />
        </>
      }
    >
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={valid()}>
        <ErrorBox tone="ok" text={T.validate.ok} testID="alerts-settings-valid" />
      </If>
      <Field label={L.agentName} help={L.agentNameHelp} placeholder={props.view.agent_name} value={name()} onChange={name.set} testID="alerts-agent-name" />
      <Field label={L.cooldown} help={L.cooldownHelp} placeholder={props.view.default_cooldown} value={cooldown()} onChange={cooldown.set} testID="alerts-cooldown" />
      <FormInput f={{ k: "disabled", label: L.allOff, type: "bool" }} value={off()} disabled={false} onChange={(v) => off.set(!!v)} />
    </Modal>
  );
}

type Endpoint = { url: string; authorization?: string };
const textSignal = (v: string) => signal(v);
type Row = { url: ReturnType<typeof textSignal>; auth: ReturnType<typeof textSignal>; stored: boolean };

/** Many URLs, each with an optional Authorization header. A stored header
 * comes back masked and is kept unless a new one is typed. Rows are created
 * once (and on add/remove), so typing never rebuilds the fields. */
function Endpoints(props: { label: string; help?: string; value: Endpoint[]; onChange: (v: Endpoint[]) => void }) {
  const row = (e: Endpoint): Row => ({ url: textSignal(e.url), auth: textSignal(e.authorization === MASK ? "" : (e.authorization ?? "")), stored: e.authorization === MASK });
  const rows = signal<Row[]>((props.value.length ? props.value : [{ url: "" }]).map(row));
  const emit = () =>
    props.onChange(
      rows()
        .filter((r) => r.url().trim())
        .map((r) => {
          const auth = r.auth().trim() || (r.stored ? MASK : "");
          return auth ? { url: r.url().trim(), authorization: auth } : { url: r.url().trim() };
        }),
    );
  return (
    <View class="gap-2">
      <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text>
      {rows().map((r, i) => (
        <View testID={`endpoint-${i}`} class="gap-1.5 border-b border-border pb-2">
          <Field label={L.endpointUrl(i + 1)} placeholder={L.endpointUrlPlaceholder} value={r.url()} onChange={(x) => { r.url.set(x); emit(); }} mono testID={`endpoint-url-${i}`} />
          <Field
            label={L.endpointAuth}
            masked
            placeholder={r.stored ? L.endpointAuthKept : L.endpointAuthPlaceholder}
            value={r.auth()}
            onChange={(x) => { r.auth.set(x); emit(); }}
            testID={`endpoint-auth-${i}`}
          />
          <View class="flex-row">
            <Btn small variant="ghost" label={L.removeEndpoint} onPress={() => { rows.set(rows().filter((x) => x !== r)); emit(); }} testID={`endpoint-remove-${i}`} />
          </View>
        </View>
      ))}
      <View class="flex-row">
        <Btn small label={L.addEndpoint} onPress={() => rows.set([...rows(), row({ url: "" })])} testID="endpoint-add" />
      </View>
      {props.help ? <Text class="text-xs text-muted-foreground">{props.help}</Text> : null}
    </View>
  );
}
