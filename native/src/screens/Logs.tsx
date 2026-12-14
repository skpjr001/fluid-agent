// Every logged call, filtered by kind, level and text, optionally following
// the live stream; a row opens the call as captured (headers and bodies).
import { cleanup, signal, Text, View } from "nsh";
import { Select } from "nsh/base";
import { type Agent, api, errText, type LogRow, stream } from "../api";
import { loader } from "../load";
import { Badge, Btn, Chevron, Code, compact, Empty, ErrorBox, Field, fmtBytes, fmtTime, KV, levelTone, Modal, PageHeader, Segmented, statusTone } from "../ui";
import { headersText, prettyBody } from "./payload";

export const KINDS = ["proxy_http", "proxy_connect", "proxy_denied", "forward", "relay", "webhook", "ingest", "delivery", "auth", "admin", "config", "system", "app"];
const MAX_ROWS = 300;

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
          if (matches(l)) rows.set([l, ...rows()].slice(0, MAX_ROWS));
        }, mine.signal);
      } catch (e) {
        if (mine.signal.aborted) return;
        liveError.set(`live stream interrupted: ${errText(e)}; reconnecting`);
      }
      if (!mine.signal.aborted) await new Promise((r) => setTimeout(r, 3000));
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
        title="Logs"
        subtitle="Proxy calls, relays, forwards, webhooks, deliveries and admin changes"
        right={
          <View class="flex-row gap-2">
            <Btn label={live() ? "Live: on" : "Live: off"} variant={live() ? "primary" : "secondary"} onPress={() => setLive(!live())} testID="logs-live" />
            <Btn label="Refresh" onPress={refilter} />
          </View>
        }
      />
      <View class="flex-row flex-wrap items-center gap-3">
        <View class="w-[180px]">
          <Select
            items={[{ value: "", title: "All kinds" }, ...KINDS.map((k) => ({ value: k, title: k }))]}
            value={kind() ?? ""}
            onChange={({ value }) => {
              kind.set(value ? value : null);
              refilter();
            }}
            placeholder="All kinds"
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
            { value: "", label: "Any level" },
            { value: "info", label: "Info+" },
            { value: "warn", label: "Warn+" },
            { value: "error", label: "Errors" },
          ]}
        />
        <View class="w-[260px]">
          <Field value={q()} onChange={q.set} placeholder="Search message, URL, host… (Enter)" onSubmit={refilter} testID="logs-search" />
        </View>
        <Text class="text-xs text-muted-foreground">{list.data() ? `${list.data()!.total} matching` : ""}</Text>
      </View>
      <If when={list.error()}>
        <ErrorBox text={list.error()} />
      </If>
      <If when={liveError()}>
        <ErrorBox text={liveError()} />
      </If>
      <If when={list.data() && rows().length === 0}>
        <Empty text="No log entries match." />
      </If>
      <View class={compact() ? "gap-px overflow-hidden rounded-2xl bg-border" : "gap-px overflow-hidden rounded-md border border-border"}>
        {rows().map((l) => (
          <If when={!compact()} else={<CompactRow l={l} onPress={() => shown.set(l.id)} />}>
          <View role="button" onPress={() => shown.set(l.id)} class="flex-row items-center gap-2.5 bg-card px-3 py-1.5 hover:bg-accent">
            <Text class="w-[130px] text-xs text-muted-foreground">{fmtTime(l.ts)}</Text>
            <View class="w-[52px]">
              <Badge text={l.level} tone={levelTone(l.level)} />
            </View>
            <View class="w-[104px]">
              <Badge text={l.kind} />
            </View>
            <Text class="w-[48px] text-xs text-muted-foreground">{l.direction === "inbound" ? "IN" : l.direction === "outbound" ? "OUT" : ""}</Text>
            <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
              {[l.msg, l.method, l.url].filter(Boolean).join(" · ")}
            </Text>
            {l.client || l.route ? (
              <Text class="w-[110px] text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                {l.client ?? l.route ?? ""}
              </Text>
            ) : null}
            {l.status ? <Badge text={String(l.status)} tone={statusTone(l.status)} /> : null}
            <Text class="w-[56px] text-right text-xs text-muted-foreground">{l.duration_ms !== undefined ? `${l.duration_ms} ms` : ""}</Text>
          </View>
          </If>
        ))}
      </View>
      <If when={shown() !== null}>
        <LogPanel agent={a} id={shown()!} onClose={() => shown.set(null)} />
      </If>
    </View>
  );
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
            {[fmtTime(l.ts).slice(11), l.duration_ms !== undefined ? `${l.duration_ms} ms` : ""].filter(Boolean).join(" · ")}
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
    <Modal open title={`Log #${props.id}`} onClose={props.onClose} width={820}>
      <If when={d.error()}>
        <ErrorBox text={d.error()} />
      </If>
      <If when={l()}>
        <View class="flex-row flex-wrap gap-2">
          <Badge text={l()?.level ?? ""} tone={levelTone(l()?.level)} />
          <Badge text={l()?.kind ?? ""} />
          {l()?.status ? <Badge text={String(l()?.status)} tone={statusTone(l()?.status)} /> : null}
          {d.data()?.masked ? <Badge text="credentials masked (viewer)" tone="warn" /> : null}
        </View>
        <View selectable>
          <Text class="text-base font-medium text-foreground">{l()?.msg ?? ""}</Text>
        </View>
        <KV
          rows={[
            ["Time", fmtTime(l()?.ts)],
            ["Direction", l()?.direction],
            ["Request", [l()?.method, l()?.url].filter(Boolean).join(" ")],
            ["Host", l()?.host],
            ["Client", l()?.client],
            ["Route", l()?.route],
            ["Source IP", l()?.source_ip],
            ["Duration", l()?.duration_ms !== undefined ? `${l()?.duration_ms} ms` : undefined],
            ["Bytes in / out", l()?.bytes_in || l()?.bytes_out ? `${fmtBytes(l()?.bytes_in ?? 0)} / ${fmtBytes(l()?.bytes_out ?? 0)}` : undefined],
            ["Trace", l()?.trace_id],
            ...Object.entries(l()?.attrs ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)] as [string, string]),
          ]}
        />
        <If when={req()}>
          <Text class="text-sm font-semibold text-foreground">Request</Text>
          <Code text={headersText(req()?.headers) || "(no headers)"} />
          <If when={req()?.body || req()?.body_base64}>
            <Code text={prettyBody(req()?.body, req()?.body_base64) + truncated(req()?.size, req()?.stored)} />
          </If>
        </If>
        <If when={res()}>
          <Text class="text-sm font-semibold text-foreground">Response</Text>
          <Code text={headersText(res()?.headers) || "(no headers)"} />
          <If when={res()?.body || res()?.body_base64}>
            <Code text={prettyBody(res()?.body, res()?.body_base64) + truncated(res()?.size, res()?.stored)} />
          </If>
        </If>
        <If when={d.data() && !d.data()?.payload}>
          <Text class="text-sm text-muted-foreground">No request or response was captured for this entry.</Text>
        </If>
      </If>
    </Modal>
  );
}

const truncated = (size?: number, stored?: number) =>
  size !== undefined && stored !== undefined && stored < size ? `\n… (${fmtBytes(stored)} of ${fmtBytes(size)} stored)` : "";
