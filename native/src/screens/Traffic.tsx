// Events (callbacks received) and deliveries (calls to targets), with retry.
import { signal, Text, View } from "nsh";
import { type Agent, api, type DeliveryRow, type EventDetail } from "../api";
import { attempt, loader } from "../load";
import { T } from "../constants";
import { canEdit } from "../store";
import { Actions, Badge, Btn, Chevron, Code, copy, copyAction, deliveryTone, listBox, rowBox, Empty, ErrorBox, Field, flash, fmtBytes, fmtTime, jsonAction, KV, Modal, PageHeader, Segmented, ShareButton, shareActions, statusTone } from "../ui";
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
      <PageHeader title={T.events.title} subtitle={T.events.subtitle} right={<Btn label={T.common.refresh} onPress={() => void list.reload()} />} />
      <View class="flex-row flex-wrap items-center gap-3">
        <Segmented
          value={status()}
          onChange={(v) => {
            status.set(v);
            void list.reload();
          }}
          options={[
            { value: "", label: T.events.all },
            { value: "pending", label: T.events.pending },
            { value: "delivered", label: T.events.delivered },
            { value: "failed", label: T.events.failed },
            { value: "dead", label: T.events.dead },
          ]}
        />
        <View class="w-[280px]">
          <Field value={q()} onChange={q.set} placeholder={T.events.search} onSubmit={() => void list.reload()} testID="events-search" />
        </View>
        <Text class="text-xs text-muted-foreground">{list.data() ? T.events.total(list.data()!.total) : ""}</Text>
      </View>
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text={T.events.empty} />
      </If>
      <View class={listBox()}>
        {(list.data()?.items ?? []).map((e) => (
          <Actions
            title={T.events.entry(e.id)}
            actions={[
              copyAction(e.id, T.events.what.id),
              copyAction(`${e.method} ${e.path}`, T.events.what.request),
              copyAction(e.source_ip, T.events.what.sender),
              jsonAction(e, T.events.what.event),
              ...shareActions({ title: T.events.entry(e.id), text: `${e.source} ${e.route} · ${e.status}\n${e.method} ${e.path} from ${e.source_ip}\n${fmtTime(e.ts)}` }),
            ]}
          >
          <View role="button" onPress={() => shown.set(e.id)} class={`flex-row flex-wrap items-center gap-x-3 gap-y-1 ${rowBox()}`}>
            <Text class="w-36 text-xs text-muted-foreground">{fmtTime(e.ts)}</Text>
            <Badge text={e.source} />
            <Text class="w-40 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
              {e.route}
            </Text>
            <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>{`${e.method} ${e.path} · ${e.source_ip} · ${fmtBytes(e.body_size)}`}</Text>
            <Badge text={e.status} tone={deliveryTone(e.status)} />
            <Chevron />
          </View>
          </Actions>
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
    <Modal
      open
      title={T.events.entry(props.id)}
      onClose={props.onClose}
      width={760}
      footer={
        <If when={d()}>
          <Btn label={T.common.copyJson} small onPress={() => void copy(JSON.stringify(d(), null, 2), T.events.what.event)} testID="event-copy-json" />
          <Btn label={T.events.copyBody} small onPress={() => void copy(prettyBody(d()?.body, d()?.body_base64), T.events.what.body)} testID="event-copy-body" />
          <ShareButton title={T.events.entry(props.id)} text={`${d()?.source} ${d()?.route} · ${d()?.status}\n${d()?.method} ${d()?.path} from ${d()?.source_ip}\n\n${prettyBody(d()?.body, d()?.body_base64)}` } />
        </If>
      }
    >
      <If when={ev.error()}>
        <ErrorBox text={ev.error()} />
      </If>
      <If when={d()}>
        <KV
          rows={[
            [T.events.id, props.id, "copy"],
            [T.events.received, fmtTime(d()?.ts)],
            [T.events.route, `${d()?.source} ${d()?.route}`],
            [T.events.request, `${d()?.method} ${d()?.path}`, "copy"],
            [T.events.sender, d()?.source_ip, "copy"],
            [T.events.status, d()?.status],
          ]}
        />
        <Code title={T.events.headers} text={headersText(d()?.headers ?? undefined) || T.events.noHeaders} testID="event-headers" />
        <Code title={T.events.body(fmtBytes(d()?.body_size))} what={T.events.what.body} text={prettyBody(d()?.body, d()?.body_base64) || T.events.noBody} testID="event-body" />
        <Text class="text-sm font-semibold text-foreground">{T.events.deliveries}</Text>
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
    if (await attempt(async () => (n = (await api.retryDead(a)).queued), (m) => flash(m, "bad"))) flash(T.deliveries.queuedDead(n));
    busy.set(false);
    void list.reload();
  };
  return (
    <View class="gap-4">
      <PageHeader
        title={T.deliveries.title}
        subtitle={T.deliveries.subtitle}
        right={
          <View class="flex-row gap-2">
            <If when={canEdit(a.id)}>
              <Btn label={T.deliveries.retryDead} onPress={retryDead} busy={busy()} testID="retry-dead" />
            </If>
            <Btn label={T.common.refresh} onPress={() => void list.reload()} />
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
          { value: "", label: T.deliveries.all },
          { value: "pending", label: T.deliveries.pending },
          { value: "inflight", label: T.deliveries.inflight },
          { value: "failed", label: T.deliveries.retrying },
          { value: "dead", label: T.deliveries.dead },
          { value: "delivered", label: T.deliveries.delivered },
        ]}
      />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text={T.deliveries.empty} />
      </If>
      <View class={listBox()}>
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
      flash(T.deliveries.queuedOne(d.id));
      props.onChanged();
    }
  };
  return (
    <Actions
      title={T.deliveries.entry(d.id)}
      actions={[
        copyAction(d.target, T.deliveries.what.target),
        ...(d.last_error ? [copyAction(d.last_error, T.deliveries.what.error)] : []),
        copyAction(String(d.id), T.deliveries.what.id),
        jsonAction(d, T.deliveries.what.delivery),
        ...shareActions({ title: T.deliveries.entry(d.id), text: `${d.status} · ${d.route} → ${d.target}\nattempts ${d.attempts}/${d.max_attempts}${d.last_error ? `\n${d.last_error}` : ""}` }),
      ]}
    >
    <View class={`gap-1 ${rowBox(false)}`}>
      <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Badge text={d.status} tone={deliveryTone(d.status)} />
        <Text class="w-32 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {d.route}
        </Text>
        <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
          {d.target}
        </Text>
        {d.last_status ? <Badge text={String(d.last_status)} tone={statusTone(d.last_status)} /> : null}
        <Text class="text-xs text-muted-foreground">{T.deliveries.attempts(d.attempts, d.max_attempts, d.mode)}</Text>
        <If when={canEdit(props.agent.id) && (d.status === "dead" || d.status === "failed")}>
          <Btn label={T.common.retry} small onPress={retry} />
        </If>
      </View>
      <View class="flex-row flex-wrap gap-x-3">
        <Text class="text-xs text-muted-foreground">{T.deliveries.updated(fmtTime(d.updated_at))}</Text>
        {d.status !== "delivered" && d.status !== "dead" ? <Text class="text-xs text-muted-foreground">{T.deliveries.next(fmtTime(d.next_at))}</Text> : null}
        {d.last_error ? (
          <Text class="flex-1 text-xs text-danger-foreground" style={{ numberOfLines: 1 }}>
            {d.last_error}
          </Text>
        ) : null}
      </View>
    </View>
    </Actions>
  );
}
