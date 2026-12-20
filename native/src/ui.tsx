// Shared building blocks, drawn with the app's theme tokens (nsh.json "theme")
// so they follow light and dark appearance.
import { cleanup, Clipboard, Image, openUrl, platform, safeArea, Scroll, signal, Text, token, type JSX, View, windowSize } from "nsh";
import { AlertDialog, ContextMenu, Dialog, Input, MenuItem, MenuSeparator, Select, Sheet, Switch } from "nsh/base";
import copyIcon from "../assets/copy.svg";
import { Haptics } from "nsh/mobile";
import { compact } from "./store";
import { DOT_CLASS, ICON, SHARE_MAX_CHARS, SHARE_TARGETS, T, TOAST_COPIED_MS, TOAST_MS } from "./constants";

export { compact };

const mobileOS = platform.os === "ios" || platform.os === "android";

import { GLASS, glass, SHAPE } from "./design";

type ModalProps = { open: boolean; title: string; onClose: () => void; width?: number; children?: JSX.Element; footer?: JSX.Element };

/** A modal: a centred panel on a wide window; on a phone a bottom sheet
 * that is swiped down to close. Both have a title, a close button and
 * scrolling content. */
export function Modal(props: ModalProps) {
  return (
    <If when={compact()} else={<CentredModal {...props} />}>
      <SheetModal {...props} />
    </If>
  );
}

/** The sheet shown: a sheet is drawn by `SheetHost` at the top of the
 * app, over everything (the bottom bar too), not inside the page that
 * opened it, which would clip it. */
const sheetSlot = signal<ModalProps | null>(null);

function SheetModal(props: ModalProps) {
  sheetSlot.set(props);
  cleanup(() => {
    if (sheetSlot() === props) sheetSlot.set(null);
  });
  return null;
}

/** Where sheets are drawn: once, at the top of the phone layout. */
export function SheetHost() {
  // drawn anew when one sheet replaces another (a detail opening its editor)
  return <>{sheetSlot() ? <SheetView p={sheetSlot()!} /> : null}</>;
}

function SheetView(props: { p: ModalProps }) {
  const p = props.p;
  return (
    <Sheet
      open={p.open}
      side="bottom"
      detents={[{ fraction: 0.92 }]}
      closeOnSwipe
      grabber
      grabberClass="items-center pb-1 pt-2"
      grabberContent={<View class="h-1.5 w-10 rounded-full bg-muted-foreground/30" />}
      grabberAccessibilityLabel={T.common.sheetHeight}
      accessibilityLabel={p.title}
      onOpenChange={({ open }) => {
        if (!open) p.onClose();
      }}
      backdropClass="bg-black/40"
      popupClass="rounded-t-2xl bg-popover"
      footer={p.footer ? <View class="flex-row flex-wrap justify-end gap-2 border-t border-border px-4 pt-3">{p.footer}</View> : undefined}
      footerStyle={{ paddingBottom: safeArea().bottom + 12 }}
    >
      <View class="flex-1">
        <View class="flex-row items-center gap-2 px-4 pb-3">
          <Text class="flex-1 text-lg font-semibold text-popover-foreground" style={{ numberOfLines: 1 }}>
            {p.title}
          </Text>
          <View role="button" accessibilityLabel={T.common.close} onPress={p.onClose} hitSlop={8} class="h-8 w-8 items-center justify-center rounded-full bg-secondary active:bg-accent">
            <Text class="text-sm text-muted-foreground">✕</Text>
          </View>
        </View>
        <Scroll testID="modal-body" style={{ flex: 1 }}>
          <View class="gap-3 px-4 pb-6">{p.children}</View>
          <View testID="modal-end" style={{ height: p.footer ? 1 : safeArea().bottom + 1 }} />
        </Scroll>
      </View>
    </Sheet>
  );
}

