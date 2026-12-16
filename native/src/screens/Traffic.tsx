// Events (callbacks received) and deliveries (calls to targets, with
// retries): the console's Events and Deliveries pages, on the same list API.
import { Scroll, signal, Text, View } from "nsh";
import { type Agent, api, type DeliveryRow, type EventDetail, type EventRow, type Page } from "../api";
import { attempt, loader } from "../load";
import { BOARD_MAX, BOARD_PER_COLUMN, T } from "../constants";
import { type Col, ListBar, listState, Pager } from "../list";
import { reloadOnLive } from "../live";
import { LiveToggle } from "../LiveToggle";
import { canEdit, takePreset } from "../store";
import { Actions, Badge, Btn, Chevron, Code, compact, copy, copyAction, deliveryTone, Empty, ErrorBox, Field, flash, fmtBytes, fmtTime, jsonAction, KV, listBox, Modal, PageHeader, rowBox, Segmented, ShareButton, shareActions, statusTone, type Tone } from "../ui";
import { headersText, prettyBody } from "./payload";

const eventTone = (s: string): Tone => (s === "delivered" ? "ok" : s === "failed" ? "bad" : s === "partial" || s === "pending" ? "warn" : "muted");

export const eventCols = (routes: string[]): Col[] => [
  { key: "id", label: T.events.id, sort: true, filter: "text" },
  { key: "ts", label: T.events.received, time: true, sort: true, filter: "time" },
  { key: "source", label: T.events.source, sort: true, filter: T.events.sources },
  { key: "route", label: T.events.route, sort: true, filter: routes.map((r) => [r, r]) },
  { key: "method", label: T.events.method, sort: true, filter: "text" },
  { key: "path", label: T.events.path, sort: true, filter: "text" },
  { key: "vendor", label: T.events.vendor, sort: true, filter: "text" },
  { key: "event_type", label: T.events.eventType, sort: true, filter: "text" },
  { key: "status", label: T.events.status, sort: true, filter: T.events.statuses },
  { key: "body_size", label: T.events.size, num: true, sort: true, filter: "num" },
  { key: "source_ip", label: T.events.from, sort: true, filter: "text" },
];

// ---------------------------------------------------------------- events

export function Events(props: { agent: Agent }) {
  const a = props.agent;
  const p = takePreset(a.id, "events");
  const routes = loader(() => api.routeIds(a));
  const st = listState({ cols: eventCols([]), defaultSort: "ts:desc", pageSize: 25, initial: p?.f });
  const q = signal(p?.q ?? "");
  const list = loader(() => api.events(a, st.query({ q: q() })));
  st.onChange(() => void list.reload());
  reloadOnLive(a, ["events"], () => void list.reload(), () => st.page() === 1);
  const shown = signal<string | null>(p?.open ?? null);
  return (
    <View class="gap-4">
      <PageHeader title={T.events.title} subtitle={T.events.subtitle} right={<><LiveToggle agent={a} /><Btn label={T.common.refresh} onPress={() => void list.reload()} testID="events-refresh" /></>} />
      <View class={compact() ? "" : "w-[320px]"}>
        <Field value={q()} onChange={q.set} placeholder={T.events.search} onSubmit={() => st.setPage(1)} testID="events-search" />
      </View>
      <ListBar agent={a} list="events" state={{ ...st, cols: eventCols(routes.data() ?? []) }} name="events" extra={() => ({ q: q() })} total={list.data()?.total} />
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={list.data() && list.data()!.items.length === 0}>
        <Empty text={st.changed() || q() ? T.list.noMatch : T.events.empty} />
      </If>
      <View class={listBox()}>
        {(list.data()?.items ?? []).map((e) => (
          <EventLine e={e} onPress={() => shown.set(e.id)} />
        ))}
      </View>
      <If when={list.data()}>
        <Pager state={st} total={list.data()!.total} />
      </If>
      <If when={shown()}>
        <EventPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
    </View>
  );
}

