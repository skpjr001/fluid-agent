// Webhooks, ingest rules and forward profiles: the console's resource pages.
// A list on the list API (filters, sort, pages, CSV), a detail (properties,
// related activity, the file), and an editor with the console's Form and
// JSON tabs (the agent validates every save against its schema).
import { signal, Text, View } from "nsh";
import { Switch } from "nsh/base";
import { type Agent, api, RESOURCE_ID, type ResourceKind } from "../api";
import { attempt, loader } from "../load";
import { type FormField, MASK, RESOURCE_FIELDS, T, TEMPLATES } from "../constants";
import { type Col, ListBar, listState, Pager } from "../list";
import { canEdit, go, type Preset, type Section, takePreset } from "../store";
import { type Action, Actions, Badge, Btn, Chevron, Choice, Code, compact, confirm, copy, copyAction, Empty, ErrorBox, Field, flash, fmtTime, jsonAction, KV, listBox, Modal, openAction, openLink, PageHeader, rowBox, Segmented, ShareButton, shareActions } from "../ui";

type Item = Record<string, unknown>;
const R = T.resources;

const statusFilter: [string, string][] = [
  ["active", R.active],
  ["disabled", R.disabled],
];
const timeCols: Col[] = [
  { key: "created_at", label: R.created_, time: true, sort: true, filter: "time" },
  { key: "updated_at", label: R.updated_, time: true, sort: true, filter: "time" },
];
export const RESOURCE_COLS: Record<ResourceKind, Col[]> = {
  webhooks: [
    { key: "id", label: R.id, sort: true, filter: "text" },
    { key: "status", label: R.status, sort: true, filter: statusFilter },
    { key: "mode", label: R.mode, sort: true, filter: [["sync", R.sync], ["async", R.async]] },
    { key: "target", label: R.target, sort: true, filter: "text" },
    { key: "mirrors", label: R.mirrorsCol, num: true, sort: true, filter: "num" },
    { key: "allowed_ips", label: R.allowedIps, sort: true, filter: "text" },
    { key: "auth", label: R.inboundAuth, sort: true, filter: "text" },
    { key: "description", label: R.description, sort: true, filter: "text" },
    ...timeCols,
  ],
  ingest: [
    { key: "id", label: R.id, sort: true, filter: "text" },
    { key: "status", label: R.status, sort: true, filter: statusFilter },
    { key: "priority", label: R.priority, num: true, sort: true, filter: "num" },
    { key: "match", label: R.match, sort: true, filter: "text" },
    { key: "vendor", label: R.vendor, sort: true, filter: "text" },
    { key: "event_type", label: R.eventType, sort: true, filter: "text" },
    { key: "targets", label: R.targetsCol, num: true, sort: true, filter: "num" },
    { key: "allowed_ips", label: R.allowedIps, sort: true, filter: "text" },
    { key: "auth", label: R.inboundAuth, sort: true, filter: "text" },
    ...timeCols,
  ],
  profiles: [
    { key: "name", label: R.name, sort: true, filter: "text" },
    { key: "base_url", label: R.baseUrl, sort: true, filter: "text" },
    { key: "headers", label: R.headers, sort: true, filter: "text" },
    { key: "clients", label: R.clients, sort: true, filter: "text" },
    { key: "allowed_methods", label: R.methods, sort: true, filter: "text" },
    ...timeCols,
  ],
};

const META: Record<ResourceKind, { title: string; singular: string; subtitle: string; template: Item; schema: string }> = {
  webhooks: { ...R.webhooks, template: TEMPLATES.webhooks, schema: "webhook" },
  ingest: { ...R.ingest, template: TEMPLATES.ingest, schema: "ingest" },
  profiles: { ...R.profiles, template: TEMPLATES.profiles, schema: "profile" },
};

/** Where a resource's "View activity" goes (the console's related links). */
const RELATED: Record<ResourceKind, (id: string) => [Section, Preset]> = {
  webhooks: (id) => ["deliveries", { f: { route: `=${id}` } }],
  ingest: (id) => ["events", { f: { route: `=${id}` } }],
  profiles: (id) => ["logs", { f: { kind: "=forward", route: `=${id}` } }],
};

const strip = (o: Item) => {
  const c = { ...o };
  for (const k of ["$schema", "created_at", "updated_at"]) delete c[k];
  return c;
};

