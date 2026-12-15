/**
 * 캐릭터 조형 출력의 「정확한 픽셀 크기」 계산과 검사.
 *
 * 출력 크기를 정하는 방법은 두 가지다.
 * - 긴 변 기준(기존): 비율 프리셋(또는 현재 화면)의 긴 변을 1024·2048·4096px로 맞춘다. PSD는 기존처럼
 *   긴 변 2048px 안으로 줄인다.
 * - 정확한 픽셀: `CharacterOutputFraming.pixels`에 적은 가로×세로 그대로 저장한다. 화면 위 출력 프레임의
 *   비율도 이 크기를 따른다. 형식의 한도를 넘으면 몰래 줄이지 않고 이유를 알려 저장을 멈춘다.
 *
 * 한도는 이미 있는 예산을 그대로 쓴다: PNG는 한 변 4096px · 16,777,216픽셀(VRM PNG 워커와 래스터 캡처),
 * PSD는 긴 변 2048px · 가로 3px 이상(PSD 워커 프로토콜).
 */
import { CHARACTER_OUTPUT_ASPECTS, characterFramedExportSize } from "./character-sculpt-framing";
import { CHARACTER_PSD_MAX_EDGE, CHARACTER_PSD_MIN_WIDTH } from "./character-sculpt-psd-worker-protocol";
import { STUDIO_VRM_PNG_MAX_DIMENSION, STUDIO_VRM_PNG_MAX_PIXELS } from "../../vrm/studio-vrm-png-worker-protocol";

import type { CharacterExportEdge } from "./character-sculpt-export";
import type {
  CharacterFrameRect, CharacterOutputAspect, CharacterOutputFraming, CharacterOutputPixels, CharacterViewportSize,
} from "./character-sculpt-framing";

export type { CharacterOutputPixels } from "./character-sculpt-framing";

export type CharacterOutputFormat = "png" | "psd";

export const CHARACTER_OUTPUT_PIXEL_LIMITS = Object.freeze({
  pngMaxEdge: STUDIO_VRM_PNG_MAX_DIMENSION,
  pngMaxPixels: STUDIO_VRM_PNG_MAX_PIXELS,
  psdMaxEdge: CHARACTER_PSD_MAX_EDGE,
  psdMinWidth: CHARACTER_PSD_MIN_WIDTH,
});

/** 크기 문제를 코드로 돌려준다. 문구는 화면이 두 언어로 만든다. */
export type CharacterOutputSizeIssue =
  | { readonly code: "not-whole-pixels" }
  | { readonly code: "png-edge"; readonly limit: number }
  | { readonly code: "png-pixels"; readonly limit: number }
  | { readonly code: "psd-edge"; readonly limit: number }
  | { readonly code: "psd-min-width"; readonly limit: number };

/** 같은 비율로 볼 상대 오차(정수 픽셀 반올림 때문에 생기는 차이를 흡수한다). */
const RATIO_TOLERANCE = 0.005;

export function isWholeCharacterOutputPixels(pixels: CharacterOutputPixels): boolean {
  return Number.isSafeInteger(pixels.width) && Number.isSafeInteger(pixels.height) && pixels.width >= 1 && pixels.height >= 1;
}