function EventLine(props: { e: EventRow; onPress: () => void }) {
  const e = props.e;
  return (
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
      <View role="button" onPress={props.onPress} class={`flex-row flex-wrap items-center gap-x-3 gap-y-1 ${rowBox()}`}>
        <Text class="w-36 text-xs text-muted-foreground">{fmtTime(e.ts)}</Text>
        <Text class="w-28 font-mono text-xs text-primary" style={{ numberOfLines: 1 }}>
          {e.id}
        </Text>
        <Badge text={e.source} tone={e.source === "ingest" ? "info" : "muted"} />
        <Text class="w-40 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {e.route}
        </Text>
        <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
          {[`${e.method} ${e.path}`, e.vendor, e.event_type, e.source_ip, fmtBytes(e.body_size)].filter(Boolean).join(" · ")}
        </Text>
        <Badge text={e.status} tone={eventTone(e.status)} />
        <Chevron />
      </View>
    </Actions>
  );
}

export function EventPanel(props: { agent: Agent; id: string; onClose: () => void }) {
  const ev = loader(() => api.event(props.agent, props.id));
  const d = () => ev.data() as EventDetail | undefined;
  const body = () => (d()?.body_purged && !d()?.body && !d()?.body_base64 ? T.events.purged : prettyBody(d()?.body, d()?.body_base64) || T.events.noBody);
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
          <ShareButton title={T.events.entry(props.id)} text={`${d()?.source} ${d()?.route} · ${d()?.status}\n${d()?.method} ${d()?.path} from ${d()?.source_ip}\n\n${prettyBody(d()?.body, d()?.body_base64)}`} />
        </If>
      }
    >
      <If when={ev.error()}>
        <ErrorBox text={ev.error()} />
      </If>
      <If when={d()}>
        <View class="flex-row flex-wrap gap-2">
          <Badge text={d()?.status ?? ""} tone={eventTone(d()?.status ?? "")} />
          <Badge text={d()?.source ?? ""} tone={d()?.source === "ingest" ? "info" : "muted"} />
          {d()?.vendor ? <Badge text={d()!.vendor!} /> : null}
          {d()?.event_type ? <Badge text={d()!.event_type!} /> : null}
        </View>
        <KV
          rows={[
            [T.events.id, props.id, "copy"],
            [T.events.request, `${d()?.method} ${d()?.path}`, "copy"],
            [T.events.route, d()?.route],
            [T.events.received, fmtTime(d()?.ts)],
            [T.events.from, d()?.source_ip, "copy"],
            [T.events.query, d()?.query],
            [T.events.size, fmtBytes(d()?.body_size)],
            [T.events.trace, d()?.traceparent ? (d()!.traceparent!.split("-")[1] ?? d()!.traceparent) : undefined, "copy"],
          ]}
        />
        <Text class="text-sm font-semibold text-foreground">{T.events.deliveries(d()?.deliveries?.length ?? 0)}</Text>
        <If when={(d()?.deliveries ?? []).length > 0} else={<Text class="text-sm text-muted-foreground">{T.events.noDeliveries}</Text>}>
          <View class={listBox()}>
            {(d()?.deliveries ?? []).map((x) => (
              <DeliveryLine agent={props.agent} d={x} onChanged={() => void ev.reload()} />
            ))}
          </View>
        </If>
        <Code title={T.events.body(fmtBytes(d()?.body_size))} what={T.events.what.body} text={body()} testID="event-body" />
        <Code title={T.events.headers} text={headersText(d()?.headers ?? undefined) || T.events.noHeaders} testID="event-headers" />
      </If>
    </Modal>
  );
}

// ---------------------------------------------------------------- deliveries

