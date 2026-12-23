/**
 * @file chunked-sqlite-brush-tips.ts
 * @description 끝 모양 그림으로 찍는 브러시(`StyleFlag` 0x10)의 끝 모양 묶음과, 찍을 때마다 그림을 고르는 차례(31차 개정, 설계 문서 3.19절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)의 끝 모양 고르기 코드를 정적 분석해(R1) 차례·뒤집기 비트·난수를 쓰는 순서를 알아냈다. 디컴파일한 코드는
 * 옮기지 않았고 식만 자체 표현으로 적었다. CELSYS 공식 샘플(R0)의 획은 차례 0(그림 1~2장)과 3(그림 1·7장)만 쓴다.
 */

import { nextClipBrushRandom } from "./chunked-sqlite-brush";

import type { ClipBrushTipChoice } from "./chunked-sqlite-brush-stamp";
import type { ClipBrushTexture } from "./chunked-sqlite-brush-texture";
import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";
import type { ClipPicture } from "./chunked-sqlite-picture";

/** 끝 모양 그림 하나(`BrushPatternImage`). 불투명도만 저장한 그림은 검정으로 채워 둔다. */
export interface ClipBrushTipImage extends ClipPicture {
  /** `BrushPatternImage.MainId`. */
  readonly id: number;
  /** 색이 있는 그림인지. 거짓이면 밝기만 쓴다(R1): 검정이 획의 주색, 흰색이 보조색이 되고 사이는 둘을 섞는다. 참이면 그림의 색으로 그린다. */
  readonly isColored: boolean;
}

/** 끝 모양 묶음 하나(`BrushPatternStyle` 행). 브러시 설정의 `PatternStyle`이 가리킨다. */
export interface ClipBrushTips {
  /** `BrushPatternStyle.MainId`. */
  readonly id: number;
  /** `OrderType`: 그림을 고르는 차례(`CLIP_BRUSH_TIP_ORDER`). 모르는 값이면 CSP는 늘 첫 그림을 쓴다. */
  readonly order: number;
  /** `Reverse2`: 뒤집기 비트(`CLIP_BRUSH_TIP_FLIP`). */
  readonly flips: number;
  /** 고르는 차례대로 놓인 그림. 파일에서 찾거나 풀지 못한 그림의 자리는 null이고, 그 자리도 차례에 든다. */
  readonly images: readonly (ClipBrushTipImage | null)[];
}

/** 브러시 설정들이 쓰는 그림. */
export interface ClipBrushPictures {
  /** 끝 모양 묶음(`BrushPatternStyle.MainId` → 묶음). 브러시 설정의 `PatternStyle`이 가리킨다. */
  readonly tips: ReadonlyMap<number, ClipBrushTips>;
  /** 종이 질감 그림(`BrushPatternImage.MainId` → 그림). 브러시 설정의 `TexturePattern`이 가리킨다. */
  readonly textures: ReadonlyMap<number, ClipBrushTexture>;
}

/** `BrushPatternStyle.OrderType`의 값(R1). 이름은 이 저장소가 붙였다. */
export const CLIP_BRUSH_TIP_ORDER = Object.freeze({
  /** 처음부터 끝까지 되풀이한다. */
  repeat: 0,
  /** 끝까지 갔다가 되돌아온다(양 끝의 그림은 한 번씩만 쓴다). */
  bounce: 1,
  /** 한 번씩 쓴 뒤에는 마지막 그림을 계속 쓴다. */
  holdLast: 2,
  random: 3,
  /** 한 번씩 쓰고 나면 더 찍지 않는다. */
  once: 4,
  /** 획마다 섞은 차례로 한 번씩 쓰고 나면 더 찍지 않는다. */
  shuffledOnce: 5,
});

/** `Reverse2`에서 한 방향의 뒤집기를 정하는 비트(R1). 좌우 뒤집기는 이 비트를, 상하 뒤집기는 4비트 위의 같은 비트를 쓴다. */
export const CLIP_BRUSH_TIP_FLIP = Object.freeze({
  always: 0x1,
  random: 0x2,
  /** 되돌아가는 동안(`bounce`) 뒤집는다. `always`와 함께면 나아가는 동안 뒤집는다. */
  returning: 0x4,
  verticalShift: 4,
});

