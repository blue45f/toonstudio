import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.videoMask", ko, en);
export const MAX_MASK_POSITIONS = 256;

export interface MaskOffset { readonly x: number; readonly y: number }
export interface MaskPosition extends MaskOffset { readonly timeUs: number }
export interface MaskTravel {
  readonly minX: number; readonly maxX: number;
  readonly minY: number; readonly maxY: number;
}

/** 실제 내보내는 흑백 픽셀과 이동 가능 범위의 기준을 하나로 유지한다. */
export function normalizeMaskPixels(pixels: ImageData): MaskTravel {
  const { data, width, height } = pixels;
  let left = width; let top = height; let right = -1; let bottom = -1;
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index] ?? 0;
    if (red !== data[index + 1] || red !== data[index + 2] || data[index + 3] !== 255) {
      throw new Error(t("직접 그린 불투명 흑백 마스크만 사용할 수 있어요. 영역을 다시 그려 주세요.", "Use an opaque grayscale mask drawn in the editor. Draw the region again."));
    }
    const value = red >= 128 ? 255 : 0;
    if (value) {
      const x = index / 4 % width; const y = Math.floor(index / 4 / width);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    data[index] = value; data[index + 1] = value; data[index + 2] = value;
  }
  if (right < 0) throw new Error(t("수정할 영역을 한 곳 이상 그려 주세요.", "Draw at least one region to edit."));
  return { minX: 0 - left, maxX: width - right - 1, minY: 0 - top, maxY: height - bottom - 1 };
}

export function validateMaskPositions(positions: readonly MaskPosition[], startUs: number, endUs: number): void {
  if (positions.length > MAX_MASK_POSITIONS) throw new RangeError(t("마스크 위치는 256개까지 지정할 수 있어요.", "Choose up to 256 mask positions."));
  let previousUs = -1;
  for (const point of positions) {
    if (![point.x, point.y, point.timeUs].every(Number.isSafeInteger) ||
      point.timeUs < startUs || point.timeUs >= endUs || point.timeUs <= previousUs) {
      throw new RangeError(t("수정 구간 안의 서로 다른 시각에 마스크 위치를 지정해 주세요.", "Choose distinct times inside the edit interval for mask positions."));
    }
    previousUs = point.timeUs;
  }
}

export function assertMaskTravel(travel: MaskTravel, positions: readonly MaskOffset[]): void {
  if (positions.some(({ x, y }) => x < travel.minX || x > travel.maxX || y < travel.minY || y > travel.maxY)) {
    throw new RangeError(t("선택 영역이 화면 밖으로 잘려요. 이동 위치를 조정해 주세요.", "The selection would be clipped. Adjust its position."));
  }
}

/** 첫 위치 이전과 마지막 위치 이후는 유지하며 사이 구간은 원본 픽셀 단위로 보간한다. */
export function maskOffsetAt(positions: readonly MaskPosition[], timeUs: number): MaskOffset {
  const next = positions.findIndex((point) => point.timeUs >= timeUs);
  const before = next === -1 ? positions.at(-1) : positions[next - 1];
  const after = positions[next];
  if (!before || !after) {
    const point = before ?? after;
    return { x: point?.x ?? 0, y: point?.y ?? 0 };
  }
  const ratio = (timeUs - before.timeUs) / (after.timeUs - before.timeUs);
  return { x: Math.round(before.x + ratio * (after.x - before.x)), y: Math.round(before.y + ratio * (after.y - before.y)) };
}

export function moveMaskAt(positions: readonly MaskPosition[], point: MaskPosition): readonly MaskPosition[] {
  return [...positions.filter((entry) => entry.timeUs !== point.timeUs), point].sort((a, b) => a.timeUs - b.timeUs);
}
