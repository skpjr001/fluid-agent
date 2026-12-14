// Webhooks, ingest rules and forward profiles: listed, and edited as JSON
// (the agent validates every save against its schema).
import { signal, Text, View } from "nsh";
import { type Agent, api, RESOURCE_ID, type ResourceKind } from "../api";
import { attempt, loader } from "../load";
import { canEdit } from "../store";
import { Badge, Btn, Chevron, Code, confirm, listBox, rowBox, Empty, ErrorBox, Field, flash, Modal, PageHeader } from "../ui";

const META: Record<ResourceKind, { title: string; singular: string; subtitle: string; template: Record<string, unknown> }> = {
  webhooks: {
    title: "Webhooks",
    singular: "webhook",
    subtitle: "Relayed from /hooks/<id> to a target (sync, or stored and delivered with retries)",
    template: { id: "new-webhook", target: "http://app.internal:8000/webhooks/provider", async: true, allowed_ips: ["203.0.113.0/24"] },
  },
  ingest: {
    title: "Ingest rules",
    singular: "ingest rule",
    subtitle: "Callbacks matched by path and delivered to targets",
    template: { id: "new-rule", match: { type: "suffix", value: "/callbacks/provider" }, targets: ["http://app.internal:8000/callbacks"], allowed_ips: ["203.0.113.0/24"] },
  },
  profiles: {
    title: "Forward profiles",
    singular: "profile",
    subtitle: "Named upstreams for POST /forward; the agent adds their credentials",
    template: { name: "provider", base_url: "https://api.example.com/v1", headers: { Authorization: "Bearer CHANGE-ME" }, allowed_methods: ["GET", "POST"] },
  },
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
              <Btn label={`New ${m.singular}`} variant="primary" onPress={() => open(null)} testID={`new-${props.kind}`} />
            </If>
            <Btn label="Refresh" onPress={() => void list.reload()} />
          </View>
        }
      />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.length === 0}>
        <Empty text={`No ${m.title.toLowerCase()} on this agent.`} />
      </If>
      <View class={listBox()}>
        {(list.data() ?? []).map((item) => (
          <View role="button" onPress={() => open(item)} class={`flex-row items-center gap-3 ${rowBox()}`}>
          <View class="flex-1 gap-1.5">
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm font-semibold text-foreground">{String(item[idKey])}</Text>
              {item.disabled ? <Badge text="disabled" tone="warn" /> : null}
              {item.async ? <Badge text="async" tone="info" /> : null}
              {Array.isArray(item.allowed_ips) && item.allowed_ips.length ? <Badge text={`${item.allowed_ips.length} IP rules`} /> : <Badge text="default IPs" />}
            </View>
            <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
              {summary(item)}
            </Text>
          </View>
          <Chevron />
          </View>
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

function summary(item: Record<string, unknown>): string {
  const parts: string[] = [];
  if (item.target) parts.push(`→ ${item.target}`);
  if (Array.isArray(item.mirrors) && item.mirrors.length) parts.push(`+${item.mirrors.length} mirrors`);
  if (Array.isArray(item.targets)) parts.push(`→ ${item.targets.join(", ")}`);
  if (item.match) parts.push(`match ${JSON.stringify(item.match)}`);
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
      error.set(`Not valid JSON: ${String(e)}`);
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
      flash(props.id ? `Saved ${m.singular} ${props.id}` : `Created ${m.singular}`);
      props.onSaved();
    }
  };

  const remove = async () => {
    if (!props.id) return;
    if (!(await confirm(`Delete ${m.singular} ${props.id}?`, "Its file is removed from the agent's dynamic config. This cannot be undone."))) return;
    if (await attempt(() => api.remove(props.agent, props.kind, props.id!), (msg) => error.set(msg))) {
      flash(`Deleted ${m.singular} ${props.id}`);
      props.onSaved();
    }
  };

  return (
    <Modal
      open
      title={props.id ? `${m.singular} ${props.id}` : `New ${m.singular}`}
      onClose={props.onClose}
      width={760}
      footer={
        props.readOnly ? (
          <Btn label="Close" onPress={props.onClose} />
        ) : (
          <>
            {props.id ? <Btn label="Delete" variant="danger" onPress={remove} testID="resource-delete" /> : null}
            <View class="flex-1" />
            <Btn label="Cancel" onPress={props.onClose} />
            <Btn label="Save" variant="primary" onPress={save} busy={busy()} testID="resource-save" />
          </>
        )
      }
    >
      <If when={props.readOnly} else={<Field value={text()} onChange={text.set} multiline mono rows={20} testID="resource-json" />}>
        <Text class="text-xs text-muted-foreground">Read only: this agent's token is a viewer token.</Text>
        <Code text={text()} />
      </If>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
    </Modal>
  );
}
