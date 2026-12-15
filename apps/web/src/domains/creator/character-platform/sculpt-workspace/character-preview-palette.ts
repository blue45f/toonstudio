/* -------------------------------------------------------------------------- */
/* Palette (tokens only) and numeric helpers                                   */
/* -------------------------------------------------------------------------- */

export const INK = "currentColor";
export const PAPER = "var(--color-panel)";
export const CANVAS = "var(--color-canvas)";
export const RAISED = "var(--color-raised)";
export const LINE_STRONG = "var(--color-line-strong)";
export const MUTED = "var(--color-fg-3)";
export const ACCENT = "var(--color-accent)";
export const ACCENT_SOFT = "var(--color-accent-soft)";

export function clamp(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.min(max, Math.max(min, safe));
}

/** Two-decimal path number without "-0". */
export function n(value: number): string {
  const rounded = Math.round(clamp(value, -9999, 9999) * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export function mirrorX(path: string): string {
  // Reflect an absolute-command path (M/L/C/Q/Z with x y pairs) around x = 40.
  return path.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_match, x: string, y: string) => `${n(80 - Number(x))} ${y}`);
}

/* -------------------------------------------------------------------------- */
/* Spec colour helpers — outputs are derived from catalog data, never chrome   */
/* -------------------------------------------------------------------------- */

type Rgb = readonly [number, number, number];

/** Mixing targets for spec colours (pure math, not UI chrome). */
const MIX_LIGHT: Rgb = [255, 255, 255];
const MIX_DARK: Rgb = [0, 0, 0];

function parseHex(color: string): Rgb | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const hex = match[1];
  const full = hex.length === 3 ? hex.split("").map((part) => part + part).join("") : hex;
  const value = Number.parseInt(full, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(clamp(channel, 0, 255)).toString(16).padStart(2, "0")).join("")}`;
}

function mixColor(color: string, target: Rgb, amount: number, fallback: string): string {
  const rgb = parseHex(color);
  if (!rgb) return fallback;
  const t = clamp(amount, 0, 1);
  return toHex([rgb[0] + (target[0] - rgb[0]) * t, rgb[1] + (target[1] - rgb[1]) * t, rgb[2] + (target[2] - rgb[2]) * t]);
}

export function lighten(color: string, amount: number): string {
  return mixColor(color, MIX_LIGHT, amount, PAPER);
}

export function darken(color: string, amount: number): string {
  return mixColor(color, MIX_DARK, amount, MUTED);
}

/** Literal colour if it parses, otherwise a token so a malformed spec never breaks the card. */
export function safeColor(color: string, fallback = MUTED): string {
  return parseHex(color) ? color : fallback;
}
