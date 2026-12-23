/**
 * @file chunked-sqlite-brush-texture.ts
 * @description 브러시의 종이 질감이 획의 진하기를 바꾸는 식과, 그 식을 질감 그림 전체에서 평균한 진하기(31차 개정, 설계 문서 3.20절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 질감을 거는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만 자체 표현으로 적었다.
 * CELSYS 공식 샘플(R0)의 캔버스 미리보기에서 연필 획의 진하기를 맞춰 보았다(합성 0, 배율 1 이하).
 * - 질감은 그림의 불투명도만 쓰고, `TextureFlag` 0x100이 없으면 뒤집는다.
 * - 거는 때는 두 가지다. `TextureFlag` 0x10이 없으면 찍기를 다 쌓은 획에 한 번, 있으면 찍기 하나하나에 건다.
 * - 배율이 1 이하면 배율보다 작지 않은 가장 작은 단계에서 화소를 하나씩 뽑고, 1보다 크면 이웃한 화소를 곧게 잇는다.
 *
 * 이 저장소의 어림: 획을 선으로 옮기므로 화소마다 다른 질감 대신 그림 전체에 고르게 걸었을 때의 평균을 쓴다. 질감의 자리와 회전(`TextureOffsetX`·
 * `TextureOffsetY`·`TextureRotate`)은 평균을 바꾸지 않아 보지 않는다.
 */

import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";

/** 종이 질감 그림 하나(`BrushPatternImage`). 브러시 설정의 `TexturePattern`이 가리킨다. */
export interface ClipBrushTexture {
  /** `BrushPatternImage.MainId`. */
  readonly id: number;
  readonly width: number;
  readonly height: number;
  /** 화소마다의 불투명도(0~255). */
  readonly alpha: Uint8Array;
}

/** `TextureFlag`의 비트(R1). */
export const CLIP_BRUSH_TEXTURE_FLAG = Object.freeze({
  enabled: 0x1,
  /** 찍을 때마다 건다. */
  perStamp: 0x10,
  /** 농도 반전: 그림의 불투명도를 뒤집지 않는다. */
  reversed: 0x100,
  /** 농도 강조: 농도를 열 배로 하고 질감의 값을 평균에서 벌린다. */
  stressed: 0x200,
});

/** `TextureComposite`의 값(R1). 이름은 이 저장소가 붙였다. 다른 값이면 질감이 진하기를 바꾸지 않는다. */
export const CLIP_BRUSH_TEXTURE_MODE = Object.freeze({
  normal: 0,
  multiply: 1,
  subtract: 2,
  darken: 3,
  edge: 4,
  overlay: 5,
  colorDodge: 6,
  colorBurn: 7,
  hardMix: 8,
  height: 9,
});

/** 덮임(0~1) 하나를 질감을 건 덮임으로 바꾸는 식. */
export type ClipBrushTexturePress = (cover: number) => number;

/** 획 하나에 거는 종이 질감. 거는 때에 따라 쓰는 식이 다르다. */
export type ClipBrushGrain =
  | {
      readonly per: "stroke";
      /** 찍기를 다 쌓은 덮임을, 질감을 건 뒤의 평균으로 바꾼다. */
      readonly press: ClipBrushTexturePress;
    }
  | {
      readonly per: "stamp";
      /** 농도 `density`와 한도 `limit`(찍기의 흐름)에서 찍기 하나의 덮임을 바꾸는 식들. 질감의 값을 같은 몫으로 나눈 묶음마다 하나다. */
      readonly presses: (density: number, limit: number) => readonly ClipBrushTexturePress[];
    };

