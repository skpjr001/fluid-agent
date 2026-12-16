// Every logged call: the console's Logs page on the same list API. A list
// (direction, minimum level, search and every column's filter and sort)
// and a summary of the same rows grouped by a column; a row opens the call
// as captured (RQH, RQB, RSH, RSB).
import { signal, Text, View } from "nsh";
import { type Agent, api, type LogRow, type SummaryRow } from "../api";
import { loader } from "../load";
import { LOG_KINDS, LOGS_SINCE, T } from "../constants";
import { type Col, ListBar, listState, Pager } from "../list";
import { reloadOnLive } from "../live";
import { LiveToggle } from "../LiveToggle";
import { go, takePreset } from "../store";
import { type Action, Actions, Badge, Btn, Chevron, Choice, Code, compact, copy, copyAction, Empty, ErrorBox, Field, fmtBytes, fmtTime, jsonAction, KV, levelTone, Modal, NoteRow, PageHeader, rowBox, Segmented, ShareButton, shareActions, statusTone } from "../ui";
import { curlOf, headersText, prettyBody } from "./payload";

export const KINDS = LOG_KINDS;

export const logCols: Col[] = [
  { key: "ts", label: T.logs.time, time: true, sort: true, filter: "time" },
  { key: "level", label: T.logs.level, sort: true, filter: T.logs.levels },
  { key: "direction", label: T.logs.dir, sort: true, filter: T.logs.directions },
  { key: "kind", label: T.logs.kind, sort: true, filter: LOG_KINDS.map((k) => [k, k]) },
  { key: "route", label: T.logs.route, sort: true, filter: "text" },
  { key: "client", label: T.logs.client, sort: true, filter: "text" },
  { key: "method", label: T.logs.method, sort: true, filter: "text" },
  { key: "status", label: T.logs.status, num: true, sort: true, filter: "num" },
  { key: "duration_ms", label: T.logs.duration, num: true, sort: true, filter: "num" },
  { key: "source_ip", label: T.logs.sourceIp, sort: true, filter: "text" },
  { key: "host", label: T.logs.host, sort: true, filter: "text" },
  { key: "msg", label: T.logs.message, sort: true, filter: "text" },
];

const summaryCols = (by: string): Col[] => [
  { key: "key", label: T.logs.by.find(([k]) => k === by)?.[1] ?? by, sort: true, filter: "text" },
  { key: "count", label: T.logs.count, num: true, sort: true, filter: "num" },
  { key: "errors", label: T.logs.errorsCol, num: true, sort: true, filter: "num" },
  { key: "avg_ms", label: T.logs.avgMs, num: true, sort: true, filter: "num" },
  { key: "bytes_out", label: T.logs.bytesOut, num: true, sort: true, filter: "num" },
  { key: "last_seen", label: T.logs.lastSeen, time: true, sort: true, filter: "time" },
];