export function Resources(props: { agent: Agent; kind: ResourceKind }) {
  const a = props.agent;
  const m = META[props.kind];
  const idKey = RESOURCE_ID[props.kind];
  const p = takePreset(a.id, props.kind);
  const st = listState({ cols: RESOURCE_COLS[props.kind], defaultSort: `${idKey}:asc`, pageSize: 25, initial: p?.f });
  const list = loader(() => api.list(a, props.kind, st.query()));
  st.onChange(() => void list.reload());
  const shown = signal<Item | null>(null);
  const editing = signal<{ item: Item | null } | null>(null);
  if (p?.open) void attempt(async () => shown.set(await api.get(a, props.kind, p.open!)), (msg) => flash(msg, "bad"));
  const reload = () => void list.reload();

  return (
    <View class="gap-4">
      <PageHeader
        title={m.title}
        subtitle={m.subtitle}
        right={
          <>
            <If when={canEdit(a.id)}>
              <Btn label={R.add(m.singular)} variant="primary" onPress={() => editing.set({ item: null })} testID={`new-${props.kind}`} />
            </If>
            <Btn label={T.common.refresh} onPress={reload} />
          </>
        }
      />
      <ListBar agent={a} list={props.kind} state={st} name={props.kind} total={list.data()?.total} />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text={st.changed() ? T.list.noMatch : R.none(m.title)} />
      </If>
      <View class={listBox()}>
        {(list.data()?.items ?? []).map((item) => (
          <Actions title={R.item(m.singular, String(item[idKey]))} actions={itemActions(item, idKey, m.singular)}>
            <View role="button" testID={`res-${String(item[idKey])}`} onPress={() => shown.set(item)} class={`flex-row items-center gap-3 ${rowBox()}`}>
              <View class="flex-1 gap-1.5">
                <View class="flex-row flex-wrap items-center gap-2">
                  <Text class="text-sm font-semibold text-foreground">{String(item[idKey])}</Text>
                  {props.kind !== "profiles" ? <Badge text={item.disabled ? R.disabled : R.active} tone={item.disabled ? "muted" : "ok"} /> : null}
                  {props.kind === "webhooks" ? <Badge text={item.async ? R.async : R.sync} tone={item.async ? "info" : "muted"} /> : null}
                  {props.kind !== "profiles" ? <Senders item={item} /> : null}
                  {authParts(item).map((x) => (
                    <Badge text={x} tone="ok" />
                  ))}
                </View>
                <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                  {summary(item)}
                </Text>
              </View>
              <If when={!compact()}>
                <Text class="text-xs text-muted-foreground">{fmtTime(item.updated_at as string | undefined)}</Text>
              </If>
              <Chevron />
            </View>
          </Actions>
        ))}
      </View>
      <If when={list.data()}>
        <Pager state={st} total={list.data()!.total} />
      </If>
      <If when={shown()}>
        <Detail
          agent={a}
          kind={props.kind}
          item={shown()!}
          onClose={() => shown.set(null)}
          onEdit={() => {
            editing.set({ item: shown() });
            shown.set(null);
          }}
          onDeleted={() => {
            shown.set(null);
            reload();
          }}
        />
      </If>
      <If when={editing()}>
        <Editor
          agent={a}
          kind={props.kind}
          item={editing()!.item}
          onClose={() => editing.set(null)}
          onSaved={() => {
            editing.set(null);
            reload();
          }}
        />
      </If>
    </View>
  );
}

const senders = (o: Item) => [...((o.allowed_ips as string[] | undefined) ?? []), ...((o.source_cidrs as string[] | undefined) ?? [])];
function Senders(props: { item: Item }) {
  const l = senders(props.item);
  if (!l.length) return <Badge text={R.privateOnly} tone="warn" />;
  if (l.includes("*")) return <Badge text={R.anyone} tone={props.item.auth ? "muted" : "bad"} />;
  return <Badge text={l.length > 2 ? `${l.slice(0, 2).join(", ")} +${l.length - 2}` : l.join(", ")} />;
}
const authParts = (o: Item) => {
  const x = (o.auth ?? {}) as Item;
  return ["token", "basic", "hmac"].filter((k) => x[k]);
};

function summary(item: Item): string {
  const parts: string[] = [];
  if (item.target) parts.push(`→ ${item.target}`);
  if (Array.isArray(item.mirrors) && item.mirrors.length) parts.push(R.mirrors(item.mirrors.length));
  if (item.match) {
    const mt = item.match as { type?: string; value?: string };
    parts.push(`${mt.type} ${mt.value}`);
  }
  if (Array.isArray(item.targets)) parts.push(`→ ${item.targets.join(", ")}`);
  if (item.base_url) parts.push(String(item.base_url));
  if (item.headers && typeof item.headers === "object") parts.push(Object.keys(item.headers).join(", ") || R.noAuth);
  if (item.description) parts.push(String(item.description));
  return parts.join(" · ");
}

