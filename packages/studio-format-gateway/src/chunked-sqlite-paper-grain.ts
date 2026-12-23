/**
 * @file chunked-sqlite-paper-grain.ts
 * @description 브러시의 종이 질감을 화소마다 CSP와 같은 정수 계산으로 건다(36차 개정, 설계 문서 3.20·3.25절). 획을 폭 있는 선으로 옮길 때 쓰는 평균은
 *              `chunked-sqlite-brush-texture.ts`에 있다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 질감을 거는 코드의 정적 분석(R1). 디컴파일한 코드는 옮기지 않았고 식만 자체 표현으로 적었다.
 * - 질감은 레이어의 왼쪽 위에서 시작해 되풀이된다(R0: 옮긴 레이어의 연필 획에서 확인했다). 자리(`TextureOffsetX`·`TextureOffsetY`)는 정수로 반올림하고, 회전과 배율은 2의 32제곱을 1로 보는 정수로 센다.
 * - 배율이 1 이하면 배율보다 작지 않은 가장 작은 단계에서 화소를 하나 뽑고, 1보다 크면 이웃한 네 화소를 1/256 단위로 섞는다.
 * - 덮임, 질감의 값, 한도는 0~32768이고 농도는 1024를 1로 센다.
 */

import { CLIP_BRUSH_TEXTURE_FLAG, CLIP_BRUSH_TEXTURE_MODE, reduceClipBrushTexture, type ClipBrushTexture } from "./chunked-sqlite-brush-texture";
import { clipSineAt } from "./chunked-sqlite-degree-sine";
import { CLIP_STAMP_FULL } from "./chunked-sqlite-stamp-round";

import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";

/** 화소의 덮임(0~32768)을 질감을 건 덮임으로 바꾼다. 좌표는 레이어의 화소다. */
export type ClipPaperPress = (cover: number, x: number, y: number) => number;

export interface ClipPaperGrain {
  /** 찍을 때마다 거는지. 아니면 다 쌓은 획에 한 번 건다. */
  readonly isPerStamp: boolean;
  /** 농도와 한도(0~32768)를 정한다. 한도는 찍을 때마다 걸면 찍기의 흐름이고, 획에 한 번 걸면 획의 불투명도다. */
  readonly press: (density: number, limit: number) => ClipPaperPress;
}

/** 자리를 세는 단위. */
const PLACE_UNIT = 2 ** 32;
/** 농도를 세는 단위. */
const DENSITY_UNIT = 1_024;
const TONE_EPSILON = 1e-8;
const HALF = CLIP_STAMP_FULL / 2;

const roundAway = (value: number): number => Math.trunc(value + (value < 0 ? -0.50000001 : 0.50000001));
const clamp = (value: number): number => Math.min(CLIP_STAMP_FULL, Math.max(0, value));
const wrap = (value: number, count: number): number => ((value % count) + count) % count;
/** 0~255를 0~32768로 펼친다. */
const spread = (value: number): number => (value * 257 + 1) >> 1;
const toLevel = (value: number): number => Math.trunc(Math.min(1, Math.max(0, value)) * CLIP_STAMP_FULL + 0.50000001);

/** 밝기와 대비를 건 질감의 값(R1). 두 값 사이를 곧게 잇고 밖은 끝 값을 쓴다. */
function toneCurve(brightness: number, contrast: number): (value: number) => number {
  if (Math.abs(brightness) <= TONE_EPSILON && Math.abs(contrast) <= TONE_EPSILON) return (value) => value;
  const start = (brightness + contrast) / 2;
  // 대비가 음수면 값의 폭을 좁히고, 양수면 넓혀 밖을 자른다.
  const isNarrow = contrast < 0;
  const slope = isNarrow ? 1 + contrast : contrast < 1 ? 1 / (1 - contrast) : 1;
  const [from, low] = isNarrow ? [start > 0 && slope > TONE_EPSILON ? start / slope : 0, Math.max(0, -start)] : [Math.max(0, start), start < 0 ? -start * slope : 0];
  const until = isNarrow ? 1 : contrast < 1 ? start + 1 - contrast : from;
  const high = isNarrow ? Math.min(1, 1 + contrast - start) : until > 1 ? (1 - from) * slope + low : 1;
  const [first, last, bottom, top, rate] = [toLevel(from), toLevel(until), toLevel(low), toLevel(high), roundAway(slope * CLIP_STAMP_FULL)];
  return (value) => {
    if (value <= first) return bottom;
    return value < last ? Math.min(top, Math.floor(((value - first) * rate) / CLIP_STAMP_FULL) + bottom) : top;
  };
}

