/**
 * @file chunked-sqlite-stamp-path.ts
 * @description 저장된 획을 따라가며 찍는 자리와 찍기 값을 CSP와 같은 차례로 구한다(36차 개정, 설계 문서 3.25절). 화소는 칠하지 않는다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 저장된 획을 다시 그리는 코드를 정적 분석해(R1) 걸음의 식과 상수를 알아냈다. 디컴파일한 코드는 옮기지
 * 않았고 식만 자체 표현으로 적었다. CELSYS 공식 샘플(R0)에 렌더가 저장된 획 레이어에서 찍은 수, 난수 상태, 남은 간격이 저장된 값과 맞는다.
 * - 구간의 길이는 곡선을 4px쯤마다 나눈 현의 합이다. 다섯 조각이 안 되면 네 토막으로 어림한 길이를 그대로 쓴다.
 * - 구간마다 점에 저장된 난수 상태와 첫 찍기 자리에서 다시 시작한다. 그래서 구간 하나만 따로 그려도 같은 자국이 난다.
 * - 끝 모양의 차례도 점에 저장된 값에서 잇는다.
 */

import { CLIP_BRUSH_EFFECTOR_FLAG, applyClipBrushEffector } from "./chunked-sqlite-brush";
import { clipBrushLineDirection, clipBrushStamp, clipBrushUsesLineDirection, type ClipBrushStamp, type ClipBrushStampPoint } from "./chunked-sqlite-brush-stamp";
import { createClipBrushTipPicker, type ClipBrushTipImage, type ClipBrushTips } from "./chunked-sqlite-brush-tips";
import { clipVectorSegmentCount, clipVectorSegmentCurve, clipVectorSegmentTangent, type ClipVectorPosition, type ClipVectorSegmentCurve } from "./chunked-sqlite-vector-path";
import { CLIP_SHARP_END_WIDTH, clipVectorPointPen, clipVectorSegmentPen, type ClipPenPath, type ClipSharpEnd } from "./chunked-sqlite-vector-pen";
import { CLIP_VECTOR_POINT_FLAG, CLIP_VECTOR_POINT_VALUE } from "./chunked-sqlite-vector-types";

import type { ClipBrushStyle } from "./chunked-sqlite-brush-types";

/** 찍기 하나. 좌표는 레이어 화소다. `tip`은 끝 모양 그림을 쓰는 설정에서 고른 그림이고, 둥근 끝이면 null이다. */
export type ClipStampVisitor = (x: number, y: number, stamp: ClipBrushStamp, tip: ClipBrushTipImage | null) => void;

export interface ClipStampPathOptions {
  /** 획의 브러시 크기(반지름, px). */
  readonly size: number;
  /** 끝 모양 그림을 쓰는 설정이 가리키는 묶음. */
  readonly tips: ClipBrushTips | null;
  /** 흑백으로만 칠하는 레이어라 안티에일리어싱을 끄는지. */
  readonly isAliased: boolean;
}

/** 길이를 어림하는 자리. */
const QUARTERS = [0.25, 0.5, 0.75, 1] as const;
/** 현을 나누는 간격(px)과 조각 수의 범위. */
const CHORD = 4;
const MIN_CHORDS = 4;
const MAX_CHORDS = 255;
/** 찍는 자리가 0인지, 길이가 있는지 보는 여유. */
const EPSILON = 1e-8;
/** 이보다 많이 찍는 획은 그리지 않는다(깨진 값으로 끝없이 도는 것을 막는다). R0에서 가장 긴 획은 1만여 번 찍는다. */
const MAX_STAMPS = 500_000;

const STYLE_FLAG = { tip: 0x10, ribbon: 0x20, additiveCorner: 0x200, everySegment: 0x2 } as const;

const distanceOf = (from: ClipVectorPosition, to: ClipVectorPosition): number => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.sqrt(dx * dx + dy * dy);
};

/** 구간의 길이와, 길이에서 자리를 찾는 법. */
interface SegmentRuler {
  readonly length: number;
  /** 구간의 처음에서 `distance`만큼 간 자리의 t. 부를 때마다 같거나 더 먼 자리를 묻는다. */
  readonly at: (distance: number) => number;
}