export const deliveryCols = (routes: string[]): Col[] => [
  { key: "id", label: T.deliveries.key, num: true, sort: true, filter: "num" },
  { key: "status", label: T.deliveries.status, sort: true, filter: T.deliveries.statuses },
  { key: "route", label: T.deliveries.route, sort: true, filter: routes.map((r) => [r, r]) },
  { key: "target", label: T.deliveries.target, sort: true, filter: "text" },
  { key: "mode", label: T.deliveries.mode, sort: true, filter: T.deliveries.modes },
  { key: "attempts", label: T.deliveries.attempts, num: true, sort: true, filter: "num" },
  { key: "last_status", label: T.deliveries.lastHttp, num: true, sort: true, filter: "num" },
  { key: "last_error", label: T.deliveries.lastError, sort: true, filter: "text" },
  { key: "created_at", label: T.deliveries.created, time: true, sort: true, filter: "time" },
  { key: "updated_at", label: T.deliveries.updatedCol, time: true, sort: true, filter: "time" },
  { key: "next_at", label: T.deliveries.nextAt, time: true, sort: true, filter: "time" },
];

export function Deliveries(props: { agent: Agent }) {
  const a = props.agent;
  const p = takePreset(a.id, "deliveries");
  const routes = loader(() => api.routeIds(a));
  const mode = signal<"list" | "board">(p?.view === "board" ? "board" : "list");
  const st = listState({ cols: deliveryCols([]), defaultSort: "created_at:desc", pageSize: 25, initial: p?.f });
  const list = loader(() => (mode() === "list" ? api.deliveries(a, st.query()) : api.deliveries(a, { f: routeOnly(st.filters()), limit: BOARD_MAX })));
  st.onChange(() => void list.reload());
  reloadOnLive(a, ["deliveries"], () => void list.reload(), () => mode() === "board" || st.page() === 1);
  const busy = signal(false);
  const shown = signal<string | null>(null);
  const route = () => (st.filters().route ?? "").replace(/^=/, "");
  const retryDead = async () => {
    busy.set(true);
    let n = 0;
    if (await attempt(async () => (n = (await api.retryDead(a, route() || undefined)).queued), (m) => flash(m, "bad"))) flash(T.deliveries.queuedDead(n));
    busy.set(false);
    void list.reload();
  };
  return (
    <View class="gap-4">
      <PageHeader
        title={T.deliveries.title}
        subtitle={T.deliveries.subtitle}
        right={
          <>
            <If when={canEdit(a.id)}>
              <Btn label={route() ? T.deliveries.retryDeadOf(route()) : T.deliveries.retryDead} onPress={retryDead} busy={busy()} testID="retry-dead" />
            </If>
            <LiveToggle agent={a} />
            <Btn label={T.common.refresh} onPress={() => void list.reload()} />
          </>
        }
      />
      <ListBar agent={a} list="deliveries" state={{ ...st, cols: deliveryCols(routes.data() ?? []) }} name="deliveries" total={list.data()?.total}>
        <Segmented
          value={mode()}
          onChange={(v) => {
            mode.set(v);
            void list.reload();
          }}
          options={[
            { value: "list", label: T.deliveries.list },
            { value: "board", label: T.deliveries.board },
          ]}
        />
      </ListBar>
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={mode() === "board"} else={<DeliveryList agent={a} page={list.data()} changed={st.changed()} onOpen={(d) => shown.set(d.event_id)} onChanged={() => void list.reload()} />}>
        <Board items={list.data()?.items ?? []} onOpen={(d) => shown.set(d.event_id)} />
      </If>
      <If when={mode() === "list" && list.data()}>
        <Pager state={st} total={list.data()!.total} />
      </If>
      <If when={shown()}>
        <EventPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
    </View>
  );
}

/** The board follows the list's route filter only (as the console's does). */
const routeOnly = (f: Record<string, string>): Record<string, string> => (f.route ? { route: f.route } : {});

function DeliveryList(props: { agent: Agent; page?: Page<DeliveryRow>; changed: boolean; onOpen: (d: DeliveryRow) => void; onChanged: () => void }) {
  return (
    <>
      <If when={props.page && props.page.items.length === 0}>
        <Empty text={props.changed ? T.list.noMatch : T.deliveries.empty} />
      </If>
      <View class={listBox()}>
        {(props.page?.items ?? []).map((d) => (
          <DeliveryLine agent={props.agent} d={d} onChanged={props.onChanged} onOpen={() => props.onOpen(d)} />
        ))}
      </View>
    </>
  );
}

