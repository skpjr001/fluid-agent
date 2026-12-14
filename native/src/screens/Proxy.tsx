// Proxy clients (tokens for the proxy, /relay and /forward) and the
// destinations they may reach.
import { effect, signal, Text, View } from "nsh";
import { Switch } from "nsh/base";
import { type Agent, api, type ProxyClient } from "../api";
import { attempt, loader } from "../load";
import { canEdit } from "../store";
import { Badge, Btn, Card, Code, compact, confirm, Empty, ErrorBox, Field, flash, fmtTime, Modal, PageHeader } from "../ui";

const lines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

export function Proxy(props: { agent: Agent }) {
  const a = props.agent;
  const editor = () => canEdit(a.id);
  const rules = loader(() => api.proxy(a));
  const newName = signal("");
  const secret = signal<{ title: string; client: ProxyClient } | null>(null);
  const error = signal("");

  const add = async () => {
    const name = newName().trim();
    if (!name) return;
    let c: ProxyClient | undefined;
    if (await attempt(async () => (c = await api.addClient(a, name)), (m) => error.set(m))) {
      newName.set("");
      error.set("");
      secret.set({ title: `Client ${name} created`, client: c! });
      void rules.reload();
    }
  };
  const rotate = async (c: ProxyClient) => {
    if (!(await confirm(`Rotate ${c.name}'s token?`, "The current token stops working at once; give the new one to the application.", "Rotate"))) return;
    let n: ProxyClient | undefined;
    if (await attempt(async () => (n = await api.rotateClient(a, c.name)), (m) => flash(m, "bad"))) {
      secret.set({ title: `New token for ${c.name}`, client: n! });
      void rules.reload();
    }
  };
  const toggle = async (c: ProxyClient) => {
    if (await attempt(() => api.setClientDisabled(a, c.name, !c.disabled), (m) => flash(m, "bad"))) {
      flash(`${c.name} ${c.disabled ? "enabled" : "disabled"}`);
      void rules.reload();
    }
  };
  const remove = async (c: ProxyClient) => {
    if (!(await confirm(`Delete client ${c.name}?`, "Its token stops working at once. This cannot be undone."))) return;
    if (await attempt(() => api.deleteClient(a, c.name), (m) => flash(m, "bad"))) {
      flash(`Deleted ${c.name}`);
      void rules.reload();
    }
  };

  return (
    <View class="gap-4">
      <PageHeader title="Proxy & clients" subtitle="Who may send outbound traffic through this agent, and where to" right={<Btn label="Refresh" onPress={() => void rules.reload()} />} />
      <If when={rules.error()}>
        <ErrorBox text={rules.error()} />
      </If>
      <Card title="Clients">
        <If when={rules.data() && rules.data()!.clients.length === 0}>
          <Empty text="No clients: the proxy, /relay and /forward refuse every request." />
        </If>
        {(rules.data()?.clients ?? []).map((c) => (
          <ClientRow c={c} editor={editor()} onToggle={() => void toggle(c)} onRotate={() => void rotate(c)} onDelete={() => void remove(c)} />
        ))}
        <If when={editor()}>
          <View class="flex-row items-end gap-2 pt-1">
            <View class="max-w-[320px] flex-1">
              <Field label="New client" value={newName()} onChange={newName.set} placeholder="billing-service" onSubmit={add} testID="client-name" />
            </View>
            <Btn label="Add client" variant="primary" onPress={add} disabled={!newName().trim()} testID="client-add" />
          </View>
        </If>
        <If when={error()}>
          <ErrorBox text={error()} />
        </If>
      </Card>
      <If when={rules.data()}>
        <RulesCard agent={a} editor={editor()} onSaved={() => void rules.reload()} />
      </If>
      <If when={secret()}>
        <Modal open title={secret()!.title} onClose={() => secret.set(null)} width={600} footer={<Btn label="Done" variant="primary" onPress={() => secret.set(null)} />}>
          <Text class="text-sm text-foreground">Copy the token now: the agent shows it only once.</Text>
          <Code text={secret()!.client.token} />
          <Text class="text-xs text-muted-foreground">
            Use it as the proxy password (http://any:TOKEN@agent:8080) or the X-Agent-Key header for /relay and /forward.
          </Text>
        </Modal>
      </If>
    </View>
  );
}

/** One client: a single line on a wide window; name, token and actions
 * stacked on a phone, so none is squeezed out. */
function ClientRow(props: { c: ProxyClient; editor: boolean; onToggle: () => void; onRotate: () => void; onDelete: () => void }) {
  const c = props.c;
  const actions = () => (
    <If when={props.editor}>
      <View class="flex-row gap-2">
        <Btn label={c.disabled ? "Enable" : "Disable"} small onPress={props.onToggle} testID={`client-toggle-${c.name}`} />
        <Btn label="Rotate" small onPress={props.onRotate} testID={`client-rotate-${c.name}`} />
        <Btn label="Delete" small variant="ghost" onPress={props.onDelete} testID={`client-delete-${c.name}`} />
      </View>
    </If>
  );
  const badge = () => (c.disabled ? <Badge text="disabled" tone="warn" /> : <Badge text="active" tone="ok" />);
  return (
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
  );
}

function RulesCard(props: { agent: Agent; editor: boolean; onSaved: () => void }) {
  const a = props.agent;
  const current = loader(() => api.proxy(a));
  const hosts = signal("");
  const ports = signal("");
  const allowPrivate = signal(false);
  const privateList = signal("");
  const error = signal("");
  const busy = signal(false);
  const filled = signal(false);
  const fill = () => {
    const r = current.data();
    if (!r || filled()) return;
    hosts.set(r.allowed_hosts.join("\n"));
    ports.set(r.allowed_ports.join(", "));
    allowPrivate.set(r.allow_private);
    privateList.set(r.private_allowlist.join("\n"));
    filled.set(true);
  };
  effect(fill);

  const save = async () => {
    const p = lines(ports()).map((x) => Number(x));
    if (p.some((n) => !Number.isInteger(n) || n < 1 || n > 65535)) {
      error.set("Ports must be numbers from 1 to 65535.");
      return;
    }
    busy.set(true);
    const ok = await attempt(
      () => api.putProxy(a, { allowed_hosts: lines(hosts()), allowed_ports: p, allow_private: allowPrivate(), private_allowlist: lines(privateList()) }),
      (m) => error.set(m),
    );
    busy.set(false);
    if (ok) {
      error.set("");
      flash("Proxy destinations saved");
      props.onSaved();
    }
  };

  return (
    <Card title="Destinations" right={props.editor ? <Btn label="Save" variant="primary" small onPress={save} busy={busy()} testID="rules-save" /> : undefined}>
      <If when={current.error()}>
        <ErrorBox text={current.error()} />
      </If>
      <View class="flex-row flex-wrap gap-4">
        <View class="min-w-[260px] flex-1">
          <Field label="Allowed hosts (one per line; *.domain allowed)" value={hosts()} onChange={hosts.set} multiline rows={6} mono testID="rules-hosts" />
        </View>
        <View class="min-w-[260px] flex-1 gap-3">
          <Field label="Allowed ports (comma separated)" value={ports()} onChange={ports.set} testID="rules-ports" />
          <Switch testID="rules-private" checked={allowPrivate()} disabled={!props.editor} onChange={({ checked }) => allowPrivate.set(checked)} class="flex-row items-center gap-2" trackClass="h-5 w-9 rounded-full bg-muted checked:bg-primary" thumbClass="m-0.5 h-4 w-4 rounded-full bg-background checked:translate-x-4">
            <Text class="text-sm text-foreground">Allow private and loopback addresses</Text>
          </Switch>
          <Field label="Private allowlist (one per line)" value={privateList()} onChange={privateList.set} multiline rows={3} mono />
        </View>
      </View>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
    </Card>
  );
}
