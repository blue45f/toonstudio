/**
 * @file chunked-sqlite-vector-pen.ts
 * @description 저장된 획의 점과 점 사이에서 찍기 계산에 드는 펜 값을 정한다(31차 개정, 설계 문서 3.9절). 획(`chunked-sqlite-vector-stroke.ts`)과 리본
 *              (`chunked-sqlite-ribbon.ts`)이 같이 쓴다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 저장된 획을 따라가며 찍는 코드의 정적 분석(R1). 디컴파일한 코드는 옮기지 않았다.
 */

import { interpolateClipBrushPenAngle, type ClipBrushStampPoint } from "./chunked-sqlite-brush-stamp";
import { CLIP_VECTOR_POINT_FLAG, CLIP_VECTOR_POINT_VALUE, type ClipVectorObject } from "./chunked-sqlite-vector-types";

export type ClipPenPath = Pick<ClipVectorObject, "curve" | "closed" | "points">;

/** 굳기가 0인 끝에서, 뾰족한 끝(`sharpStart`·`sharpEnd`)의 폭 배율에 곱하는 수(R1). 굳기가 h면 (1 − h)배다. */
export const CLIP_SHARP_END_WIDTH = 0.2;

/** 뾰족한 끝의 배율에 곱하는 수. 이웃한 점의 배율에 곱해 쓴다. */
export interface ClipSharpEnd {
  readonly width: number;
  /** 생략하면 불투명도 배율은 점의 값을 그대로 쓴다. 함수면 이웃한 점의 값에서 구한다. */
  readonly opacity?: number | ((neighbor: ClipBrushStampPoint) => number);
}

/** 구간의 두 끝에서 쓰는 배율과, 효과가 이미 곱해진 배율인지(R1). `direct`가 한 끝에만 있으면 없는 쪽의 배율을 구간 내내 쓴다. */
function ratioEnds(startFlags: number, endFlags: number, direct: number, start: number, end: number): readonly [number, number, boolean] {
  const startDirect = (startFlags & direct) !== 0;
  const endDirect = (endFlags & direct) !== 0;
  if (startDirect && !endDirect) return [end, end, false];
  if (endDirect && !startDirect) return [start, start, false];
  return [start, end, startDirect];
}

type PointColumn = "tilt" | "velocity" | "angle" | "fade" | "width" | "opacity";

/** 점 `index`의 칸 `column`. 가져오기가 칸을 싣지 않았으면(`vectorPointDetails`가 거짓) 효과가 없는 값이다. */
function pointValue(object: ClipPenPath, index: number, column: PointColumn): number {
  const { details } = object.points;
  if (details === null) return column === "fade" || column === "width" || column === "opacity" ? 1 : 0;
  return details.values[index * CLIP_VECTOR_POINT_VALUE.stride + CLIP_VECTOR_POINT_VALUE[column]]!;
}

/** 점 `index` 자신의 값으로 찍는 점 값(R1: 모서리 연장이 쓴다). */
export function clipVectorPointPen(object: ClipPenPath, index: number): ClipBrushStampPoint {
  const flags = object.points.flags[index]!;
  return {
    pressure: object.points.pressure[index]!,
    tilt: pointValue(object, index, "tilt"),
    velocity: pointValue(object, index, "velocity"),
    fade: pointValue(object, index, "fade"),
    angle: pointValue(object, index, "angle"),
    direction: 0,
    width: pointValue(object, index, "width"),
    opacity: pointValue(object, index, "opacity"),
    directSize: (flags & CLIP_VECTOR_POINT_FLAG.directWidth) !== 0,
    directFlow: (flags & CLIP_VECTOR_POINT_FLAG.directOpacity) !== 0,
  };
}

/** 구간 `segment`의 자리 t에서 찍기 계산에 드는 점 값(R1). 선의 방향은 0으로 둔다. */
export function clipVectorSegmentPen(object: ClipPenPath, segment: number, sharp: ClipSharpEnd): (t: number) => ClipBrushStampPoint {
  const { count, flags, pressure } = object.points;
  const end = (segment + 1) % count;
  const startFlags = flags[segment]!;
  const endFlags = flags[end]!;
  const ends = (column: PointColumn): readonly [number, number] => [pointValue(object, segment, column), pointValue(object, end, column)];
  /** 뾰족한 끝은 다른 끝의 배율에서 정한다. */
  const ratio = (column: "width" | "opacity", direct: number, sharpness: ClipSharpEnd["opacity"]): readonly [number, number, boolean] => {
    const [start, stop] = ends(column);
    const factor = typeof sharpness === "function" ? (neighbor: number) => sharpness(clipVectorPointPen(object, neighbor)) : () => sharpness ?? 1;
    const startsSharp = sharpness !== undefined && (startFlags & CLIP_VECTOR_POINT_FLAG.sharpStart) !== 0;
    const endsSharp = sharpness !== undefined && (endFlags & CLIP_VECTOR_POINT_FLAG.sharpEnd) !== 0;
    return ratioEnds(startFlags, endFlags, direct, startsSharp ? factor(end) * stop : start, endsSharp ? factor(segment) * start : stop);
  };
  const width = ratio("width", CLIP_VECTOR_POINT_FLAG.directWidth, sharp.width);
  const opacity = ratio("opacity", CLIP_VECTOR_POINT_FLAG.directOpacity, sharp.opacity);
  const press = [pressure[segment]!, pressure[end]!] as const;
  const tilt = ends("tilt");
  const velocity = ends("velocity");
  const fade = ends("fade");
  const angle = ends("angle");
  const mix = ([from, to]: readonly [number, number, ...unknown[]], t: number): number => (1 - t) * from + t * to;
  return (t) => ({
    pressure: mix(press, t),
    tilt: mix(tilt, t),
    velocity: mix(velocity, t),
    fade: mix(fade, t),
    angle: interpolateClipBrushPenAngle(angle[0], angle[1], t) ?? 0,
    direction: 0,
    width: mix(width, t),
    opacity: mix(opacity, t),
    directSize: width[2],
    directFlow: opacity[2],
  });
}
