/** 가져온 촉을 획이 들고 다닐 만큼 작게 적는다. 형식은 `studio-brush-tip-picture`가 정한다. */

import { resampleStudioAbrR8Alpha } from "./studio-brush-pack-abr-helpers";
import { encodeStudioBrushPicture } from "./studio-brush-picture-encoder";
import { encodeStudioBrushTipAlphaMapBase64 } from "./studio-brush-tip-base64";
import { STUDIO_BRUSH_TIP_COMBINED_ALPHA_MAP_BASE64_MAX_CHARS } from "./studio-brush-tip-composition";
import {
  STUDIO_BRUSH_TIP_PICTURE_LIMITS,
  STUDIO_BRUSH_TIP_PICTURE_TONES,
  type StudioBrushTipPicture,
} from "./studio-brush-tip-picture";
import { buildStudioBrushTipAlphaMap, type NormalizedStudioBrushTipSettings } from "./studio-brush-tip-stamp";

/** 촉 설정에 펼쳐 넣는 값. 큰 그림이 없을 때도 열쇠를 남겨, 먼저 쓰던 촉의 큰 그림이 새 촉에 남지 않게 한다. */
export interface EncodedStudioBrushTip {
  readonly alphaMapBase64: string;
  readonly alphaMapSize: number;
  readonly alphaPicture: StudioBrushTipPicture | undefined;
}

/** 이보다 작은 촉은 도장 하나를 그림 한 장으로 그리지 않고 작은 원 여러 개로 나눠 그린다. */
const SMALLEST_SIDE = 32;
/** 큰 그림과 함께 남기는 작은 그림의 한 변. */
const COPY_SIDE = 32;
/** 칸마다 그대로 적는 가장 큰 한 변. 이보다 크면 큰 그림으로 적는다. */
const PLAIN_SIDE = { alone: 64, paired: 45 } as const;
/** 큰 그림 한 장의 몫. 촉이 둘이면 두 그림과 작은 그림들이 함께 8,192자 안에 든다. */
const PICTURE_BYTES = { alone: 4_080, paired: 2_046 } as const;

/**
 * 정사각 촉(0..255)을 적는다. `paired`는 같은 브러시에 그림으로 된 촉이 하나 더 있을 때 켠다.
 */
export function encodeStudioBrushTip(alpha: Uint8Array, size: number, { paired = false } = {}): EncodedStudioBrushTip {
  const share = paired ? "paired" : "alone";
  if (size <= PLAIN_SIDE[share]) {
    const side = Math.max(SMALLEST_SIDE, size);
    return {
      alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(resampleStudioAbrR8Alpha(alpha, size, size, side, side)),
      alphaMapSize: side, alphaPicture: undefined,
    };
  }
  const side = Math.min(size, STUDIO_BRUSH_TIP_PICTURE_LIMITS.side), { empty, full } = STUDIO_BRUSH_TIP_PICTURE_TONES;
  const tones = Float64Array.from(resampleStudioAbrR8Alpha(alpha, size, size, side, side), (value) => empty + value / 255 * (full - empty));
  return {
    alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(resampleStudioAbrR8Alpha(alpha, size, size, COPY_SIDE, COPY_SIDE)),
    alphaMapSize: COPY_SIDE,
    alphaPicture: { size: side, data: encodeStudioBrushPicture(side, side, tones, PICTURE_BYTES[share]).data },
  };
}

/**
 * 편집기에서 촉을 바꿔 두 그림이 한 획의 몫을 넘으면 둘 다 작게 다시 적는다. 그대로 두면 정규화가 둘째 촉의 그림을 줄이거나 버린다.
 */
export function fitStudioBrushTipPair(
  ...tips: readonly [NormalizedStudioBrushTipSettings, NormalizedStudioBrushTipSettings]
): readonly [NormalizedStudioBrushTipSettings, NormalizedStudioBrushTipSettings] {
  const characters = tips.reduce((sum, tip) => sum + (tip.alphaMapBase64?.length ?? 0) + (tip.alphaPicture?.data.length ?? 0), 0);
  if (characters <= STUDIO_BRUSH_TIP_COMBINED_ALPHA_MAP_BASE64_MAX_CHARS || tips.some((tip) => tip.alphaMapBase64 === null)) return tips;
  const smaller = (tip: NormalizedStudioBrushTipSettings) => {
    const { size, alphas } = buildStudioBrushTipAlphaMap({ ...tip, softness: 0 });
    return { ...tip, ...encodeStudioBrushTip(Uint8Array.from(alphas, (alpha) => Math.round(alpha * 255)), size, { paired: true }) };
  };
  return [smaller(tips[0]), smaller(tips[1])];
}
