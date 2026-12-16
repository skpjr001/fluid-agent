// Live updates: one event stream per agent (GET /api/stream), shared by the
// screens that follow it, as the console follows its one stream. Screens ask
// for topics; the stream runs while any screen listens and Live is on.
import { cleanup, effect, signal } from "nsh";
import { type Agent, errText, stream, type StreamTopic } from "./api";
import { LIVE_DEBOUNCE_MS, RECONNECT_MS } from "./constants";
import { liveOn } from "./store";

type Listener = { topics: StreamTopic[]; fn: (topic: StreamTopic, data: unknown) => void };
type Feed = { listeners: Set<Listener>; ctl: AbortController | null };
const feeds = new Map<string, Feed>();

/** Each agent's stream: connected, reconnecting (with why), or off. */
export const liveState = signal<Record<string, { on: boolean; error?: string }>>({});
const setState = (id: string, v: { on: boolean; error?: string }) => liveState.set({ ...liveState(), [id]: v });

function start(a: Agent, f: Feed) {
  if (f.ctl) return;
  const ctl = new AbortController();
  f.ctl = ctl;
  void (async () => {
    while (!ctl.signal.aborted) {
      try {
        setState(a.id, { on: true });
        await stream(a, ["logs", "events", "deliveries"], (topic, data) => {
          for (const l of f.listeners) if (l.topics.includes(topic)) l.fn(topic, data);
        }, ctl.signal);
      } catch (e) {
        if (ctl.signal.aborted) break;
        setState(a.id, { on: false, error: errText(e) });
      }
      if (!ctl.signal.aborted) await new Promise((r) => setTimeout(r, RECONNECT_MS));
    }
    setState(a.id, { on: false });
  })();
}

function stop(id: string, f: Feed) {
  f.ctl?.abort();
  f.ctl = null;
  setState(id, { on: false });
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
    if (liveOn()) start(a, feed);
    else stop(a.id, feed);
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
