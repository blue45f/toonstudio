import { describe, expect, it } from "vitest";

import { graphWith, manual, NO_EFFECT } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { clipBrushGrain, type ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  clipBrushSize,
  type ClipBrushEffector,
  type ClipBrushEffectorColumn,
  type ClipBrushIntegerColumn,
  type ClipBrushStyle,
  type ClipBrushValueColumn,
} from "../chunked-sqlite-document";
import { clipVectorPolyline, type ClipVectorPolyline } from "../chunked-sqlite-vector-path";
import { clipSoftTipCoverage, clipVectorStrokeLine, isClipEraserStyle, type ClipVectorStrokeLine, type ClipVectorStrokeLineOptions } from "../chunked-sqlite-vector-stroke";
import { CLIP_VECTOR_POINT_FLAG as FLAG, CLIP_VECTOR_POINT_VALUE, type ClipVectorCurve, type ClipVectorObject } from "../chunked-sqlite-vector-types";

type Stroke = Pick<ClipVectorObject, "curve" | "closed" | "points">;
/** 점 하나. 적지 않은 칸은 효과가 없는 값이다. */
interface PointSpec {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly flags?: number;
  readonly width?: number;
  readonly opacity?: number;
  readonly fade?: number;
  readonly angle?: number;
  readonly stampOffset?: number;
  /** 모서리 연장: 길이와 방향. */
  readonly corner?: readonly [number, number, number];
}

function stroke(points: readonly PointSpec[], options: { curve?: ClipVectorCurve; closed?: boolean; details?: boolean } = {}): Stroke {
  const { stride } = CLIP_VECTOR_POINT_VALUE;
  const values = new Float32Array(points.length * stride);
  points.forEach((point, index) => {
    const put = (column: Exclude<keyof typeof CLIP_VECTOR_POINT_VALUE, "stride">, value: number): void => {
      values[index * stride + CLIP_VECTOR_POINT_VALUE[column]] = value;
    };
    put("fade", point.fade ?? 1);
    put("width", point.width ?? 1);
    put("opacity", point.opacity ?? 1);
    put("angle", point.angle ?? 0);
    put("stampOffset", point.stampOffset ?? 0);
    put("cornerLength", point.corner?.[0] ?? 0);
    put("cornerX", point.corner?.[1] ?? 0);
    put("cornerY", point.corner?.[2] ?? 0);
  });
  return {
    curve: options.curve ?? "polyline",
    closed: options.closed ?? false,
    points: {
      count: points.length,
      x: Float64Array.from(points, ({ x }) => x),
      y: Float64Array.from(points, ({ y }) => y),
      flags: Uint32Array.from(points, ({ flags }) => flags ?? 0),
      pressure: Float32Array.from(points, ({ pressure }) => pressure ?? 1),
      controls: null,
      details:
        options.details === false
          ? null
          : { values, segmentBounds: new Int32Array(points.length * 4), randomState: new Uint32Array(points.length), tipCounter: new Int32Array(points.length) },
    },
  };
}

/** 가로로 100 px 가는 획. 두 점의 값만 다르다. */
const across = (start: Partial<PointSpec> = {}, end: Partial<PointSpec> = {}): Stroke => stroke([{ x: 0, y: 0, ...start }, { x: 100, y: 0, ...end }]);
/** 세로로 100 px 가는 획. */
const down = (): Stroke => stroke([{ x: 0, y: 0 }, { x: 0, y: 100 }]);

/** 시험의 바탕 설정: 굳은 원, 안티에일리어싱 없음, 간격 1. 반지름이 10을 넘으면 촘촘해서 폭이 반지름 그대로다. */
function styleOf(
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
    integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 0, AutoIntervalType: 4, AntiAlias: 0, ...integers },
    dualStyleId: 0,
    dualStyle: null,
  };
}

const IDENTITY = graphWith(null, [[0, 0], [1, 1]]);
/** 필압 p에서 (1 − 최소) × p + 최소 배가 되는 효과. */
const byPressure = (pressureMin = 0): ClipBrushEffector => manual({ flags: 0x11, pressureGraph: IDENTITY, pressureMin });
const ON = manual({ flags: 0x1 });

const lineOf = (object: Stroke, style: ClipBrushStyle | null, size = 40, options: Partial<ClipVectorStrokeLineOptions> = {}, line: ClipVectorPolyline = clipVectorPolyline(object, 0.1)!): ClipVectorStrokeLine => {
  const result = clipVectorStrokeLine(object, line, style, size, { tolerance: 0.1, ...options });
  if (result === null) throw new Error("한도를 넘었다");
  return result;
};
const rows = ({ x, y, radius, density }: ClipVectorStrokeLine): number[][] => [...x].map((value, at) => [value, y[at]!, Math.round(radius[at]! * 1000) / 1000, Math.round(density[at]! * 1000) / 1000]);
const radii = (object: Stroke, style: ClipBrushStyle | null, size = 40, options: Partial<ClipVectorStrokeLineOptions> = {}): number[] => rows(lineOf(object, style, size, options)).map(([, , radius]) => radius!);
const densities = (object: Stroke, style: ClipBrushStyle | null, size = 40): number[] => rows(lineOf(object, style, size)).map(([, , , density]) => density!);

describe("지우개 설정", () => {
  it("합성 번호가 27인 설정만 지우개다", () => {
    expect(isClipEraserStyle(styleOf({ CompositeMode: 27 }))).toBe(true);
    expect(isClipEraserStyle(styleOf({ CompositeMode: 31 }))).toBe(false);
    expect(isClipEraserStyle(styleOf())).toBe(false);
    expect(isClipEraserStyle(null)).toBe(false);
    expect(isClipEraserStyle(undefined)).toBe(false);
  });
});

