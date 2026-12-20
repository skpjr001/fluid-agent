// The look shared by the phone and desktop layouts: line icons tinted with
// theme colours, an agent's condition shown as a shape in a tinted circle
// (readable without colour), and each section's icon.
import { Image, type JSX, Text, token, View } from "nsh";
import alertIcon from "../assets/icons/alert.svg";
import icCheck from "../assets/icons/check.svg";
import chevron from "../assets/icons/chevron.svg";
import clock from "../assets/icons/clock.svg";
import cross from "../assets/icons/cross.svg";
import icAccess from "../assets/icons/access.svg";
import icConfig from "../assets/icons/config.svg";
import icAlerts from "../assets/icons/bell.svg";
import icDeliveries from "../assets/icons/deliveries.svg";
import icEvents from "../assets/icons/events.svg";
import icIngest from "../assets/icons/ingest.svg";
import icLogs from "../assets/icons/logs.svg";
import icOverview from "../assets/icons/overview.svg";
import icProfiles from "../assets/icons/profiles.svg";
import icProxy from "../assets/icons/proxy.svg";
import icSystem from "../assets/icons/system.svg";
import icWebhooks from "../assets/icons/webhooks.svg";
import type { Agent } from "./api";
import { T } from "./constants";
import { agents, compact, failingChecks, healthOf, type Section } from "./store";
import { fmtAgo } from "./ui";
import { GLASS, glass, SHAPE } from "./design";

export type IconAsset = typeof chevron;
/** A line icon tinted with a theme colour. */
export type Ink = Parameters<typeof token>[0];

export function Icon(props: { src: typeof chevron; color: Ink; size?: number }) {
  const n = props.size ?? 20;
  return <Image src={props.src} accessibilityLabel="" style={{ width: n, height: n, tintColor: String(token(props.color)) }} />;
}


/** How an agent is doing, in one word: drives colour, glyph and order. */
export type Condition = "ok" | "attention" | "down" | "checking";

export const condition = (a: Agent): Condition => {
  const h = healthOf(a.id);
  if (h.state === "down") return "down";
  if (h.state !== "up") return "checking";
  const st = h.status;
  return (st && (st.deliveries.dead || Object.keys(st.config.errors).length)) || failingChecks(h).length ? "attention" : "ok";
};

/** Problems first, then by name. */
const RANK: Record<Condition, number> = { down: 0, attention: 1, checking: 2, ok: 3 };
export const byCondition = (list: Agent[]) => [...list].sort((x, y) => RANK[condition(x)] - RANK[condition(y)] || x.name.localeCompare(y.name));

export const LOOK: Record<Condition, { glyph: IconAsset; box: string; ink: Ink; label: string }> = {
  ok: { glyph: icCheck, box: "bg-success-bold", ink: "bold-foreground", label: "healthy" },
  attention: { glyph: alertIcon, box: "bg-warning-bold", ink: "warning-bold-foreground", label: "needs attention" },
  down: { glyph: cross, box: "bg-danger-bold", ink: "bold-foreground", label: "unreachable" },
  checking: { glyph: clock, box: "bg-neutral-bold", ink: "bold-foreground", label: "checking" },
};

/** A state as a shape in a tinted circle, so it reads without colour too. */
export function StatusIcon(props: { condition: Condition; size?: number }) {
  const n = props.size ?? 32;
  const l = () => LOOK[props.condition];
  return (
    <View accessibilityLabel={l().label} class={`items-center justify-center rounded-full ${l().box}`} style={{ width: n, height: n }}>
      <Icon src={l().glyph} color={l().ink} size={Math.round(n * 0.55)} />
    </View>
  );
}

export const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

export const SECTION_ICON: Record<Section, IconAsset> = {
  overview: icOverview,
  events: icEvents,
  deliveries: icDeliveries,
  logs: icLogs,
  webhooks: icWebhooks,
  ingest: icIngest,
  profiles: icProfiles,
  proxy: icProxy,
  access: icAccess,
  system: icSystem,
  alerts: icAlerts,
  config: icConfig,
};

/** A group's colour for its sections' icons: Traffic blue, Configuration violet, Agent grey. */
export const GROUP_TILE: Record<string, { box: string; ink: Ink }> = {
  Traffic: { box: "bg-info", ink: "info-foreground" },
  Configuration: { box: "bg-discovery", ink: "discovery-foreground" },
  Agent: { box: "bg-secondary", ink: "muted-foreground" },
};

export function Tile(props: { section: Section; group: string }) {
  const t = GROUP_TILE[props.group] ?? GROUP_TILE.Agent;
  return (
    <View class={`h-9 w-9 items-center justify-center ${t.box}`} style={{ borderRadius: SHAPE.tile }}>
      <Icon src={SECTION_ICON[props.section]} color={t.ink} size={19} />
    </View>
  );
}

/** Every agent in one line: a tinted banner, worst condition first. Wide
 * windows get a roomier banner with room for actions on the right. */
export function FleetHero(props: { right?: JSX.Element } = {}) {
  const counts = () => {
    const c = { ok: 0, attention: 0, down: 0, checking: 0 };
    for (const a of agents()) c[condition(a)]++;
    return c;
  };
  const overall = (): Condition => {
    const c = counts();
    return c.down ? "down" : c.attention ? "attention" : c.checking ? "checking" : "ok";
  };
  const title = () => {
    const c = counts();
    return c.down ? T.mobile.heroDown(c.down) : c.attention ? T.mobile.heroAttention(c.attention) : c.checking ? T.mobile.heroChecking : T.mobile.heroHealthy;
  };
  const last = () => Math.max(0, ...agents().map((a) => healthOf(a.id).checkedAt ?? 0));
  const tint = () => (({ ok: "success", attention: "warning", down: "danger", checking: undefined }) as const)[overall()];
  const fill = () => ({ ok: "bg-success", attention: "bg-warning", down: "bg-danger", checking: "bg-glass" })[overall()];
  const ink = () => ({ ok: "text-success-foreground", attention: "text-warning-foreground", down: "text-danger-foreground", checking: "text-card-foreground" })[overall()];
  return (
    <View
      testID="fleet-hero"
      class={`flex-row items-center gap-4 border border-glass-border ${compact() ? "px-5 py-5" : "px-6 py-5"} ${fill()}`}
      style={glass("banner", { shape: "panel", tint: tint() })}
    >
      <StatusIcon condition={overall()} size={48} />
      <View class="flex-1 gap-1">
        <Text class={`text-[20px] font-bold ${ink()}`} style={{ numberOfLines: 2 }}>
          {title()}
        </Text>
        <Text class={`text-[13px] ${ink()} opacity-80`}>{last() ? T.mobile.updated(fmtAgo(last())) : T.app.loading}</Text>
      </View>
      {props.right}
    </View>
  );
}
