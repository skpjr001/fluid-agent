// Webhooks, ingest rules and forward profiles: listed, and edited as JSON
// (the agent validates every save against its schema).
import { signal, Text, View } from "nsh";
import { type Agent, api, RESOURCE_ID, type ResourceKind } from "../api";
import { attempt, loader } from "../load";
import { T, TEMPLATES } from "../constants";
import { canEdit } from "../store";
import { type Action, Actions, Badge, Btn, Chevron, Code, confirm, copy, copyAction, listBox, rowBox, Empty, ErrorBox, Field, flash, jsonAction, Modal, openAction, PageHeader, ShareButton, shareActions } from "../ui";

const META: Record<ResourceKind, { title: string; singular: string; subtitle: string; template: Record<string, unknown> }> = {
  webhooks: { ...T.resources.webhooks, template: TEMPLATES.webhooks },
  ingest: { ...T.resources.ingest, template: TEMPLATES.ingest },
  profiles: { ...T.resources.profiles, template: TEMPLATES.profiles },
};

const strip = (o: Record<string, unknown>) => {
  const c = { ...o };
  delete c.$schema;
  return c;
};

export function Resources(props: { agent: Agent; kind: ResourceKind }) {
  const a = props.agent;
  const m = META[props.kind];
  const idKey = RESOURCE_ID[props.kind];
  const list = loader(() => api.list(a, props.kind));
  const editingItem = signal<{ id: string | null; text: string } | null>(null);
  const editor = () => canEdit(a.id);

  const open = (item: Record<string, unknown> | null) =>
    editingItem.set({ id: item ? String(item[idKey]) : null, text: JSON.stringify(strip(item ?? m.template), null, 2) });

  return (
    <View class="gap-4">
      <PageHeader
        title={m.title}
        subtitle={m.subtitle}
        right={
          <View class="flex-row gap-2">
            <If when={editor()}>
              <Btn label={T.resources.add(m.singular)} variant="primary" onPress={() => open(null)} testID={`new-${props.kind}`} />
            </If>
            <Btn label={T.common.refresh} onPress={() => void list.reload()} />
          </View>
        }
      />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.length === 0}>
        <Empty text={T.resources.none(m.title)} />
      </If>
      <View class={listBox()}>
        {(list.data() ?? []).map((item) => (
          <Actions title={T.resources.item(m.singular, String(item[idKey]))} actions={itemActions(item, idKey, m.singular)}>
          <View role="button" onPress={() => open(item)} class={`flex-row items-center gap-3 ${rowBox()}`}>
          <View class="flex-1 gap-1.5">
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm font-semibold text-foreground">{String(item[idKey])}</Text>
              {item.disabled ? <Badge text={T.resources.disabled} tone="warn" /> : null}
              {item.async ? <Badge text={T.resources.async} tone="info" /> : null}
              {Array.isArray(item.allowed_ips) && item.allowed_ips.length ? <Badge text={T.resources.ipRules(item.allowed_ips.length)} /> : <Badge text={T.resources.defaultIps} />}
            </View>
            <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
              {summary(item)}
            </Text>
          </View>
          <Chevron />
          </View>
          </Actions>
        ))}
      </View>
      <If when={editingItem()}>
        <Editor
          agent={a}
          kind={props.kind}
          id={editingItem()!.id}
          initial={editingItem()!.text}
          readOnly={!editor()}
          onClose={() => editingItem.set(null)}
          onSaved={() => {
            editingItem.set(null);
            void list.reload();
          }}
        />
      </If>
    </View>
  );
}

/** A row's menu: its id, its target or base URL, the whole item as JSON. */
function itemActions(item: Record<string, unknown>, idKey: string, singular: string): Action[] {
  const w = T.resources.what;
  const out: Action[] = [copyAction(String(item[idKey]), w.id, T.resources.copyId(singular))];
  const url = typeof item.target === "string" ? item.target : typeof item.base_url === "string" ? item.base_url : undefined;
  if (url) out.push(copyAction(url, w.url), openAction(url));
  if (Array.isArray(item.targets) && item.targets.length) out.push(copyAction(item.targets.join("\n"), w.targets));
  out.push(jsonAction(strip(item), `${singular[0].toUpperCase()}${singular.slice(1)}`));
  out.push(...shareActions({ title: T.resources.item(singular, String(item[idKey])), text: JSON.stringify(strip(item), null, 2) }));
  return out;
}

function summary(item: Record<string, unknown>): string {
  const parts: string[] = [];
  if (item.target) parts.push(`→ ${item.target}`);
  if (Array.isArray(item.mirrors) && item.mirrors.length) parts.push(T.resources.mirrors(item.mirrors.length));
  if (Array.isArray(item.targets)) parts.push(`→ ${item.targets.join(", ")}`);
  if (item.match) parts.push(T.resources.match(JSON.stringify(item.match)));
  if (item.base_url) parts.push(String(item.base_url));
  if (item.description) parts.push(String(item.description));
  return parts.join(" · ");
}

function Editor(props: {
  agent: Agent;
  kind: ResourceKind;
  id: string | null;
  initial: string;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const m = META[props.kind];
  const text = signal(props.initial);
  const error = signal("");
  const busy = signal(false);

  const save = async () => {
    let obj: unknown;
    try {
      obj = JSON.parse(text());
    } catch (e) {
      error.set(T.resources.notJson(String(e)));
      return;
    }
    busy.set(true);
    error.set("");
    const ok = await attempt(
      () => (props.id ? api.update(props.agent, props.kind, props.id, obj) : api.create(props.agent, props.kind, obj)),
      (msg) => error.set(msg),
    );
    busy.set(false);
    if (ok) {
      flash(props.id ? T.resources.saved(m.singular, props.id) : T.resources.created(m.singular));
      props.onSaved();
    }
  };

  const remove = async () => {
    if (!props.id) return;
    if (!(await confirm(T.resources.confirmDelete(m.singular, props.id), T.resources.confirmDeleteText))) return;
    if (await attempt(() => api.remove(props.agent, props.kind, props.id!), (msg) => error.set(msg))) {
      flash(T.resources.deleted(m.singular, props.id!));
      props.onSaved();
    }
  };

  return (
    <Modal
      open
      title={props.id ? T.resources.item(m.singular, props.id) : T.resources.add(m.singular)}
      onClose={props.onClose}
      width={760}
      footer={
        props.readOnly ? (
          <>
            <Btn label={T.common.copyJson} onPress={() => void copy(text(), T.copy.json)} testID="resource-copy" />
            <ShareButton title={props.id ? T.resources.item(m.singular, props.id) : m.singular} text={text()} />
            <View class="flex-1" />
            <Btn label={T.common.close} onPress={props.onClose} />
          </>
        ) : (
          <>
            <Btn label={T.common.copyJson} onPress={() => void copy(text(), T.copy.json)} testID="resource-copy" />
            {props.id ? <Btn label={T.common.delete} variant="danger" onPress={remove} testID="resource-delete" /> : null}
            <View class="flex-1" />
            <Btn label={T.common.cancel} onPress={props.onClose} />
            <Btn label={T.common.save} variant="primary" onPress={save} busy={busy()} testID="resource-save" />
          </>
        )
      }
    >
      <If when={props.readOnly} else={<Field value={text()} onChange={text.set} multiline mono rows={20} testID="resource-json" />}>
        <Text class="text-xs text-muted-foreground">{T.common.readOnly}</Text>
        <Code text={text()} what={T.copy.json} copy={false} />
      </If>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
    </Modal>
  );
}
