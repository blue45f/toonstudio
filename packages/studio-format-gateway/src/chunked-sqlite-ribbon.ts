/**
 * @file chunked-sqlite-ribbon.ts
 * @description 리본 브러시의 획을, 끝 모양 그림을 이어 붙인 띠의 토막들로 나눈다(31차 개정, 설계 문서 3.19절). 화소는 `chunked-sqlite-ribbon-paint.ts`가
 *              칠한다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 저장된 리본 획을 다시 그리는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만
 * 자체 표현으로 적었다.
 * - 선을 따라 4px마다 찍으면서 이웃한 두 찍기 사이의 사각형에 그림의 한 토막을 붙인다. 그림은 띠의 폭에 맞춰 늘고 줄며 같은 비율로 선을 따라 흐른다.
 *   그림의 끝에 닿으면 그 자리까지만 가고, 다음 찍기에서 다음 그림을 골라 처음부터 이어 간다.
 * - 난수, 끝 모양의 차례, 첫 찍기의 자리는 획마다 처음부터 센다. 점에 저장된 값은 쓰지 않는다.
 * - 그림이 놓이는 방향은 `RotationBase`가 90도 단위로 정한다. `RotationEffector`와 펜의 각도는 쓰지 않는다.
 * - 열린 획의 마지막 점에는 찍지 않아 띠가 4px 미만으로 모자랄 수 있다.
 *
 * 옮기지 않은 것: 모서리 연장(점 플래그 `cornerExtension`, R0의 리본 획에는 없다), 종이 질감, 색 효과, 이중 브러시.
 */

import { applyClipBrushEffector } from "./chunked-sqlite-brush";
import { applyClipBrushRandomTerm, clipBrushLineDirection, type ClipBrushStampPoint } from "./chunked-sqlite-brush-stamp";
import { createClipBrushTipPicker, type ClipBrushTipImage, type ClipBrushTipPick, type ClipBrushTips } from "./chunked-sqlite-brush-tips";
import { clipVectorSegmentCount, clipVectorSegmentCurve, type ClipVectorPosition, type ClipVectorSegmentCurve } from "./chunked-sqlite-vector-path";
import { CLIP_SHARP_END_WIDTH, clipVectorSegmentPen, type ClipPenPath, type ClipSharpEnd } from "./chunked-sqlite-vector-pen";

import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";

/** 찍기 하나에서 띠를 자른 단면. */
export interface ClipRibbonSection extends ClipVectorPosition {
  /** 선의 방향(도). 0은 오른쪽, 90은 아래다. */
  readonly direction: number;
  /** 띠 폭의 절반(px). */
  readonly halfWidth: number;
  /** 그림에서 선을 따라가는 방향으로 잰 자리(그림의 화소). */
  readonly source: number;
}

/**
 * 그림이 놓인 방향. 0이면 그림의 위에서 아래로, 1이면 왼쪽에서 오른쪽으로, 2면 아래에서 위로, 3이면 오른쪽에서 왼쪽으로 선을 따라간다. 0·2는 그림의
 * 가로가, 1·3은 세로가 띠의 폭이 된다.
 */
export type ClipRibbonTurn = 0 | 1 | 2 | 3;

/** 띠의 토막 하나: 이웃한 두 찍기 사이. */
export interface ClipRibbonPiece {
  readonly from: ClipRibbonSection;
  readonly to: ClipRibbonSection;
  readonly image: ClipBrushTipImage;
  /** 그림을 띠의 폭 방향으로 뒤집는지. */
  readonly isMirrored: boolean;
  readonly turn: ClipRibbonTurn;
  readonly flow: number;
  readonly opacity: number;
}

export interface ClipRibbon {
  readonly pieces: readonly ClipRibbonPiece[];
  /** 안티에일리어싱 단계(`AntiAlias` 또는 0). */
  readonly antiAlias: number;
  /** 겹친 토막이 쌓이는지. 거짓이면 가장 진한 값만 남는다. */
  readonly buildsUp: boolean;
}

