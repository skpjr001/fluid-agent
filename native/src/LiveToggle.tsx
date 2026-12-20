// The console's Live switch: on, the screens that follow the agent's event
// stream refresh as calls arrive; off (kept), they change only on Refresh.
// It says what the stream really does: Connecting until the agent accepts
// it, Live (a breathing dot) while messages arrive, Reconnecting with why
// and when, or Paused. Its tooltip and hint carry the detail.
import { createMotion, effect, Text, untracked, View } from "nsh";
import { Tooltip } from "nsh/base";
import type { Agent } from "./api";
import { T } from "./constants";
import { type LiveState, liveState } from "./live";
import { liveOn, setLive } from "./store";
import { compact, fmtAgo, now } from "./ui";

export type LivePhase = "paused" | LiveState["phase"];

export function livePhase(st: LiveState | undefined): LivePhase {
  return !liveOn() ? "paused" : (st?.phase ?? "connecting");
}

const LABEL: Record<LivePhase, () => string> = {
  live: () => T.live.on,
  connecting: () => T.live.connecting,
  reconnecting: () => T.live.reconnecting,
  paused: () => T.live.paused,
};
export const LIVE_DOT: Record<LivePhase, string> = {
  live: "bg-success-icon",
  connecting: "bg-warning",
  reconnecting: "bg-warning",
  paused: "bg-muted-foreground",
};

/** Why an error happened, in words: a stale stream reads "no message for 40s". */
const why = (e?: string) => (e?.startsWith("stale:") ? T.live.stale(Number(e.slice(6))) : (e ?? ""));

export function liveHint(st: LiveState | undefined): string {
  const p = livePhase(st);
  if (p === "paused") return T.live.hintPaused;
  if (p === "connecting") return T.live.hintConnecting;
  if (p === "reconnecting") return T.live.hintReconnecting(why(st?.error), T.live.inSeconds(Math.ceil(((st?.retryAt ?? 0) - now()) / 1000)));
  now(); // the ages count up
  return T.live.hintOn(fmtAgo(st?.since), fmtAgo(st?.lastAt));
}

/** A status dot that breathes while live (still when the user asks for less motion). */
export function LiveDot(props: { phase: LivePhase; size?: string }) {
  const m = createMotion();
  let playing = false;
  effect(() => {
    const live = props.phase === "live";
    untracked(() => {
      if (live && !playing) void m.play("breathe");
      else if (!live && playing) m.reset();
    });
    playing = live;
  });
  return <View style={m.style} class={`${props.size ?? "h-2 w-2"} rounded-full ${LIVE_DOT[props.phase]}`} />;
}

export function LiveToggle(props: { agent: Agent }) {
  const st = () => liveState()[props.agent.id];
  const phase = () => livePhase(st());
  return (
    <View
      role="switch"
      testID="live-toggle"
      accessibilityLabel={T.live.toggle}
      accessibilityHint={liveHint(st())}
      accessibilityState={{ checked: liveOn() }}
      onPress={() => setLive(!liveOn())}
      tooltip={
        <Tooltip class="max-w-72 rounded-md border border-border bg-popover px-2.5 py-1.5 shadow-md">
          <Text class="text-xs text-popover-foreground">{liveHint(st())}</Text>
        </Tooltip>
      }
      class={`flex-row items-center gap-1.5 border border-border px-2.5 ${compact() ? "h-8 rounded-full border-transparent bg-secondary" : "h-8 rounded"} hover:bg-accent`}
    >
      <LiveDot phase={phase()} />
      <Text testID="live-label" class="text-xs font-medium text-foreground">
        {LABEL[phase()]()}
      </Text>
    </View>
  );
}