/** A row's menu: its id, its target or base URL, the whole item as JSON. */
function itemActions(item: Item, idKey: string, singular: string): Action[] {
  const w = R.what;
  const out: Action[] = [copyAction(String(item[idKey]), w.id, R.copyId(singular))];
  const url = typeof item.target === "string" ? item.target : typeof item.base_url === "string" ? item.base_url : undefined;
  if (url) out.push(copyAction(url, w.url), openAction(url));
  if (Array.isArray(item.targets) && item.targets.length) out.push(copyAction(item.targets.join("\n"), w.targets));
  out.push(jsonAction(strip(item), `${singular[0].toUpperCase()}${singular.slice(1)}`));
  out.push(...shareActions({ title: R.item(singular, String(item[idKey])), text: JSON.stringify(strip(item), null, 2) }));
  return out;
}

/** The detail's properties, as the console lists them. */
function detailRows(kind: ResourceKind, o: Item): [string, string | undefined][] {
  const list = (k: string) => ((o[k] as string[] | undefined) ?? []).join("\n");
  const ips = senders(o).join("\n") || R.privateOnlyLong;
  const auth = authParts(o).join(", ") || R.noAuth;
  const secs = (n: unknown) => (n ? R.seconds(Number(n)) : R.byDefault);
  const desc: [string, string | undefined] = [R.description, (o.description as string) || undefined];
  if (kind === "webhooks")
    return [
      [R.publicPath, `/hooks/${o.id}`],
      [R.target, String(o.target ?? "")],
      [R.mirrorsCol, list("mirrors") || undefined],
      [R.mode, o.async ? R.modeAsync : R.modeSync],
      [R.methods, ((o.methods as string[] | undefined) ?? []).join(", ")],
      [R.allowedIps, ips],
      [R.inboundAuth, auth],
      [R.targetAuth, ((o.target_auth as Item | undefined)?.type as string | undefined) ?? R.noAuth],
      [R.retries, o.max_retries !== undefined ? String(o.max_retries) : undefined],
      [R.timeout, secs(o.timeout_sec)],
      desc,
    ];
  if (kind === "ingest") {
    const mt = (o.match ?? {}) as Item;
    const rs = (o.response ?? {}) as Item;
    return [
      [R.match, `${mt.type ?? ""} ${mt.value ?? ""}`],
      [R.priority, String(o.priority ?? 0)],
      [R.vendor, (o.vendor as string) || undefined],
      [R.eventType, (o.event_type as string) || undefined],
      [R.targetsCol, list("targets")],
      [R.ack, rs.status ? `${rs.status} ${rs.content_type ?? ""}` : undefined],
      [R.ackBody, (rs.body as string) || undefined],
      [R.allowedIps, ips],
      [R.inboundAuth, auth],
      [R.retries, o.max_retries !== undefined ? String(o.max_retries) : undefined],
      desc,
    ];
  }
  return [
    [R.baseUrl, String(o.base_url ?? "")],
    [R.headers, Object.keys((o.headers as Item | undefined) ?? {}).join(", ") || R.noAuth],
    [R.clients, ((o.clients as string[] | undefined) ?? []).join(", ") || R.all],
    [R.methods, ((o.allowed_methods as string[] | undefined) ?? []).join(", ") || R.any],
    [R.timeout, secs(o.timeout_sec)],
    desc,
  ];
}