/** 고른 끝 모양. `clipBrushStamp`의 `chooseTip`이 그대로 받는다. */
export interface ClipBrushTipPick extends Required<ClipBrushTipChoice> {
  /** 고른 그림. 묶음이 가리키는 그림이 없거나 더 고를 그림이 없으면 null이다. */
  readonly image: ClipBrushTipImage | null;
}

/** 획 하나에서 다음 끝 모양을 고른다. `advance`가 거짓이면 차례를 넘기지 않는다. */
export type ClipBrushTipPicker = (random: { state: number }, advance: boolean) => ClipBrushTipPick;

/** 묶음마다 잰 `inkRatio`. 같은 묶음을 쓰는 획이 수만 개일 수 있다. */
const inkRatios = new WeakMap<ClipBrushTips, number>();

/** 그림에서 획의 주색이 칠해지는 넓이와 같은 원의 반지름을 그림 긴 변의 절반으로 나눈 값. 그림이 여럿이면 평균이고, 칠해지는 그림이 없으면 1이다. */
function inkRatio({ images }: ClipBrushTips): number {
  const ratios = images.flatMap((image) => {
    if (image === null) return [];
    const { width, height, data, isColored } = image;
    let ink = 0;
    for (let at = 0; at < data.length; at += 4) ink += data[at + 3]! * (isColored ? 255 : 255 - data[at]!);
    return ink === 0 ? [] : [(2 * Math.sqrt(ink / (255 * 255 * Math.PI))) / Math.max(width, height)];
  });
  return ratios.length === 0 ? 1 : ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
}

/**
 * 그림으로 찍는 획을 폭 있는 선으로 옮길 때 쓰는 비율(이 저장소의 어림). 설정이 쓰는 묶음의 그림이 상자를 얼마나 채우는지다. 묶음을 찾지 못하면
 * undefined다. `clipVectorStrokeLine`의 `tipRatio`가 받는다.
 */
export function clipBrushTipRatio(style: Pick<ClipBrushStyle, "integers"> | null | undefined, brushTips: ReadonlyMap<number, ClipBrushTips> | null | undefined): number | undefined {
  const tips = brushTips?.get(style?.integers.PatternStyle ?? 0);
  if (tips === undefined) return undefined;
  const ratio = inkRatios.get(tips) ?? inkRatio(tips);
  inkRatios.set(tips, ratio);
  return ratio;
}

/** 속이 찬 끝으로 보는 기준: 칠한 화소 가운데 꽉 찬 것의 몫, 칠한 곳을 감싼 타원을 채운 몫, 짧은 변 ÷ 긴 변. */
const SOLID_TIP = { opaque: 0.8, filled: 0.7, aspect: 0.6 } as const;

/** 묶음마다 구한 `isClipSolidBrushTip`. */
const solidTips = new WeakMap<ClipBrushTips, boolean>();

function isSolidImage({ width, data, isColored }: ClipBrushTipImage): boolean {
  if (isColored) return false;
  let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];
  let [painted, opaque, ink] = [0, 0, 0];
  for (let index = 0, at = 0; at < data.length; index += 1, at += 4) {
    const alpha = data[at + 3]!;
    if (alpha === 0) continue;
    if (data[at] !== 0) return false;
    const [x, y] = [index % width, Math.floor(index / width)];
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = y + 1;
    painted += 1;
    if (alpha === 255) opaque += 1;
    ink += alpha / 255;
  }
  const [across, down] = [right - left, bottom - top];
  return opaque >= painted * SOLID_TIP.opaque && ink >= (Math.PI / 4) * across * down * SOLID_TIP.filled && Math.min(across, down) >= Math.max(across, down) * SOLID_TIP.aspect;
}