function CentredModal(props: ModalProps) {
  return (
    <Dialog
      open={props.open}
      animation="fade"
      accessibilityLabel={props.title}
      onOpenChange={({ open }) => {
        if (!open) props.onClose();
      }}
      backdropClass="bg-black/40"
      style={{
        margin: "auto",
        width: Math.min(props.width ?? 640, windowSize().width - safeArea().left - safeArea().right - 24),
        maxHeight: Math.floor((windowSize().height - safeArea().top - safeArea().bottom) * 0.9),
      }}
    >
      <View class="overflow-hidden rounded-xl border border-border bg-popover" style={{ flexShrink: 1, maxHeight: "100%" }}>
        <View class="flex-row items-center gap-2 border-b border-border px-4 py-3">
          <Text class="flex-1 text-base font-semibold text-popover-foreground" style={{ numberOfLines: 1 }}>
            {props.title}
          </Text>
          <View role="button" accessibilityLabel={T.common.close} onPress={props.onClose} class="rounded px-2 py-1 hover:bg-accent">
            <Text class="text-sm text-muted-foreground">✕</Text>
          </View>
        </View>
        <Scroll testID="modal-body" style={{ flexShrink: 1, minHeight: 0 }}>
          <View class="gap-3 p-4">{props.children}</View>
          <View testID="modal-end" style={{ height: 1 }} />
        </Scroll>
        {props.footer ? <View class="flex-row justify-end gap-2 border-t border-border px-4 py-3">{props.footer}</View> : null}
      </View>
    </Dialog>
  );
}

// ---------------------------------------------------------------- format

export function fmtTime(ts?: string): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return ts;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** A time of day ("15:42:10"), with the date when it isn't today. */
export function fmtClock(ts?: string | number): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return d.toDateString() === new Date().toDateString() ? clock : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
}

/** The time now, renewed every second once a screen reads it: every "8s
 * ago" counts up on its own instead of jumping when new data comes. */
const nowSig = signal(Date.now());
let ticking: ReturnType<typeof setInterval> | undefined;
export function now(): number {
  ticking ??= setInterval(() => nowSig.set(Date.now()), 1000);
  return nowSig();
}

export function fmtAgo(ms?: number): string {
  if (!ms) return T.common.never;
  const s = Math.max(0, Math.round((now() - ms) / 1000));
  if (s < 5) return T.common.justNow;
  if (s < 60) return T.common.ago(s, "s");
  if (s < 3600) return T.common.ago(Math.floor(s / 60), "m");
  return T.common.ago(Math.floor(s / 3600), "h");
}

