// Who may call what: the console's Access page. Each webhook's and ingest
// rule's senders (a list on the list API), the proxy's allowlist (editable,
// with a reset to the restricted default), the console's (file only), a
// tester prefilled with this app's address, and the rule syntax.
import { signal, Text, View } from "nsh";
import { type Agent, type AccessTest, api, type AccessVerdict, type RouteAccess } from "../api";
import { attempt, loader } from "../load";
import { T } from "../constants";
import { type Col, ListBar, listState, Pager } from "../list";
import { canEdit, go } from "../store";
import { Actions, Badge, Btn, Card, Chevron, compact, copyAction, Empty, ErrorBox, Field, flash, fmtTime, KV, listBox, Modal, NoteRow, PageHeader, rowBox, type Tone } from "../ui";

const A = T.access;

export const routeCols: Col[] = [
  { key: "source", label: A.type, sort: true, filter: [["webhook", "webhook"], ["ingest", "ingest"]] },
  { key: "id", label: A.route, sort: true, filter: "text" },
  { key: "allowed_ips", label: A.whoCanCall, sort: true, filter: "text" },
  { key: "auth", label: A.authCol, sort: true, filter: [["required", A.required], ["none", A.none]] },
  { key: "status", label: A.statusCol, sort: true, filter: [["active", A.active], ["disabled", A.disabled]] },
  { key: "updated_at", label: A.updatedCol, time: true, sort: true, filter: "time" },
];

/** Who a list lets in: nobody, everyone, the restricted default or a restricted list. */
export function listStatus(l: string[], def: string[]): [string, Tone] {
  if (!l.length) return [A.nobody, "bad"];
  if (l.includes("*")) return [A.everyone, "bad"];
  const isDefault = l.length === def.length && l.every((x, i) => x === def[i]);
  return [isDefault ? A.restrictedDefault : A.restricted, "ok"];
}

export function Access(props: { agent: Agent }) {
  const a = props.agent;
  const view = loader(() => api.access(a));
  const st = listState({ cols: routeCols, defaultSort: "source:desc,id:asc", pageSize: 10 });
  const routes = loader(() => api.routes(a, st.query()));
  st.onChange(() => void routes.reload());
  const editing = signal(false);
  const reload = () => {
    void view.reload();
    void routes.reload();
  };
  const openRoute = (r: RouteAccess) => go({ kind: "agent", id: a.id, section: r.source === "webhook" ? "webhooks" : "ingest" }, { open: r.id });
  const v = () => view.data();

  return (
    <View class="gap-4">
      <PageHeader
        title={A.title}
        subtitle={A.subtitle}
        right={
          <>
            <If when={canEdit(a.id) && v()}>
              <Btn label={A.editProxy} variant="primary" onPress={() => editing.set(true)} testID="access-edit" />
            </If>
            <Btn label={T.common.refresh} onPress={reload} />
          </>
        }
      />
      <If when={view.error()}>
        <ErrorBox text={view.error()} />
      </If>
      <If when={v()}>
        {(v()?.notes ?? [])
          .filter((n) => n.level !== "info")
          .map((n) => (
            <NoteRow level={n.level} text={n.message} />
          ))}
        <NoteRow level="info" text={`${A.connectsFrom(v()!.client_ip)}. ${v()!.trusted_proxies.length ? A.viaTrusted(v()!.trusted_proxies.join(", ")) : A.noTrusted}`} />
      </If>

      <Text class="pt-1 text-base font-semibold text-foreground">{A.routes}</Text>
      <Text class="text-xs text-muted-foreground">{A.routesHelp}</Text>
      <ListBar agent={a} list="routes" state={st} name="route-access" total={routes.data()?.total} />
      <If when={routes.error()}>
        <ErrorBox text={routes.error()} />
      </If>
      <If when={routes.data() && routes.data()!.items.length === 0}>
        <Empty text={st.changed() ? T.list.noMatch : A.noRoutes} />
      </If>
      <View class={listBox()}>
        {(routes.data()?.items ?? []).map((r) => (
          <Actions title={A.routeLabel(r.source, r.id)} actions={[copyAction(r.id, A.what.route), copyAction(r.allowed_ips.join("\n"), A.what.ips)]}>
            <View role="button" testID={`route-${r.id}`} onPress={() => openRoute(r)} class={`flex-row flex-wrap items-center gap-x-3 gap-y-1 ${rowBox()}`}>
              <Badge text={r.source} />
              <Text class="w-40 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
                {r.id}
              </Text>
              <View class="min-w-[160px] flex-1 flex-row flex-wrap items-center gap-1.5">
                {r.default ? (
                  <Badge text={A.privateOnly} tone="warn" />
                ) : r.allowed_ips.includes("*") ? (
                  <Badge text={A.anyone} tone={r.auth ? "muted" : "bad"} />
                ) : (
                  <Text class="font-mono text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                    {r.allowed_ips.join(", ")}
                  </Text>
                )}
              </View>
              <Badge text={r.auth ? A.required : A.none} tone={r.auth ? "ok" : "muted"} />
              <Badge text={r.disabled ? A.disabled : A.active} tone={r.disabled ? "muted" : "ok"} />
              <If when={!compact()}>
                <Text class="text-xs text-muted-foreground">{fmtTime(r.updated_at)}</Text>
              </If>
              <Chevron />
            </View>
          </Actions>
        ))}
      </View>
      <If when={routes.data()}>
        <Pager state={st} total={routes.data()!.total} />
      </If>

      <If when={v()}>
        <View class="flex-row flex-wrap items-start gap-3">
          <ListCard title={A.proxyCard} what={A.proxyWhat} list={v()!.proxy} def={v()!.default} testID="access-proxy-list" />
          <ListCard title={A.consoleCard} what={A.consoleWhat} list={v()!.admin} def={v()!.default} note={A.fileOnly} testID="access-admin-list" />
        </View>
        <View class="flex-row flex-wrap items-start gap-3">
          <Tester agent={a} ip={v()!.client_ip} />
          <Card title={A.syntax} class="min-w-[320px] flex-1">
            <KV rows={A.syntaxRows(v()!.default.join(", "))} />
          </Card>
        </View>
      </If>
      <If when={editing() && v()}>
        <EditProxy
          agent={a}
          list={v()!.proxy}
          def={v()!.default}
          onClose={() => editing.set(false)}
          onSaved={() => {
            editing.set(false);
            reload();
          }}
        />
      </If>
    </View>
  );
}

