// Events (callbacks received) and deliveries (calls to targets), with retry.
import { signal, Text, View } from "nsh";
import { type Agent, api, type DeliveryRow, type EventDetail } from "../api";
import { attempt, loader } from "../load";
import { canEdit } from "../store";
import { Badge, Btn, Code, deliveryTone, Empty, ErrorBox, Field, flash, fmtBytes, fmtTime, KV, Modal, PageHeader, Segmented, statusTone } from "../ui";
import { headersText, prettyBody } from "./payload";

// ---------------------------------------------------------------- events

export function Events(props: { agent: Agent }) {
  const a = props.agent;
  const status = signal<"" | "pending" | "delivered" | "failed" | "dead">("");
  const q = signal("");
  const list = loader(() => api.events(a, { status: status(), q: q() }));
  const shown = signal<string | null>(null);
  return (
    <View class="gap-4">
      <PageHeader title="Events" subtitle="Webhooks and callbacks the agent received" right={<Btn label="Refresh" onPress={() => void list.reload()} />} />
      <View class="flex-row flex-wrap items-center gap-3">
        <Segmented
          value={status()}
          onChange={(v) => {
            status.set(v);
            void list.reload();
          }}
          options={[
            { value: "", label: "All" },
            { value: "pending", label: "Pending" },
            { value: "delivered", label: "Delivered" },
            { value: "failed", label: "Failed" },
            { value: "dead", label: "Dead" },
          ]}
        />
        <View class="w-[280px]">
          <Field value={q()} onChange={q.set} placeholder="Search route, path, body… (Enter)" onSubmit={() => void list.reload()} testID="events-search" />
        </View>
        <Text class="text-xs text-muted-foreground">{list.data() ? `${list.data()!.total} total` : ""}</Text>
      </View>
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text="No events match." />
      </If>
      <View class="gap-1">
        {(list.data()?.items ?? []).map((e) => (
          <View role="button" onPress={() => shown.set(e.id)} class="flex-row flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 hover:border-ring">
            <Text class="w-36 text-xs text-muted-foreground">{fmtTime(e.ts)}</Text>
            <Badge text={e.source} />
            <Text class="w-40 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
              {e.route}
            </Text>
            <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>{`${e.method} ${e.path} · ${e.source_ip} · ${fmtBytes(e.body_size)}`}</Text>
            <Badge text={e.status} tone={deliveryTone(e.status)} />
          </View>
        ))}
      </View>
      <If when={shown()}>
        <EventPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
    </View>
  );
}

function EventPanel(props: { agent: Agent; id: string; onClose: () => void }) {
  const ev = loader(() => api.event(props.agent, props.id));
  const d = () => ev.data() as EventDetail | undefined;
  return (
    <Modal open title={`Event ${props.id}`} onClose={props.onClose} width={760}>
      <If when={ev.error()}>
        <ErrorBox text={ev.error()} />
      </If>
      <If when={d()}>
        <KV
          rows={[
            ["Received", fmtTime(d()?.ts)],
            ["Route", `${d()?.source} ${d()?.route}`],
            ["Request", `${d()?.method} ${d()?.path}`],
            ["Sender", d()?.source_ip],
            ["Status", d()?.status],
          ]}
        />
        <Text class="text-sm font-semibold text-foreground">Headers</Text>
        <Code text={headersText(d()?.headers ?? undefined) || "(none stored)"} />
        <Text class="text-sm font-semibold text-foreground">{`Body (${fmtBytes(d()?.body_size)})`}</Text>
        <Code text={prettyBody(d()?.body, d()?.body_base64) || "(empty or not stored)"} />
        <Text class="text-sm font-semibold text-foreground">Deliveries</Text>
        {(d()?.deliveries ?? []).map((x) => (
          <DeliveryLine agent={props.agent} d={x} onChanged={() => void ev.reload()} />
        ))}
      </If>
    </Modal>
  );
}

// ---------------------------------------------------------------- deliveries

export function Deliveries(props: { agent: Agent }) {
  const a = props.agent;
  const status = signal<"" | "pending" | "inflight" | "failed" | "dead" | "delivered">("");
  const list = loader(() => api.deliveries(a, { status: status() }));
  const busy = signal(false);
  const retryDead = async () => {
    busy.set(true);
    let n = 0;
    if (await attempt(async () => (n = (await api.retryDead(a)).queued), (m) => flash(m, "bad"))) flash(`Queued ${n} dead deliveries again`);
    busy.set(false);
    void list.reload();
  };
  return (
    <View class="gap-4">
      <PageHeader
        title="Deliveries"
        subtitle="Calls the agent makes to webhook targets, with retries"
        right={
          <View class="flex-row gap-2">
            <If when={canEdit(a.id)}>
              <Btn label="Retry all dead" onPress={retryDead} busy={busy()} testID="retry-dead" />
            </If>
            <Btn label="Refresh" onPress={() => void list.reload()} />
          </View>
        }
      />
      <Segmented
        value={status()}
        onChange={(v) => {
          status.set(v);
          void list.reload();
        }}
        options={[
          { value: "", label: "All" },
          { value: "pending", label: "Pending" },
          { value: "inflight", label: "In flight" },
          { value: "failed", label: "Retrying" },
          { value: "dead", label: "Dead" },
          { value: "delivered", label: "Delivered" },
        ]}
      />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text="No deliveries match." />
      </If>
      <View class="gap-1">
        {(list.data()?.items ?? []).map((d) => (
          <DeliveryLine agent={a} d={d} onChanged={() => void list.reload()} />
        ))}
      </View>
    </View>
  );
}

function DeliveryLine(props: { agent: Agent; d: DeliveryRow; onChanged: () => void }) {
  const d = props.d;
  const retry = async () => {
    if (await attempt(() => api.retryDelivery(props.agent, d.id), (m) => flash(m, "bad"))) {
      flash(`Delivery ${d.id} queued again`);
      props.onChanged();
    }
  };
  return (
    <View class="gap-1 rounded-md border border-border bg-card px-3 py-2">
      <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Badge text={d.status} tone={deliveryTone(d.status)} />
        <Text class="w-32 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {d.route}
        </Text>
        <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
          {d.target}
        </Text>
        {d.last_status ? <Badge text={String(d.last_status)} tone={statusTone(d.last_status)} /> : null}
        <Text class="text-xs text-muted-foreground">{`${d.attempts}/${d.max_attempts} · ${d.mode}`}</Text>
        <If when={canEdit(props.agent.id) && (d.status === "dead" || d.status === "failed")}>
          <Btn label="Retry" small onPress={retry} />
        </If>
      </View>
      <View class="flex-row flex-wrap gap-x-3">
        <Text class="text-xs text-muted-foreground">{`updated ${fmtTime(d.updated_at)}`}</Text>
        {d.status !== "delivered" && d.status !== "dead" ? <Text class="text-xs text-muted-foreground">{`next ${fmtTime(d.next_at)}`}</Text> : null}
        {d.last_error ? (
          <Text class="flex-1 text-xs text-red-600 dark:text-red-400" style={{ numberOfLines: 1 }}>
            {d.last_error}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
