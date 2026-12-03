/**
 * 필터 갤러리 미리보기 위에서 누르거나 끌어 효과의 중심을 옮기기.
 *
 * CSP 사용 설명서의 방사·줌 흐림·곡면·파노라마 변환은 캔버스 위 중심(빨간 ×)을 끌어 옮기고, Photopea 흐림 갤러리는 핀을
 * 끌어 옮긴다. 갤러리 효과는 중심을 그림 크기의 %인 슬라이더 한 쌍(`…centerX`·`…centerY`, 빛 효과는 `…positionX`·
 * `…positionY`, 0~100)으로 받으므로, 그 쌍이 있는 효과면 미리보기의 누른 자리를 같은 %로 바꿔 넣는다. 미리보기는 효과가
 * 계산되는 표시 버퍼(반전이 이미 적용된 방향)를 그대로 보이므로 누른 자리가 곧 효과 좌표다.
 *
 * 중심이 없고 핀 쌍(`pin1X`·`pin1Y` …)만 있는 효과(필드 흐림)는 `pins` 고르기 값까지의 핀 가운데 누른 자리에서 가장 가까운
 * 핀을 골라 끄는 동안 그 핀을 옮긴다(Photopea 흐림 갤러리 Field Blur 의 핀 끌기).
 */
import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParamSpec } from "./studio-filter-gallery-types";

type SliderSpec = Extract<StudioFilterGalleryParamSpec, { control: "slider" }>;

export interface StudioFilterGalleryCenterParams {
  readonly x: SliderSpec;
  readonly y: SliderSpec;
}

const AXIS_SUFFIXES = [["centerX", "centerY"], ["positionX", "positionY"]] as const;

function isPercentSlider(spec: StudioFilterGalleryParamSpec | undefined): spec is SliderSpec {
  return spec?.control === "slider" && spec.min === 0 && spec.max === 100;
}

/** 효과의 중심 슬라이더 쌍(같은 접두어, 0~100). 없으면 null 이다. 여러 쌍이면 매개변수 순서상 앞의 쌍이다. */
export function studioFilterGalleryCenterParams(
  effect: Pick<StudioFilterGalleryEffectDef, "params">,
): StudioFilterGalleryCenterParams | null {
  for (const spec of effect.params) {
    if (!isPercentSlider(spec)) continue;
    for (const [xSuffix, ySuffix] of AXIS_SUFFIXES) {
      if (!spec.key.endsWith(xSuffix)) continue;
      const yKey = `${spec.key.slice(0, -xSuffix.length)}${ySuffix}`;
      const y = effect.params.find((candidate) => candidate.key === yKey);
      if (isPercentSlider(y)) return { x: spec, y };
    }
  }
  return null;
}

export interface StudioFilterGalleryPickRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** 슬라이더 눈금에 맞춘 0~100 값. */
function snapPercent(value: number, spec: SliderSpec): number {
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  const step = spec.step > 0 ? spec.step : 1;
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number((spec.min + Math.round((clamped - spec.min) / step) * step).toFixed(decimals));
}

/**
 * 미리보기 그림 사각형(rect, CSS px) 안의 포인터 자리를 중심 슬라이더 값으로 바꾼다. 사각형 밖은 가장자리로 자르고,
 * 크기가 없는 사각형은 null 이다.
 */
export function studioFilterGalleryCenterFromPointer(
  center: StudioFilterGalleryCenterParams,
  rect: StudioFilterGalleryPickRect,
  clientX: number,
  clientY: number,
): { readonly x: number; readonly y: number } | null {
  if (!(rect.width > 0) || !(rect.height > 0) || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  return {
    x: snapPercent(((clientX - rect.left) / rect.width) * 100, center.x),
    y: snapPercent(((clientY - rect.top) / rect.height) * 100, center.y),
  };
}

const PIN_X_KEY = /^(.*pin)(\d+)X$/u;

/** 쓰고 있는 핀 수. `pins` 고르기 값이 숫자 글자면 그 수, 없으면 제한 없음. */
function activePinCount(params: Readonly<Record<string, unknown>>): number {
  const value = params.pins;
  const count = typeof value === "string" ? Number.parseInt(value, 10) : typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(count) && count > 0 ? count : Number.POSITIVE_INFINITY;
}

/**
 * 미리보기 위에서 옮길 수 있는 점 쌍들. 중심 쌍이 있으면 그 하나, 없으면 쓰고 있는 핀 쌍(번호 순)이다. 둘 다 없으면 빈 배열이다.
 */
export function studioFilterGalleryPickPairs(
  effect: Pick<StudioFilterGalleryEffectDef, "params">,
  params: Readonly<Record<string, unknown>>,
): readonly StudioFilterGalleryCenterParams[] {
  const center = studioFilterGalleryCenterParams(effect);
  if (center) return [center];
  const limit = activePinCount(params);
  const pins: { readonly index: number; readonly pair: StudioFilterGalleryCenterParams }[] = [];
  for (const spec of effect.params) {
    const match = PIN_X_KEY.exec(spec.key);
    if (!match || !isPercentSlider(spec)) continue;
    const index = Number(match[2]);
    if (index > limit) continue;
    const y = effect.params.find((candidate) => candidate.key === `${match[1]}${match[2]}Y`);
    if (isPercentSlider(y)) pins.push({ index, pair: { x: spec, y } });
  }
  return pins.sort((a, b) => a.index - b.index).map((pin) => pin.pair);
}

function percentValue(params: Readonly<Record<string, unknown>>, spec: SliderSpec): number {
  const value = params[spec.key];
  return typeof value === "number" && Number.isFinite(value) ? value : spec.default;
}

/** 누른 자리에서 그림 위 거리(CSS px)가 가장 가까운 쌍의 번호. 쌍이 없거나 사각형 크기가 없으면 -1 이다. */
export function nearestStudioFilterGalleryPickPair(
  pairs: readonly StudioFilterGalleryCenterParams[],
  params: Readonly<Record<string, unknown>>,
  rect: StudioFilterGalleryPickRect,
  clientX: number,
  clientY: number,
): number {
  if (pairs.length === 0 || !(rect.width > 0) || !(rect.height > 0)) return -1;
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  pairs.forEach((pair, index) => {
    const dx = rect.left + (percentValue(params, pair.x) / 100) * rect.width - clientX;
    const dy = rect.top + (percentValue(params, pair.y) / 100) * rect.height - clientY;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}
