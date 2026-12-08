export const STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX = 80;

export type StudioTextDominantBaseline = "alphabetic" | "central" | "hanging" | "ideographic";

/** 글자 크기에 비례한 기준 올림. 알파벳 기준은 0이고, 표의 기준은 글자 크기의 5분의 1만큼 내려간다. */
export function studioTextDominantBaselineOffsetPx(baseline: unknown, fontSize: number): number {
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 0;
  if (baseline === "central") return size * 0.35;
  if (baseline === "hanging") return size * 0.8;
  if (baseline === "ideographic") return size * -0.2;
  return 0;
}

/** 픽셀 이동과 기준 종류를 합친 올림량. 양수면 글자가 올라간다. */
export function studioTextRaisedPx(input: {
  readonly baselineShift?: unknown;
  readonly dominantBaseline?: unknown;
  readonly fontSize: number;
}): number {
  return studioTextBaselineShiftPx(input.baselineShift)
    + studioTextDominantBaselineOffsetPx(input.dominantBaseline, input.fontSize);
}

/** 양수는 글자를 위로, 음수는 아래로. 상자 위치는 바꾸지 않는다. */
export function studioTextBaselineShiftPx(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(
    STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX,
    Math.max(-STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX, numeric),
  );
}
