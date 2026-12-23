/**
 * 획을 찍어 그리는 시험이 함께 쓰는 획과 브러시 설정(36차 개정). 읽기 코드가 내는 모양 그대로 만든다.
 */

import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  type ClipBrushEffector,
  type ClipBrushEffectorColumn,
  type ClipBrushIntegerColumn,
  type ClipBrushStyle,
  type ClipBrushValueColumn,
} from "../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import { CLIP_VECTOR_POINT_VALUE, type ClipVectorObject } from "../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";

import { NO_EFFECT } from "./chunked-sqlite-brush-fixtures";

/** 획의 점 하나. 적지 않은 칸은 효과가 없는 값이다. */
export interface StrokePointSpec {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly width?: number;
  readonly opacity?: number;
  readonly angle?: number;
  readonly flags?: number;
  /** 이 점에서 시작하는 구간의 첫 찍기 자리. */
  readonly stampOffset?: number;
  readonly randomState?: number;
  readonly tipCounter?: number;
  /** 모서리 연장의 길이와 방향. */
  readonly corner?: readonly [length: number, x: number, y: number];
}

export function strokeOf(points: readonly StrokePointSpec[], overrides: Partial<Omit<ClipVectorObject, "points">> & { readonly controls?: readonly number[] } = {}): ClipVectorObject {
  const { controls, ...rest } = overrides;
  const cell = CLIP_VECTOR_POINT_VALUE;
  const values = new Float32Array(points.length * cell.stride);
  points.forEach((point, index) => {
    const at = index * cell.stride;
    values[at + cell.width] = point.width ?? 1;
    values[at + cell.opacity] = point.opacity ?? 1;
    values[at + cell.angle] = point.angle ?? 0;
    values[at + cell.fade] = 1;
    values[at + cell.stampOffset] = point.stampOffset ?? 0;
    values.set(point.corner ?? [0, 0, 0], at + cell.cornerLength);
  });
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    kind: "stroke",
    headerSize: 88,
    commonSize: 72,
    pointSize: 88,
    commonPointSize: 88,
    flags: 0,
    curve: "polyline",
    closed: false,
    bounds: { left: Math.floor(Math.min(...xs)), top: Math.floor(Math.min(...ys)), right: Math.ceil(Math.max(...xs)) + 1, bottom: Math.ceil(Math.max(...ys)) + 1 },
    mainColor: { r: 0, g: 0, b: 0 },
    subColor: { r: 255, g: 255, b: 255 },
    opacity: 1,
    redraw: null,
    brushStyleId: 1,
    brushSize: 5,
    fillStyleId: null,
    lineSize: null,
    balloonFlags: null,
    seed: 0,
    ...rest,
    points: {
      count: points.length,
      x: Float64Array.from(xs),
      y: Float64Array.from(ys),
      flags: Uint32Array.from(points, ({ flags }) => flags ?? 0),
      pressure: Float32Array.from(points, ({ pressure }) => pressure ?? 1),
      controls: controls === undefined ? null : Float64Array.from(controls),
      details: {
        values,
        segmentBounds: new Int32Array(points.length * 4),
        randomState: Uint32Array.from(points, ({ randomState }) => randomState ?? 0),
        tipCounter: Int32Array.from(points, ({ tipCounter }) => tipCounter ?? 0),
      },
    },
  };
}

/** 효과가 없는 굳은 둥근 펜. 크기와 상관없이 1px마다 찍는다. */
export function strokeStyle(
  integers: Partial<Record<ClipBrushIntegerColumn, number>> = {},
  values: Partial<Record<ClipBrushValueColumn, number>> = {},
  effectors: Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector | null>> = {},
): ClipBrushStyle {
  const none = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
  for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) none[name] = NO_EFFECT;
  return {
    id: 1,
    effectors: { ...none, ...effectors },
    values: { ...CLIP_BRUSH_VALUE_DEFAULTS, ...values },
    integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 0, AntiAlias: 0, AutoIntervalType: 4, ...integers },
    dualStyleId: 0,
    dualStyle: null,
  };
}

/** 씨앗에서 이어지는 무작위 수(0 이상 1 미만). 시험을 되풀이해도 같은 값이 나온다. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