/** 줄인 단계의 최대(25 %). R0의 질감은 모두 100·50·25% 세 단계다. */
const MAX_REDUCTIONS = 2;
/** 농도를 세는 단위(R1). */
const DENSITY_UNIT = 1_024;
/** 밝기와 대비가 이보다 작으면 CSP는 걸지 않는다(R1). */
const TONE_EPSILON = 1e-8;
/** 늘려 거는 질감에서 값을 재 보는 자리의 최대(한 변). */
const MAX_SPAN = 512;
/** 찍을 때마다 거는 질감의 값을 나누는 묶음의 수. */
const PRESS_GROUPS = 8;
/** 다 쌓은 덮임의 평균을 미리 재 두는 칸의 수. */
const CURVE_STEPS = 256;
/** 획의 불투명도를 나누는 단계. */
const OPACITY_STEPS = 255;

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** 네 화소를 하나로 줄인다. 크기는 반으로 나눠 버린 값이다. */
function halveTexture({ id, width, height, alpha }: ClipBrushTexture): ClipBrushTexture {
  const [columns, rows] = [width >> 1, height >> 1];
  const half = new Uint8Array(columns * rows);
  for (let y = 0, o = 0; y < rows; y += 1) {
    for (let x = 0, p = 2 * y * width; x < columns; x += 1, o += 1, p += 2) half[o] = (alpha[p]! + alpha[p + 1]! + alpha[p + width]! + alpha[p + width + 1]! + 2) >> 2;
  }
  return { id, width: columns, height: rows, alpha: half };
}

const reducedTextures = new WeakMap<ClipBrushTexture, ClipBrushTexture>();

/** 배율 `scale`보다 작지 않은 가장 작은 단계와 그 단계의 배율. 같은 그림의 단계는 한 번만 만든다. */
export function reduceClipBrushTexture(texture: ClipBrushTexture, scale: number): { readonly level: ClipBrushTexture; readonly share: number } {
  let level = texture;
  let share = 1;
  for (; share > 0.5 ** MAX_REDUCTIONS && scale <= share / 2 && level.width > 1 && level.height > 1; share /= 2) {
    const reduced = reducedTextures.get(level) ?? halveTexture(level);
    reducedTextures.set(level, reduced);
    level = reduced;
  }
  return { level, share };
}

/** 그림의 불투명도(0~255)마다, 배율 `scale`로 깐 캔버스에서 차지하는 몫. */
function alphaShares(texture: ClipBrushTexture, scale: number): Float64Array {
  const counts = new Float64Array(256);
  if (!(scale > 1)) {
    const { alpha } = reduceClipBrushTexture(texture, scale).level;
    for (const value of alpha) counts[value] = counts[value]! + 1;
    return counts.map((count) => count / alpha.length);
  }
  const { width, height, alpha } = texture;
  const [columns, rows] = [Math.min(MAX_SPAN, Math.ceil(width * scale)), Math.min(MAX_SPAN, Math.ceil(height * scale))];
  for (let y = 0; y < rows; y += 1) {
    const v = (y * height) / rows;
    const [top, down] = [Math.floor(v), v % 1];
    const below = (top + 1) % height;
    for (let x = 0; x < columns; x += 1) {
      const u = (x * width) / columns;
      const [left, across] = [Math.floor(u), u % 1];
      const right = (left + 1) % width;
      const upper = alpha[top * width + left]! * (1 - across) + alpha[top * width + right]! * across;
      const lower = alpha[below * width + left]! * (1 - across) + alpha[below * width + right]! * across;
      const value = Math.round(upper * (1 - down) + lower * down);
      counts[value] = counts[value]! + 1;
    }
  }
  return counts.map((count) => count / (columns * rows));
}

/** 밝기 `brightness`와 대비 `contrast`를 건 질감의 값(R1). */
function tonedValue(value: number, brightness: number, contrast: number): number {
  if (Math.abs(brightness) <= TONE_EPSILON && Math.abs(contrast) <= TONE_EPSILON) return value;
  const start = (brightness + contrast) / 2;
  if (contrast < 0) return clamp((1 + contrast) * value - start);
  return contrast < 1 ? clamp((value - start) / (1 - contrast)) : Number(value > start);
}

/** 질감의 값과 상관없이 정해지는 것. */
interface TextureRule {
  readonly mode: number;
  /** 농도를 강조할 때 값을 벌리는 가운데(가장 작은 단계의 평균). 강조하지 않으면 null이다. */
  readonly middle: number | null;
}