/** `StyleFlag`의 비트(R1). */
const TIP_IMAGE = 0x10;
const RIBBON = 0x20;
const FINE_TIP = 0x8;
/** 두께가 띠의 폭이 아니라 그림이 흐르는 길이에 걸린다. */
const THICKNESS_ALONG = 0x40;
const DARKEN_ONLY = 0x1000;

/** 찍는 간격(px, R1). */
const STEP = 4;
/** 찍는 크기의 하한(px, R1)과, `StyleFlag` 0x8이 올리는 하한. */
const SIZE_MIN = 0.1;
const FINE_TIP_SIZE = 0.51;
/** 끝 모양 그림은 굳기가 0인 끝으로 본다(R1). 뾰족한 끝의 흐름은 그래서 0이다. */
const SHARP_END: ClipSharpEnd = { width: CLIP_SHARP_END_WIDTH, opacity: 0 };
/** 구간의 길이를 재는 현의 수. 저장된 획의 찍기 수를 그대로 되짚는 값이다(R0). */
const CHORDS = 64;
/** 접선을 재는 t의 간격과, 접선이 없다고 보는 길이의 제곱(R1). */
const TANGENT_STEP = 1e-3;
const TANGENT_MIN = 1e-8;
/** 토막 수의 기본 한도. 4px마다 하나라 260,000px쯤 되는 획이다. */
const MAX_PIECES = 65_536;

/** 획을 리본으로 그리는 설정인지. */
export function isClipRibbonStyle(style: ClipBrushStyle | null | undefined): boolean {
  return style != null && (style.integers.StyleFlag & (TIP_IMAGE | RIBBON)) === (TIP_IMAGE | RIBBON);
}

/** 그림이 놓이는 방향(R1). 상하로 뒤집는 그림은 180도 돌린다. */
function turnOf(rotationBase: number, isFlipped: boolean): ClipRibbonTurn {
  const turned = isFlipped ? rotationBase + 180 : rotationBase;
  const angle = turned > 360 ? turned - 360 : turned;
  if (angle >= 315 || !(angle >= 45)) return 0;
  return angle < 135 ? 1 : angle < 225 ? 2 : 3;
}

/** 그림에서 선을 따라가는 변과 폭이 되는 변의 길이. */
export function clipRibbonSides({ width, height }: Pick<ClipBrushTipImage, "width" | "height">, turn: ClipRibbonTurn): { readonly along: number; readonly across: number } {
  return turn % 2 === 0 ? { along: height, across: width } : { along: width, across: height };
}

/** 곡선의 길이와, 처음에서 잰 거리로 t를 찾는 함수. */
function measureCurve(curve: ClipVectorSegmentCurve): { readonly length: number; readonly at: (distance: number) => number } {
  const lengths = new Float64Array(CHORDS + 1);
  let before = curve(0);
  for (let index = 1; index <= CHORDS; index += 1) {
    const point = curve(index / CHORDS);
    lengths[index] = lengths[index - 1]! + Math.hypot(point.x - before.x, point.y - before.y);
    before = point;
  }
  const length = lengths[CHORDS]!;
  return {
    length,
    at: (distance) => {
      let index = 1;
      while (index < CHORDS && lengths[index]! < distance) index += 1;
      const [from, to] = [lengths[index - 1]!, lengths[index]!];
      return (index - 1 + (to > from ? (distance - from) / (to - from) : 0)) / CHORDS;
    },
  };
}

/** 곡선의 자리 t에서 선의 방향(도). 접선이 없으면 구간의 두 끝을 잇는 방향이다(R1). */
function directionAt(curve: ClipVectorSegmentCurve, t: number): number {
  const [before, after] = [curve(t - TANGENT_STEP), curve(t + TANGENT_STEP)];
  const [x, y] = [(after.x - before.x) / (2 * TANGENT_STEP), (after.y - before.y) / (2 * TANGENT_STEP)];
  if (x * x + y * y > TANGENT_MIN) return clipBrushLineDirection(x, y);
  const [start, end] = [curve(0), curve(1)];
  return clipBrushLineDirection(end.x - start.x, end.y - start.y);
}