export function Logs(props: { agent: Agent }) {
  const a = props.agent;
  const p = takePreset(a.id, "logs");
  const view = signal<"list" | "summary">(p?.view === "summary" ? "summary" : "list");
  const level = signal("");
  const q = signal(p?.q ?? "");
  const by = signal("kind");
  const st = listState({ cols: logCols, defaultSort: "ts:desc", pageSize: 50, initial: p?.f ?? { ts: LOGS_SINCE } });
  const sum = listState({ cols: summaryCols("kind"), defaultSort: "count:desc", pageSize: 25, prefix: "h" });
  const own = () => ({ q: q(), params: { level: level() } });
  const list = loader(() => api.logs(a, st.query(own())));
  // the summary groups the rows the list's filters pick; its own filters, sort and pages are the groups'
  const groups = loader(() => api.summary(a, by(), { ...sum.query(own()), f: st.filters() }));
  const reload = () => void (view() === "list" ? list.reload() : groups.reload());
  st.onChange(reload);
  sum.onChange(reload);
  reloadOnLive(a, ["logs"], reload, () => view() === "list" && st.page() === 1);
  const shown = signal<number | null>(null);
  const direction = () => (st.filters().direction ?? "").replace(/^=/, "");
  const drill = (g: SummaryRow) => {
    const col = logCols.find((c) => c.key === by());
    if (!col?.filter) return;
    view.set("list"); // first: the filter's change reloads the list, not the summary
    st.setFilter(by(), col.filter === "num" ? g.key : `=${g.key}`);
  };
  return (
    <View class="gap-4">
      <PageHeader title={T.logs.title} subtitle={T.logs.subtitle} right={<><LiveToggle agent={a} /><Btn label={T.common.refresh} onPress={reload} testID="logs-refresh" /></>} />
      <View class="flex-row flex-wrap items-center gap-3">
        <Segmented
          value={view()}
          onChange={(v) => {
            view.set(v);
            reload();
          }}
          options={[
            { value: "list", label: T.logs.list },
            { value: "summary", label: T.logs.summary },
          ]}
        />
        <Segmented
          value={direction()}
          onChange={(v) => st.setFilter("direction", v ? `=${v}` : "")}
          options={[
            { value: "", label: T.logs.all },
            { value: "inbound", label: T.logs.incoming },
            { value: "outbound", label: T.logs.outgoing },
          ]}
        />
        <View class="w-[130px]">
          <Choice
            testID="logs-level"
            items={[
              { value: "", title: T.logs.anyLevel },
              { value: "info", title: T.logs.infoUp },
              { value: "warn", title: T.logs.warnUp },
              { value: "error", title: T.logs.errors },
            ]}
            value={level()}
            onChange={(value) => {
              level.set(value);
              st.setPage(1);
            }}
          />
        </View>
        <If when={view() === "summary"}>
          <View class="w-[170px]">
            <Choice
              testID="logs-by"
              items={T.logs.by.map(([value, title]) => ({ value, title: `${T.logs.groupBy}: ${title}` }))}
              value={by()}
              onChange={(value) => {
                by.set(value || "kind");
                sum.clear();
              }}
            />
          </View>
        </If>
        <View class={compact() ? "w-full" : "w-[280px]"}>
          <Field value={q()} onChange={q.set} placeholder={T.logs.search} onSubmit={() => st.setPage(1)} testID="logs-search" />
        </View>
      </View>
      <If
        when={view() === "summary"}
        else={
          <>
            <ListBar agent={a} list="logs" state={st} name="logs" extra={own} total={list.data()?.total} />
            <If when={list.error()}>
              <ErrorBox text={list.error()} />
            </If>
            <If when={list.data() && list.data()!.items.length === 0}>
              <Empty text={T.logs.empty} />
            </If>
            <View class={compact() ? "gap-px overflow-hidden rounded-2xl bg-border" : "gap-px overflow-hidden rounded-md border border-border"}>
              {(list.data()?.items ?? []).map((l) => (
                <Actions title={T.logs.entry(l.id)} actions={rowActions(l)}>
                  <If when={!compact()} else={<CompactRow l={l} onPress={() => shown.set(l.id)} />}>
                    <WideRow l={l} onPress={() => shown.set(l.id)} />
                  </If>
                </Actions>
              ))}
            </View>
            <If when={list.data()}>
              <Pager state={st} total={list.data()!.total} />
            </If>
          </>
        }
      >
        <Text class="text-xs text-muted-foreground">{T.logs.summaryNote}</Text>
        <ListBar agent={a} list="summary" state={{ ...sum, cols: summaryCols(by()) }} name={`logs-summary-by-${by()}`} extra={() => ({ ...own(), f: st.filters(), params: { ...own().params, by: by() } })} total={groups.data()?.total} />
        <If when={groups.error()}>
          <ErrorBox text={groups.error()} />
        </If>
        <If when={groups.data() && groups.data()!.items.length === 0}>
          <Empty text={T.logs.summaryEmpty} />
        </If>
        <View class={compact() ? "gap-px overflow-hidden rounded-2xl bg-border" : "gap-1"}>
          {(groups.data()?.items ?? []).map((g) => (
            <GroupRow g={g} max={Math.max(1, ...(groups.data()?.items ?? []).map((x) => x.count))} onPress={() => drill(g)} />
          ))}
        </View>
        <If when={groups.data()}>
          <Pager state={sum} total={groups.data()!.total} />
        </If>
      </If>
      <If when={shown() !== null}>
        <LogPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
    </View>
  );
}

/** A group of the summary: its key, a bar of its share, counts. */
function GroupRow(props: { g: SummaryRow; max: number; onPress: () => void }) {
  const g = props.g;
  return (
    <View role="button" testID={`group-${g.key || "none"}`} onPress={props.onPress} class={`gap-1.5 ${rowBox()}`}>
      <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        <Text class="min-w-[120px] flex-1 text-sm font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {g.key || "—"}
        </Text>
        <Text class="text-xs text-muted-foreground">{T.logs.calls(g.count, g.avg_ms)}</Text>
        {g.errors ? <Badge text={T.logs.errorsN(g.errors)} tone="bad" /> : null}
        <Text class="text-xs text-muted-foreground">{fmtBytes(g.bytes_out)}</Text>
        <Text class="text-xs text-muted-foreground">{fmtTime(g.last_seen)}</Text>
      </View>
      <View class="h-1.5 overflow-hidden rounded-full bg-muted">
        <View class={`h-1.5 rounded-full ${g.errors > g.count / 2 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.max(2, (g.count / props.max) * 100)}%` }} />
      </View>
    </View>
  );
}