/**
 * 질감의 값 `value`를 농도 `density`로 걸어 덮임을 바꾸는 식(R1). 농도만 0~1을 넘을 수 있다(강조하거나 높이로 거는 질감의 열 배). `limit`은 덮임이 가질
 * 수 있는 최대다: 찍을 때마다 걸면 찍기의 흐름, 다 쌓은 획에 걸면 획의 불투명도다.
 */
function pressOf(value: number, density: number, limit: number, { mode, middle }: TextureRule): ClipBrushTexturePress {
  if (mode === CLIP_BRUSH_TEXTURE_MODE.height) return (cover) => clamp(Math.min(limit, cover * density - (1 - value) * limit));
  const weight = middle === null ? value * density : clamp((value - middle) * density + middle);
  // 농도를 강조하면 덜어 내는 양이 불투명도의 한도를 따른다.
  const taken = middle === null ? weight : limit * weight;
  const rest = middle === null ? 1 - weight : limit * (1 - weight);
  const gain = 1 + (middle ?? 0.5) - weight;
  switch (mode) {
    case CLIP_BRUSH_TEXTURE_MODE.normal:
      return (cover) => clamp(cover * gain);
    case CLIP_BRUSH_TEXTURE_MODE.multiply:
      return (cover) => clamp(cover * (1 - weight));
    case CLIP_BRUSH_TEXTURE_MODE.subtract:
      return (cover) => clamp(cover - taken);
    case CLIP_BRUSH_TEXTURE_MODE.darken:
      return (cover) => clamp(Math.min(cover, rest));
    case CLIP_BRUSH_TEXTURE_MODE.edge:
      if (middle === null) return (cover) => clamp((density + 1) * cover - taken);
      return (cover) => (cover > 0 ? clamp((cover - 0.5) * density + 0.5 - taken) : 0);
    case CLIP_BRUSH_TEXTURE_MODE.overlay:
      return (cover) => clamp(cover < 0.5 ? 2 * (1 - weight) * cover : 1 - 2 * weight * (1 - cover));
    case CLIP_BRUSH_TEXTURE_MODE.colorDodge:
      return (cover) => (weight < cover ? 1 : cover > 0 ? cover / weight : 0);
    case CLIP_BRUSH_TEXTURE_MODE.colorBurn:
      return (cover) => (cover < weight ? 0 : cover < 1 ? 1 - (1 - cover) / (1 - weight) : 1);
    case CLIP_BRUSH_TEXTURE_MODE.hardMix:
      return (cover) => clamp(2 * cover - weight);
    default:
      return clamp;
  }
}

/** 브러시 설정 하나의 질감에서 미리 구해 두는 것. */
interface TextureShades extends TextureRule {
  readonly texture: ClipBrushTexture;
  /** 질감의 값(0~1)과 그 값이 차지하는 몫. 값의 순서대로다. */
  readonly shades: readonly { readonly value: number; readonly share: number }[];
  /** 같은 몫으로 나눈 묶음마다의 평균값. */
  readonly groups: readonly number[];
  /** 획의 불투명도마다, 다 쌓은 덮임을 고르게 나눈 자리의 평균. */
  readonly curves: Map<number, Float64Array>;
}

const shadesOfStyle = new WeakMap<object, TextureShades>();

/** 값의 순서대로 놓인 `shades`를 같은 몫의 묶음 `PRESS_GROUPS`개로 나눠 묶음마다 평균한다. */
function groupMeans(shades: TextureShades["shades"]): readonly number[] {
  let index = 0;
  let left = shades[0]?.share ?? 0;
  return Array.from({ length: PRESS_GROUPS }, () => {
    let sum = 0;
    for (let room = 1 / PRESS_GROUPS; room > 0 && index < shades.length; ) {
      const taken = Math.min(room, left);
      sum += taken * shades[index]!.value;
      room -= taken;
      left -= taken;
      if (left > 0) continue;
      index += 1;
      left = shades[index]?.share ?? 0;
    }
    return sum * PRESS_GROUPS;
  });
}