/** 질감의 값에서 정해지는 것과 상관없는 것. */
interface GrainRule {
  readonly mode: number;
  /** 농도를 강조할 때 값을 벌리는 가운데(가장 작은 단계의 평균). 강조하지 않으면 null이다. */
  readonly middle: number | null;
  readonly density: number;
  readonly limit: number;
}

/** 질감의 값(0~32768)을 농도만큼 건 무게. */
const weightOf = (shade: number, { middle, density }: GrainRule): number =>
  middle === null ? (shade * density) >> 10 : clamp((((shade - middle) * density) >> 10) + middle);

/** 덮임 하나에 질감을 거는 식(R1). `value`는 `weightOf`이고, 높이로 거는 질감에서는 질감의 값 그대로다. */
function pressed(cover: number, value: number, { mode, middle, density, limit }: GrainRule): number {
  const inverse = CLIP_STAMP_FULL - value;
  /** 농도를 강조하면 덜어 내는 양이 한도를 따른다. */
  const limited = (amount: number): number => (middle === null ? amount : Math.floor((limit * amount) / CLIP_STAMP_FULL));
  switch (mode) {
    case CLIP_BRUSH_TEXTURE_MODE.height:
      return Math.min(limit, Math.floor((density * cover) / DENSITY_UNIT) - Math.floor((inverse * limit) / CLIP_STAMP_FULL));
    case CLIP_BRUSH_TEXTURE_MODE.normal:
      return Math.floor((cover * ((middle ?? HALF) + inverse)) / CLIP_STAMP_FULL);
    case CLIP_BRUSH_TEXTURE_MODE.multiply:
      return Math.floor((cover * inverse) / CLIP_STAMP_FULL);
    case CLIP_BRUSH_TEXTURE_MODE.subtract:
      return cover - limited(value);
    case CLIP_BRUSH_TEXTURE_MODE.darken:
      return Math.min(cover, limited(inverse));
    case CLIP_BRUSH_TEXTURE_MODE.edge:
      return (middle === null ? Math.floor(((density + DENSITY_UNIT) * cover) / DENSITY_UNIT) : Math.floor((density * (cover - HALF)) / DENSITY_UNIT) + HALF) - limited(value);
    case CLIP_BRUSH_TEXTURE_MODE.overlay:
      return cover < HALF ? (inverse * cover * 2 + HALF) >> 15 : (inverse + cover - ((inverse * cover + HALF) >> 15)) * 2 - CLIP_STAMP_FULL;
    case CLIP_BRUSH_TEXTURE_MODE.colorDodge:
      if (value < cover) return CLIP_STAMP_FULL;
      return value < 1 ? 0 : Math.floor((cover * CLIP_STAMP_FULL) / value);
    case CLIP_BRUSH_TEXTURE_MODE.colorBurn:
      if (cover < value) return 0;
      return cover >= CLIP_STAMP_FULL || value === CLIP_STAMP_FULL ? CLIP_STAMP_FULL : CLIP_STAMP_FULL - Math.floor(((CLIP_STAMP_FULL - cover) * CLIP_STAMP_FULL) / inverse);
    case CLIP_BRUSH_TEXTURE_MODE.hardMix:
      return cover * 2 - value;
    default:
      return cover;
  }
}