export function fmtUptime(sec?: number): string {
  if (sec === undefined) return "";
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${sec % 60}s`;
}

export function fmtBytes(n?: number): string {
  if (n === undefined || n === null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

export const plural = T.common.plural;

// ---------------------------------------------------------------- tones

/** Atlassian's semantic appearances: ok success, warn moved, bad removed,
 * info in progress, new discovery, muted default. */
export type Tone = "ok" | "warn" | "bad" | "info" | "new" | "muted";

// The admin console's lozenges: a tinted background and a darker text of
// the same hue (theme tokens, light and dark).
/** A tone's subtle surface. */
export const toneBox: Record<Tone, string> = {
  ok: "bg-success border-transparent",
  warn: "bg-warning border-transparent",
  bad: "bg-danger border-transparent",
  info: "bg-info border-transparent",
  new: "bg-discovery border-transparent",
  muted: "bg-secondary border-transparent",
};
/** A tone's glass tint: the theme token clear glass takes on (toasts). */
export const TOAST_TINT = { ok: "success", warn: "warning", bad: "danger", info: "info", new: "discovery", muted: "secondary" } as const satisfies Record<Tone, string>;
/** A tone's text colour (the subtle surface's foreground). */
export const toneText: Record<Tone, string> = {
  ok: "text-success-foreground",
  warn: "text-warning-foreground",
  bad: "text-danger-foreground",
  info: "text-info-foreground",
  new: "text-discovery-foreground",
  muted: "text-subtle",
};

export function statusTone(status?: number): Tone {
  if (!status) return "muted";
  if (status >= 500) return "bad";
  if (status >= 400) return "warn";
  if (status >= 300) return "info";
  return "ok";
}

export function levelTone(level?: string): Tone {
  if (level === "error") return "bad";
  if (level === "warn") return "warn";
  if (level === "debug") return "muted";
  return "info";
}

export function deliveryTone(s?: string): Tone {
  switch (s) {
    case "delivered":
      return "ok";
    case "dead":
      return "bad";
    case "failed":
    case "pending":
    case "inflight":
      return "warn";
    default:
      return "muted";
  }
}

// ---------------------------------------------------------------- pieces

export function Badge(props: { text: string; tone?: Tone }) {
  const t = () => props.tone ?? "muted";
  return (
    <View class={`self-start px-1 py-px ${toneBox[t()]}`} style={{ borderRadius: SHAPE.lozenge }}>
      <Text class={`text-[11px] font-bold uppercase ${toneText[t()]}`} style={{ numberOfLines: 1 }}>{props.text}</Text>
    </View>
  );
}

export function Dot(props: { state: "unknown" | "checking" | "up" | "down" }) {
  const c = () => DOT_CLASS[props.state];
  return <View accessibilityLabel={props.state} class={`h-2 w-2 rounded-full ${c()}`} />;
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Btn(props: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  testID?: string;
}) {
  const v = () => props.variant ?? "secondary";
  // capsules of glass: primary and danger are tinted (Atlassian blue, red),
  // secondary is clear glass, ghost has none
  const box = () =>
    ({
      primary: "bg-primary hover:bg-primary-hover active:opacity-85",
      secondary: `${GLASS} hover:bg-glass-strong active:opacity-80`,
      ghost: "hover:bg-accent active:bg-accent/80",
      danger: "bg-destructive hover:opacity-90 active:opacity-80",
    })[v()];
  const material = () =>
    ({
      primary: glass("prominent", { tint: "primary" }),
      secondary: glass("control"),
      ghost: { borderRadius: SHAPE.control },
      danger: glass("prominent", { tint: "destructive" }),
    })[v()];
  const txt = () => ({ primary: "text-primary-foreground", secondary: "text-foreground", ghost: "text-primary", danger: "text-bold-foreground" })[v()];
  const off = () => !!(props.disabled || props.busy);
  const size = () => (compact() ? (props.small ? "h-8 px-3" : "h-9 px-4") : props.small ? "h-7 px-3" : "h-8 px-3.5");
  return (
    <View
      role="button"
      testID={props.testID}
      onPress={() => {
        if (!off()) props.onPress();
      }}
      accessibilityState={{ disabled: off(), busy: !!props.busy }}
      hitSlop={compact() ? 6 : undefined}
      class={`flex-row items-center justify-center ${size()} ${box()} ${off() ? "opacity-50" : ""}`}
      style={material()}
    >
      <Text class={`${compact() ? "text-[13px]" : props.small ? "text-xs" : "text-sm"} ${v() === "secondary" ? "font-medium" : "font-semibold"} ${txt()}`} style={{ numberOfLines: 1 }}>{props.busy ? "…" : props.label}</Text>
    </View>
  );
}

export function Field(props: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  masked?: boolean;
  multiline?: boolean;
  mono?: boolean;
  rows?: number;
  help?: string;
  testID?: string;
  onSubmit?: () => void;
}) {
  return (
    <View class="gap-1.5">
      {props.label ? <Text class={`${compact() ? "text-[13px]" : "text-xs"} font-medium text-muted-foreground`}>{props.label}</Text> : null}
      <Input
        testID={props.testID}
        value={props.value}
        onChange={({ value }) => props.onChange(value)}
        onSubmit={props.onSubmit ? () => props.onSubmit!() : undefined}
        placeholder={props.placeholder}
        masked={props.masked}
        multiline={props.multiline}
        autoCapitalize="none"
        autoCorrect={false}
        class={`border border-input bg-background text-foreground focus:border-ring ${props.mono ? "font-mono" : ""} ${
          compact() ? `rounded-xl px-3.5 ${props.mono ? "text-sm" : "text-base"} ${props.multiline ? "py-2.5" : "h-11"}` : `rounded px-2.5 text-sm ${props.multiline ? "py-2" : "h-8"}`
        }`}
        style={props.multiline ? { height: (props.rows ?? 12) * 18 + 16 } : undefined}
      />
      {props.help ? <Text class="text-xs text-muted-foreground">{props.help}</Text> : null}
    </View>
  );
}

/** One value of a few (a filter, a group-by, rows per page): the chosen
 * title and a chevron, opening the platform's list (a popup on desktops, a
 * sheet on phones). `testID` names the trigger. */
export function Choice(props: { items: { value: string; title: string }[]; value: string; onChange: (v: string) => void; testID?: string; accessibilityLabel?: string }) {
  const title = () => props.items.find((i) => i.value === props.value)?.title ?? props.items[0]?.title ?? "";
  return (
    <Select
      items={props.items}
      value={props.value}
      accessibilityLabel={props.accessibilityLabel}
      onChange={({ value }) => props.onChange(value ?? "")}
      popupClass="rounded-md border border-border bg-popover py-1"
      itemClass="px-3 py-1.5 focus:bg-accent selected:bg-accent"
      trigger={
        <View
          role="button"
          testID={props.testID}
          class={`flex-row items-center gap-2 border border-input bg-background ${compact() ? "h-10 rounded-xl px-3.5" : "h-8 rounded px-2.5"} hover:border-ring`}
        >
          <Text class={`flex-1 ${compact() ? "text-[15px]" : "text-sm"} text-foreground`} style={{ numberOfLines: 1 }}>
            {title()}
          </Text>
          <Text class="text-xs text-muted-foreground">▾</Text>
        </View>
      }
    />
  );
}

export function Card(props: { title?: string; right?: JSX.Element; children?: JSX.Element; class?: string }) {
  return (
    <If when={compact()} else={<WideCard {...props} />}>
      <View class="w-full gap-2">
        {props.title || props.right ? (
          <View class="min-h-[28px] flex-row items-end gap-2 px-4">
            <Text class="flex-1 text-[13px] font-semibold uppercase text-muted-foreground">{props.title ?? ""}</Text>
            {props.right}
          </View>
        ) : null}
        <View class={`gap-3 p-4 ${GLASS}`} style={glass("card")}>{props.children}</View>
      </View>
    </If>
  );
}

function WideCard(props: { title?: string; right?: JSX.Element; children?: JSX.Element; class?: string }) {
  return (
    <View class={`${GLASS} ${props.class ?? ""}`} style={glass("card")}>
      {props.title ? (
        <View class="flex-row items-center gap-2 border-b border-glass-edge px-4 py-3">
          <Text class="flex-1 text-sm font-semibold text-card-foreground">{props.title}</Text>
          {props.right}
        </View>
      ) : null}
      <View class="gap-2 p-4">{props.children}</View>
    </View>
  );
}

export function Stat(props: { label: string; value: string | number; tone?: Tone; hint?: string; onPress?: () => void; testID?: string }) {
  return (
    <View
      role={props.onPress ? "button" : undefined}
      testID={props.testID}
      onPress={props.onPress}
      class={`min-w-[150px] flex-1 gap-1 px-4 py-3 ${GLASS} ${props.onPress ? "hover:border-ring active:opacity-80" : ""}`}
      style={glass(props.onPress ? "control" : "card", { shape: "card" })}
    >
      <Text class="text-xs font-medium text-subtle">{props.label}</Text>
      <Text class={`text-2xl font-semibold ${props.tone && props.tone !== "muted" ? toneText[props.tone] : "text-card-foreground"}`}>{String(props.value)}</Text>
      {props.hint ? <Text class="text-xs text-muted-foreground">{props.hint}</Text> : null}
    </View>
  );
}

export function Empty(props: { text: string; children?: JSX.Element }) {
  return (
    <View class={`items-center justify-center gap-3 px-6 py-10 ${compact() ? "rounded-2xl bg-card" : "rounded-lg border border-dashed border-border"}`}>
      <Text class="text-center text-sm text-muted-foreground">{props.text}</Text>
      {props.children}
    </View>
  );
}

export function ErrorBox(props: { text: string; tone?: Tone; testID?: string }) {
  const t = () => props.tone ?? "bad";
  return (
    <View testID={props.testID} class={`rounded-lg border px-3 py-2 ${toneBox[t()]}`}>
      <Text class={`text-sm ${toneText[t()]}`}>{props.text}</Text>
    </View>
  );
}

export function NoteRow(props: { level: string; text: string }) {
  const t: Tone = props.level === "error" ? "bad" : props.level === "warn" ? "warn" : "info";
  return (
    <View class="flex-row items-start gap-2">
      <Badge text={props.level} tone={t} />
      <Text class="flex-1 text-sm text-foreground">{props.text}</Text>
    </View>
  );
}

/** Label / value rows. Every value can be copied: held (phones) or right
 * clicked (desktops); rows whose value is a URL, address, path or id also
 * show a copy button. */
export function KV(props: { rows: [string, string | number | undefined | null, ("copy" | "open")?][] }) {
  return (
    <View class="gap-1.5">
      {props.rows
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v, mark]) => (
          <Actions title={k} actions={[copyAction(String(v), k), { label: T.copy.labelled(k), copy: `${k}: ${v}`, what: k }, ...(mark === "open" ? [openAction(String(v))] : [])]}>
            <View class={compact() ? "gap-0.5" : "flex-row items-center gap-3"}>
              <Text class={compact() ? "text-[13px] text-muted-foreground" : "w-40 text-sm text-muted-foreground"}>{k}</Text>
              <View class="flex-1 flex-row items-center gap-2">
                <View class="flex-1" selectable>
                  <Text class="text-sm text-foreground">{String(v)}</Text>
                </View>
                {mark ? <CopyButton text={String(v)} what={k} /> : null}
              </View>
            </View>
          </Actions>
        ))}
    </View>
  );
}

/** Monospaced text in a box (headers, bodies, JSON, tokens), with a title
 * and a copy button over it. */
export function Code(props: { text: string; title?: string; what?: string; copy?: boolean; testID?: string }) {
  const what = () => props.what ?? props.title ?? T.copy.text;
  return (
    <View class="gap-1.5">
      {props.title || props.copy !== false ? (
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-sm font-semibold text-foreground">{props.title ?? ""}</Text>
          {props.copy !== false ? <CopyButton text={props.text} what={what()} label={T.common.copy} testID={props.testID ? `${props.testID}-copy` : undefined} /> : null}
        </View>
      ) : null}
      <Actions title={props.title} actions={[copyAction(props.text, what())]}>
        <View testID={props.testID} class={`border border-border bg-muted px-3 py-2 ${compact() ? "rounded-xl" : "rounded"}`} selectable>
          <Text class="font-mono text-xs text-foreground">{props.text}</Text>
        </View>
      </Actions>
    </View>
  );
}

/** A row of choices, one selected (a segmented control). */
export function Segmented<T extends string>(props: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <Scroll horizontal class="max-w-full grow-0 self-start">
    <View class={`flex-row p-0.5 ${GLASS}`} style={glass("control", { elevation: "none" })}>
      {props.options.map((o) => (
        <View
          role="tab"
          accessibilityState={{ selected: props.value === o.value }}
          onPress={() => {
            if (mobileOS && props.value !== o.value) Haptics.selection();
            props.onChange(o.value);
          }}
          class={`${compact() ? "px-3 py-1.5" : "px-3 py-1"} ${props.value === o.value ? "bg-card" : "hover:bg-card/50"}`}
          style={{ borderRadius: SHAPE.control, ...(props.value === o.value ? { boxShadow: glass("control").boxShadow } : {}) }}
        >
          <Text class={`${compact() ? "text-[13px]" : "text-xs"} ${props.value === o.value ? "font-semibold text-primary" : "font-medium text-subtle"}`}>{o.label}</Text>
        </View>
      ))}
    </View>
    </Scroll>
  );
}

/** A page's header: the title, the description under it, then its actions. */
export function PageHeader(props: { title: string; subtitle?: string; right?: JSX.Element }) {
  return (
    <View class={compact() ? "gap-3 px-1" : "gap-3 pb-1"}>
      <View class="gap-0.5">
        <If when={!compact()}>
          <Text class="text-[24px] font-semibold text-foreground">{props.title}</Text>
        </If>
        {props.subtitle ? <Text class="text-sm text-subtle">{props.subtitle}</Text> : null}
      </View>
      {props.right ? <View class="flex-row flex-wrap items-center gap-2">{props.right}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- lists

/** A list's box: separate bordered rows on a wide window; on a phone an
 * inset grouped list, its rows divided by hairlines (the gaps show the
 * border colour behind them). */
export const listBox = () => (compact() ? "gap-px overflow-hidden rounded-2xl bg-border" : "gap-1");
/** A row of such a list: pressable rows highlight while held on a phone. */
export const rowBox = (pressable = true) =>
  compact() ? `bg-card px-4 py-3 ${pressable ? "active:bg-secondary" : ""}` : `rounded border border-border bg-card px-3 py-2 ${pressable ? "hover:border-ring" : ""}`;

/** The chevron that ends a row that opens something, on a phone. */
export function Chevron() {
  return (
    <If when={compact()}>
      <Text class="text-lg text-muted-foreground/60">›</Text>
    </If>
  );
}

// ---------------------------------------------------------------- copy, open

/** Puts `text` on the clipboard and says so. */
export async function copy(text: string, what: string = T.copy.text) {
  try {
    const r = await Clipboard.writeText(text);
    if (r === "failed") flash(T.copy.failed(what), "bad");
    else flash(T.copy.copied(what), "ok", TOAST_COPIED_MS);
  } catch (e) {
    flash(T.copy.error(e instanceof Error ? e.message : String(e)), "bad");
  }
}

/** Opens a web address in the browser. */
export async function openLink(url: string) {
  try {
    const r = await openUrl(url);
    if (!r.opened) flash(T.copy.noApp(url), "warn");
  } catch (e) {
    flash(T.copy.openFailed(url, e instanceof Error ? e.message : String(e)), "bad");
  }
}

/** Whether this platform has a share sheet (iOS, Android, macOS; not Linux
 * or Windows), known once asked at start. */
export const canShare = signal(false);
/** Asks again whether there is a share sheet (on start, and as share buttons appear). */
type ShareModule = (typeof import("nsh-extra"))["Share"];
let shareModule: Promise<ShareModule | null> | null = null;
/** nsh-extra's Share, linked only where there is a share sheet (nsh.json
 * "targets"): loaded on first use, null elsewhere. */
const loadShare = () =>
  (shareModule ??= SHARE_TARGETS.includes(platform.os) ? import("nsh-extra").then((m) => m.Share, () => null) : Promise.resolve(null));

export function refreshShare() {
  void loadShare().then((Share) => (Share ? Share.available() : false)).then(
    (v) => {
      if (v !== canShare()) canShare.set(v);
    },
    () => canShare.set(false),
  );
}
refreshShare();

/** Opens the system's share sheet with `text`, a link or local files. */
export async function share(content: { title?: string; text?: string; url?: string; files?: string[] }) {
  try {
    const Share = await loadShare();
    if (!Share) throw new Error("no share sheet here");
    await Share.show({ ...content, text: content.text?.slice(0, SHARE_MAX_CHARS) });
  } catch (e) {
    flash(T.copy.shareFailed(e instanceof Error ? e.message : String(e)), "bad");
  }
}

/** A Share button, shown only where there is a share sheet. */
export function ShareButton(props: { title?: string; text?: string; url?: string; label?: string; testID?: string }) {
  refreshShare();
  return (
    <If when={canShare()}>
      <Btn label={props.label ?? T.common.share} small onPress={() => void share({ title: props.title, text: props.text, url: props.url })} testID={props.testID ?? "share"} />
    </If>
  );
}

/** A menu's Share entry, where there is a share sheet (else nothing). */
export const shareActions = (content: { title?: string; text?: string; url?: string }): Action[] =>
  canShare() ? [{ label: T.common.share, run: () => void share(content), icon: ICON.share }] : [];

/** One entry of an `Actions` menu: copies `copy`, or runs `run`. */
export type Action = { label: string; copy?: string; what?: string; run?: () => void; icon?: string; destructive?: boolean };

export const copyAction = (text: string, what: string, label = T.copy.action(what)): Action => ({ label, copy: text, what, icon: ICON.copy });
export const jsonAction = (value: unknown, what: string = T.copy.json): Action => ({ label: T.copy.asJson, copy: JSON.stringify(value, null, 2), what, icon: ICON.json });
export const openAction = (url: string): Action => ({ label: T.common.openInBrowser, run: () => void openLink(url), icon: ICON.open });

const runAction = (a: Action) => {
  if (a.copy !== undefined) void copy(a.copy, a.what ?? "Text");
  else a.run?.();
};

/** A menu of actions on `children`: a finger held on it (phones: the
 * system's menu on iOS, a sheet elsewhere) or a right click (desktops). */
export function Actions(props: { actions: Action[]; title?: string; children: JSX.Element; testID?: string }) {
  const acts = () => props.actions.filter((a) => a.copy !== "" );
  return (
    <ContextMenu
      testID={props.testID}
      title={props.title}
      items={platform.os === "ios" ? acts().map((a, i) => ({ id: String(i), label: a.label, icon: a.icon ?? null, destructive: a.destructive })) : undefined}
      onSelect={({ id }) => {
        const a = acts()[Number(id)];
        if (a) runAction(a);
      }}
      trigger={props.children}
      grabber
      grabberClass="items-center pb-1 pt-2"
      grabberContent={<View class="h-1.5 w-10 rounded-full bg-muted-foreground/30" />}
      backdropClass="bg-black/40"
      popupClass={compact() ? "rounded-t-2xl bg-popover px-2 pt-1" : "min-w-[190px] rounded-md border border-border bg-popover p-1 shadow-lg"}
      popupStyle={compact() ? { paddingBottom: safeArea().bottom + 8 } : undefined}
    >
      <>
        {compact() && props.title ? (
          <View class="px-3 pb-2 pt-1">
            <Text class="text-[13px] font-semibold text-muted-foreground" style={{ numberOfLines: 1 }}>
              {props.title}
            </Text>
          </View>
        ) : null}
        {compact() && props.title ? <MenuSeparator class="h-px bg-border" /> : null}
        {acts().map((a) => (
          <MenuItem
            onSelect={() => runAction(a)}
            destructive={a.destructive}
            class={compact() ? "rounded-xl px-3 py-3.5 active:bg-accent" : "rounded px-2.5 py-1.5 hover:bg-accent focus:bg-accent"}
          >
            <Text class={`${compact() ? "text-[16px]" : "text-sm"} ${a.destructive ? "text-danger-foreground" : "text-popover-foreground"}`}>{a.label}</Text>
          </MenuItem>
        ))}
      </>
    </ContextMenu>
  );
}

/** A small copy button: the copy icon (with a label on wide windows when given). */
export function CopyButton(props: { text: string; what: string; label?: string; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={T.copy.action(props.what)}
      onPress={() => void copy(props.text, props.what)}
      hitSlop={8}
      class={`flex-row items-center gap-1.5 ${compact() ? "h-7 rounded-full bg-secondary px-2.5 active:bg-accent" : "h-6 rounded px-1.5 hover:bg-accent"}`}
    >
      <Image src={copyIcon} accessibilityLabel="" style={{ width: compact() ? 14 : 13, height: compact() ? 14 : 13, tintColor: token("muted-foreground") }} />
      {props.label ? <Text class={`${compact() ? "text-xs" : "text-xs"} font-medium text-muted-foreground`}>{props.label}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------- toast

export const toast = signal<{ text: string; tone: Tone; id: number } | null>(null);
let toastId = 0;
export function flash(text: string, tone: Tone = "ok", ms = TOAST_MS) {
  const id = ++toastId;
  toast.set({ text, tone, id });
  if (mobileOS) Haptics.notification(tone === "bad" ? "error" : tone === "warn" ? "warning" : "success");
  setTimeout(() => {
    if (toast()?.id === id) toast.set(null);
  }, ms);
}

export function Toaster() {
  return (
    <If when={toast()}>
      <View class={compact() ? "absolute left-4 right-4" : "absolute bottom-4 right-4 max-w-[420px]"} style={compact() ? { bottom: safeArea().bottom + 16 } : undefined}>
        <View
          testID="toast"
          class={`px-3.5 py-2.5 ${compact() ? "py-3" : ""} ${GLASS}`}
          style={glass("overlay", { tint: TOAST_TINT[toast()?.tone ?? "info"] })}
        >
          <Text class={`text-sm ${toneText[toast()?.tone ?? "info"]}`}>{toast()?.text ?? ""}</Text>
        </View>
      </View>
    </If>
  );
}

/** An on/off setting: its label and the system-styled switch after it. */
export function Toggle(props: { label: string; checked: boolean; onChange: (on: boolean) => void; testID?: string; disabled?: boolean }) {
  return (
    <Switch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange(checked)}
      class={`w-full flex-row items-center gap-3 ${compact() ? "min-h-[52px] px-4" : ""}`}
      trackClass="h-6 w-10 rounded-full bg-border-strong checked:bg-primary"
      thumbClass="m-0.5 h-5 w-5 rounded-full bg-background checked:translate-x-4"
    >
      <Text class={`flex-1 ${compact() ? "text-[16px] text-card-foreground" : "text-sm text-foreground"}`}>{props.label}</Text>
    </Switch>
  );
}

/** Asks before something that cannot be undone; resolves true when confirmed. */
export async function confirm(title: string, description: string, action: string = T.common.delete): Promise<boolean> {
  const r = await AlertDialog.show({
    title,
    description,
    actions: [
      { label: T.common.cancel, role: "cancel", id: "cancel" },
      { label: action, role: "destructive", id: "ok" },
    ],
    closeOnEscape: true,
  });
  return r.action === "ok";
}