function shadesOf(style: Pick<ClipBrushStyle, "integers" | "values">, texture: ClipBrushTexture): TextureShades {
  const known = shadesOfStyle.get(style);
  if (known?.texture === texture) return known;
  const { TextureFlag, TextureComposite: mode } = style.integers;
  const { TextureScale, TextureBrightness, TextureContrast } = style.values;
  const isReversed = (TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.reversed) !== 0;
  const valueOf = (alpha: number): number => (isReversed ? alpha : 255 - alpha) / 255;
  let middle: number | null = null;
  if ((TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.stressed) !== 0 && mode !== CLIP_BRUSH_TEXTURE_MODE.height) {
    const { alpha } = reduceClipBrushTexture(texture, 0).level;
    middle = valueOf(Math.floor(alpha.reduce((sum, value) => sum + value, 0) / alpha.length));
  }
  const brightness = isReversed ? TextureBrightness : -TextureBrightness;
  const shades = [...alphaShares(texture, TextureScale)]
    .map((share, alpha) => ({ value: tonedValue(valueOf(alpha), brightness, TextureContrast), share }))
    .filter(({ share }) => share > 0);
  if (!isReversed) shades.reverse();
  const made: TextureShades = { mode, middle, texture, shades, groups: groupMeans(shades), curves: new Map() };
  shadesOfStyle.set(style, made);
  return made;
}

/** 농도의 단위와, 농도를 강조하거나 높이로 거는 질감의 열 배(R1). */
function densityOf(density: number, { mode, middle }: TextureRule): number {
  return Math.trunc((middle !== null || mode === CLIP_BRUSH_TEXTURE_MODE.height ? density * 10 : density) * DENSITY_UNIT) / DENSITY_UNIT;
}

/**
 * 브러시 설정이 획에 거는 종이 질감. 질감을 쓰지 않거나 `textures`에 그림이 없으면 null이다. `opacity`는 획(객체)의 불투명도다. 다 쌓은 획에 거는
 * 질감은 획의 불투명도를 곱한 덮임에 걸리므로(R1), 평균을 그 불투명도로 되나눠 돌려준다.
 */
export function clipBrushGrain(style: Pick<ClipBrushStyle, "integers" | "values"> | null | undefined, textures: ReadonlyMap<number, ClipBrushTexture> | null | undefined, opacity = 1): ClipBrushGrain | null {
  if (style === null || style === undefined || (style.integers.TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.enabled) === 0) return null;
  const texture = textures?.get(style.integers.TexturePattern);
  if (texture === undefined || texture.alpha.length === 0) return null;
  const known = shadesOf(style, texture);
  if ((style.integers.TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.perStamp) !== 0) {
    return {
      per: "stamp",
      presses: (density, limit) => known.groups.map((value) => pressOf(value, densityOf(density, known), limit, known)),
    };
  }
  const step = Math.min(OPACITY_STEPS, Math.max(1, Math.round(opacity * OPACITY_STEPS)));
  let curve = known.curves.get(step);
  if (curve === undefined) {
    const limit = step / OPACITY_STEPS;
    const density = densityOf(style.values.TextureDensityBase, known);
    const presses = known.shades.map(({ value, share }) => ({ press: pressOf(value, density, limit, known), share }));
    curve = Float64Array.from({ length: CURVE_STEPS + 1 }, (_, index) => presses.reduce((sum, { press, share }) => sum + share * press((index / CURVE_STEPS) * limit), 0) / limit);
    known.curves.set(step, curve);
  }
  const measured = curve;
  return {
    per: "stroke",
    press: (cover) => {
      const at = clamp(cover) * CURVE_STEPS;
      const below = Math.min(CURVE_STEPS - 1, Math.floor(at));
      return measured[below]! + (measured[below + 1]! - measured[below]!) * (at - below);
    },
  };
}