describe("선의 자리와 크기", () => {
  it("설정이 없으면 크기에 폭 배율만 곱하고 진하기는 1이다", () => {
    expect(rows(lineOf(across({ pressure: 0.2, width: 0.5 }, { pressure: 0.9 }), null, 4))).toEqual([[0, 0, 2, 1], [100, 0, 4, 1]]);
  });

  it("점 칸을 싣지 않은 획은 배율과 입출 계수를 1로 본다", () => {
    const object = stroke([{ x: 0, y: 0, width: 0.5, fade: 0.5 }, { x: 100, y: 0, width: 0.5, fade: 0.5 }], { details: false });
    expect(radii(object, null, 4)).toEqual([4, 4]);
    expect(radii(object, styleOf({}, {}, { SizeEffector: manual({ flags: 0x101 }) }))).toEqual([40, 40]);
  });

  it("필압 효과와 폭 배율을 자리마다 곱한다", () => {
    // 자리 t의 반지름은 40 × (0.5 + 0.5t) × (1 − 0.5t)다.
    const line = lineOf(across({ pressure: 0 }, { pressure: 1, width: 0.5 }), styleOf({}, {}, { SizeEffector: byPressure(0.5) }));
    expect(line.x.length).toBeGreaterThan(4);
    [...line.x].forEach((x, at) => expect(line.radius[at]).toBeCloseTo(40 * (0.5 + x / 200) * (1 - x / 200), 6));
    expect([...line.x]).toContain(50);
  });

  it("0 이하이거나 유한하지 않은 크기는 폭 0이다", () => {
    for (const size of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(rows(lineOf(across(), styleOf(), size))).toEqual([[0, 0, 0, 1], [100, 0, 0, 1]]);
  });

  it("작은 끝은 StyleFlag 0x8이 있을 때만 0.51까지 올린다", () => {
    const fine = lineOf(across(), styleOf({ StyleFlag: 0x8 }), 0.1);
    const bare = lineOf(across(), styleOf(), 0.1);
    // 간격이 1이라 원이 드문드문 놓인다: 반지름 0.51이면 거의 이어지고 0.1이면 선의 5분의 1만 덮인다.
    expect(fine.density[0]).toBeCloseTo(1, 6);
    expect(fine.radius[0]).toBeGreaterThan(0.38);
    expect(fine.radius[0]).toBeLessThan(0.51);
    expect(bare.density[0]).toBeCloseTo(0.2, 6);
    expect(bare.radius[0]).toBeLessThan(0.1);
    expect(radii(across(), styleOf({ StyleFlag: 0x8 }))).toEqual([40, 40]);
  });

  it("리본 설정과 읽지 못한 크기 효과는 크기 그대로 진하기 1로 둔다", () => {
    expect(rows(lineOf(across({ width: 0.5 }), styleOf({ StyleFlag: 0x30 })))).toEqual([[0, 0, 20, 1], [100, 0, 40, 1]]);
    expect(rows(lineOf(across({ width: 0.5 }), styleOf({}, {}, { SizeEffector: null })))).toEqual([[0, 0, 20, 1], [100, 0, 40, 1]]);
  });
});

describe("폭·불투명도 배율을 고르는 플래그", () => {
  const style = styleOf({}, {}, { SizeEffector: byPressure() });
  const start = { pressure: 0.5, width: 0.4 };
  const end = { pressure: 0.5, width: 0.8 };

  it("둘 다 없으면 효과를 걸고 배율을 잇는다", () => {
    expect(radii(across(start, end), style)).toEqual([8, 16]);
  });

  it("둘 다 있으면 배율만 쓴다", () => {
    expect(radii(across({ ...start, flags: FLAG.directWidth }, { ...end, flags: FLAG.directWidth }), style)).toEqual([16, 32]);
  });

  it("한쪽에만 있으면 없는 쪽의 배율을 구간 내내 쓴다", () => {
    expect(radii(across({ ...start, flags: FLAG.directWidth }, end), style)).toEqual([16, 16]);
    expect(radii(across(start, { ...end, flags: FLAG.directWidth }), style)).toEqual([8, 8]);
  });

  it("플래그가 다른 두 구간이 만나는 점에는 폭이 다른 꼭짓점이 둘 생긴다", () => {
    const object = stroke([{ x: 0, y: 0, width: 0.5 }, { x: 100, y: 0, width: 0.75, flags: FLAG.directWidth }, { x: 200, y: 0, width: 1, flags: FLAG.directWidth }]);
    expect(rows(lineOf(object, null))).toEqual([[0, 0, 20, 1], [100, 0, 20, 1], [100, 0, 30, 1], [200, 0, 40, 1]]);
  });

  it("불투명도 배율도 같은 규칙이고 흐름에 곱한다", () => {
    // 쌓지 않는 설정(0x1000)이면 진하기가 흐름 그대로다.
    const flowing = styleOf({ StyleFlag: 0x1000 }, { FlowBase: 0.8 }, { FlowEffector: byPressure() });
    const from = { pressure: 0.5, opacity: 0.5 };
    const to = { pressure: 0.5, opacity: 1 };
    expect(densities(across(from, to), flowing)).toEqual([0.2, 0.4]);
    expect(densities(across({ ...from, flags: FLAG.directOpacity }, { ...to, flags: FLAG.directOpacity }), flowing)).toEqual([0.4, 0.8]);
    expect(densities(across({ ...from, flags: FLAG.directOpacity }, to), flowing)).toEqual([0.4, 0.4]);
    expect(densities(across(from, { ...to, flags: FLAG.directOpacity }), flowing)).toEqual([0.2, 0.2]);
  });
});

describe("뾰족한 끝", () => {
  it("굳은 끝은 폭 0으로 모인다", () => {
    expect(radii(across({ flags: FLAG.sharpStart }), styleOf())).toEqual([0, 40]);
    expect(radii(across({}, { flags: FLAG.sharpEnd }), styleOf())).toEqual([40, 0]);
    expect(radii(across({ flags: FLAG.sharpEnd }, { flags: FLAG.sharpStart }), styleOf())).toEqual([40, 40]);
  });

  it("부드러운 끝은 다른 끝의 배율 × 0.2 × (1 − 굳기)로 줄어든다", () => {
    const sizes = (object: Stroke, hardness: number): number[] => radii(object, styleOf({}, { Hardness: hardness }));
    // 배율이 `width`인 자리의 폭은 그 배율을 두 점에 준 획의 폭과 같다.
    const plain = (width: number, hardness: number): number => sizes(across({ width }, { width }), hardness)[0]!;
    const start = sizes(across({ flags: FLAG.sharpStart, width: 0.9 }, { width: 0.5 }), 0.5);
    expect(start[0]).toBe(plain(0.5 * 0.2 * 0.5, 0.5));
    expect(start.at(-1)).toBe(plain(0.5, 0.5));
    expect(start[0]).toBeLessThan(plain(0.1, 0.5));
    const end = sizes(across({ width: 0.8 }, { flags: FLAG.sharpEnd }), 0);
    expect(end[0]).toBe(plain(0.8, 0));
    expect(end.at(-1)).toBe(plain(0.8 * 0.2, 0));
  });

  it("끝 모양 그림과 설정이 없는 획은 0으로 모인다", () => {
    expect(radii(across({ flags: FLAG.sharpStart }), styleOf({ StyleFlag: 0x10 }, { Hardness: 0 }))).toEqual([0, 40]);
    expect(radii(across({ flags: FLAG.sharpStart }), null)).toEqual([0, 40]);
  });
});

describe("모서리 연장", () => {
  const flags = FLAG.corner | FLAG.cornerExtension;

  it("폭 밖으로 나오면 연장의 끝까지 갔다가 돌아온다", () => {
    const object = stroke([{ x: 0, y: 0 }, { x: 100, y: 0, flags, corner: [60, 0.6, -0.8] }, { x: 100, y: 200 }]);
    expect(rows(lineOf(object, styleOf())).map((row) => row.map((value) => Math.round(value * 100) / 100))).toEqual([[0, 0, 40, 1], [100, 0, 40, 1], [136, -48, 0, 1], [100, 0, 40, 1], [100, 200, 40, 1]]);
  });

  it("그 점의 폭 안에 들어가거나 플래그가 없으면 더하지 않는다", () => {
    const at = (length: number, flag: number): number => lineOf(stroke([{ x: 0, y: 0 }, { x: 100, y: 0, flags: flag, corner: [length, 1, 0] }, { x: 100, y: 200 }]), styleOf()).x.length;
    expect(at(40, flags)).toBe(3);
    expect(at(41, flags)).toBe(5);
    expect(at(41, FLAG.corner)).toBe(3);
  });

  it("부드러운 끝은 연장의 끝에 폭이 남는다", () => {
    const object = stroke([{ x: 0, y: 0 }, { x: 100, y: 0, flags, corner: [60, 1, 0] }, { x: 100, y: 200 }]);
    const { x, radius } = lineOf(object, styleOf({}, { Hardness: 0.5 }));
    const tip = [...x].findIndex((value) => value > 150);
    expect(radius[tip]! / radius[tip - 1]!).toBeCloseTo(0.1, 1);
  });

  it("첫 점과 마지막 점의 연장도 넣고, 닫힌 둘레에서는 첫 점을 한 번만 넣는다", () => {
    const ends = stroke([{ x: 0, y: 0, flags, corner: [60, -1, 0] }, { x: 100, y: 0, flags, corner: [60, 1, 0] }]);
    expect([...lineOf(ends, styleOf()).x]).toEqual([0, -60, 0, 100, 160, 100]);
    const corner = (x: number, y: number): PointSpec => ({ x, y, flags, corner: [60, 0, 1] });
    const closed = stroke([corner(0, 0), corner(200, 0), corner(0, 200)], { closed: true });
    expect([...lineOf(closed, styleOf()).y]).toEqual([0, 60, 0, 0, 60, 0, 200, 260, 200, 0]);
  });

  it("점 칸이 없거나 자리가 유한하지 않으면 넣지 않는다", () => {
    const points: PointSpec[] = [{ x: 0, y: 0 }, { x: 100, y: 0, flags, corner: [Number.POSITIVE_INFINITY, 1, 0] }, { x: 100, y: 200 }];
    expect(lineOf(stroke(points), styleOf()).x).toHaveLength(3);
    expect(lineOf(stroke(points, { details: false }), styleOf()).x).toHaveLength(3);
  });
});

describe("점 하나로 된 획", () => {
  it("한 번 찍은 점은 꼭짓점 하나다", () => {
    expect(rows(lineOf(stroke([{ x: 5, y: 6, width: 0.5 }]), styleOf()))).toEqual([[5, 6, 20, 1]]);
    expect(rows(lineOf(stroke([{ x: 5, y: 6 }], { details: false }), styleOf()))).toEqual([[5, 6, 40, 1]]);
  });

  it("찍는 자리가 0이 아니거나 끝이 뾰족하거나 닫혀 있으면 찍지 않는다", () => {
    expect(lineOf(stroke([{ x: 5, y: 6, stampOffset: 0.5 }]), styleOf()).x).toHaveLength(0);
    expect(lineOf(stroke([{ x: 5, y: 6, flags: FLAG.sharpEnd }]), styleOf()).x).toHaveLength(0);
    expect(lineOf(stroke([{ x: 5, y: 6 }], { closed: true }), styleOf()).x).toHaveLength(0);
    expect(lineOf(stroke([{ x: 5, y: 6, flags: FLAG.sharpStart }]), styleOf()).x).toHaveLength(1);
  });

  it("모서리 연장이 있으면 그 자리까지 갔다가 온다", () => {
    const dot = stroke([{ x: 5, y: 6, flags: FLAG.cornerExtension, corner: [60, 1, 0] }]);
    expect([...lineOf(dot, styleOf()).x]).toEqual([5, 65, 5]);
  });

  it("점이 없으면 빈 선이다", () => {
    expect(lineOf(stroke([]), styleOf()).x).toHaveLength(0);
  });
});

describe("끝 모양의 폭", () => {
  const flat = (integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}, values: Partial<Record<ClipBrushValueColumn, number>> = {}): ClipBrushStyle =>
    styleOf(integers, { ThicknessBase: 0.5, ...values }, { ThicknessEffector: ON });
  const diagonal = stroke([{ x: 0, y: 0 }, { x: 100, y: 100 }]);

  it("타원은 선의 방향에 수직으로 잰다", () => {
    expect(radii(across(), flat())).toEqual([40, 40]);
    expect(radii(down(), flat())).toEqual([20, 20]);
    expect(radii(diagonal, flat())[0]).toBeCloseTo(Math.hypot(20, 40) / Math.SQRT2, 3);
  });

  it("StyleFlag 0x40은 두께가 걸리는 축을 바꾼다", () => {
    expect(radii(across(), flat({ StyleFlag: 0x40 }))).toEqual([20, 20]);
    expect(radii(down(), flat({ StyleFlag: 0x40 }))).toEqual([40, 40]);
  });

  it("회전한 만큼 축이 돈다", () => {
    expect(radii(across(), flat({ RotationEffector: 0x1 }, { RotationBase: 90 }))).toEqual([20, 20]);
    expect(radii(diagonal, flat({ RotationEffector: 0x1 }, { RotationBase: 45 }))[0]).toBeCloseTo(40, 3);
    expect(radii(diagonal, flat({ RotationEffector: 0x1 }, { RotationBase: 135 }))[0]).toBeCloseTo(20, 3);
  });

  it("선의 방향을 따라 도는 끝은 어느 방향이든 같은 폭이다", () => {
    const along = flat({ RotationEffector: 0x41 });
    for (const object of [across(), down(), diagonal]) expect(radii(object, along)[0]).toBeCloseTo(40, 3);
  });

  it("1보다 큰 두께는 회전 축으로 늘어난다", () => {
    const wide = styleOf({}, { ThicknessBase: 2 }, { ThicknessEffector: ON });
    expect(radii(across(), wide)).toEqual([40, 40]);
    expect(radii(down(), wide)).toEqual([80, 80]);
  });

  it("무작위로 도는 끝은 드문드문하면 평균, 촘촘하면 넓은 쪽에 가깝다", () => {
    const angles = [11.25, 33.75, 56.25, 78.75].map((degrees) => (degrees * Math.PI) / 180);
    const widths = angles.map((angle) => Math.hypot(20 * Math.sin(angle), 40 * Math.cos(angle)));
    const mean = widths.reduce((sum, value) => sum + value, 0) / 4;
    const random = { RotationEffector: 0x81 };
    expect(radii(across(), flat({ ...random, AutoIntervalType: 0 }, { RotationRandom: 1, IntervalBase: 0.18 }))[0]).toBeCloseTo(mean, 2);
    expect(radii(across(), flat(random, { RotationRandom: 1 }))[0]).toBeCloseTo(mean + (widths[0]! - mean) * (1 - 1 / 40 / 0.36), 2);
    // 난수 폭이 음수여도 같은 범위다. 회전을 켜지 않았으면 돌지 않는다.
    expect(radii(across(), flat(random, { RotationRandom: -1 }))[0]).toBeCloseTo(mean + (widths[0]! - mean) * (1 - 1 / 40 / 0.36), 2);
    expect(radii(across(), flat({ RotationEffector: 0x80 }, { RotationRandom: 1 }))).toEqual([40, 40]);
    // 한 바퀴의 일부만 흔들리면 그 범위 안에서만 넓어진다.
    expect(radii(down(), flat(random, { RotationRandom: 0.1 }))[0]).toBeLessThan(25);
  });

  it("흐름이 약하면 무작위로 도는 끝의 폭은 평균에 머문다", () => {
    const style = styleOf({ RotationEffector: 0x81 }, { ThicknessBase: 0.5, RotationRandom: 1, FlowBase: 0.5 }, { ThicknessEffector: ON, FlowEffector: ON });
    const strong = radii(across(), flat({ RotationEffector: 0x81 }, { RotationRandom: 1 }))[0]!;
    expect(radii(across(), style)[0]).toBeLessThan(strong - 3);
  });

  it("끝 모양 그림은 덮는 크기만큼 줄인다", () => {
    expect(radii(across(), styleOf({ StyleFlag: 0x10 }), 40, { tipRatio: 0.5 })).toEqual([20, 20]);
    expect(radii(across(), styleOf({ StyleFlag: 0x10 }))).toEqual([40, 40]);
    expect(radii(across(), styleOf(), 40, { tipRatio: 0.5 })).toEqual([40, 40]);
    // 그림은 안티에일리어싱과 굳기를 보지 않는다.
    expect(radii(across(), styleOf({ StyleFlag: 0x10, AntiAlias: 3 }, { Hardness: 0 }))).toEqual([40, 40]);
  });

  it("얇은 타원은 넓이가 같은 직사각형으로 본다", () => {
    const thin = Math.sqrt(4 / Math.PI);
    // 짧은 반지름 1.5 → max(1, 0.75), 긴 반지름 3 → max(2.2, 2.4). 넓이가 같은 타원의 반지름은 √(4 ÷ π)배다.
    expect(lineOf(down(), flat(), 3).radius[0]).toBeCloseTo(thin, 6);
    const wide = lineOf(across(), flat(), 3);
    expect(wide.radius[0]! / (2.4 * thin)).toBeGreaterThan(0.95);
    expect(wide.radius[0]! / (2.4 * thin)).toBeLessThanOrEqual(1);
    // 두께가 1보다 크면 축이 바뀐다.
    const tall = styleOf({}, { ThicknessBase: 2 }, { ThicknessEffector: ON });
    expect(lineOf(across(), tall, 1.5).radius[0]).toBeCloseTo(thin, 6);
    // 짧은 반지름이 2 이상이면 타원 그대로다.
    expect(lineOf(down(), flat(), 4).radius[0]).toBeCloseTo(2, 6);
  });

  it("안티에일리어싱이 있으면 얇은 타원의 긴 쪽 끝이 옅어진다", () => {
    const size = 5;
    const ratio = (antiAlias: number): number => lineOf(across(), flat({ AntiAlias: antiAlias }), size).radius[0]!;
    // 짧은 반지름 2.5: 단계 0이면 타원 그대로이고, 단계 1(1.5)부터는 2.75보다 작아 직사각형이 된다(옅어지는 폭 3).
    expect(ratio(0)).toBeCloseTo(5, 1);
    expect(ratio(1) / ((4.2 - 1.5) * Math.sqrt(4 / Math.PI))).toBeCloseTo(1, 1);
    expect(ratio(2)).toBeLessThan(ratio(1));
  });
});