export interface ClipRibbonStroke {
  /** 획의 브러시 크기(반지름, `ClipVectorObject.brushSize`). */
  readonly size: number;
  /** 획의 난수 씨앗(`ClipVectorObject.seed`). */
  readonly seed: number;
  /** 참이면 `AntiAlias`를 0으로 본다(2값으로 그리는 레이어). */
  readonly isAliased?: boolean;
  /** 토막 수의 한도. 넘으면 결과가 null이다. */
  readonly maxPieces?: number;
}

/**
 * 리본 획의 토막을 CSP가 그리는 차례대로 구한다(R1). `object`의 좌표는 모두 유한해야 한다(`isClipVectorPathFinite`).
 *
 * 찍을 때마다 난수를 쓰는 차례는 크기, 끝 모양(첫 찍기), 두께, 불투명도, 흐름, 종이 질감의 농도, 끝 모양(앞 그림이 끝났을 때)이다. 풀지 못한 효과 칸이
 * 있는 설정, 유한하지 않은 폭, 한도를 넘는 토막 수면 null이다. 더 고를 그림이 없으면 그 앞까지만 그린다. 그림을 찾지 못한 자리도 그렇게 본다(CSP는 그
 * 자리에서 멈추지 못한다).
 */
export function clipRibbon(object: ClipPenPath, style: ClipBrushStyle, tips: ClipBrushTips, stroke: ClipRibbonStroke): ClipRibbon | null {
  const { integers, values } = style;
  const { SizeEffector, ThicknessEffector, OpacityEffector, FlowEffector, TextureDensityEffector } = style.effectors;
  if (SizeEffector === null || ThicknessEffector === null || OpacityEffector === null || FlowEffector === null || TextureDensityEffector === null) return null;
  const flags = integers.StyleFlag;
  const antiAlias = stroke.isAliased === true ? 0 : integers.AntiAlias;
  const maxPieces = stroke.maxPieces ?? MAX_PIECES;
  const random = { state: stroke.seed };
  const pick = createClipBrushTipPicker(tips, random);
  const pieces: ClipRibbonPiece[] = [];

  const sizeAt = (point: ClipBrushStampPoint): number => {
    let size = stroke.size;
    if (SizeEffector.flags !== 1) size = point.directSize ? applyClipBrushRandomTerm(size, SizeEffector, random) : applyClipBrushEffector(size, SizeEffector, point, random);
    size *= point.width;
    return size >= SIZE_MIN ? size : SIZE_MIN;
  };
  /** 크기 `measured`에서 정해지는 나머지 값. `across`는 띠의 폭에, `stretch`는 그림이 흐르는 길이에 거는 두께다. */
  const inkAt = (point: ClipBrushStampPoint, measured: number): { size: number; across: number; stretch: number; flow: number; opacity: number } => {
    let size = measured;
    let thickness = 1;
    if ((ThicknessEffector.flags & 1) !== 0) {
      thickness = ThicknessEffector.flags === 1 ? values.ThicknessBase : applyClipBrushEffector(values.ThicknessBase, ThicknessEffector, point, random);
      if (size * thickness < 1) thickness = size >= 1 ? 1 / size : Math.max(1, thickness);
    }
    let opacity = 1;
    if ((OpacityEffector.flags & 1) !== 0 && OpacityEffector.flags !== 1) opacity = Math.min(1, applyClipBrushEffector(1, OpacityEffector, point, random));
    let flow = 1;
    if ((FlowEffector.flags & 1) !== 0) {
      flow = values.FlowBase;
      if (FlowEffector.flags !== 1) flow = point.directFlow ? applyClipBrushRandomTerm(flow, FlowEffector, random) : applyClipBrushEffector(flow, FlowEffector, point, random);
      flow *= point.opacity;
    }
    if (size < 1) {
      if ((flags & FINE_TIP) !== 0) size = Math.max(size, FINE_TIP_SIZE);
      if (antiAlias !== 0) {
        flow *= size;
        size = 1;
      }
    }
    // 농도는 쓰지 않지만 난수의 차례를 맞추려고 계산한다.
    if ((integers.TextureFlag & 0x31) === 0x11 && TextureDensityEffector.flags !== 1) applyClipBrushEffector(1, TextureDensityEffector, point, random);
    const isAlong = (flags & THICKNESS_ALONG) !== 0;
    return { size, across: isAlong ? 1 : thickness, stretch: isAlong ? thickness : 1, flow: Math.min(1, flow), opacity };
  };

  let tip: ClipBrushTipPick | null = null;
  let last: ClipRibbonSection | null = null;
  /** 이번 찍기까지 흐른 그림의 자리. */
  let source = 0;
  let isImageDone = false;
  /** 한 번 찍고 다음 찍기까지의 거리를 돌려준다. 더 고를 그림이 없으면 null이다. */
  const stamp = ({ x, y }: ClipVectorPosition, direction: number, point: ClipBrushStampPoint): number | null => {
    const measured = sizeAt(point);
    const used: ClipBrushTipPick = tip ?? pick(random, true);
    const { size, across, stretch, flow, opacity } = inkAt(point, measured);
    const next = isImageDone ? pick(random, true) : used;
    if (used.image === null || next.image === null) return null;
    const turn = turnOf(values.RotationBase, used.flip);
    const section: ClipRibbonSection = { x, y, direction, halfWidth: size * across, source };
    if (last !== null) {
      // 처음 두 찍기는 같은 자리라, 첫 단면의 방향은 둘째 찍기의 방향으로 맞춘다.
      pieces.push({ from: pieces.length === 0 ? { ...last, direction } : last, to: section, image: used.image, isMirrored: used.mirror, turn, flow, opacity });
    }
    const isFirst = last === null;
    const from = isImageDone ? 0 : source;
    last = { ...section, source: from };
    tip = next;
    isImageDone = false;
    if (isFirst) return 0;
    const sides = clipRibbonSides(next.image, turn);
    /** 그림의 화소 하나가 선을 따라 차지하는 길이. */
    const pitch = (2 * size * stretch) / sides.across;
    source = from + STEP / pitch;
    if (source <= sides.along) return STEP;
    source = sides.along;
    isImageDone = true;
    return (sides.along - from) * pitch;
  };

  const finish = (): ClipRibbon | null =>
    pieces.every(({ from, to }) => Number.isFinite(from.halfWidth + to.halfWidth)) ? { pieces, antiAlias, buildsUp: (flags & DARKEN_ONLY) === 0 } : null;

  const segments = clipVectorSegmentCount(object);
  let carry = 0;
  for (let segment = 0; segment < segments; segment += 1) {
    const curve = clipVectorSegmentCurve(object, segment);
    const pen = clipVectorSegmentPen(object, segment, SHARP_END);
    const track = measureCurve(curve);
    let distance = carry;
    while (distance < track.length) {
      const t = track.at(distance);
      const step = stamp(curve(t), directionAt(curve, t), pen(t));
      if (step === null) return finish();
      if (!Number.isFinite(step) || pieces.length > maxPieces) return null;
      distance += step;
    }
    carry = distance - track.length;
    // 닫힌 획은 돌아온 첫 점에 한 번 더 찍는다. 방향은 첫 구간이 시작하는 방향이다.
    if (object.closed && segment === segments - 1) stamp(curve(1), directionAt(clipVectorSegmentCurve(object, 0), 0), pen(1));
  }
  return finish();
}
