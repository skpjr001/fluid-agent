// Shared building blocks, drawn with the app's theme tokens (nsh.json "theme")
// so they follow light and dark appearance.
import { safeArea, Scroll, signal, Text, type JSX, View, windowSize } from "nsh";
import { AlertDialog, Dialog, Input } from "nsh/base";

/** A centred modal panel with a title bar, a close button and scrolling content. */
/** Phones and narrow windows (below 760 points wide). */
export const compact = () => windowSize().width < 760;

export function Modal(props: { open: boolean; title: string; onClose: () => void; width?: number; children?: JSX.Element; footer?: JSX.Element }) {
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
          <View role="button" accessibilityLabel="Close" onPress={props.onClose} class="rounded px-2 py-1 hover:bg-accent">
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

export function fmtAgo(ms?: number): string {
  if (!ms) return "never";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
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

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- tones

export type Tone = "ok" | "warn" | "bad" | "info" | "muted";

const toneBox: Record<Tone, string> = {
  ok: "bg-emerald-500/15 border-emerald-500/30",
  warn: "bg-amber-500/15 border-amber-500/30",
  bad: "bg-red-500/15 border-red-500/30",
  info: "bg-sky-500/15 border-sky-500/30",
  muted: "bg-muted border-border",
};
const toneText: Record<Tone, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  warn: "text-amber-600 dark:text-amber-400",
  bad: "text-red-600 dark:text-red-400",
  info: "text-sky-600 dark:text-sky-400",
  muted: "text-muted-foreground",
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
    <View class={`self-start rounded-md border px-1.5 py-0.5 ${toneBox[t()]}`}>
      <Text class={`text-xs font-medium ${toneText[t()]}`}>{props.text}</Text>
    </View>
  );
}

export function Dot(props: { state: "unknown" | "checking" | "up" | "down" }) {
  const c = () => ({ up: "bg-emerald-500", down: "bg-red-500", checking: "bg-amber-400", unknown: "bg-muted-foreground/40" })[props.state];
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
  const box = () =>
    ({
      primary: "bg-primary active:bg-primary/85 hover:bg-primary/90",
      secondary: "bg-secondary border border-border hover:bg-accent active:bg-accent/80",
      ghost: "hover:bg-accent active:bg-accent/80",
      danger: "bg-red-600 hover:bg-red-600/90 active:bg-red-700",
    })[v()];
  const txt = () => ({ primary: "text-primary-foreground", secondary: "text-secondary-foreground", ghost: "text-foreground", danger: "text-white" })[v()];
  const off = () => !!(props.disabled || props.busy);
  return (
    <View
      role="button"
      testID={props.testID}
      onPress={() => {
        if (!off()) props.onPress();
      }}
      accessibilityState={{ disabled: off(), busy: !!props.busy }}
      class={`flex-row items-center justify-center rounded-md ${props.small ? "h-7 px-2.5" : "h-8 px-3"} ${box()} ${off() ? "opacity-50" : ""}`}
    >
      <Text class={`${props.small ? "text-xs" : "text-sm"} font-medium ${txt()}`}>{props.busy ? "…" : props.label}</Text>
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
      {props.label ? <Text class="text-xs font-medium text-muted-foreground">{props.label}</Text> : null}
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
        class={`rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:border-ring ${props.mono ? "font-mono" : ""} ${
          props.multiline ? "py-2" : "h-8"
        }`}
        style={props.multiline ? { height: (props.rows ?? 12) * 18 + 16 } : undefined}
      />
      {props.help ? <Text class="text-xs text-muted-foreground">{props.help}</Text> : null}
    </View>
  );
}

export function Card(props: { title?: string; right?: JSX.Element; children?: JSX.Element; class?: string }) {
  return (
    <View class={`rounded-lg border border-border bg-card ${props.class ?? ""}`}>
      {props.title ? (
        <View class="flex-row items-center gap-2 border-b border-border px-4 py-2.5">
          <Text class="flex-1 text-sm font-semibold text-card-foreground">{props.title}</Text>
          {props.right}
        </View>
      ) : null}
      <View class="gap-2 p-4">{props.children}</View>
    </View>
  );
}