/** 한 형식에 대해 크기를 검사한다. 문제가 없으면 null. */
export function validateCharacterOutputPixels(
  pixels: CharacterOutputPixels, format: CharacterOutputFormat,
): CharacterOutputSizeIssue | null {
  if (!isWholeCharacterOutputPixels(pixels)) return { code: "not-whole-pixels" };
  const longEdge = Math.max(pixels.width, pixels.height);
  if (format === "psd") {
    if (longEdge > CHARACTER_OUTPUT_PIXEL_LIMITS.psdMaxEdge) return { code: "psd-edge", limit: CHARACTER_OUTPUT_PIXEL_LIMITS.psdMaxEdge };
    if (pixels.width < CHARACTER_OUTPUT_PIXEL_LIMITS.psdMinWidth) return { code: "psd-min-width", limit: CHARACTER_OUTPUT_PIXEL_LIMITS.psdMinWidth };
    return null;
  }
  if (longEdge > CHARACTER_OUTPUT_PIXEL_LIMITS.pngMaxEdge) return { code: "png-edge", limit: CHARACTER_OUTPUT_PIXEL_LIMITS.pngMaxEdge };
  if (pixels.width * pixels.height > CHARACTER_OUTPUT_PIXEL_LIMITS.pngMaxPixels) {
    return { code: "png-pixels", limit: CHARACTER_OUTPUT_PIXEL_LIMITS.pngMaxPixels };
  }
  return null;
}

/** 정확한 픽셀 모드에서 형식별 문제. 긴 변 기준 모드(픽셀 없음)는 늘 문제없다. */
export function characterOutputSizeIssue(
  framing: CharacterOutputFraming, format: CharacterOutputFormat,
): CharacterOutputSizeIssue | null {
  return framing.pixels ? validateCharacterOutputPixels(framing.pixels, format) : null;
}

/** 출력 프레임 종횡비(가로/세로). 정확한 픽셀 > 비율 프리셋 > null(현재 화면 전체). */
export function characterOutputFrameRatio(framing: CharacterOutputFraming): number | null {
  if (framing.pixels && isWholeCharacterOutputPixels(framing.pixels)) return framing.pixels.width / framing.pixels.height;
  const format = CHARACTER_OUTPUT_ASPECTS.find((entry) => entry.id === framing.aspect);
  if (!format || format.id === "viewport") return null;
  return format.width / format.height;
}

