// The design system's scales for the app: generated from design/tokens.json by `go test ./design -update`; do not edit.
// Colours are the theme's tokens (nsh.json, from the same file): use classes and token().

/** Corner radii in points: concentric shapes step down by one from their container. */
export const RADIUS = {
  "sm": 4,
  "md": 8,
  "lg": 12,
  "xl": 16,
  "2xl": 20,
  "full": 9999,
} as const;

/** Each component's radius: a step of RADIUS. */
export const SHAPE = {
  control: RADIUS["full"],
  field: RADIUS["md"],
  tile: RADIUS["lg"],
  card: RADIUS["xl"],
  panel: RADIUS["2xl"],
  lozenge: RADIUS["sm"],
} as const;

/** Each surface's Liquid Glass material (glassEffect). */
export const MATERIAL = {
  bar: "regular",
  panel: "regular",
  card: "regular",
  control: "regular interactive",
  prominent: "regular interactive",
  banner: "regular",
  overlay: "clear",
} as const;

/** The glass material's fallback (where the system has no Liquid Glass): a backdrop blur. */
export const GLASS_BACKDROP = "blur(24px) saturate(180%)";

/** Elevations, per appearance. */
export const SHADOW = {
  raised: { light: "0 1px 1px #091e4240, 0 0 1px #091e424f", dark: "0 1px 1px #03040480, 0 0 1px #03040480" },
  floating: { light: "0 8px 24px #091e421f, 0 0 1px #091e424f", dark: "0 8px 24px #03040466, 0 0 1px #03040480" },
  overlay: { light: "0 8px 12px #091e4226, 0 0 1px #091e424f", dark: "0 8px 12px #03040442, 0 0 1px #03040480" },
} as const;

/** Every colour token, so code can name only real ones. */
export const COLOR_TOKENS = [
  "accent",
  "accent-foreground",
  "background",
  "blanket",
  "bold-foreground",
  "border",
  "border-strong",
  "card",
  "card-foreground",
  "danger",
  "danger-bold",
  "danger-foreground",
  "destructive",
  "discovery",
  "discovery-bold",
  "discovery-foreground",
  "foreground",
  "glass",
  "glass-border",
  "glass-edge",
  "glass-strong",
  "grouped",
  "info",
  "info-bold",
  "info-foreground",
  "input",
  "muted",
  "muted-foreground",
  "neutral",
  "neutral-bold",
  "page-tint",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "primary-hover",
  "ring",
  "secondary",
  "secondary-foreground",
  "sidebar",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-ring",
  "subtle",
  "success",
  "success-bold",
  "success-foreground",
  "success-icon",
  "warning",
  "warning-bold",
  "warning-bold-foreground",
  "warning-foreground",
  "warning-icon",
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];