export function Stat(props: { label: string; value: string | number; tone?: Tone; hint?: string }) {
  return (
    <View class="min-w-[150px] flex-1 gap-1 rounded-lg border border-border bg-card px-4 py-3">
      <Text class="text-xs text-muted-foreground">{props.label}</Text>
      <Text class={`text-2xl font-semibold ${props.tone && props.tone !== "muted" ? toneText[props.tone] : "text-card-foreground"}`}>{String(props.value)}</Text>
      {props.hint ? <Text class="text-xs text-muted-foreground">{props.hint}</Text> : null}
    </View>
  );
}

export function Empty(props: { text: string; children?: JSX.Element }) {
  return (
    <View class="items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-10">
      <Text class="text-center text-sm text-muted-foreground">{props.text}</Text>
      {props.children}
    </View>
  );
}

export function ErrorBox(props: { text: string }) {
  return (
    <View class={`rounded-md border px-3 py-2 ${toneBox.bad}`}>
      <Text class={`text-sm ${toneText.bad}`}>{props.text}</Text>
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

export function KV(props: { rows: [string, string | number | undefined | null][] }) {
  return (
    <View class="gap-1.5">
      {props.rows
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => (
          <View class="flex-row gap-3">
            <Text class="w-40 text-sm text-muted-foreground">{k}</Text>
            <View class="flex-1" selectable>
              <Text class="text-sm text-foreground">{String(v)}</Text>
            </View>
          </View>
        ))}
    </View>
  );
}

export function Code(props: { text: string }) {
  return (
    <View class="rounded-md border border-border bg-muted px-3 py-2" selectable>
      <Text class="font-mono text-xs text-foreground">{props.text}</Text>
    </View>
  );
}

/** A row of choices, one selected (a segmented control). */
export function Segmented<T extends string>(props: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <Scroll horizontal class="max-w-full grow-0 self-start">
    <View class="flex-row rounded-md border border-border bg-muted p-0.5">
      {props.options.map((o) => (
        <View
          role="tab"
          accessibilityState={{ selected: props.value === o.value }}
          onPress={() => props.onChange(o.value)}
          class={`rounded px-2.5 py-1 ${props.value === o.value ? "bg-background" : "hover:bg-background/60"}`}
        >
          <Text class={`text-xs font-medium ${props.value === o.value ? "text-foreground" : "text-muted-foreground"}`}>{o.label}</Text>
        </View>
      ))}
    </View>
    </Scroll>
  );
}

/** A page's header: the title, the description under it, then its actions. */
export function PageHeader(props: { title: string; subtitle?: string; right?: JSX.Element }) {
  return (
    <View class="gap-3 pb-1">
      <View class="gap-0.5">
        <Text class="text-xl font-semibold text-foreground">{props.title}</Text>
        {props.subtitle ? <Text class="text-sm text-muted-foreground">{props.subtitle}</Text> : null}
      </View>
      {props.right ? <View class="flex-row flex-wrap items-center gap-2">{props.right}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- toast

export const toast = signal<{ text: string; tone: Tone; id: number } | null>(null);
let toastId = 0;
export function flash(text: string, tone: Tone = "ok") {
  const id = ++toastId;
  toast.set({ text, tone, id });
  setTimeout(() => {
    if (toast()?.id === id) toast.set(null);
  }, 4000);
}

export function Toaster() {
  return (
    <If when={toast()}>
      <View class="absolute bottom-4 right-4 max-w-[420px]">
        <View class={`rounded-md border px-3 py-2 ${toneBox[toast()?.tone ?? "info"]} bg-popover`}>
          <Text class={`text-sm ${toneText[toast()?.tone ?? "info"]}`}>{toast()?.text ?? ""}</Text>
        </View>
      </View>
    </If>
  );
}

/** Asks before something that cannot be undone; resolves true when confirmed. */
export async function confirm(title: string, description: string, action = "Delete"): Promise<boolean> {
  const r = await AlertDialog.show({
    title,
    description,
    actions: [
      { label: "Cancel", role: "cancel", id: "cancel" },
      { label: action, role: "destructive", id: "ok" },
    ],
    closeOnEscape: true,
  });
  return r.action === "ok";
}