/** 화면에서 비율 `ratio`(가로/세로)인 가장 큰 가운데 사각형. 결과는 화면 정규화 좌표. */
export function characterRatioFrameRect(surfaceWidth: number, surfaceHeight: number, ratio: number | null): CharacterFrameRect {
  if (!Number.isFinite(surfaceWidth) || !Number.isFinite(surfaceHeight) || surfaceWidth <= 0 || surfaceHeight <= 0) {
    throw new RangeError("원고 구도를 계산할 화면 크기가 올바르지 않아요.");
  }
  if (ratio === null) return { x: 0, y: 0, width: 1, height: 1 };
  if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError("출력 비율이 올바르지 않아요.");
  const surfaceRatio = surfaceWidth / surfaceHeight;
  const width = Math.min(1, ratio / surfaceRatio);
  const height = Math.min(1, surfaceRatio / ratio);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/** 화면 위 출력 프레임: 정확한 픽셀이 있으면 그 비율, 아니면 기존 비율 프리셋. */
export function characterOutputFrameRect(surfaceWidth: number, surfaceHeight: number, framing: CharacterOutputFraming): CharacterFrameRect {
  return characterRatioFrameRect(surfaceWidth, surfaceHeight, characterOutputFrameRatio(framing));
}

/** 출력 구도 표시(어둡게 가리기·테두리)를 그려야 하는지. */
export function characterOutputFrameVisible(framing: CharacterOutputFraming): boolean {
  return characterOutputFrameRatio(framing) !== null;
}

export interface CharacterOutputCapturePlan {
  /** 화면에서 잘라 낼 영역. null이면 화면 전체를 쓴다. */
  readonly rect: CharacterFrameRect | null;
  /** 저장할 픽셀 크기. */
  readonly size: CharacterViewportSize;
  /** 정확한 픽셀 모드인지. */
  readonly exact: boolean;
}

/**
 * 캡처 계획. `display`는 화면(캔버스) 크기로, 비율만 쓴다. 긴 변 기준이면 기존 계산
 * (`characterFramedExportSize`)을 그대로 쓰고, 정확한 픽셀이면 그 크기를 그대로 돌려준다.
 * 정수가 아닌 픽셀 값은 화면 프레임처럼 없는 것으로 보고 긴 변 기준으로 계산한다. 저장 전에는
 * `characterOutputSizeIssue`가 이유(`not-whole-pixels`)를 알려 막는다.
 */
export function planCharacterOutputCapture(input: {
  readonly display: CharacterViewportSize;
  readonly framing: CharacterOutputFraming;
  readonly edge: CharacterExportEdge;
}): CharacterOutputCapturePlan {
  const { display, framing, edge } = input;
  if (framing.pixels && isWholeCharacterOutputPixels(framing.pixels)) {
    const ratio = framing.pixels.width / framing.pixels.height;
    return {
      rect: characterRatioFrameRect(display.width, display.height, ratio),
      size: { width: framing.pixels.width, height: framing.pixels.height },
      exact: true,
    };
  }
  return {
    rect: framing.aspect === "viewport" ? null : characterRatioFrameRect(display.width, display.height, characterOutputFrameRatio(framing)),
    size: characterFramedExportSize(display.width, display.height, edge, framing.aspect),
    exact: false,
  };
}

/** 화면 전체 비율을 쓰는지(캔버스 크기를 그대로 출력 비율로 쓰는 경우). */
export function characterOutputUsesWholeViewport(framing: CharacterOutputFraming): boolean {
  return framing.aspect === "viewport" && !(framing.pixels && isWholeCharacterOutputPixels(framing.pixels));
}

function wholeOrOne(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1;
}

/**
 * 가로나 세로 한쪽을 바꾼다. `lockedRatio`(가로/세로)가 있으면 다른 쪽을 그 비율로 따라 바꾼다.
 */
export function resizeCharacterOutputPixels(
  current: CharacterOutputPixels,
  change: { readonly axis: "width" | "height"; readonly value: number },
  lockedRatio: number | null,
): CharacterOutputPixels {
  const value = wholeOrOne(change.value);
  const ratio = lockedRatio !== null && Number.isFinite(lockedRatio) && lockedRatio > 0 ? lockedRatio : null;
  if (change.axis === "width") {
    return { width: value, height: ratio === null ? current.height : wholeOrOne(value / ratio) };
  }
  return { width: ratio === null ? current.width : wholeOrOne(value * ratio), height: value };
}

/**
 * 비율 잠금에 쓸 가로/세로 비. 저장해 둔 비율로 지금 크기를 (반올림 안에서) 만들 수 있으면 그 비율을 그대로 쓰고,
 * 다른 곳(비율 선택·뷰포트 크기·컷 크기)에서 크기가 바뀌었으면 지금 크기의 비율을 새로 쓴다. 저장한 정확한 비율을
 * 계속 쓰므로 가로·세로를 여러 번 고쳐도 반올림 오차가 쌓이지 않는다.
 */
export function characterOutputLockRatio(pixels: CharacterOutputPixels, stored: number | null): number {
  if (stored !== null && Number.isFinite(stored) && stored > 0
    && (Math.round(pixels.height * stored) === pixels.width || Math.round(pixels.width / stored) === pixels.height)) {
    return stored;
  }
  return pixels.width / pixels.height;
}

/** 긴 변 기준으로 돌아간다. 픽셀 크기가 비율 프리셋과 맞으면 그 프리셋을 고른 상태로 둔다. */
export function clearCharacterOutputPixels(framing: CharacterOutputFraming): CharacterOutputFraming {
  if (!framing.pixels) return framing;
  const { pixels, ...rest } = framing;
  return { ...rest, aspect: matchCharacterOutputAspect(pixels) ?? framing.aspect };
}

/** 정확한 픽셀 크기를 정한다. 크기가 비율 프리셋과 맞으면 비율 선택도 그 프리셋으로 맞춘다. */
export function setCharacterOutputPixels(framing: CharacterOutputFraming, pixels: CharacterOutputPixels): CharacterOutputFraming {
  return { ...framing, pixels, aspect: matchCharacterOutputAspect(pixels) ?? framing.aspect };
}

/** 긴 변 길이를 지키면서 비율 `ratio`(가로/세로)로 다시 맞춘다. */
export function reshapeCharacterOutputPixels(current: CharacterOutputPixels, ratio: number): CharacterOutputPixels {
  if (!Number.isFinite(ratio) || ratio <= 0) return current;
  const longEdge = wholeOrOne(Math.max(current.width, current.height));
  return ratio >= 1
    ? { width: longEdge, height: wholeOrOne(longEdge / ratio) }
    : { width: wholeOrOne(longEdge * ratio), height: longEdge };
}

/** 가로×세로가 맞는 고정 비율 프리셋(현재 화면 제외). 없으면 null. */
export function matchCharacterOutputAspect(pixels: CharacterOutputPixels): Exclude<CharacterOutputAspect, "viewport"> | null {
  if (!isWholeCharacterOutputPixels(pixels)) return null;
  const ratio = pixels.width / pixels.height;
  for (const entry of CHARACTER_OUTPUT_ASPECTS) {
    if (entry.id === "viewport") continue;
    const presetRatio = entry.width / entry.height;
    if (Math.abs(ratio / presetRatio - 1) <= RATIO_TOLERANCE) return entry.id;
  }
  return null;
}

/**
 * 비율 선택을 바꾼다. 정확한 픽셀 모드면 긴 변을 지키며 새 비율로 크기를 다시 맞춘다(「현재 화면」은
 * `viewportRatio`를 쓰고, 그 값을 모르면 크기를 그대로 둔다).
 */
export function applyCharacterOutputAspect(
  framing: CharacterOutputFraming, aspect: CharacterOutputAspect, viewportRatio: number | null,
): CharacterOutputFraming {
  if (!framing.pixels) return { ...framing, aspect };
  const format = CHARACTER_OUTPUT_ASPECTS.find((entry) => entry.id === aspect);
  const ratio = format && format.id !== "viewport" ? format.width / format.height : viewportRatio;
  return { ...framing, aspect, pixels: ratio === null ? framing.pixels : reshapeCharacterOutputPixels(framing.pixels, ratio) };
}

/** 정확한 픽셀 모드로 바꿀 때 처음 크기: 지금 긴 변 기준으로 저장될 크기. */
export function initialCharacterOutputPixels(
  framing: CharacterOutputFraming, edge: CharacterExportEdge, display: CharacterViewportSize | null,
): CharacterOutputPixels {
  const ratio = characterOutputFrameRatio({ ...framing, pixels: undefined })
    ?? (display && display.width > 0 && display.height > 0 ? display.width / display.height : 1);
  return reshapeCharacterOutputPixels({ width: edge, height: edge }, ratio);
}

/** 캔버스의 실제 그리기 픽셀(CSS 크기 × 기기 픽셀 비율)을 읽는다. 알 수 없으면 null. */
export function readCharacterViewportPixels(canvas: unknown): CharacterOutputPixels | null {
  if (typeof HTMLCanvasElement === "undefined" || !(canvas instanceof HTMLCanvasElement)) return null;
  const rect = canvas.getBoundingClientRect();
  const dpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0
    ? window.devicePixelRatio : 1;
  const fromCss = rect.width > 0 && rect.height > 0 ? { width: Math.round(rect.width * dpr), height: Math.round(rect.height * dpr) } : null;
  // 그리기 버퍼가 CSS 크기와 비율이 같으면(렌더러가 크기를 맞춘 상태) 그 픽셀이 실제 뷰포트 픽셀이다.
  if (canvas.width > 0 && canvas.height > 0 && (!fromCss || Math.abs(canvas.width / canvas.height - fromCss.width / fromCss.height) < 0.01)) {
    return { width: canvas.width, height: canvas.height };
  }
  return fromCss;
}