/** 곡선을 같은 t 간격의 현 `pieces`개로 잇는다. t는 곱하지 않고 더해 간다(R1). */
function chordsOf(curve: ClipVectorSegmentCurve, pieces: number): readonly number[] {
  const step = 1 / pieces;
  let from = curve(0);
  let t = step;
  return Array.from({ length: pieces }, () => {
    const to = curve(t);
    const chord = distanceOf(from, to);
    from = to;
    t += step;
    return chord;
  });
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

function curveRuler(curve: ClipVectorSegmentCurve): SegmentRuler {
  let from = curve(0);
  let guess = 0;
  for (const t of QUARTERS) {
    const to = curve(t);
    guess += distanceOf(from, to);
    from = to;
  }
  const rough = Math.trunc(guess / CHORD);
  const length = rough <= MIN_CHORDS ? guess : sumOf(chordsOf(curve, Math.min(MAX_CHORDS, rough)));
  const pieces = Math.max(MIN_CHORDS, Math.min(MAX_CHORDS, Math.trunc(length / CHORD)));
  const chords = chordsOf(curve, pieces);
  const step = 1 / pieces;
  let index = 0;
  let passed = 0;
  return {
    length,
    at: (distance) => {
      for (; index < pieces; index += 1) {
        const chord = chords[index]!;
        const reached = passed + chord;
        if (chord > EPSILON && distance <= reached) return step * (index + 1 - (reached - distance) / chord);
        passed = reached;
      }
      return 1;
    },
  };
}

function segmentRuler(object: ClipPenPath, curve: ClipVectorSegmentCurve): SegmentRuler {
  if (object.curve !== "polyline") return curveRuler(curve);
  const length = distanceOf(curve(0), curve(1));
  return { length, at: (distance) => distance / length };
}

/** 뾰족한 끝의 배율(R1): 폭은 (1 − 굳기) × 0.2배, 불투명도는 흐름 × 굳기배다. 끝 모양 그림은 굳기를 0으로 본다. */
function sharpEndOf({ integers, values, effectors }: ClipBrushStyle): ClipSharpEnd {
  const hardness = (integers.StyleFlag & STYLE_FLAG.tip) !== 0 ? 0 : values.Hardness;
  const effector = effectors.FlowEffector;
  const flowOf = (point: ClipBrushStampPoint): number => {
    if (effector === null || (effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) === 0) return 1;
    const isPlain = effector.flags === CLIP_BRUSH_EFFECTOR_FLAG.enabled || point.directFlow;
    return (isPlain ? values.FlowBase : applyClipBrushEffector(values.FlowBase, effector, point, null)) * point.opacity;
  };
  return { width: (1 - hardness) * CLIP_SHARP_END_WIDTH, opacity: (neighbor) => flowOf(neighbor) * hardness };
}

/**
 * 획의 찍기를 그리는 차례대로 `visit`에 넘긴다. 이 저장소가 찍을 수 없는 설정(리본, 스프레이, 이중 브러시, 구간마다 적어도 한 번 찍는 설정)이거나 점의
 * 난수 상태를 읽지 않았으면 아무것도 넘기지 않고 false를 돌려준다. 찍기 값을 계산하지 못한 획도 false다.
 */
export function visitClipStamps(object: ClipPenPath, style: ClipBrushStyle, { size, tips, isAliased }: ClipStampPathOptions, visit: ClipStampVisitor): boolean {
  const { count, flags, x, y, details } = object.points;
  const { StyleFlag, SprayFlag } = style.integers;
  const usesTip = (StyleFlag & STYLE_FLAG.tip) !== 0;
  if ((StyleFlag & (STYLE_FLAG.ribbon | STYLE_FLAG.everySegment)) !== 0 || (SprayFlag & 1) !== 0 || style.dualStyle !== null) return false;
  if (details === null || (usesTip && tips === null)) return false;

  const usesDirection = clipBrushUsesLineDirection(style);
  const sharp = sharpEndOf(style);
  const random = { state: 0 };
  let tip: ClipBrushTipImage | null = null;
  let stamps = 0;

  /** 점 `index`에서 시작하는 찍기의 난수 상태와 끝 모양 차례로 돌아간다. */
  const resume = (index: number): ((state: { state: number }, advance: boolean) => { readonly flip: boolean; readonly mirror: boolean; readonly end: boolean }) | undefined => {
    random.state = details.randomState[index]!;
    if (tips === null || !usesTip) return undefined;
    const pick = createClipBrushTipPicker(tips, { state: details.randomState[0]! }, details.tipCounter[index]);
    return (state, advance) => {
      const picked = pick(state, advance);
      tip = picked.image;
      return picked;
    };
  };
  /** 한 번 찍고 다음 찍기까지의 거리를 돌려준다. 계산하지 못하면 null이다. */
  const press = (at: ClipVectorPosition, point: ClipBrushStampPoint, isDrawn: boolean, chooseTip: ReturnType<typeof resume>): number | null => {
    const stamp = clipBrushStamp(style, point, size, random, { antiAliasOff: isAliased, advance: isDrawn, ...(chooseTip === undefined ? {} : { chooseTip }) });
    stamps += 1;
    if (typeof stamp === "string" || stamps > MAX_STAMPS || !(stamp.step > 0)) return null;
    const isVisible = isDrawn && !stamp.tipEnded && stamp.size > EPSILON && stamp.opacity > EPSILON && stamp.flow > EPSILON;
    if (isVisible && (!usesTip || tip !== null)) visit(at.x, at.y, stamp, usesTip ? tip : null);
    return stamp.step;
  };
  const cell = (index: number, column: Exclude<keyof typeof CLIP_VECTOR_POINT_VALUE, "stride">): number => details.values[index * CLIP_VECTOR_POINT_VALUE.stride + CLIP_VECTOR_POINT_VALUE[column]]!;

  /** 모서리 연장(R1): 점에서 시작해 연장의 끝으로 가며 뾰족해진다. 난수는 그 점의 것을 따로 쓴다. */
  const extendCorner = (index: number): boolean => {
    const length = cell(index, "cornerLength");
    if ((flags[index]! & CLIP_VECTOR_POINT_FLAG.cornerExtension) === 0 || !(length > 0)) return true;
    const own = clipVectorPointPen(object, index);
    const opacityFactor = typeof sharp.opacity === "function" ? sharp.opacity(own) : 1;
    const [endWidth, endOpacity] = [sharp.width * own.width, opacityFactor * own.opacity];
    const isAdditive = (StyleFlag & STYLE_FLAG.additiveCorner) !== 0;
    const blend = (start: number, end: number, share: number): number => (isAdditive ? share * end + (1 - share) * start : (share * end + (1 - share)) * start);
    const [toX, toY] = [x[index]! + cell(index, "cornerX") * length, y[index]! + cell(index, "cornerY") * length];
    const chooseTip = resume(index);
    for (let passed = 0; passed < length; ) {
      const share = passed / length;
      const at = { x: x[index]! * (1 - share) + toX * share, y: y[index]! * (1 - share) + toY * share };
      const step = press(at, { ...own, width: blend(own.width, endWidth, share), opacity: blend(own.opacity, endOpacity, share) }, true, chooseTip);
      if (step === null) return false;
      passed += step;
    }
    return true;
  };

  const segments = clipVectorSegmentCount(object);
  for (let index = 0; index < count; index += 1) {
    if (!extendCorner(index)) return false;
    let passed = cell(index, "stampOffset");
    const chooseTip = resume(index);
    if (index >= segments) {
      // 열린 획의 마지막 점은 남은 간격이 딱 0일 때만 찍는다.
      const isPressed = Math.abs(passed) <= EPSILON && (flags[index]! & CLIP_VECTOR_POINT_FLAG.sharpEnd) === 0 && !(usesDirection && index > 0);
      if (isPressed && press({ x: x[index]!, y: y[index]! }, clipVectorPointPen(object, index), true, chooseTip) === null) return false;
      continue;
    }
    const curve = clipVectorSegmentCurve(object, index);
    const tangent = usesDirection ? clipVectorSegmentTangent(object, index) : null;
    const ruler = segmentRuler(object, curve);
    const pen = clipVectorSegmentPen(object, index, sharp);
    while (passed < ruler.length) {
      const t = ruler.length > EPSILON ? ruler.at(passed) : 0;
      let point = pen(t);
      if (tangent !== null) {
        const { x: dx, y: dy } = tangent(t);
        point = { ...point, direction: clipBrushLineDirection(dx, dy) };
      }
      // 선의 방향을 쓰는 획은 처음 점에 찍지 않는다.
      const isDrawn = !(usesDirection && index === 0 && !object.closed && passed === 0);
      const step = press(curve(t), point, isDrawn, chooseTip);
      if (step === null) return false;
      passed += step;
    }
  }
  return true;
}