function Detail(props: { agent: Agent; kind: ResourceKind; item: Item; onClose: () => void; onEdit: () => void; onDeleted: () => void }) {
  const m = META[props.kind];
  const item = props.item; // kept: the dialog outlives the selection while it closes
  const id = String(item[RESOURCE_ID[props.kind]]);
  const json = JSON.stringify(item, null, 2);
  const remove = async () => {
    if (!(await confirm(R.confirmDelete(m.singular, id), R.confirmDeleteText))) return;
    if (await attempt(() => api.remove(props.agent, props.kind, id), (msg) => flash(msg, "bad"))) {
      flash(R.deleted(m.singular, id));
      props.onDeleted();
    }
  };
  const activity = () => {
    const [section, p] = RELATED[props.kind](id);
    props.onClose();
    go({ kind: "agent", id: props.agent.id, section }, p);
  };
  return (
    <Modal
      open
      title={R.item(m.singular, id)}
      onClose={props.onClose}
      width={760}
      footer={
        <>
          <If when={canEdit(props.agent.id)}>
            <Btn label={R.edit} variant="primary" onPress={props.onEdit} testID="resource-edit" />
          </If>
          <Btn label={R.viewActivity} onPress={activity} testID="resource-activity" />
          <Btn label={T.common.copyJson} onPress={() => void copy(json, T.copy.json)} testID="resource-copy" />
          <ShareButton title={R.item(m.singular, id)} text={json} />
          <View class="flex-1" />
          <If when={canEdit(props.agent.id)}>
            <Btn label={T.common.delete} variant="danger" onPress={remove} testID="resource-delete" />
          </If>
        </>
      }
    >
      <View class="flex-row flex-wrap items-center gap-2">
        {props.kind !== "profiles" ? <Badge text={item.disabled ? R.disabled : R.active} tone={item.disabled ? "muted" : "ok"} /> : null}
        {item.created_at ? <Text class="text-xs text-muted-foreground">{R.stamps(fmtTime(item.created_at as string), fmtTime(item.updated_at as string | undefined))}</Text> : null}
      </View>
      <KV rows={detailRows(props.kind, item)} />
      <If when={props.kind === "profiles"}>
        <Code title={R.usage} what={R.what.usage} text={R.curl(id)} testID="profile-usage" />
      </If>
      <Code title={R.file} what={T.copy.json} text={json} testID="resource-file" />
    </Modal>
  );
}

// ---------------------------------------------------------------- the editor

export const getPath = (o: Item, path: string): unknown => path.split(".").reduce<unknown>((a, k) => (a == null ? undefined : (a as Item)[k]), o);
export function setPath(o: Item, path: string, v: unknown) {
  const ks = path.split(".");
  let cur = o;
  for (const k of ks.slice(0, -1)) {
    if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {};
    cur = cur[k] as Item;
  }
  cur[ks[ks.length - 1]] = v;
}
/** Drops empty strings, lists, objects and false, so unset fields mean "default" (as the console). */
export function prune(v: unknown): unknown {
  if (Array.isArray(v)) return v.length ? v : undefined;
  if (v && typeof v === "object") {
    const out: Item = {};
    for (const [k, x] of Object.entries(v)) {
      const p = prune(x);
      if (p !== undefined) out[k] = p;
    }
    return Object.keys(out).length ? out : undefined;
  }
  if (v === "" || v === false || v === null || (typeof v === "number" && isNaN(v))) return undefined;
  return v;
}

function Editor(props: { agent: Agent; kind: ResourceKind; item: Item | null; onClose: () => void; onSaved: () => void }) {
  const m = META[props.kind];
  const idKey = RESOURCE_ID[props.kind];
  const original = props.item; // kept: the dialog outlives the selection while it closes
  const isNew = !original;
  const obj = signal<Item>(strip(JSON.parse(JSON.stringify(original ?? m.template)) as Item));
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
  const showTab = (t: "form" | "json") => {
    error.set("");
    if (t === "json") json.set(JSON.stringify(prune(obj()) ?? {}, null, 2));
    else {
      try {
        obj.set(JSON.parse(json() || "{}") as Item);
      } catch (e) {
        error.set(R.notJson(String(e)));
        return;
      }
    }
    tab.set(t);
  };
  const payloadOf = (): Item | null => {
    if (tab() !== "json") return (prune(obj()) as Item | undefined) ?? {};
    try {
      return JSON.parse(json()) as Item;
    } catch (e) {
      error.set(R.notJson(String(e)));
      return null;
    }
  };
  const send = (payload: Item, check: boolean) =>
    isNew ? api.create(props.agent, props.kind, payload, check) : api.update(props.agent, props.kind, String(original![idKey]), payload, check);
  /** Runs the save's checks on the agent without saving (?dry_run). */
  const validate = async () => {
    error.set("");
    valid.set(false);
    const payload = payloadOf();
    if (!payload) return;
    busy.set(true);
    valid.set(await attempt(() => send(payload, true), (msg) => error.set(msg)));
    busy.set(false);
  };
  const save = async () => {
    error.set("");
    valid.set(false);
    const payload = payloadOf();
    if (!payload) return;
    busy.set(true);
    const id = String(payload[idKey] ?? original?.[idKey] ?? "");
    const ok = await attempt(() => send(payload, false), (msg) => error.set(msg));
    busy.set(false);
    if (ok) {
      flash(isNew ? R.created(m.singular, id) : R.saved(m.singular, id));
      props.onSaved();
    }
  };
  return (
    <Modal
      open
      title={isNew ? R.add(m.singular) : R.editTitle(m.singular, String(original![idKey]))}
      onClose={props.onClose}
      width={760}
      footer={
        <>
          <Btn label={R.schema} small variant="ghost" onPress={() => void openLink(`${props.agent.url.replace(/\/$/, "")}/api/schema/${m.schema}.schema.json`)} testID="resource-schema" />
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.validate.label} onPress={validate} disabled={busy()} testID="resource-validate" />
          <Btn label={isNew ? R.create : T.common.save} variant="primary" onPress={save} busy={busy()} testID="resource-save" />
        </>
      }
    >
      <Segmented
        value={tab()}
        onChange={showTab}
        options={[
          { value: "form", label: R.form },
          { value: "json", label: R.json },
        ]}
      />
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={valid()}>
        <ErrorBox tone="ok" text={T.validate.ok} testID="resource-valid" />
      </If>
      <If
        when={tab() === "json"}
        else={
          <View class="gap-5">
            {RESOURCE_FIELDS[props.kind].map((g) => (
              <View class="gap-3">
                <Text class="text-sm font-semibold text-foreground">{g.legend}</Text>
                {g.fields.map((f) => (
                  <FormInput f={f} value={getPath(obj(), f.k)} disabled={!!f.create && !isNew} onChange={(v) => set(f.k, v)} />
                ))}
              </View>
            ))}
          </View>
        }
      >
        <Field value={json()} onChange={json.set} multiline mono rows={20} help={R.jsonHelp} testID="resource-json" />
      </If>
    </Modal>
  );
}

