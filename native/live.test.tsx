// The Live toggle says what the event stream really does: Live only once the
// agent accepted it, Reconnecting (with why) when it can't, Paused when off.
import { expect, open, test } from "nsh/test";

const A = "http://agent-a.test:9000";
const storage = { agents: JSON.stringify([{ id: "a", name: "alpha", url: A, token: "t" }]) };
const base = {
  [`GET ${A}/api/whoami`]: { body: { name: "viewer", role: "viewer" } },
  [`GET ${A}/api/status`]: { status: 404, body: {} },
  [`GET ${A}/api/health`]: { status: 404, body: {} },
  [`GET ${A}/api/logs*`]: { body: { items: [], total: 0, limit: 100, offset: 0 } },
};
const openStream = { headers: { "content-type": "text/event-stream" }, body: ": connected\n\n", parts: [{ body: ": ping\n\n", delay: 3_600_000 }] };

test("Live once the agent accepts the stream; Paused when switched off", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: { ...base, [`GET ${A}/api/stream*`]: openStream } as never });
  await app.press("nav-agent-alpha");
  await app.press("nav-logs");
  await app.waitUntil(() => app.texts().includes("Live"));
  await app.hover("live-toggle"); // the tooltip says since when, and the last message
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("Live updates from the agent's event stream, connected")));
  await app.press("live-toggle");
  expect(app.texts()).toContain("Paused");
  expect(app.accessibility("live-toggle")?.checked).toBe("false");
});

test("a refused stream is Reconnecting, never Live, and says why", async () => {
  const app = await open("./App.tsx", { width: 1280, height: 820, platform: "linux", storage, network: { ...base, [`GET ${A}/api/stream*`]: { status: 401, body: { error: "unauthorized" } } } as never });
  await app.press("nav-agent-alpha");
  await app.press("nav-logs");
  await app.waitUntil(() => app.texts().includes("Reconnecting…"));
  expect(app.texts()).not.toContain("Live");
  await app.hover("live-toggle");
  await app.waitUntil(() => app.texts().some((t) => t.includes("The event stream dropped (") && t.includes("401")));
});
