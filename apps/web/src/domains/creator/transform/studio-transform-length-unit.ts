/** 선택 숫자 칸의 길이 단위. 퍼센트는 페이지 너비 기준이다. */

export type StudioTransformLengthUnit = "px" | "percent";

let unit: StudioTransformLengthUnit = "px";
const listeners = new Set<() => void>();

export function readStudioTransformLengthUnit(): StudioTransformLengthUnit {
  return unit;
}

export function subscribeStudioTransformLengthUnit(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setStudioTransformLengthUnit(next: StudioTransformLengthUnit): void {
  if (next === unit) return;
  unit = next;
  for (const listener of listeners) listener();
}

export function resetStudioTransformLengthUnitForTests(): void {
  setStudioTransformLengthUnit("px");
}

export function studioTransformLengthToDisplay(
  pixels: number,
  next: StudioTransformLengthUnit,
  reference: number,
): number {
  if (next !== "percent" || !(reference > 0) || !Number.isFinite(pixels)) return pixels;
  return pixels / reference * 100;
}

export function studioTransformLengthFromDisplay(
  display: number,
  next: StudioTransformLengthUnit,
  reference: number,
): number {
  if (next !== "percent" || !(reference > 0) || !Number.isFinite(display)) return display;
  return display / 100 * reference;
}