describe("부드러운 끝의 분포", () => {
  it("안쪽은 평평하고 바깥으로 두 이차식을 이어 0이 된다", () => {
    // 굳기 0.4: 평평한 자리 0.22, 가운데 0.61에서 절반.
    expect(clipSoftTipCoverage(0, 0.4)).toBe(1);
    expect(clipSoftTipCoverage(0.2199, 0.4)).toBe(1);
    expect(clipSoftTipCoverage(0.61, 0.4)).toBeCloseTo(0.5, 10);
    expect(clipSoftTipCoverage(0.415, 0.4)).toBeCloseTo(1 - 2 * 0.25 ** 2, 10);
    expect(clipSoftTipCoverage(0.805, 0.4)).toBeCloseTo(2 * 0.25 ** 2, 10);
    expect(clipSoftTipCoverage(1, 0.4)).toBe(0);
    expect(clipSoftTipCoverage(1.5, 0.4)).toBe(0);
    expect(clipSoftTipCoverage(Number.NaN, 0.4)).toBe(0);
  });

  it("굳기가 0이면 가운데도 다 덮지 않는다", () => {
    expect(clipSoftTipCoverage(0, 0)).toBeCloseTo(1 - 2 * (0.3 / 1.3) ** 2, 10);
    expect(clipSoftTipCoverage(0.35, 0)).toBeCloseTo(0.5, 10);
  });
});

