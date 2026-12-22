/**
 * 도장 하나가 자기 위치의 펜 입력에서 받아 적는 값: 색 변주(보조색 섞기·색 이동)와 질감 깊이 배율.
 *
 * 획은 원본 점·필압과 정규화한 브러시 설정만 저장하고 도장은 그릴 때마다 다시 계획한다. 인과 적층 계획(그리는 중·확정)과
 * 전체 획 계획이 이 함수 하나로 값을 적어야 그리는 중의 그림과 확정한 그림, SVG 내보내기가 갈리지 않는다.
 */
import { normalizeStudioBrushDynamicsSample } from "./studio-brush-dynamics-evaluate";
import { studioDabColorFields } from "./studio-brush-stroke-color-dynamics";
import { studioBrushTextureDepthControlIsLiveV1 } from "./studio-brush-texture-combine";
import { studioBrushDabTextureDepthScale } from "./studio-brush-texture-pen-depth";

import type { NormalizedStudioBrushDynamicsSettings, StudioDynamicBrushDab } from "./studio-brush-dynamics-types";

/** 도장 위치의 펜 입력. */
export interface StudioBrushDabInputSample {
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly speed: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
}

export type StudioBrushDabInputFields = Pick<StudioDynamicBrushDab, "subColorMix" | "strokeColorShift" | "textureDepthScale">;

/** 도장마다 펜 입력을 받아 적어야 하는 브러시인가. 아니면 전체 획 계획은 도장을 다시 훑지 않는다. */
export function studioBrushDabInputFieldsAreActive(settings: NormalizedStudioBrushDynamicsSettings): boolean {
  const strokeColor = settings.cspBrushExtensions?.strokeColorAndScale;
  return Boolean(
    settings.colorDynamics.inputColor
    || settings.colorDynamics.strokeSecondaryJitter
    || (strokeColor && (strokeColor.perStrokeColorJitter || (strokeColor.subColorMixSource !== "off" && strokeColor.subColorMaxMix > 0)))
    || studioBrushTextureDepthControlIsLiveV1(settings.grain.texture),
  );
}

/**
 * 이 도장에 적을 값. 켜지 않은 항목은 키가 생기지 않는다. 실제 색을 섞는 일과 질감을 칠하는 일은 렌더러가 한다.
 * direction 은 도장의 진행 방향(도)이고, 아직 정해지지 않았으면 undefined 다.
 */
export function studioBrushDabInputFields(
  settings: NormalizedStudioBrushDynamicsSettings,
  sample: StudioBrushDabInputSample,
  direction: number | undefined,
): StudioBrushDabInputFields {
  const color = studioDabColorFields(settings, sample);
  const { texture } = settings.grain;
  if (!studioBrushTextureDepthControlIsLiveV1(texture)) return color;
  const textureDepthScale = studioBrushDabTextureDepthScale(
    texture,
    normalizeStudioBrushDynamicsSample({ ...sample, direction }, settings),
  );
  return textureDepthScale === undefined ? color : { ...color, textureDepthScale };
}
