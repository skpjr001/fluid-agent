// The console's Proxy & clients page: the destinations outbound traffic may
// reach (shown, and edited in a dialog), how to connect, and the clients
// (tokens for the proxy, /relay and /forward) as a list on the list API.
import { signal, Text, View } from "nsh";
import { Switch } from "nsh/base";
import { type Agent, api, type ProxyClient, type ProxyRules } from "../api";
import { attempt, loader } from "../load";
import { DEFAULT_PROXY_PORT, T } from "../constants";
import { type Col, ListBar, listState, Pager } from "../list";
import { canEdit, healthOf } from "../store";
import { Actions, Badge, Btn, Card, Code, compact, confirm, copyAction, Empty, ErrorBox, Field, flash, fmtTime, KV, Modal, PageHeader } from "../ui";

const lines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

export const clientCols: Col[] = [
  { key: "name", label: T.proxy.nameLabel, sort: true, filter: "text" },
  { key: "status", label: T.proxy.status, sort: true, filter: [["active", T.proxy.active], ["disabled", T.proxy.disabled]] },
  { key: "created_at", label: T.proxy.created_, time: true, sort: true, filter: "time" },
  { key: "updated_at", label: T.proxy.updated_, time: true, sort: true, filter: "time" },
];

export function Proxy(props: { agent: Agent }) {
  const a = props.agent;
  const editor = () => canEdit(a.id);
  const rules = loader(() => api.proxy(a));
  const st = listState({ cols: clientCols, defaultSort: "name:asc", pageSize: 25 });
  const clients = loader(() => api.clients(a, st.query()));
  st.onChange(() => void clients.reload());
  const newName = signal("");
  const creating = signal(false);
  const editingRules = signal(false);
  const secret = signal<{ title: string; client: ProxyClient } | null>(null);
  const error = signal("");
  const reload = () => {
    void rules.reload();
    void clients.reload();
  };

  const add = async () => {
    const name = newName().trim();
    if (!name) return;
    let c: ProxyClient | undefined;
    if (await attempt(async () => (c = await api.addClient(a, name)), (m) => error.set(m))) {
      newName.set("");
      error.set("");
      creating.set(false);
      secret.set({ title: T.proxy.created(name), client: c! });
      void clients.reload();
    }
  };
  const rotate = async (c: ProxyClient) => {
    if (!(await confirm(T.proxy.confirmRotate(c.name), T.proxy.confirmRotateText, T.proxy.rotate))) return;
    let n: ProxyClient | undefined;
    if (await attempt(async () => (n = await api.rotateClient(a, c.name)), (m) => flash(m, "bad"))) {
      secret.set({ title: T.proxy.newToken(c.name), client: n! });
      void clients.reload();
    }
  };
  const toggle = async (c: ProxyClient) => {
    if (await attempt(() => api.setClientDisabled(a, c.name, !c.disabled), (m) => flash(m, "bad"))) {
      flash(c.disabled ? T.proxy.enabled(c.name) : T.proxy.disabledNow(c.name));
      void clients.reload();
    }
  };
  const remove = async (c: ProxyClient) => {
    if (!(await confirm(T.proxy.confirmDelete(c.name), T.proxy.confirmDeleteText))) return;
    if (await attempt(() => api.deleteClient(a, c.name), (m) => flash(m, "bad"))) {
      flash(T.proxy.deleted(c.name));
      void clients.reload();
    }
  };
  const r = () => rules.data();

  return (
    <View class="gap-4">
      <PageHeader
        title={T.proxy.title}
        subtitle={T.proxy.subtitle}
        right={
          <>
            <If when={editor() && r()}>
              <Btn label={T.proxy.editRules} onPress={() => editingRules.set(true)} testID="rules-edit" />
              <Btn label={T.proxy.createClient} variant="primary" onPress={() => creating.set(true)} testID="client-create" />
            </If>
            <Btn label={T.common.refresh} onPress={reload} />
          </>
        }
      />
      <If when={rules.error()}>
        <ErrorBox text={rules.error()} />
      </If>
      <If when={r()}>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title={T.proxy.destinations} class="min-w-[320px] flex-1">
            <KV
              rows={[
                [T.proxy.hostsLabel, r()!.allowed_hosts.join("\n") || T.proxy.noneDenied],
                [T.proxy.portsLabel, r()!.allowed_ports.join(", ")],
                [T.proxy.privateAddresses, r()!.allow_private ? T.proxy.allowedLabel : T.proxy.blockedLabel],
                [T.proxy.privateAllowlist, r()!.private_allowlist.join(", ") || undefined],
              ]}
            />
          </Card>
          <Card title={T.proxy.howTo} class="min-w-[320px] flex-1">
            <Code text={T.proxy.howToText} what={T.proxy.what.howTo} testID="proxy-howto" />
          </Card>
        </View>
      </If>
      <Text class="pt-1 text-base font-semibold text-foreground">{T.proxy.clients}</Text>
      <ListBar agent={a} list="clients" state={st} name="proxy-clients" total={clients.data()?.total} />
      <If when={clients.error()}>
        <ErrorBox text={clients.error()} />
      </If>
      <If when={clients.data() && clients.data()!.items.length === 0}>
        <Empty text={st.changed() ? T.list.noMatch : T.proxy.noClients} />
      </If>
      <Card>
        {(clients.data()?.items ?? []).map((c) => (
          <ClientRow c={c} editor={editor()} onToggle={() => void toggle(c)} onRotate={() => void rotate(c)} onDelete={() => void remove(c)} />
        ))}
      </Card>
      <If when={clients.data()}>
        <Pager state={st} total={clients.data()!.total} />
      </If>
      <If when={creating()}>
        <Modal
          open
          title={T.proxy.createClient}
          onClose={() => creating.set(false)}
          width={480}
          footer={
            <>
              <View class="flex-1" />
              <Btn label={T.common.cancel} onPress={() => creating.set(false)} />
              <Btn label={T.resources.create} variant="primary" onPress={add} disabled={!newName().trim()} testID="client-add" />
            </>
          }
        >
          <Field label={T.proxy.nameLabel} value={newName()} onChange={newName.set} placeholder={T.proxy.newClientPlaceholder} onSubmit={add} help={T.proxy.nameHelp} testID="client-name" />
          <If when={error()}>
            <ErrorBox text={error()} />
          </If>
        </Modal>
      </If>
      <If when={editingRules() && r()}>
        <RulesEditor
          agent={a}
          rules={r()!}
          onClose={() => editingRules.set(false)}
          onSaved={() => {
            editingRules.set(false);
            void rules.reload();
          }}
        />
      </If>
      <If when={secret()}>
        <Modal open title={secret()!.title} onClose={() => secret.set(null)} width={600} footer={<Btn label={T.common.done} variant="primary" onPress={() => secret.set(null)} />}>
          <Text class="text-sm text-foreground">{T.proxy.copyOnce}</Text>
          <Code title={T.proxy.token} text={secret()!.client.token} testID="secret-token" />
          <Code title={T.proxy.proxyUrl} text={proxyUrl(a.url, healthOf(a.id).status?.listeners.proxy, secret()!.client)} testID="secret-proxy-url" />
          <Code title={T.proxy.header} what={T.proxy.headerWhat} text={`X-Agent-Key: ${secret()!.client.token}`} testID="secret-header" />
          <Text class="text-xs text-muted-foreground">{T.proxy.secretHelp}</Text>
        </Modal>
      </If>
    </View>
  );
}