describe("진하기", () => {
  /** 간격 계수가 `interval`(거리 = 2 × 크기 × 계수)이고 흐름이 `flow`인 굳은 원. */
  const dabs = (interval: number, flow: number, integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}, effectors: Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector>> = {}): ClipBrushStyle =>
    styleOf({ AutoIntervalType: 0, ...integers }, { IntervalBase: interval, FlowBase: flow }, { FlowEffector: ON, ...effectors });

  it("겹친 수만큼 남은 몫이 줄어든다", () => {
    expect(densities(across(), dabs(0.5, 0.5))).toEqual([0.75, 0.75]);
    expect(densities(across(), dabs(0.25, 0.5))).toEqual([0.938, 0.938]);
    // 겹치는 수가 정수가 아니면 두 정수 사이를 평균한다.
    expect(densities(across(), dabs(1 / 3, 0.5))).toEqual([0.875, 0.875]);
    expect(densities(across(), dabs(0.4, 0.5))[0]).toBeCloseTo(1 - 0.25 * 0.75, 3);
  });

  it("지름보다 드문드문 놓이면 덮인 몫만큼 옅다", () => {
    const line = lineOf(across(), dabs(2, 0.5));
    expect(line.density[0]).toBeCloseTo(0.25, 6);
    expect(line.radius[0]).toBeGreaterThan(40 * 0.75);
    expect(line.radius[0]).toBeLessThan(40 * 0.82);
  });

  it("쌓지 않는 설정은 겹쳐도 흐름 그대로다", () => {
    expect(densities(across(), dabs(0.1, 0.5, { StyleFlag: 0x1000 }))).toEqual([0.5, 0.5]);
    expect(densities(across(), dabs(2, 0.5, { StyleFlag: 0x1000 }))).toEqual([0.25, 0.25]);
  });

  it("불투명도를 겹친 뒤에 곱한다", () => {
    expect(densities(across({ pressure: 0.5 }, { pressure: 0.5 }), dabs(0.5, 0.5, {}, { OpacityEffector: byPressure() }))).toEqual([0.375, 0.375]);
  });

  it("다 쌓은 획에 거는 질감은 찍기의 불투명도를 곱한 덮임에 걸린다", () => {
    const flat: ClipBrushTexture = { id: 7, width: 1, height: 1, alpha: Uint8Array.of(51) };
    const style = dabs(0.5, 0.5, { TexturePattern: 7, TextureFlag: 0x101, TextureComposite: 2 }, { OpacityEffector: byPressure() });
    // 덮임 0.75 × 불투명도 0.5에서 0.2를 뺀다.
    const { density } = lineOf(across({ pressure: 0.5 }, { pressure: 0.5 }), style, 40, { grain: clipBrushGrain(style, new Map([[7, flat]])) });
    expect(density[0]).toBeCloseTo(0.175, 9);
    // 불투명도가 0이면 질감을 걸 것이 없다.
    expect(lineOf(across({ pressure: 0 }, { pressure: 0 }), style, 40, { grain: clipBrushGrain(style, new Map([[7, flat]])) }).density[0]).toBe(0);
  });

  it("찍을 때마다 거는 질감은 그 찍기의 농도로 걸린다", () => {
    const flat: ClipBrushTexture = { id: 7, width: 1, height: 1, alpha: Uint8Array.of(255) };
    const style = dabs(0.5, 1, { TexturePattern: 7, TextureFlag: 0x111, TextureComposite: 1 }, { TextureDensityEffector: byPressure() });
    // 필압이 0.5면 농도는 0.5이고, 찍기의 덮임 0.5가 두 번 겹친다.
    expect(lineOf(across({ pressure: 0.5 }, { pressure: 1 }), style, 40, { grain: clipBrushGrain(style, new Map([[7, flat]])) }).density[0]).toBeCloseTo(0.75, 3);
  });

  it("찍을 때마다 거는 질감의 한도는 찍기의 흐름이다", () => {
    const flat: ClipBrushTexture = { id: 7, width: 1, height: 1, alpha: Uint8Array.of(204) };
    // 높이로 거는 질감: 덮임 × 농도의 열 배 − (1 − 값) × 한도 = 0.5 − 0.2 × 0.5 = 0.4이고, 두 번 겹친다.
    const style = dabs(0.5, 0.5, { TexturePattern: 7, TextureFlag: 0x111, TextureComposite: 9 });
    const grain = clipBrushGrain({ ...style, values: { ...style.values, TextureDensityBase: 0.1 } }, new Map([[7, flat]]));
    expect(lineOf(across(), { ...style, values: { ...style.values, TextureDensityBase: 0.1 } }, 40, { grain }).density[0]).toBeCloseTo(0.64, 9);
  });

  it("질감이 획을 다 지운 자리는 폭이 없다", () => {
    const flat: ClipBrushTexture = { id: 7, width: 1, height: 1, alpha: Uint8Array.of(255) };
    const style = dabs(0.5, 0.5, { TexturePattern: 7, TextureFlag: 0x101, TextureComposite: 2 });
    expect(rows(lineOf(across(), style, 40, { grain: clipBrushGrain(style, new Map([[7, flat]])) }))).toEqual([[0, 0, 0, 1], [100, 0, 0, 1]]);
  });

  it("흐름이 0이면 폭이 없다", () => {
    expect(rows(lineOf(across(), dabs(0.5, 0)))).toEqual([[0, 0, 0, 1], [100, 0, 0, 1]]);
  });

  it("난수 효과는 배율의 최대로 본다", () => {
    const style = styleOf({}, {}, { SizeEffector: manual({ flags: 0x81, randomMin: 0.2 }) });
    expect(radii(across(), style)).toEqual([40, 40]);
  });
});

