/** 보조 창 팔레트에 두는 기본 색 네 개. */
export const QR_PALETTE_OKLCH_SWATCHES: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly cssOklch: string;
}[] = Object.freeze([
  Object.freeze({ id: "ink-forest", labelKo: "먹색 선화", l: 0.28, c: 0.04, h: 162, cssOklch: "oklch(0.28 0.04 162)" }),
  Object.freeze({ id: "warm-skin", labelKo: "따뜻한 피부톤", l: 0.84, c: 0.06, h: 55, cssOklch: "oklch(0.84 0.06 55)" }),
  Object.freeze({ id: "sunset-coral", labelKo: "노을 강조색", l: 0.68, c: 0.14, h: 32, cssOklch: "oklch(0.68 0.14 32)" }),
  Object.freeze({ id: "dusk-blue", labelKo: "밤하늘 음영", l: 0.45, c: 0.09, h: 245, cssOklch: "oklch(0.45 0.09 245)" }),
]);
