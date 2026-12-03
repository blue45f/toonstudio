/**
 * 필터 갤러리 미리보기 위에서 누르거나 끌어 효과의 중심을 옮기기.
 *
 * CSP 사용 설명서의 방사·줌 흐림·곡면·파노라마 변환은 캔버스 위 중심(빨간 ×)을 끌어 옮기고, Photopea 흐림 갤러리는 핀을
 * 끌어 옮긴다. 갤러리 효과는 중심을 그림 크기의 %인 슬라이더 한 쌍(`…centerX`·`…centerY`, 빛 효과는 `…positionX`·
 * `…positionY`, 0~100)으로 받으므로, 그 쌍이 있는 효과면 미리보기의 누른 자리를 같은 %로 바꿔 넣는다. 미리보기는 효과가
 * 계산되는 표시 버퍼(반전이 이미 적용된 방향)를 그대로 보이므로 누른 자리가 곧 효과 좌표다.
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