describe("찍기를 촘촘히 겹쳐 본 결과와의 비교", () => {
  const same = (value: number): number => value;
  /**
   * 찍기 하나의 덮임을 자리마다 겹쳐 쌓고 200곳 × 위상 40개로 평균한, 모듈과 따로 적은 기준값(칠한 양, 한가운데의 덮임). `press`는 찍기마다, `lay`는 다
   * 쌓은 뒤에 거는 질감이다.
   */
  function reference(size: number, edge: number, hardness: number, flow: number, step: number, buildUp: boolean, press = same, lay = same): { paint: number; peak: number } {
    const cover = (distance: number): number => {
      if (distance >= size) return 0;
      const rim = edge === 0 ? 1 : Math.min(1, (size - distance) / edge);
      if (hardness === 1) return flow * rim;
      const from = Math.max(-Infinity, 1.3 * hardness - 0.3);
      const share = Math.max(0, (distance / size - from) / (1 - from));
      return flow * rim * (share < 0.5 ? 1 - 2 * share ** 2 : 2 * (1 - share) ** 2);
    };
    const at = (offset: number): number => {
      let sum = 0;
      for (let phase = 0; phase < 40; phase += 1) {
        let left = 1;
        for (let along = ((phase + 0.5) / 40) * step - Math.ceil(size / step) * step; along < size; along += step) {
          const rest = 1 - press(cover(Math.hypot(offset, along)));
          left = buildUp ? left * rest : Math.min(left, rest);
        }
        sum += lay(1 - left);
      }
      return sum / 40;
    };
    let paint = 0;
    for (let index = 0; index < 200; index += 1) paint += (at(((index + 0.5) / 200) * size) * 2 * size) / 200;
    return { paint, peak: at(0) };
  }

  /** `interval`은 간격 계수(거리 = 2 × 크기 × 계수), `flat`은 쌓지 않는 설정인지다. */
  const cases = [
    { name: "굳은 가는 선", size: 2.5, antiAlias: 1, hardness: 1, flow: 1, interval: 0.2, flat: false },
    { name: "굳은 선의 넓은 가장자리", size: 3, antiAlias: 3, hardness: 1, flow: 1, interval: 0.17, flat: false },
    { name: "굵은 선", size: 40, antiAlias: 2, hardness: 1, flow: 1, interval: 0.05, flat: false },
    { name: "옅은 굳은 선", size: 6, antiAlias: 2, hardness: 1, flow: 0.3, interval: 0.1, flat: false },
    { name: "거의 굳은 연필", size: 3, antiAlias: 1, hardness: 0.95, flow: 0.4, interval: 0.3, flat: false },
    { name: "부드러운 끝", size: 8, antiAlias: 0, hardness: 0.4, flow: 0.5, interval: 0.08, flat: false },
    { name: "아주 부드럽고 촘촘한 끝", size: 60, antiAlias: 0, hardness: 0, flow: 0.1, interval: 0.01, flat: false },
    { name: "드문드문한 부드러운 끝", size: 10, antiAlias: 0, hardness: 0.4, flow: 0.8, interval: 0.7, flat: false },
    { name: "떨어져 놓인 부드러운 끝", size: 10, antiAlias: 0, hardness: 0.4, flow: 0.8, interval: 1.6, flat: false },
    { name: "쌓지 않는 부드러운 끝", size: 10, antiAlias: 0, hardness: 0.4, flow: 0.6, interval: 0.1, flat: true },
  ];
  it.each(cases)("$name", ({ size, antiAlias, hardness, flow, interval, flat }) => {
    const soft = hardness < 1;
    // 부드러운 끝은 CSP가 크기를 (1.5 − 0.5 × 굳기)배로 키운 뒤 찍는다. 간격은 키우기 전의 크기로 잰다.
    const drawn = soft ? size * (1.5 - 0.5 * hardness) : size;
    const step = 2 * size * interval;
    const style = styleOf({ AutoIntervalType: 0, AntiAlias: antiAlias, StyleFlag: flat ? 0x1000 : 0 }, { IntervalBase: interval, FlowBase: flow, Hardness: hardness }, { FlowEffector: ON });
    const { radius, density } = lineOf(across(), style, size);
    const expected = reference(drawn, Math.min(drawn, [0, 1.5, 2.5, 3.5][antiAlias]!), hardness, flow, step, !flat);
    expect(density[0]! / expected.peak).toBeGreaterThan(0.97);
    expect(density[0]! / expected.peak).toBeLessThan(1.03);
    expect((2 * radius[0]! * density[0]!) / expected.paint).toBeGreaterThan(0.97);
    expect((2 * radius[0]! * density[0]!) / expected.paint).toBeLessThan(1.03);
  });

  /** 값 0, 1/15, …, 1이 하나씩 있는 질감. */
  const steps: ClipBrushTexture = { id: 7, width: 4, height: 4, alpha: Uint8Array.from({ length: 16 }, (_, index) => index * 17) };
  const clamped = (value: number): number => Math.min(1, Math.max(0, value));
  it.each([
    { name: "다 쌓은 획에 거는 질감", flag: 0x101, mode: 0, interval: 0.1, lay: (value: number) => (cover: number): number => clamped(cover * (1.5 - 0.6 * value)) },
    { name: "다 쌓은 획에서 빼는 질감", flag: 0x101, mode: 2, interval: 0.1, lay: (value: number) => (cover: number): number => clamped(cover - 0.6 * value) },
    { name: "찍을 때마다 거는 질감", flag: 0x111, mode: 1, interval: 0.1, press: (value: number) => (cover: number): number => cover * (1 - 0.6 * value) },
    { name: "찍을 때마다 빼는 질감", flag: 0x111, mode: 2, interval: 0.1, press: (value: number) => (cover: number): number => clamped(cover - 0.6 * value) },
    { name: "드문드문 찍으며 빼는 질감", flag: 0x111, mode: 2, interval: 0.7, press: (value: number) => (cover: number): number => clamped(cover - 0.6 * value) },
    { name: "쌓지 않으며 빼는 질감", flag: 0x111, mode: 2, interval: 0.1, flat: true, press: (value: number) => (cover: number): number => clamped(cover - 0.6 * value) },
  ])("$name", ({ flag, mode, interval, flat, press, lay }) => {
    const [size, hardness, flow] = [8, 0.4, 0.5];
    const style = styleOf(
      { AutoIntervalType: 0, StyleFlag: flat === true ? 0x1000 : 0, TexturePattern: 7, TextureFlag: flag, TextureComposite: mode },
      { IntervalBase: interval, FlowBase: flow, Hardness: hardness, TextureDensityBase: 0.6 },
      { FlowEffector: ON },
    );
    const { radius, density } = lineOf(across(), style, size, { grain: clipBrushGrain(style, new Map([[7, steps]])) });
    const each = [...steps.alpha].map((alpha) => reference(size * (1.5 - 0.5 * hardness), 0, hardness, flow, 2 * size * interval, flat !== true, press?.(alpha / 255), lay?.(alpha / 255)));
    const mean = (pick: "paint" | "peak"): number => each.reduce((sum, value) => sum + value[pick], 0) / each.length;
    expect(density[0]! / mean("peak")).toBeGreaterThan(0.97);
    expect(density[0]! / mean("peak")).toBeLessThan(1.03);
    expect((2 * radius[0]! * density[0]!) / mean("paint")).toBeGreaterThan(0.97);
    expect((2 * radius[0]! * density[0]!) / mean("paint")).toBeLessThan(1.03);
  });

  it("반지름이 1보다 작은 끝은 반지름 1로 흐름을 줄여 찍은 것과 같다", () => {
    const style = styleOf({ AntiAlias: 1 });
    const { radius, density } = lineOf(across(), style, 0.4);
    const expected = reference(1, 1, 1, 0.4, 1, true);
    expect((2 * radius[0]! * density[0]!) / expected.paint).toBeGreaterThan(0.95);
    expect((2 * radius[0]! * density[0]!) / expected.paint).toBeLessThan(1.05);
  });
});