/**
 * 묶음의 그림이 모두 속이 찬 검은 끝인지(이 저장소의 기준). 이런 끝을 촘촘히 찍은 획은 넓이가 같은 둥근 펜으로 그은 선과 거의 같다. 찾은 그림이 없으면
 * 거짓이다.
 */
export function isClipSolidBrushTip(tips: ClipBrushTips): boolean {
  const known = solidTips.get(tips);
  if (known !== undefined) return known;
  const images = tips.images.filter((image) => image !== null);
  const isSolid = images.length > 0 && images.every(isSolidImage);
  solidTips.set(tips, isSolid);
  return isSolid;
}

const NO_TIP: ClipBrushTipPick = Object.freeze({ image: null, flip: false, mirror: false, end: true });

function isFlipped(bits: number, isReturning: boolean, random: { state: number }): boolean {
  const { always, random: byChance, returning } = CLIP_BRUSH_TIP_FLIP;
  if ((bits & returning) !== 0) return (bits & always) !== 0 ? !isReturning : isReturning;
  if ((bits & always) !== 0) return true;
  return (bits & byChance) !== 0 && nextClipBrushRandom(random) < 0.5;
}

/** 0부터 `count` 미만의 번호를 섞는다(R1): 자리마다 난수로 고른 자리와 맞바꾼다. 하나뿐이면 난수를 쓰지 않는다. */
function shuffledIndexes(count: number, random: { state: number }): readonly number[] {
  const indexes = Array.from({ length: count }, (_, index) => index);
  if (count < 2) return indexes;
  for (let at = 0; at < count; at += 1) {
    const other = Math.floor(nextClipBrushRandom(random) * count);
    [indexes[at], indexes[other]] = [indexes[other]!, indexes[at]!];
  }
  return indexes;
}

/**
 * 획 하나의 끝 모양 고르기를 만든다(R1). 획을 시작할 때 그 획의 난수 상태로 부른다(`shuffledOnce`는 여기서 차례를 섞으며 난수를 쓴다).
 *
 * 고를 때 난수를 쓰는 순서는 그림의 번호, 좌우 뒤집기, 상하 뒤집기다. 그림이 하나면 `random`이어도 번호의 난수를 쓰지 않는다. 상하로 뒤집는 그림은
 * 180도 돌린 것을 좌우로 뒤집어 그리므로 `mirror`는 두 뒤집기 가운데 하나만 켜졌을 때 참이다. 그림이 없는 묶음에서는 CSP가 0으로 나누게 되는데,
 * 여기서는 더 고를 그림이 없는 것으로 본다. `turn`은 이미 고른 수다(획의 점에 저장된 차례에서 이을 때 준다).
 */
export function createClipBrushTipPicker({ order, flips, images }: ClipBrushTips, random: { state: number }, turn = 0): ClipBrushTipPicker {
  const count = images.length;
  const { repeat, bounce, holdLast, random: byChance, once, shuffledOnce } = CLIP_BRUSH_TIP_ORDER;
  const isOnce = order === once || order === shuffledOnce;
  const shuffled = order === shuffledOnce ? shuffledIndexes(count, random) : [];
  const indexAt = (state: { state: number }): number => {
    if (count === 1) return 0;
    if (order === repeat) return turn % count;
    if (order === holdLast) return Math.min(turn, count - 1);
    if (order === byChance) return Math.floor(nextClipBrushRandom(state) * count);
    if (order === once) return turn;
    if (order === shuffledOnce) return shuffled[turn]!;
    if (order !== bounce) return 0;
    const step = turn % (2 * count - 2);
    return step < count - 1 ? step : 2 * count - 2 - step;
  };
  return (state, advance) => {
    if (count === 0 || (isOnce && turn >= count)) return NO_TIP;
    const index = indexAt(state);
    const isReturning = order === bounce && count > 1 && turn % (2 * count - 2) >= count - 1;
    const across = isFlipped(flips, isReturning, state);
    const down = isFlipped(flips >> CLIP_BRUSH_TIP_FLIP.verticalShift, isReturning, state);
    if (advance) turn += 1;
    return { image: images[index]!, flip: down, mirror: across !== down, end: false };
  };
}