function WideRow(props: { l: LogRow; onPress: () => void }) {
  const l = props.l;
  return (
    <View role="button" onPress={props.onPress} class="flex-row items-center gap-2.5 bg-card px-3 py-1.5 hover:bg-accent">
      <Text class="w-[130px] text-xs text-muted-foreground">{fmtTime(l.ts)}</Text>
      <View class="w-[52px]">
        <Badge text={l.level} tone={levelTone(l.level)} />
      </View>
      <View class="w-[104px]">
        <Badge text={l.kind} />
      </View>
      <Text class="w-[36px] text-xs text-muted-foreground">{l.direction === "inbound" ? T.logs.in : l.direction === "outbound" ? T.logs.out : ""}</Text>
      {l.has_payload ? <Badge text="RQ/RS" tone="info" /> : null}
      <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
        {[l.msg, l.method, l.url].filter(Boolean).join(" · ")}
      </Text>
      {l.client || l.route ? (
        <Text class="w-[110px] text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
          {l.client ?? l.route ?? ""}
        </Text>
      ) : null}
      {l.status ? <Badge text={String(l.status)} tone={statusTone(l.status)} /> : null}
      <Text class="w-[56px] text-right text-xs text-muted-foreground">{l.duration_ms !== undefined ? T.logs.ms(l.duration_ms) : ""}</Text>
    </View>
  );
}

/** What a log row's menu offers: its message, URL, client and the row as JSON. */
export function rowActions(l: LogRow): Action[] {
  const w = T.logs.what;
  const out: Action[] = [copyAction([l.msg, l.method, l.url].filter(Boolean).join(" "), w.message)];
  if (l.url) out.push(copyAction(l.url, w.url));
  if (l.client) out.push(copyAction(l.client, w.client));
  if (l.trace_id) out.push(copyAction(l.trace_id, w.trace));
  out.push(jsonAction(l, w.entry));
  out.push(...shareActions({ title: T.logs.entry(l.id), text: logSummary(l) }));
  return out;
}

