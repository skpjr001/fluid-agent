// Live updates: one event stream per agent (GET /api/stream), shared by the
// screens that follow it, as the console follows its one stream. Screens ask
// for topics; the stream runs while any screen listens and Live is on.
import { cleanup, effect, signal, untracked } from "nsh";
import { type Agent, ApiError, errText, type HealthReport, stream, type StreamTopic } from "./api";
import { LIVE_DEBOUNCE_MS, RECONNECT_MAX_MS, RECONNECT_MS, STREAM_STALE_MS } from "./constants";
import { healthOf, liveOn, setHealth } from "./store";

type Listener = { topics: StreamTopic[]; fn: (topic: StreamTopic, data: unknown) => void };
type Feed = { listeners: Set<Listener>; ctl: AbortController | null };
const feeds = new Map<string, Feed>();

/** One agent's stream. `on` is true only once the agent has accepted it. */
export type LiveState = {
  phase: "connecting" | "live" | "reconnecting";
  on: boolean;
  error?: string;
  /** When the stream opened (live), or when the next try is due (reconnecting). */
  since?: number;
  retryAt?: number;
  /** The last bytes from the agent, its 15s pings included. */
  lastAt?: number;
};
export const liveState = signal<Record<string, LiveState>>({});
const setState = (id: string, v: LiveState) => liveState.set({ ...liveState(), [id]: v });
const patch = (id: string, v: Partial<LiveState>) => {
  const cur = liveState()[id];
  if (cur) setState(id, { ...cur, ...v });
};

/** Agents older than v0.6.11 refuse the health topic (400): stream the rest. */
const noHealthTopic = new Set<string>();

function start(a: Agent, f: Feed) {
  if (f.ctl) return;
  const ctl = new AbortController();
  f.ctl = ctl;
  void (async () => {
    let fails = 0;
    while (!ctl.signal.aborted) {
      // each try has its own abort, so a silent connection can be dropped
      const attempt = new AbortController();
      const stop = () => attempt.abort();
      ctl.signal.addEventListener("abort", stop);
      let last = Date.now();
      let stale = false;
      const watchdog = setInterval(() => {
        if (Date.now() - last > STREAM_STALE_MS) {
          stale = true;
          attempt.abort();
        }
      }, 5000);
      const prev = liveState()[a.id];
      setState(a.id, { phase: prev?.phase === "reconnecting" ? "reconnecting" : "connecting", on: false, error: prev?.error });
      const topics: StreamTopic[] = noHealthTopic.has(a.id) ? ["logs", "events", "deliveries"] : ["logs", "events", "deliveries", "health"];
      try {
        await stream(
          a,
          topics,
          (topic, data) => {
            if (topic === "health") {
              const now = Date.now();
              setHealth(a.id, { ...healthOf(a.id), state: "up", error: undefined, checks: data as HealthReport, checkedAt: now, streamedAt: now });
            }
            for (const l of f.listeners) if (l.topics.includes(topic)) l.fn(topic, data);
          },
          attempt.signal,
          {
            onOpen: () => {
              fails = 0;
              last = Date.now();
              setState(a.id, { phase: "live", on: true, since: last, lastAt: last });
            },
            onData: () => {
              last = Date.now();
              // at most one update a second: pings must not redraw the screen often
              if (last - (liveState()[a.id]?.lastAt ?? 0) > 1000) patch(a.id, { lastAt: last });
            },
          },
        );
        if (!ctl.signal.aborted) throw new Error(stale ? "stale" : "the agent ended the stream");
      } catch (e) {
        if (ctl.signal.aborted) break;
        if (e instanceof ApiError && e.status === 400 && topics.includes("health")) {
          noHealthTopic.add(a.id); // an older agent: retry at once without it
          continue;
        }
        fails++;
        const wait = Math.min(RECONNECT_MS * 2 ** (fails - 1), RECONNECT_MAX_MS);
        setState(a.id, { phase: "reconnecting", on: false, error: stale ? `stale:${Math.round(STREAM_STALE_MS / 1000)}` : errText(e), retryAt: Date.now() + wait });
        await new Promise((r) => setTimeout(r, wait));
      } finally {
        clearInterval(watchdog);
        ctl.signal.removeEventListener("abort", stop);
      }
    }
    const next = { ...liveState() };
    delete next[a.id];
    liveState.set(next);
  })();
}

function stop(id: string, f: Feed) {
  f.ctl?.abort();
  f.ctl = null;
  const next = { ...liveState() };
  delete next[id];
  liveState.set(next);
}

/** Calls `fn` with each live entry of `topics` while the calling screen is
 * shown and Live is on. */
export function follow(a: Agent, topics: StreamTopic[], fn: (topic: StreamTopic, data: unknown) => void) {
  let f = feeds.get(a.id);
  if (!f) feeds.set(a.id, (f = { listeners: new Set(), ctl: null }));
  const feed = f;
  const l: Listener = { topics, fn };
  feed.listeners.add(l);
  effect(() => {
    const on = liveOn();
    // start and stop read and write liveState: only the toggle drives this effect
    untracked(() => (on ? start(a, feed) : stop(a.id, feed)));
  });
  cleanup(() => {
    feed.listeners.delete(l);
    if (feed.listeners.size === 0) stop(a.id, feed);
  });
}

/** Reloads a list when its topics change, at most every LIVE_DEBOUNCE_MS;
 * `when` limits it (the console refreshes only the first page). */
export function reloadOnLive(a: Agent, topics: StreamTopic[], reload: () => void, when: () => boolean = () => true) {
  let t: ReturnType<typeof setTimeout> | undefined;
  follow(a, topics, () => {
    if (!when()) return;
    clearTimeout(t);
    t = setTimeout(reload, LIVE_DEBOUNCE_MS);
  });
  cleanup(() => clearTimeout(t));
}

export { now } from "./ui";
