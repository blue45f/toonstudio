/**
 * Calm Atelier 패널 공용 스타일 클래스 및 그림자 프리셋 상수(Fast Refresh 분리).
 */

import type { OklchTriplet } from "./three-d-to-two-d-harmonizer";

export interface ShadowTintPreset {
  readonly id: "dusk-cool" | "warm-ink" | "moss-shade";
  readonly labelKo: string;
  readonly color: OklchTriplet;
}

export const SHADOW_TINT_PRESETS: readonly ShadowTintPreset[] = Object.freeze([
  { id: "dusk-cool", labelKo: "저녁 청회", color: { l: 0.44, c: 0.075, h: 245 } },
  { id: "warm-ink", labelKo: "따뜻한 먹", color: { l: 0.38, c: 0.042, h: 58 } },
  { id: "moss-shade", labelKo: "이끼 그늘", color: { l: 0.42, c: 0.068, h: 158 } },
]);

export const PANEL_FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
export const PANEL_BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${PANEL_FOCUS_RING}`;
export const PANEL_BTN_IDLE = `${PANEL_BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
export const PANEL_BTN_ACTIVE = `${PANEL_BTN_BASE} border-2 border-accent bg-accent-soft text-accent underline decoration-accent decoration-2 underline-offset-4`;
export const PANEL_BTN_SOLID = `${PANEL_BTN_BASE} border-2 border-accent bg-accent text-on-accent hover:opacity-95`;