/** One column per status (the console's Kanban board): the newest
 * BOARD_MAX deliveries, up to BOARD_PER_COLUMN cards a column. */
function Board(props: { items: DeliveryRow[]; onOpen: (d: DeliveryRow) => void }) {
  const columns = () =>
    T.deliveries.statuses.map(([s, title]) => {
      const col = props.items.filter((d) => d.status === s);
      return (
        <View testID={`board-${s}`} class={compact() ? "gap-2" : "w-[260px] gap-2 rounded-lg bg-muted p-2"}>
          <View class="flex-row items-center gap-2 px-1">
            <Text class="flex-1 text-xs font-semibold uppercase text-muted-foreground">{title}</Text>
            <Badge text={String(col.length)} tone={col.length ? deliveryTone(s) : "muted"} />
          </View>
          {col.slice(0, BOARD_PER_COLUMN).map((d) => (
            <View role="button" onPress={() => props.onOpen(d)} class={`gap-1 ${rowBox()}`}>
              <Text class="text-sm text-foreground" style={{ numberOfLines: 1 }}>
                {d.target.replace(/^https?:\/\//, "")}
              </Text>
              <View class="flex-row flex-wrap items-center gap-1.5">
                <Text class="text-xs font-medium text-foreground">{d.route}</Text>
                {d.last_status ? <Badge text={String(d.last_status)} tone={statusTone(d.last_status)} /> : null}
                <Text class="text-xs text-muted-foreground">{`DL-${d.id}`}</Text>
              </View>
              <Text class="text-xs text-muted-foreground">{fmtTime(d.updated_at)}</Text>
              {d.last_error && s !== "delivered" ? (
                <Text class="text-xs text-danger-foreground" style={{ numberOfLines: 2 }}>
                  {d.last_error}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      );
    });
  return (
    <View class="gap-2">
      <Text class="text-xs text-muted-foreground">{T.deliveries.boardNote(BOARD_MAX)}</Text>
      <If
        when={compact()}
        else={
          <Scroll horizontal>
            <View class="flex-row items-start gap-3">{columns()}</View>
          </Scroll>
        }
      >
        <View class="gap-5">{columns()}</View>
      </If>
    </View>
  );
}

function DeliveryLine(props: { agent: Agent; d: DeliveryRow; onChanged: () => void; onOpen?: () => void }) {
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
      <View role={props.onOpen ? "button" : undefined} onPress={props.onOpen} class={`gap-1 ${rowBox(!!props.onOpen)}`}>
        <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <Badge text={d.status} tone={deliveryTone(d.status)} />
          <Text class="text-xs text-muted-foreground">{`DL-${d.id}`}</Text>
          <Text class="w-32 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
            {d.route}
          </Text>
          <Text class="min-w-[200px] flex-1 text-sm text-muted-foreground" style={{ numberOfLines: 1 }}>
            {d.target}
          </Text>
          {d.last_status ? <Badge text={String(d.last_status)} tone={statusTone(d.last_status)} /> : null}
          <If when={canEdit(props.agent.id) && (d.status === "dead" || d.status === "failed")}>
            <Btn label={T.common.retry} small onPress={retry} testID={`retry-${d.id}`} />
          </If>
        </View>
        <View class="flex-row flex-wrap gap-x-3">
          <Text class="text-xs text-muted-foreground">
            {[T.deliveries.attemptsOf(d.attempts, d.max_attempts, d.mode), d.last_status ? T.deliveries.http(d.last_status) : "", d.duration_ms ? T.deliveries.ms(d.duration_ms) : ""].filter(Boolean).join(" · ")}
          </Text>
          <Text class="text-xs text-muted-foreground">{T.deliveries.updated(fmtTime(d.updated_at))}</Text>
          {d.status === "pending" && d.next_at ? <Text class="text-xs text-muted-foreground">{T.deliveries.next(fmtTime(d.next_at))}</Text> : null}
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
