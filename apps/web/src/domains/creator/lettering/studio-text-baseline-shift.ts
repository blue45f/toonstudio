export const STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX = 80;

/** 양수는 글자를 위로, 음수는 아래로. 상자 위치는 바꾸지 않는다. */
export function studioTextBaselineShiftPx(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(
    STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX,
    Math.max(-STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX, numeric),
  );
}