function ListCard(props: { title: string; what: string; list: string[]; def: string[]; note?: string; testID?: string }) {
  const status = () => listStatus(props.list, props.def);
  return (
    <Card title={props.title} class="min-w-[320px] flex-1" right={<Badge text={status()[0]} tone={status()[1]} />}>
      <Text class="text-xs text-muted-foreground">{props.what}</Text>
      <View testID={props.testID} class="flex-row flex-wrap gap-1.5">
        {props.list.map((r) => (
          <View class="rounded border border-border bg-muted px-1.5 py-0.5">
            <Text class="font-mono text-xs text-foreground">{r}</Text>
          </View>
        ))}
      </View>
      <If when={props.list.length === 0}>
        <Text class="text-sm text-muted-foreground">{A.emptyList}</Text>
      </If>
      <If when={props.note}>
        <Text class="text-xs text-muted-foreground">{props.note ?? ""}</Text>
      </If>
    </Card>
  );
}

/** The console's tester: prefilled with this app's address and run at once. */
function Tester(props: { agent: Agent; ip: string }) {
  const ip = signal(props.ip);
  const verdict = signal<AccessTest | null>(null);
  const error = signal("");
  const test = async () => {
    error.set("");
    let r: AccessTest | undefined;
    if (await attempt(async () => (r = await api.testAccess(props.agent, ip().trim())), (m) => error.set(m))) verdict.set(r!);
  };
  if (props.ip) void test();
  return (
    <Card title={A.testCard} class="min-w-[320px] flex-1">
      <View class="flex-row items-end gap-2">
        <View class="max-w-[260px] flex-1">
          <Field value={ip()} onChange={ip.set} placeholder={A.ipPlaceholder} onSubmit={test} testID="access-ip" />
        </View>
        <Btn label={A.check} onPress={test} disabled={!ip().trim()} testID="access-test" />
      </View>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={verdict()}>
        <View testID="access-verdicts" class="gap-1.5">
          <Verdict label={A.proxyCard} v={verdict()!.proxy} />
          <Verdict label={A.consoleCard} v={verdict()!.admin} />
          {verdict()!.routes.map((r) => (
            <Verdict label={A.routeLabel(r.source ?? "", r.id ?? "")} v={r} />
          ))}
        </View>
      </If>
    </Card>
  );
}

function Verdict(props: { label: string; v: AccessVerdict }) {
  return (
    <View class="flex-row flex-wrap items-center gap-2">
      <Badge text={props.v.allowed ? A.allowed : A.refused} tone={props.v.allowed ? "ok" : "bad"} />
      <Text class="text-sm text-foreground">{props.label}</Text>
      {props.v.rule ? <Text class="font-mono text-xs text-muted-foreground">{A.by(props.v.rule)}</Text> : null}
    </View>
  );
}

function EditProxy(props: { agent: Agent; list: string[]; def: string[]; onClose: () => void; onSaved: () => void }) {
  const text = signal(props.list.join("\n"));
  const error = signal("");
  const valid = signal(false);
  const busy = signal(false);
  const validate = async () => {
    error.set("");
    valid.set(false);
    busy.set(true);
    valid.set(await attempt(() => api.putAccess(props.agent, lines(), true), (m) => error.set(m)));
    busy.set(false);
  };
  const save = async (list: string[]) => {
    error.set("");
    valid.set(false);
    busy.set(true);
    const ok = await attempt(() => api.putAccess(props.agent, list), (m) => error.set(m));
    busy.set(false);
    if (ok) {
      flash(A.saved);
      props.onSaved();
    }
  };
  const lines = () =>
    text()
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  return (
    <Modal
      open
      title={A.editProxy}
      onClose={props.onClose}
      width={560}
      footer={
        <>
          <Btn label={A.resetDefault} onPress={() => void save([...props.def])} testID="access-reset" />
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.validate.label} onPress={validate} disabled={busy()} testID="access-validate" />
          <Btn label={T.common.save} variant="primary" onPress={() => void save(lines())} busy={busy()} testID="access-save" />
        </>
      }
    >
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={valid()}>
        <ErrorBox tone="ok" text={T.validate.ok} testID="access-valid" />
      </If>
      <Field label={A.proxyCard} value={text()} onChange={text.set} multiline rows={8} mono help={A.proxyHelp} testID="access-proxy" />
      <Text class="text-xs text-muted-foreground">{A.proxyEditNote}</Text>
    </Modal>
  );
}