/** 레이어의 화소에 놓이는 질감의 불투명도(0~255). */
function alphaPicker(texture: ClipBrushTexture, style: Pick<ClipBrushStyle, "values">): (x: number, y: number) => number {
  const { TextureScale: scale, TextureRotate, TextureOffsetX, TextureOffsetY } = style.values;
  const { level, share } = reduceClipBrushTexture(texture, scale);
  const { width, height, alpha } = level;
  const angle = wrap(360 - TextureRotate, 360);
  const [across, aslant] = [Math.trunc((clipSineAt(angle + 90) * PLACE_UNIT) / (scale / share)), Math.trunc((clipSineAt(angle) * PLACE_UNIT) / (scale / share))];
  const [offsetX, offsetY] = [roundAway(TextureOffsetX), roundAway(TextureOffsetY)];
  const isEnlarged = scale > 1;
  return (layerX, layerY) => {
    const [x, y] = [layerX - offsetX, layerY - offsetY];
    const [u, v] = [across * x - aslant * y, across * y + aslant * x];
    const [left, top] = [wrap(Math.floor(u / PLACE_UNIT), width), wrap(Math.floor(v / PLACE_UNIT), height)];
    if (!isEnlarged) return alpha[top * width + left]!;
    const [fx, fy] = [Math.floor(wrap(u, PLACE_UNIT) / 2 ** 24), Math.floor(wrap(v, PLACE_UNIT) / 2 ** 24)];
    const [right, bottom] = [left + 1 < width ? left + 1 : 0, top + 1 < height ? top + 1 : 0];
    const upper = alpha[top * width + left]! * (256 - fx) + alpha[top * width + right]! * fx;
    const lower = alpha[bottom * width + left]! * (256 - fx) + alpha[bottom * width + right]! * fx;
    return (upper * (256 - fy) + lower * fy) >> 16;
  };
}

/** 브러시 설정이 거는 종이 질감. 질감을 쓰지 않거나 그림을 찾지 못하면 null이다. */
export function clipPaperGrain(style: Pick<ClipBrushStyle, "integers" | "values">, textures: ReadonlyMap<number, ClipBrushTexture> | null | undefined): ClipPaperGrain | null {
  const { TextureFlag: flags, TexturePattern, TextureComposite: mode } = style.integers;
  const texture = textures?.get(TexturePattern);
  if ((flags & CLIP_BRUSH_TEXTURE_FLAG.enabled) === 0 || texture === undefined || texture.alpha.length === 0) return null;
  const isReversed = (flags & CLIP_BRUSH_TEXTURE_FLAG.reversed) !== 0;
  const isStressed = (flags & CLIP_BRUSH_TEXTURE_FLAG.stressed) !== 0;
  const isHeight = mode === CLIP_BRUSH_TEXTURE_MODE.height;
  const shadeOf = (alpha: number): number => spread(isReversed ? alpha : 255 - alpha);
  let middle: number | null = null;
  if (isStressed && !isHeight) {
    const { alpha } = reduceClipBrushTexture(texture, 0).level;
    middle = shadeOf(Math.floor(alpha.reduce((sum, value) => sum + value, 0) / alpha.length));
  }
  const tone = toneCurve(isReversed ? style.values.TextureBrightness : -style.values.TextureBrightness, style.values.TextureContrast);
  const shades = Int32Array.from({ length: 256 }, (_value, alpha) => tone(shadeOf(alpha)));
  const alphaAt = alphaPicker(texture, style);
  return {
    isPerStamp: (flags & CLIP_BRUSH_TEXTURE_FLAG.perStamp) !== 0,
    press: (density, limit) => {
      const rule: GrainRule = { mode, middle, density: Math.trunc((isStressed || isHeight ? density * 10 : density) * DENSITY_UNIT), limit };
      const values = isHeight ? shades : shades.map((shade) => weightOf(shade, rule));
      return (cover, x, y) => clamp(pressed(cover, values[alphaAt(x, y)]!, rule));
    },
  };
}
