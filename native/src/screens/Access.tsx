// IP allowlists: the proxy's (editable), the console's (file only), each
// route's, and a tester that says which rule lets an address in.
import { effect, signal, Text, View } from "nsh";
import { type Agent, type AccessTest, api } from "../api";
import { attempt, loader } from "../load";
import { T } from "../constants";
import { canEdit } from "../store";
import { Actions, Badge, Btn, Card, copyAction, ErrorBox, Field, flash, KV, NoteRow, PageHeader } from "../ui";

export function Access(props: { agent: Agent }) {
  const a = props.agent;
  const editor = () => canEdit(a.id);
  const view = loader(() => api.access(a));
  const proxyList = signal("");
  const filled = signal(false);
  const error = signal("");
  const busy = signal(false);
  const ip = signal("");
  const verdict = signal<AccessTest | null>(null);
  const testError = signal("");

  const fill = () => {
    const v = view.data();
    if (v && !filled()) {
      proxyList.set(v.proxy.join("\n"));
      filled.set(true);
    }
  };
  effect(fill);
  const save = async () => {
    busy.set(true);
    const list = proxyList()
      .split(/[\n,]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const ok = await attempt(() => api.putAccess(a, list), (m) => error.set(m));
    busy.set(false);
    if (ok) {
      error.set("");
      flash(T.access.saved);
      filled.set(false);
      void view.reload();
    }
  };
  const test = async () => {
    testError.set("");
    verdict.set(null);
    let r: AccessTest | undefined;
    if (await attempt(async () => (r = await api.testAccess(a, ip())), (m) => testError.set(m))) verdict.set(r!);
  };

  return (
    <View class="gap-4">
      <PageHeader title={T.access.title} subtitle={T.access.subtitle} right={<Btn label={T.common.refresh} onPress={() => { filled.set(false); void view.reload(); }} />} />
      <If when={view.error()}>
        <ErrorBox text={view.error()} />
      </If>
      <If when={view.data()}>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title={T.access.proxyCard} class="min-w-[320px] flex-1" right={editor() ? <Btn label={T.common.save} small variant="primary" onPress={save} busy={busy()} testID="access-save" /> : undefined}>
            <Field value={proxyList()} onChange={proxyList.set} multiline rows={8} mono help={T.access.proxyHelp} testID="access-proxy" />
            <If when={error()}>
              <ErrorBox text={error()} />
            </If>
          </Card>
          <Card title={T.access.consoleCard} class="min-w-[320px] flex-1">
            {(view.data()?.admin ?? []).map((r) => (
              <Text class="font-mono text-xs text-foreground">{r}</Text>
            ))}
            <Text class="text-xs text-muted-foreground">{T.access.fileOnly}</Text>
            <KV rows={[[T.access.connectsFrom, view.data()?.client_ip, "copy"], [T.access.trustedProxies, (view.data()?.trusted_proxies ?? []).join(", ") || T.common.none]]} />
          </Card>
        </View>
        <Card title={T.access.testCard}>
          <View class="flex-row items-end gap-2">
            <View class="w-[240px]">
              <Field value={ip()} onChange={ip.set} placeholder={T.access.ipPlaceholder} onSubmit={test} testID="access-ip" />
            </View>
            <Btn label={T.common.test} onPress={test} disabled={!ip().trim()} testID="access-test" />
          </View>
          <If when={testError()}>
            <ErrorBox text={testError()} />
          </If>
          <If when={verdict()}>
            <View class="gap-1.5">
              <Verdict label={T.access.proxy} allowed={verdict()!.proxy.allowed} rule={verdict()!.proxy.rule} />
              <Verdict label={T.access.console} allowed={verdict()!.admin.allowed} rule={verdict()!.admin.rule} />
              {verdict()!.routes.map((r) => (
                <Verdict label={`${r.source} ${r.id}`} allowed={r.allowed} rule={r.rule} />
              ))}
            </View>
          </If>
        </Card>
        <Card title={T.access.routes}>
          {(view.data()?.routes ?? []).map((r) => (
            <Actions title={`${r.source} ${r.id}`} actions={[copyAction(r.id, T.access.what.route), copyAction(r.allowed_ips.join("\n"), T.access.what.ips)]}>
            <View class="flex-row items-center gap-3 border-b border-border py-1.5">
              <Badge text={r.source} />
              <Text class="w-44 text-sm font-medium text-foreground">{r.id}</Text>
              <Text class="flex-1 font-mono text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                {r.allowed_ips.join(", ")}
              </Text>
              {r.default ? <Badge text={T.access.default} tone="warn" /> : null}
              {r.auth ? <Badge text={T.access.auth} tone="ok" /> : null}
            </View>
            </Actions>
          ))}
          <If when={(view.data()?.routes ?? []).length === 0}>
            <Text class="text-sm text-muted-foreground">{T.access.noRoutes}</Text>
          </If>
        </Card>
        <Card title={T.access.notes}>
          {(view.data()?.notes ?? []).map((n) => (
            <NoteRow level={n.level} text={n.message} />
          ))}
        </Card>
      </If>
    </View>
  );
}

function Verdict(props: { label: string; allowed: boolean; rule?: string }) {
  return (
    <View class="flex-row items-center gap-3">
      <Text class="w-48 text-sm text-foreground">{props.label}</Text>
      <Badge text={props.allowed ? T.access.allowed : T.access.refused} tone={props.allowed ? "ok" : "bad"} />
      <Text class="text-xs text-muted-foreground">{props.rule ? T.access.by(props.rule) : ""}</Text>
    </View>
  );
}
