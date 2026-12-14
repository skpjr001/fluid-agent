// IP allowlists: the proxy's (editable), the console's (file only), each
// route's, and a tester that says which rule lets an address in.
import { effect, signal, Text, View } from "nsh";
import { type Agent, type AccessTest, api } from "../api";
import { attempt, loader } from "../load";
import { canEdit } from "../store";
import { Badge, Btn, Card, ErrorBox, Field, flash, KV, NoteRow, PageHeader } from "../ui";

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
      flash("Proxy allowlist saved");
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
      <PageHeader title="Access" subtitle="Which client addresses may use the proxy, the console and each route" right={<Btn label="Refresh" onPress={() => { filled.set(false); void view.reload(); }} />} />
      <If when={view.error()}>
        <ErrorBox text={view.error()} />
      </If>
      <If when={view.data()}>
        <View class="flex-row flex-wrap items-start gap-3">
          <Card title="Proxy, /relay and /forward" class="min-w-[320px] flex-1" right={editor() ? <Btn label="Save" small variant="primary" onPress={save} busy={busy()} testID="access-save" /> : undefined}>
            <Field value={proxyList()} onChange={proxyList.set} multiline rows={8} mono help="IPs, CIDRs or wildcards (10.0.*.*), one per line. Empty refuses everyone." testID="access-proxy" />
            <If when={error()}>
              <ErrorBox text={error()} />
            </If>
          </Card>
          <Card title="Console and API" class="min-w-[320px] flex-1">
            {(view.data()?.admin ?? []).map((r) => (
              <Text class="font-mono text-xs text-foreground">{r}</Text>
            ))}
            <Text class="text-xs text-muted-foreground">File only: edit access.json on the agent, so a token cannot lock others out.</Text>
            <KV rows={[["This app connects from", view.data()?.client_ip], ["Trusted proxies", (view.data()?.trusted_proxies ?? []).join(", ") || "none"]]} />
          </Card>
        </View>
        <Card title="Test an address">
          <View class="flex-row items-end gap-2">
            <View class="w-[240px]">
              <Field value={ip()} onChange={ip.set} placeholder="52.66.10.20" onSubmit={test} testID="access-ip" />
            </View>
            <Btn label="Test" onPress={test} disabled={!ip().trim()} testID="access-test" />
          </View>
          <If when={testError()}>
            <ErrorBox text={testError()} />
          </If>
          <If when={verdict()}>
            <View class="gap-1.5">
              <Verdict label="Proxy" allowed={verdict()!.proxy.allowed} rule={verdict()!.proxy.rule} />
              <Verdict label="Console" allowed={verdict()!.admin.allowed} rule={verdict()!.admin.rule} />
              {verdict()!.routes.map((r) => (
                <Verdict label={`${r.source} ${r.id}`} allowed={r.allowed} rule={r.rule} />
              ))}
            </View>
          </If>
        </Card>
        <Card title="Routes">
          {(view.data()?.routes ?? []).map((r) => (
            <View class="flex-row items-center gap-3 border-b border-border py-1.5">
              <Badge text={r.source} />
              <Text class="w-44 text-sm font-medium text-foreground">{r.id}</Text>
              <Text class="flex-1 font-mono text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                {r.allowed_ips.join(", ")}
              </Text>
              {r.default ? <Badge text="default" tone="warn" /> : null}
              {r.auth ? <Badge text="auth" tone="ok" /> : null}
            </View>
          ))}
          <If when={(view.data()?.routes ?? []).length === 0}>
            <Text class="text-sm text-muted-foreground">No routes.</Text>
          </If>
        </Card>
        <Card title="Notes">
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
      <Badge text={props.allowed ? "allowed" : "refused"} tone={props.allowed ? "ok" : "bad"} />
      <Text class="text-xs text-muted-foreground">{props.rule ? `by ${props.rule}` : ""}</Text>
    </View>
  );
}