/** The proxy URL a client uses: the agent's host, the proxy listener's
 * port, the token as the password. */
export function proxyUrl(agentUrl: string, listener: string | undefined, c: ProxyClient): string {
  let host = "agent";
  try {
    host = new URL(agentUrl).hostname || host;
  } catch {
    // keep the placeholder
  }
  const port = (listener ?? "").split(":").pop() || DEFAULT_PROXY_PORT;
  return `http://${encodeURIComponent(c.name)}:${encodeURIComponent(c.token)}@${host.includes(":") ? `[${host}]` : host}:${port}`;
}

/** One client: a single line on a wide window; name, token and actions
 * stacked on a phone, so none is squeezed out. */
function ClientRow(props: { c: ProxyClient; editor: boolean; onToggle: () => void; onRotate: () => void; onDelete: () => void }) {
  const c = props.c;
  const actions = () => (
    <If when={props.editor}>
      <View class="flex-row gap-2">
        <Btn label={c.disabled ? T.proxy.enable : T.proxy.disable} small onPress={props.onToggle} testID={`client-toggle-${c.name}`} />
        <Btn label={T.proxy.rotate} small onPress={props.onRotate} testID={`client-rotate-${c.name}`} />
        <Btn label={T.common.delete} small variant="ghost" onPress={props.onDelete} testID={`client-delete-${c.name}`} />
      </View>
    </If>
  );
  const badge = () => (c.disabled ? <Badge text={T.proxy.disabled} tone="warn" /> : <Badge text={T.proxy.active} tone="ok" />);
  return (
    <Actions title={T.proxy.client(c.name)} actions={[copyAction(c.name, T.proxy.what.name), copyAction(c.token, T.proxy.what.token, T.proxy.copyTokenShown)]}>
    <If
      when={compact()}
      else={
        <View class="flex-row items-center gap-3 border-b border-border py-2">
          <Text class="w-40 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {c.name}
          </Text>
          <Text class="flex-1 font-mono text-xs text-muted-foreground">{c.token}</Text>
          {badge()}
          <Text class="text-xs text-muted-foreground">{c.updated_at ? fmtTime(c.updated_at) : ""}</Text>
          {actions()}
        </View>
      }
    >
      <View class="gap-1.5 border-b border-border py-2.5">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {c.name}
          </Text>
          {badge()}
        </View>
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 font-mono text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
            {c.token}
          </Text>
          <Text class="text-xs text-muted-foreground">{c.updated_at ? fmtTime(c.updated_at).slice(0, 10) : ""}</Text>
        </View>
        {actions()}
      </View>
    </If>
    </Actions>
  );
}