/** One form field, as the console's fieldInput. */
export function FormInput(props: { f: FormField; value: unknown; disabled: boolean; onChange: (v: unknown) => void }) {
  const f = props.f;
  const v = props.value;
  const id = `field-${f.k}`;
  switch (f.type) {
    case "bool":
      return (
        <Switch
          testID={id}
          checked={!!v}
          onChange={({ checked }) => props.onChange(checked)}
          class="w-full flex-row items-center gap-2"
          trackClass="h-5 w-9 rounded-full bg-muted checked:bg-primary"
          thumbClass="m-0.5 h-4 w-4 rounded-full bg-background checked:translate-x-4"
        >
          <Text class="flex-1 text-sm text-foreground">{f.label}</Text>
        </Switch>
      );
    case "select":
      return (
        <View class="gap-1.5">
          <Text class="text-xs font-medium text-muted-foreground">{f.label}</Text>
          <Choice testID={id} items={(f.options ?? []).map(([value, title]) => ({ value, title }))} value={String(v ?? "")} onChange={(value) => props.onChange(value)} />
        </View>
      );
    case "number":
      return <Field label={f.label} help={f.help} value={v === undefined || v === "" ? "" : String(v)} onChange={(x) => props.onChange(x.trim() === "" ? "" : Number(x))} testID={id} />;
    case "list":
      return (
        <Field
          label={f.label}
          help={f.help}
          multiline
          rows={3}
          mono
          value={((v as string[] | undefined) ?? []).join("\n")}
          onChange={(x) =>
            props.onChange(
              x
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
          testID={id}
        />
      );
    case "kv":
      return (
        <Field
          label={f.label}
          help={f.help}
          multiline
          rows={3}
          mono
          value={Object.entries((v as Record<string, string> | undefined) ?? {})
            .map(([k, x]) => `${k}: ${x}`)
            .join("\n")}
          onChange={(x) => {
            const out: Record<string, string> = {};
            for (const line of x.split("\n")) {
              const i = line.indexOf(":");
              if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
            }
            props.onChange(out);
          }}
          testID={id}
        />
      );
    case "textarea":
      return <Field label={f.label} help={f.help} multiline rows={3} value={String(v ?? "")} onChange={props.onChange} testID={id} />;
    case "secret":
      return (
        <Field
          label={f.label}
          help={v === MASK ? R.secretKept : f.help}
          masked
          value={v === MASK ? "" : String(v ?? "")}
          placeholder={v === MASK ? R.unchanged : ""}
          onChange={(x) => props.onChange(x === "" && v === MASK ? MASK : x)}
          testID={id}
        />
      );
    default:
      return props.disabled ? (
        <KV rows={[[f.label, String(v ?? "")]]} />
      ) : (
        <Field label={f.label} help={f.help} placeholder={f.placeholder} value={String(v ?? "")} onChange={props.onChange} testID={id} />
      );
  }
}