describe("꼭짓점 더하기와 한도", () => {
  const curved = styleOf({}, {}, { SizeEffector: manual({ flags: 0x11, pressureGraph: graphWith(null, [[0, 0], [0.25, 0.8], [1, 1]]) }) });

  it("폭이 곧게 변하지 않는 구간은 어긋남이 허용 오차 안에 들 때까지 나눈다", () => {
    const object = stroke([{ x: 0, y: 0, pressure: 0 }, { x: 1000, y: 0 }]);
    const line = lineOf(object, curved);
    expect(line.x.length).toBeGreaterThan(4);
    const effector = curved.effectors.SizeEffector!;
    for (let step = 0; step <= 200; step += 1) {
      const x = step * 5;
      const at = Math.max(1, [...line.x].findIndex((value) => value >= x));
      const share = (x - line.x[at - 1]!) / (line.x[at]! - line.x[at - 1]!);
      const radius = line.radius[at - 1]! * (1 - share) + line.radius[at]! * share;
      const expected = clipBrushSize(40, effector, { pressure: x / 1000, tilt: 0, velocity: 0, fade: 1 }, false);
      if (expected > 10) expect(Math.abs(radius - expected)).toBeLessThan(0.3);
    }
    // 거친 허용 오차면 덜 나눈다.
    expect(lineOf(object, curved, 40, { tolerance: 5 }).x.length).toBeLessThan(line.x.length);
  });

  it("두 꼭짓점이 폭보다 가까우면 나누지 않는다", () => {
    expect(lineOf(stroke([{ x: 0, y: 0, pressure: 0 }, { x: 39, y: 0 }]), curved).x).toHaveLength(2);
    expect(lineOf(stroke([{ x: 0, y: 0, pressure: 0 }, { x: 41, y: 0 }]), curved).x.length).toBeGreaterThan(2);
  });

  it("꼭짓점 수가 한도를 넘으면 null이다", () => {
    const object = stroke([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }]);
    const line = clipVectorPolyline(object, 0.1)!;
    const limited = (maxVertices: number): ClipVectorStrokeLine | null => clipVectorStrokeLine(object, line, styleOf(), 40, { tolerance: 0.1, maxVertices });
    expect(limited(3)?.x).toHaveLength(3);
    expect(limited(2)).toBeNull();
    const refined = stroke([{ x: 0, y: 0, pressure: 0 }, { x: 1000, y: 0 }]);
    expect(clipVectorStrokeLine(refined, clipVectorPolyline(refined, 0.1)!, curved, 40, { tolerance: 0.1, maxVertices: 4 })).toBeNull();
  });
});

