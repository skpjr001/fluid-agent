// Every logged call, filtered by kind, level and text, optionally following
// the live stream; a row opens the call as captured (headers and bodies).
import { cleanup, signal, Text, View } from "nsh";
import { Select } from "nsh/base";
import { type Agent, api, errText, type LogRow, stream } from "../api";
import { loader } from "../load";
import { LOG_KINDS, MAX_LOG_ROWS, RECONNECT_MS, T } from "../constants";
import { type Action, Actions, Badge, Btn, Chevron, Code, compact, copy, copyAction, Empty, ErrorBox, Field, fmtBytes, fmtTime, jsonAction, KV, levelTone, Modal, PageHeader, Segmented, ShareButton, shareActions, statusTone } from "../ui";
import { curlOf, headersText, prettyBody } from "./payload";

export const KINDS = LOG_KINDS;

export function Logs(props: { agent: Agent }) {
  const a = props.agent;
  const kind = signal<string | null>(null);
  const level = signal<"" | "info" | "warn" | "error">("");
  const q = signal("");
  const live = signal(false);
  const liveError = signal("");
  const rows = signal<LogRow[]>([]);
  const shown = signal<number | null>(null);
  const list = loader(async () => {
    const page = await api.logs(a, { kind: kind() ?? undefined, level: level(), q: q() });
    rows.set(page.items);
    return page;
  });

  const levels = ["debug", "info", "warn", "error"];
  const matches = (l: LogRow) => {
    if (kind() && l.kind !== kind()) return false;
    if (level() && levels.indexOf(l.level) < levels.indexOf(level())) return false;
    const t = q().trim().toLowerCase();
    if (t && ![l.msg, l.url, l.host, l.route, l.client, l.source_ip].some((v) => v && v.toLowerCase().includes(t))) return false;
    return true;
  };

  let ctl: AbortController | null = null;
  const stop = () => {
    ctl?.abort();
    ctl = null;
  };
  const follow = async () => {
    stop();
    const mine = new AbortController();
    ctl = mine;
    liveError.set("");
    while (!mine.signal.aborted) {
      try {
        await stream(a, ["logs"], (_topic, data) => {
          const l = data as LogRow;
          if (matches(l)) rows.set([l, ...rows()].slice(0, MAX_LOG_ROWS));
        }, mine.signal);
      } catch (e) {
        if (mine.signal.aborted) return;
        liveError.set(T.logs.interrupted(errText(e)));
      }
      if (!mine.signal.aborted) await new Promise((r) => setTimeout(r, RECONNECT_MS));
    }
  };
  const setLive = (on: boolean) => {
    live.set(on);
    if (on) void follow();
    else stop();
  };
  cleanup(stop);

  const refilter = () => void list.reload();

  return (
    <View class="gap-4">
      <PageHeader
        title={T.logs.title}
        subtitle={T.logs.subtitle}
        right={
          <View class="flex-row gap-2">
            <Btn label={live() ? T.logs.liveOn : T.logs.liveOff} variant={live() ? "primary" : "secondary"} onPress={() => setLive(!live())} testID="logs-live" />
            <Btn label={T.common.refresh} onPress={refilter} />
          </View>
        }
      />
      <View class="flex-row flex-wrap items-center gap-3">
        <View class="w-[180px]">
          <Select
            items={[{ value: "", title: T.logs.allKinds }, ...KINDS.map((k) => ({ value: k, title: k }))]}
            value={kind() ?? ""}
            onChange={({ value }) => {
              kind.set(value ? value : null);
              refilter();
            }}
            placeholder={T.logs.allKinds}
            testID="logs-kind"
          />
        </View>
        <Segmented
          value={level()}
          onChange={(v) => {
            level.set(v);
            refilter();
          }}
          options={[
            { value: "", label: T.logs.anyLevel },
            { value: "info", label: T.logs.infoUp },
            { value: "warn", label: T.logs.warnUp },
            { value: "error", label: T.logs.errors },
          ]}
        />
        <View class="w-[260px]">
          <Field value={q()} onChange={q.set} placeholder={T.logs.search} onSubmit={refilter} testID="logs-search" />
        </View>
        <Text class="text-xs text-muted-foreground">{list.data() ? T.logs.matching(list.data()!.total) : ""}</Text>
      </View>
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={liveError()}>
        <ErrorBox text={liveError()} />
      </If>
      <If when={list.data() && rows().length === 0}>
        <Empty text={T.logs.empty} />
      </If>
      <View class={compact() ? "gap-px overflow-hidden rounded-2xl bg-border" : "gap-px overflow-hidden rounded-md border border-border"}>
        {rows().map((l) => (
          <Actions title={T.logs.entry(l.id)} actions={rowActions(l)}>
          <If when={!compact()} else={<CompactRow l={l} onPress={() => shown.set(l.id)} />}>
          <View role="button" onPress={() => shown.set(l.id)} class="flex-row items-center gap-2.5 bg-card px-3 py-1.5 hover:bg-accent">
            <Text class="w-[130px] text-xs text-muted-foreground">{fmtTime(l.ts)}</Text>
            <View class="w-[52px]">
              <Badge text={l.level} tone={levelTone(l.level)} />
            </View>
            <View class="w-[104px]">
              <Badge text={l.kind} />
            </View>
            <Text class="w-[48px] text-xs text-muted-foreground">{l.direction === "inbound" ? T.logs.in : l.direction === "outbound" ? T.logs.out : ""}</Text>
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
          </If>
          </Actions>
        ))}
      </View>
      <If when={shown() !== null}>
        <LogPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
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
            {[fmtTime(l.ts).slice(11), l.duration_ms !== undefined ? T.logs.ms(l.duration_ms) : ""].filter(Boolean).join(" · ")}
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
            ...Object.entries(l()?.attrs ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)] as [string, string]),
          ]}
        />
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
        <If when={d.data() && !d.data()?.payload}>
          <Text class="text-sm text-muted-foreground">{T.logs.noPayload}</Text>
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
  [`${l.level.toUpperCase()} ${l.kind} · ${fmtTime(l.ts)}`, [l.msg, l.method, l.url].filter(Boolean).join(" "), l.status ? T.logs.status(l.status) : "", l.client ? T.logs.clientOf(l.client) : ""]
    .filter(Boolean)
    .join("\n");

const truncated = (size?: number, stored?: number) =>
  size !== undefined && stored !== undefined && stored < size ? T.logs.stored(fmtBytes(stored), fmtBytes(size)) : "";
