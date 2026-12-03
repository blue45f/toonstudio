/**
 * 선택 범위 테두리를 현재 색으로 그리는 계산(순수 함수).
 *
 * 공개 근거는 CLIP STUDIO PAINT 사용 설명서의 Outline selection("선택 범위 둘레에 테두리를 그린다",
 * 안쪽·경계 위·바깥쪽, 선 폭, 캔버스 가장자리에도 그리기)이다. 계산식은 여기서 정했다.
 *
 * - 선택 마스크(0..255)에서 경계까지의 정확한 유클리드 거리(EDT)를 재고, 띠 안쪽 끝에서 1px 램프로
 *   부드럽게 끊어 안티에일리어싱한 덮임 정도(0..255)를 낸다. 경계 픽셀은 마스크 알파로 안·밖을 나눠
 *   "경계 위" 테두리가 경계 픽셀을 빈틈없이 덮는다.
 * - 캔버스 가장자리에도 그리기를 켜면 캔버스 밖을 선택 밖으로 보고(테두리가 가장자리를 따라 생긴다),
 *   끄면 캔버스 둘레에 선 폭보다 넓은 여백을 두고 같은 선택 도형을 이어 그려 캔버스에서 잘라 낸다.
 * - 페더는 쓰지 않는다(테두리는 선택의 굳은 경계를 따른다).
 */
import { EXACT_SELECTION_MAX_AXIS, EXACT_SELECTION_MAX_PIXELS } from "./studio-selection-exact-mask";

import { STUDIO_SELECTION_BORDER_MAX_WIDTH_PX, studioSelectionSquaredDistancesTo } from "../studio-selection-border";
import { buildSelectionMaskPlan, type PixelSelection, type SelectionMaskPlan } from "../studio-selection-tools";

import type { StudioSelectionBorderPlacement } from "../studio-selection-border";

export interface StudioSelectionBorderDrawOptions {
  readonly widthPx: number;
  readonly placement: StudioSelectionBorderPlacement;
  /** 켜면 캔버스 밖을 선택 밖으로 보고 가장자리에도 테두리를 그린다. */
  readonly canvasEdge: boolean;
}

export interface StudioSelectionBorderDrawGeometry extends StudioSelectionBorderDrawOptions {
  readonly width: number;
  readonly height: number;
}

const PLACEMENTS: readonly StudioSelectionBorderPlacement[] = ["inside", "center", "outside"];

/** 캔버스 가장자리를 끄면 선 폭보다 넓은 여백(px)을 두고 선택 도형을 이어 그린다. */
export function studioSelectionBorderDrawPadding(options: Pick<StudioSelectionBorderDrawOptions, "widthPx" | "canvasEdge">): number {
  return options.canvasEdge ? 0 : Math.ceil(options.widthPx) + 2;
}

export function isStudioSelectionBorderDrawGeometry(value: StudioSelectionBorderDrawGeometry): boolean {
  if (!Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) || value.width < 1 || value.height < 1) return false;
  if (!Number.isFinite(value.widthPx) || value.widthPx <= 0 || value.widthPx > STUDIO_SELECTION_BORDER_MAX_WIDTH_PX) return false;
  if (!PLACEMENTS.includes(value.placement) || typeof value.canvasEdge !== "boolean") return false;
  const padding = studioSelectionBorderDrawPadding(value);
  const paddedWidth = value.width + padding * 2;
  const paddedHeight = value.height + padding * 2;
  return paddedWidth <= EXACT_SELECTION_MAX_AXIS && paddedHeight <= EXACT_SELECTION_MAX_AXIS
    && paddedWidth * paddedHeight <= EXACT_SELECTION_MAX_PIXELS;
}

/** 선택을 여백 포함 래스터 좌표의 굳은 마스크 계획으로 바꾼다(페더 0, 뒤집기 반영). 쓸 선택이 없으면 null. */
export function planStudioSelectionBorderDrawMask(
  selection: PixelSelection,
  geometry: StudioSelectionBorderDrawGeometry,
  flips: { readonly flipX?: boolean; readonly flipY?: boolean } = {},
): SelectionMaskPlan | null {
  const plan = buildSelectionMaskPlan({ ...selection, featherPx: 0 }, geometry.width, geometry.height, {
    flipX: flips.flipX === true,
    flipY: flips.flipY === true,
  });
  if (!plan) return null;
  const padding = studioSelectionBorderDrawPadding(geometry);
  if (padding === 0) return plan;
  return {
    ...plan,
    width: plan.width + padding * 2,
    height: plan.height + padding * 2,
    steps: plan.steps.map((step) => ({
      ...step,
      points: step.points.map(([x, y]): [number, number] => [x + padding, y + padding]),
    })),
  };
}

