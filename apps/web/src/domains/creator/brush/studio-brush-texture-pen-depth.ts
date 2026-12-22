/**
 * 도장마다 다른 질감 깊이 — 필압·기울기·속도 같은 펜 입력이 종이 질감이 눌리는 깊이를 바꾼다.
 *
 * 산식은 studio-brush-texture-combine 이 갖고 있고, 이 모듈은 그 값을 그림까지 나른다. 도장을 계획할 때 그 도장의 입력
 * 표본에서 깊이 배율(0~1) 하나를 구해 도장에 적고, 렌더러는 도장을 칠하기 직전에 그 배율로 그레인을 고른다. 획은 원본
 * 점·필압과 브러시 설정만 저장하고 도장은 그릴 때마다 다시 계획하므로 저장 형식은 그대로다.
 *
 * 배율은 표시(perDab)가 있는 깊이 컨트롤에만 생긴다. 표시가 없던 저장본은 도장에도 그레인에도 새 값이 생기지 않아 그림이
 * 예전과 같다.
 */
import {
  resolveStudioBrushTextureDepthControlFactorV1,
  resolveStudioBrushTextureFactoredDabDepthV1,
  studioBrushTextureDepthControlIsLiveV1,
  studioBrushTextureDepthControlSampleFromDynamicsV1,
  type NormalizedStudioBrushTextureSettingsV1,
  type StudioBrushDynamicsSampleForTextureDepthV1,
} from "./studio-brush-texture-combine";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

/** 렌더러는 깊이 흔들림을 획마다 한 번(0번 도장의 값) 뽑는다. 도장별 깊이도 같은 흔들림 위에 얹는다. */
const STROKE_JITTER_DAB_INDEX = 0;

/** 도장 하나의 질감 깊이 배율. 살아 있는 깊이 컨트롤이 없거나 그 입력이 비어 있으면 undefined 다. */
export function studioBrushDabTextureDepthScale(
  texture: NormalizedStudioBrushTextureSettingsV1 | undefined,
  sample: StudioBrushDynamicsSampleForTextureDepthV1,
): number | undefined {
  if (!texture || !studioBrushTextureDepthControlIsLiveV1(texture)) return undefined;
  return resolveStudioBrushTextureDepthControlFactorV1(
    texture.depthControl,
    studioBrushTextureDepthControlSampleFromDynamicsV1(sample),
  ) ?? undefined;
}

/**
 * 한 획의 도장마다 쓸 그레인을 고르는 함수를 만든다. 배율이 없는 도장에는 원래 그레인 객체를 그대로 돌려주므로 호출자는
 * 객체가 같은지만 보고 다시 계산할 일을 건너뛸 수 있다. 배율이 있으면 흔들림·최소 깊이까지 합친 깊이를 섹션 깊이로 옮기고
 * 흔들림·하한·컨트롤을 비워, 렌더러가 깊이만 보고 칠하게 한다.
 */
export function createStudioBrushDabGrainResolver(
  grain: NormalizedStudioBrushGrainSettings,
  strokeSeed: number,
): (dab: { readonly textureDepthScale?: number } | null | undefined) => NormalizedStudioBrushGrainSettings {
  const { texture } = grain;
  if (!texture || !studioBrushTextureDepthControlIsLiveV1(texture)) return () => grain;
  let lastScale: number | undefined;
  let lastGrain = grain;
  return (dab) => {
    const scale = dab?.textureDepthScale;
    if (scale === undefined) return grain;
    if (scale !== lastScale) {
      lastScale = scale;
      lastGrain = {
        ...grain,
        texture: {
          ...texture,
          depth: resolveStudioBrushTextureFactoredDabDepthV1(texture, strokeSeed, STROKE_JITTER_DAB_INDEX, scale),
          depthJitter: 0,
          minimumDepth: 0,
          depthControl: null,
        },
      };
    }
    return lastGrain;
  };
}