describe("곡선과 말풍선 테두리 조각", () => {
  it("곡선의 꼭짓점마다 구간 안의 자리로 필압을 잇는다", () => {
    const object = stroke([{ x: 0, y: 0, pressure: 0 }, { x: 100, y: 80 }, { x: 200, y: 0, pressure: 0 }], { curve: "spline" });
    const source = clipVectorPolyline(object, 0.1)!;
    const line = lineOf(object, styleOf({}, {}, { SizeEffector: byPressure(0.5) }));
    const top = [...line.x].indexOf(100);
    expect(line.radius[top]).toBeCloseTo(40, 6);
    expect(line.radius[0]).toBeCloseTo(20, 6);
    expect(line.radius.at(-1)).toBeCloseTo(20, 6);
    expect(line.x.length).toBeGreaterThanOrEqual(source.x.length);
  });

  it("구간의 중간에서 시작하고 끝나는 조각은 그 자리의 폭이다", () => {
    const object = stroke([{ x: 0, y: 0 }, { x: 100, y: 0, pressure: 0, flags: FLAG.cornerExtension, corner: [90, 0, 1] }, { x: 200, y: 0, flags: FLAG.cornerExtension, corner: [90, 0, 1] }]);
    const piece: ClipVectorPolyline = { x: Float64Array.of(125, 175), y: Float64Array.of(0, 0), segment: Uint32Array.of(1, 1), t: Float64Array.of(0.25, 0.75) };
    expect(rows(lineOf(object, styleOf({}, {}, { SizeEffector: byPressure() }), 40, {}, piece))).toEqual([[125, 0, 10, 1], [175, 0, 30, 1]]);
  });

  it("닫힌 둘레는 처음 점의 폭으로 돌아온다", () => {
    const object = stroke([{ x: 0, y: 0, pressure: 0.5 }, { x: 200, y: 0 }, { x: 200, y: 200 }], { closed: true });
    expect(rows(lineOf(object, styleOf({}, {}, { SizeEffector: byPressure() })))).toEqual([[0, 0, 20, 1], [200, 0, 40, 1], [200, 200, 40, 1], [0, 0, 20, 1]]);
  });
});