/** A log row on a phone: badges on one line, the message under them. */
function CompactRow(props: { l: LogRow; onPress: () => void }) {
  const l = props.l;
  return (
    <View role="button" onPress={props.onPress} class="flex-row items-center gap-3 bg-card px-4 py-3 active:bg-secondary">
      <View class="flex-1 gap-1.5">
        <View class="flex-row flex-wrap items-center gap-1.5">
          <Badge text={l.level} tone={levelTone(l.level)} />
          <Badge text={l.kind} />
          {l.status ? <Badge text={String(l.status)} tone={statusTone(l.status)} /> : null}
          <Text class="flex-1 text-right text-xs text-muted-foreground">
            {[l.direction === "inbound" ? T.logs.in : l.direction === "outbound" ? T.logs.out : "", fmtTime(l.ts).slice(11), l.duration_ms !== undefined ? T.logs.ms(l.duration_ms) : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text class="text-[15px] text-foreground" style={{ numberOfLines: 2 }}>
          {[l.msg, l.method, l.url].filter(Boolean).join(" · ")}
        </Text>
        {l.client || l.route ? <Text class="text-[13px] text-muted-foreground">{l.client ?? l.route ?? ""}</Text> : null}
      </View>
      <Chevron />
    </View>
  );
}

export function LogPanel(props: { agent: Agent; id: number; onClose: () => void }) {
  const d = loader(() => api.log(props.agent, props.id));
  const l = () => d.data()?.log;
  const req = () => d.data()?.payload?.request;
  const res = () => d.data()?.payload?.response;
  const eventId = () => (typeof l()?.attrs?.event_id === "string" ? (l()!.attrs!.event_id as string) : "");
  const openEvent = () => {
    props.onClose();
    go({ kind: "agent", id: props.agent.id, section: "events" }, { f: { id: `=${eventId()}` }, open: eventId() });
  };
  return (
    <Modal
      open
      title={T.logs.entry(props.id)}
      onClose={props.onClose}
      width={820}
      footer={
        <If when={d.data()}>
          <Btn label={T.common.copyJson} small onPress={() => void copy(JSON.stringify(d.data(), null, 2), T.logs.what.entry)} testID="log-copy-json" />
          <If when={req() && l()?.url}>
            <Btn label={T.copy.asCurl} small onPress={() => void copy(curlOf(l()?.method, l()!.url!, req()?.headers, req()?.body, req()?.body_base64), T.logs.what.curl)} testID="log-copy-curl" />
          </If>
          <If when={l()?.url}>
            <Btn label={T.common.copyUrl} small onPress={() => void copy(l()!.url!, T.logs.what.url)} testID="log-copy-url" />
          </If>
          <ShareLog l={l()!} />
        </If>
      }
    >
      <If when={d.error()}>
        <ErrorBox text={d.error()} />
      </If>
      <If when={l()}>
        <View class="flex-row flex-wrap gap-2">
          <Badge text={l()?.level ?? ""} tone={levelTone(l()?.level)} />
          {l()?.direction ? <Badge text={l()?.direction === "inbound" ? T.logs.in : T.logs.out} tone="info" /> : null}
          <Badge text={l()?.kind ?? ""} />
          {l()?.status ? <Badge text={String(l()?.status)} tone={statusTone(l()?.status)} /> : null}
          {d.data()?.masked ? <Badge text={T.logs.masked} tone="warn" /> : null}
        </View>
        <View selectable>
          <Text class="text-base font-medium text-foreground">{l()?.msg ?? ""}</Text>
        </View>
        <KV
          rows={[
            [T.logs.time, fmtTime(l()?.ts)],
            [T.logs.direction, l()?.direction],
            [T.logs.request, [l()?.method, l()?.url].filter(Boolean).join(" "), "copy"],
            [T.logs.host, l()?.host],
            [T.logs.client, l()?.client],
            [T.logs.route, l()?.route],
            [T.logs.sourceIp, l()?.source_ip, "copy"],
            [T.logs.duration, l()?.duration_ms !== undefined ? T.logs.ms(l()!.duration_ms!) : undefined],
            [T.logs.bytes, l()?.bytes_in || l()?.bytes_out ? `${fmtBytes(l()?.bytes_in ?? 0)} / ${fmtBytes(l()?.bytes_out ?? 0)}` : undefined],
            [T.logs.trace, l()?.trace_id, "copy"],
          ]}
        />
        <If when={eventId()}>
          <View class="flex-row">
            <Btn label={T.logs.openEvent(eventId())} small onPress={openEvent} testID="log-open-event" />
          </View>
        </If>
        <If when={d.data()?.payload}>
          <Text class="text-sm font-semibold text-foreground">{l()?.direction === "inbound" ? T.logs.exchangeIn : T.logs.exchangeOut}</Text>
          <If when={d.data()?.masked}>
            <NoteRow level="info" text={T.logs.maskedNote} />
          </If>
          <If when={l()?.attrs?.encrypted}>
            <NoteRow level="info" text={T.logs.tunnelNote} />
          </If>
        </If>
        <If when={req()}>
          <Code title={T.logs.reqHeaders} text={headersText(req()?.headers) || T.logs.noHeaders} testID="log-req-headers" />
          <If when={req()?.body || req()?.body_base64}>
            <Code title={T.logs.reqBody} text={prettyBody(req()?.body, req()?.body_base64) + truncated(req()?.size, req()?.stored)} testID="log-req-body" />
          </If>
        </If>
        <If when={res()}>
          <Code title={T.logs.resHeaders} text={headersText(res()?.headers) || T.logs.noHeaders} testID="log-res-headers" />
          <If when={res()?.body || res()?.body_base64}>
            <Code title={T.logs.resBody} text={prettyBody(res()?.body, res()?.body_base64) + truncated(res()?.size, res()?.stored)} testID="log-res-body" />
          </If>
        </If>
        <If when={req() && !res()}>
          <Text class="text-sm text-muted-foreground">{T.logs.noResponse}</Text>
        </If>
        <If when={d.data() && !d.data()?.payload}>
          <Text class="text-sm text-muted-foreground">{T.logs.noPayload}</Text>
        </If>
        <If when={l()?.attrs && Object.keys(l()!.attrs!).length > 0}>
          <Code title={T.logs.attributes} text={JSON.stringify(l()?.attrs, null, 2)} testID="log-attrs" />
        </If>
      </If>
    </Modal>
  );
}

/** Share the entry (phones): its summary and the URL, to a chat or a ticket. */
function ShareLog(props: { l: LogRow }) {
  return <ShareButton title={T.logs.entry(props.l.id)} text={logSummary(props.l)} />;
}

export const logSummary = (l: LogRow) =>
  [`${l.level.toUpperCase()} ${l.kind} · ${fmtTime(l.ts)}`, [l.msg, l.method, l.url].filter(Boolean).join(" "), l.status ? T.logs.statusN(l.status) : "", l.client ? T.logs.clientOf(l.client) : ""]
    .filter(Boolean)
    .join("\n");

const truncated = (size?: number, stored?: number) =>
  size !== undefined && stored !== undefined && stored < size ? T.logs.stored(fmtBytes(stored), fmtBytes(size)) : "";