function RulesEditor(props: { agent: Agent; rules: ProxyRules; onClose: () => void; onSaved: () => void }) {
  const r = props.rules;
  const hosts = signal(r.allowed_hosts.join("\n"));
  const ports = signal(r.allowed_ports.join("\n"));
  const allowPrivate = signal(r.allow_private);
  const privateList = signal(r.private_allowlist.join("\n"));
  const error = signal("");
  const valid = signal(false);
  const busy = signal(false);

  const rules = (): ProxyRules | null => {
    error.set("");
    valid.set(false);
    const p = lines(ports()).map((x) => Number(x));
    if (p.some((n) => !Number.isInteger(n) || n < 1 || n > 65535)) {
      error.set(T.proxy.badPorts);
      return null;
    }
    return { allowed_hosts: lines(hosts()), allowed_ports: p, allow_private: allowPrivate(), private_allowlist: lines(privateList()) };
  };
  /** Runs the save's checks on the agent without saving (?dry_run). */
  const validate = async () => {
    const r = rules();
    if (!r) return;
    busy.set(true);
    valid.set(await attempt(() => api.putProxy(props.agent, r, true), (m) => error.set(m)));
    busy.set(false);
  };
  const save = async () => {
    const r = rules();
    if (!r) return;
    busy.set(true);
    const ok = await attempt(() => api.putProxy(props.agent, r), (m) => error.set(m));
    busy.set(false);
    if (ok) {
      flash(T.proxy.saved);
      props.onSaved();
    }
  };

  return (
    <Modal
      open
      title={T.proxy.editRulesTitle}
      onClose={props.onClose}
      width={600}
      footer={
        <>
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.validate.label} onPress={validate} disabled={busy()} testID="rules-validate" />
          <Btn label={T.common.save} variant="primary" onPress={save} busy={busy()} testID="rules-save" />
        </>
      }
    >
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <If when={valid()}>
        <ErrorBox tone="ok" text={T.validate.ok} testID="rules-valid" />
      </If>
      <Field label={T.proxy.hosts} value={hosts()} onChange={hosts.set} multiline rows={6} mono testID="rules-hosts" />
      <Field label={T.proxy.ports} value={ports()} onChange={ports.set} multiline rows={3} mono testID="rules-ports" />
      <Switch
        testID="rules-private"
        checked={allowPrivate()}
        onChange={({ checked }) => allowPrivate.set(checked)}
        class="w-full flex-row items-center gap-2"
        trackClass="h-5 w-9 rounded-full bg-muted checked:bg-primary"
        thumbClass="m-0.5 h-4 w-4 rounded-full bg-background checked:translate-x-4"
      >
        <Text class="flex-1 text-sm text-foreground">{T.proxy.allowPrivate}</Text>
      </Switch>
      <Field label={T.proxy.privateList} value={privateList()} onChange={privateList.set} multiline rows={3} mono testID="rules-private-list" />
    </Modal>
  );
}