const ramp = (value: number) => (value <= 0 ? 0 : value >= 1 ? 1 : value);

/**
 * 여백 포함 선택 알파(0..255, 반전 반영)에서 캔버스 크기의 테두리 덮임 정도(0..255)를 계산한다.
 * O(여백 포함 픽셀 수), 선 폭과 무관하다.
 */
export function computeStudioSelectionBorderCoverage(
  maskAlpha: Uint8ClampedArray,
  geometry: StudioSelectionBorderDrawGeometry,
): Uint8ClampedArray {
  if (!isStudioSelectionBorderDrawGeometry(geometry)) throw new RangeError("선택 테두리 그리기 요청이 올바르지 않아요.");
  const padding = studioSelectionBorderDrawPadding(geometry);
  const paddedWidth = geometry.width + padding * 2;
  const paddedHeight = geometry.height + padding * 2;
  if (maskAlpha.length !== paddedWidth * paddedHeight) throw new RangeError("선택 테두리 마스크 크기가 맞지 않아요.");
  const innerWidth = geometry.placement === "outside" ? 0 : geometry.placement === "center" ? geometry.widthPx / 2 : geometry.widthPx;
  const outerWidth = geometry.placement === "inside" ? 0 : geometry.placement === "center" ? geometry.widthPx / 2 : geometry.widthPx;
  const mask = { width: paddedWidth, height: paddedHeight, alpha: maskAlpha };
  const toOutside = innerWidth > 0 ? studioSelectionSquaredDistancesTo(mask, false, 1, 1) : null;
  const toInside = outerWidth > 0 ? studioSelectionSquaredDistancesTo(mask, true, 1, 1) : null;
  const coverage = new Uint8ClampedArray(geometry.width * geometry.height);
  const stride = paddedWidth + 2;
  for (let y = 0; y < geometry.height; y += 1) {
    for (let x = 0; x < geometry.width; x += 1) {
      const maskIndex = (y + padding) * paddedWidth + x + padding;
      const distanceIndex = (y + padding + 1) * stride + x + padding + 1;
      const alpha = maskAlpha[maskIndex]! / 255;
      let value = 0;
      if (toOutside && alpha > 0) value += alpha * ramp(innerWidth + 1 - Math.sqrt(toOutside[distanceIndex]!));
      if (toInside && alpha < 1) value += (1 - alpha) * ramp(outerWidth + 1 - Math.sqrt(toInside[distanceIndex]!));
      coverage[y * geometry.width + x] = Math.round(Math.min(1, value) * 255);
    }
  }
  return coverage;
}

export function hasStudioSelectionBorderCoverage(coverage: Uint8ClampedArray): boolean {
  for (let index = 0; index < coverage.length; index += 1) if (coverage[index]! > 0) return true;
  return false;
}

export interface StudioSelectionBorderDrawColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0..1 */
  readonly a: number;
}

/** `#rgb`·`#rgba`·`#rrggbb`·`#rrggbbaa` 를 읽는다. 다른 형식이면 null(호출부가 캔버스로 해석한다). */
export function parseStudioSelectionBorderHexColor(value: string): StudioSelectionBorderDrawColor | null {
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.exec(value.trim());
  if (!match) return null;
  const hex = match[1]!;
  const digits = hex.length <= 4 ? [...hex].map((digit) => digit + digit) : hex.match(/../gu)!;
  const [r, g, b, a = "ff"] = digits.map((pair) => pair.toLowerCase());
  return { r: parseInt(r!, 16), g: parseInt(g!, 16), b: parseInt(b!, 16), a: parseInt(a, 16) / 255 };
}

/** 덮임 정도와 색으로 테두리 덧그림 RGBA(직선 알파)를 만든다. */
export function studioSelectionBorderOverlayPixels(
  coverage: Uint8ClampedArray,
  color: StudioSelectionBorderDrawColor,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(coverage.length * 4);
  const alpha = Math.min(1, Math.max(0, color.a));
  for (let index = 0; index < coverage.length; index += 1) {
    const value = coverage[index]!;
    if (value === 0) continue;
    const offset = index * 4;
    pixels[offset] = color.r;
    pixels[offset + 1] = color.g;
    pixels[offset + 2] = color.b;
    pixels[offset + 3] = Math.round(value * alpha);
  }
  return pixels;
}
