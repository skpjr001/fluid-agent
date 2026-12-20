// The design system in code: Liquid Glass surfaces in Atlassian's colours.
// Every value comes from design/tokens.json (through design.gen.ts and the
// theme in nsh.json); components take their glass, shapes and shadows from
// here, never their own, so desktop, Linux, Android and iOS look the same.
//
// nsh draws glassEffect as the system's Liquid Glass on iOS 26 and macOS 26
// and a matching glass on Android 13 and later; elsewhere (Linux, Windows,
// older systems) the backdrop blur over the translucent `glass` colour.
import { colorScheme, token } from "nsh";
import { GLASS_BACKDROP, MATERIAL, SHADOW, SHAPE } from "./design.gen";

export { MATERIAL, RADIUS, SHAPE } from "./design.gen";
export type Surface = keyof typeof MATERIAL;
export type Shape = keyof typeof SHAPE;
export type Elevation = keyof typeof SHADOW;

export const shadow = (e: Elevation) => SHADOW[e][colorScheme() === "dark" ? "dark" : "light"];

/** The classes of a glass surface: the fallback's translucent fill and its rim. */
export const GLASS = "bg-glass border border-glass-border";

/** A glass surface's style: its material, the blur where there is no glass,
 * its shape and elevation, and a tint (a theme token) for prominent and
 * semantic glass. */
export function glass(surface: Surface, opts: { shape?: Shape; elevation?: Elevation | "none"; tint?: Parameters<typeof token>[0] } = {}) {
  const e = opts.elevation ?? (surface === "control" || surface === "prominent" ? "raised" : surface === "overlay" ? "overlay" : "floating");
  return {
    glassEffect: MATERIAL[surface],
    backdropFilter: GLASS_BACKDROP,
    borderRadius: SHAPE[opts.shape ?? defaultShape[surface]],
    ...(e === "none" ? {} : { boxShadow: shadow(e) }),
    ...(opts.tint ? { glassTintColor: String(token(opts.tint)) } : {}),
  } as const;
}

const defaultShape: Record<Surface, Shape> = {
  bar: "panel",
  panel: "panel",
  card: "card",
  control: "control",
  prominent: "control",
  banner: "card",
  overlay: "card",
};

/** The page behind the glass: Atlassian's sunken neutral, washed with blue at
 * the top so the glass has colour to refract. */
export const pageBackground = () => ({
  backgroundImage: `linear-gradient(180deg, ${String(token("page-tint"))} 0px, ${String(token("muted"))} 420px)`,
});
