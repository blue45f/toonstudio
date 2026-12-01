/**
 * Procreate Color Pressure · Color Tilt · Color barrel roll (Handbook v5.4). Amount ±1 sweeps hue 360°
 * or saturation/lightness two units (lightness mixes toward white or black) over the input range;
 * pressure is centred on 0.5, tilt and rotation start upright. Semantics: docs/reports/
 * drawing-app-public-doc-coverage-2026-11-29.md §3.
 */

export type StudioBrushInputColorSource = "pressure" | "tilt" | "twist";

/** −1..1 (secondary 0..1); positive raises the attribute as the input grows. */
export interface StudioBrushInputColorChannels {
  readonly hue?: number;
  readonly saturation?: number;
  readonly lightness?: number;
  readonly secondary?: number;
}

export type StudioBrushInputColorSettings = Readonly<
  Partial<Record<StudioBrushInputColorSource, StudioBrushInputColorChannels>>
>;

const SOURCES = ["pressure", "tilt", "twist"] as const;
const CHANNELS = ["hue", "saturation", "lightness", "secondary"] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Normalizer field: finite non-zero amounts only; none left means no key (legacy JSON unchanged). */
export function studioBrushInputColorField(value: unknown): { inputColor?: StudioBrushInputColorSettings } {
  if (!isRecord(value)) return {};
  const result: { [K in StudioBrushInputColorSource]?: StudioBrushInputColorChannels } = {};
  for (const source of SOURCES) {
    const raw = value[source];
    if (!isRecord(raw)) continue;
    const channels: { -readonly [K in keyof StudioBrushInputColorChannels]: number } = {};
    for (const channel of CHANNELS) {
      const amount = raw[channel];
      const clamped = typeof amount === "number" ? Math.min(1, Math.max(channel === "secondary" ? 0 : -1, amount)) : 0;
      if (clamped) channels[channel] = clamped;
    }
    if (Object.keys(channels).length) result[source] = Object.freeze(channels);
  }
  return Object.keys(result).length ? { inputColor: Object.freeze(result) } : {};
}

/** Hue (°), saturation and lightness deltas and the secondary weight for one dab's pen input. */
export function studioBrushInputColorShift(
  settings: StudioBrushInputColorSettings,
  sample: Readonly<{ pressure: number; tiltX: number; tiltY: number; twist?: number }>,
): { hue: number; saturation: number; lightness: number; secondary: number } {
  let hue = 0, saturation = 0, lightness = 0, secondary = 0;
  for (const source of SOURCES) {
    const channels = settings[source];
    if (!channels) continue;
    const input = source === "pressure"
      ? Math.min(1, Math.max(0, sample.pressure))
      : source === "tilt"
        ? Math.min(1, Math.hypot(sample.tiltX, sample.tiltY) / 90)
        : ((((sample.twist ?? 0) % 360) + 360) % 360) / 360;
    const offset = source === "pressure" ? input - 0.5 : input;
    hue += (channels.hue ?? 0) * 360 * offset;
    saturation += (channels.saturation ?? 0) * 2 * offset;
    lightness += (channels.lightness ?? 0) * 2 * offset;
    secondary = Math.max(secondary, (channels.secondary ?? 0) * input);
  }
  return { hue, saturation, lightness: Math.min(1, Math.max(-1, lightness)), secondary };
}

/**
 * Procreate Color dynamics › Stroke color jitter › Secondary color (Handbook v5.4): each stroke is a random shade between
 * the primary and secondary colours. Normalizer field: 0..1, omitted at 0 so legacy canonical JSON is unchanged.
 */
export function studioBrushStrokeSecondaryJitterField(value: unknown): { strokeSecondaryJitter?: number } {
  const amount = typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return amount > 0 ? { strokeSecondaryJitter: amount } : {};
}

/** The stroke's secondary weight, uniform in [0, amount) from the stroke seed alone (same for every dab of the stroke). */
export function studioBrushStrokeSecondaryMix(amount: number | undefined, strokeSeed: number): number {
  if (!amount || !(amount > 0)) return 0;
  let h = (strokeSeed ^ 0x6a09_e667) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb_352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846c_a68b) >>> 0;
  h ^= h >>> 16;
  // `^` yields a signed int32; `>>> 0` keeps the unit value in [0, 1).
  return ((h >>> 0) / 0x1_0000_0000) * Math.min(1, amount);
}
