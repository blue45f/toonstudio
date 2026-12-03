import { describe, expect, it } from "vitest";

import { buildClipDocument, FIXTURE_CANVAS_ID, type FixtureDocumentSpec, type FixtureSqlValue } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { codes, importSpec } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { encodeVectorData } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { createNodeSqliteOpener, type NodeSqliteCallLog } from "../../../../tests/corpus/formats/node-sqlite-clip-reader";
import { CLIP_BRUSH_LIMITS, readClipBrushStyles } from "../chunked-sqlite-brush";
import {
  applyClipBrushEffector,
  CLIP_BRUSH_DEFAULT_GRAPH_POINTS,
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_EFFECTOR_FLAG,
  CLIP_DOCUMENT_LIMITS,
  ClipDocumentError,
  clipBrushFlow,
  clipBrushSize,
  clipBrushThickness,
  createClipBrushDefaultGraphs,
  evaluateClipBrushGraph,
  parseClipBrushEffector,
  parseClipBrushGraph,
  type ClipBrushDefaultGraphs,
  type ClipBrushEffector,
  type ClipBrushGraph,
  type ClipBrushInput,
  type ClipSqliteSelect,
} from "../chunked-sqlite-document";
import { ClipIssueList } from "../chunked-sqlite-issues";

// ---------------------------------------------------------------------------
// 바이트와 값 만들기
// ---------------------------------------------------------------------------

type Field = { readonly f: number } | { readonly u: number };
const f = (value: number): Field => ({ f: value });
const u = (value: number): Field => ({ u: value });

/** 효과 BLOB(빅엔디언): 비트 칸 뒤에 주어진 칸을 차례로 쓴다(`f`는 f32, `u`는 u32). */
function effectorBytes(flags: number, ...fields: readonly Field[]): Uint8Array {
  const bytes = new Uint8Array(4 + fields.length * 4);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, flags, false);
  fields.forEach((field, index) => ("f" in field ? view.setFloat32(4 + index * 4, field.f, false) : view.setUint32(4 + index * 4, field.u, false)));
  return bytes;
}

/** 그래프 `ControlPoints`: 점 i를 i × 간격 자리에 `f64 x`, `f64 y`로 쓴다. 점 사이 바이트는 0x5A로 채운다. */
function graphBytes(points: readonly (readonly [number, number])[], stride = 16): Uint8Array {
  const bytes = new Uint8Array(points.length === 0 ? 0 : (points.length - 1) * stride + 16).fill(0x5a);
  const view = new DataView(bytes.buffer);
  points.forEach(([x, y], index) => {
    view.setFloat64(index * stride, x, false);
    view.setFloat64(index * stride + 8, y, false);
  });
  return bytes;
}

const curve = (points: readonly (readonly [number, number])[]): Pick<ClipBrushGraph, "x" | "y"> => ({
  x: Float64Array.from(points, (point) => point[0]),
  y: Float64Array.from(points, (point) => point[1]),
});
const graphWith = (id: number, points: readonly (readonly [number, number])[]): ClipBrushGraph => ({ id, ...curve(points) });
const pointsOf = (graph: Pick<ClipBrushGraph, "x" | "y"> | null | undefined): number[][] => (graph ? [...graph.x].map((x, index) => [x, graph.y[index]!]) : []);
const input = (values: Partial<ClipBrushInput>): ClipBrushInput => ({ pressure: 0, tilt: 0, velocity: 0, fade: 1, ...values });

function parsed(cell: Uint8Array | null, graphs?: ReadonlyMap<number, ClipBrushGraph>, defaults?: ClipBrushDefaultGraphs): ClipBrushEffector {
  const result = parseClipBrushEffector(cell, graphs, defaults);
  if (typeof result === "string") throw new Error(result);
  return result;
}

/** 효과가 없는 기본값(빈 BLOB·NULL·없는 열). */
const NO_EFFECT: ClipBrushEffector = {
  flags: 0,
  pressureMin: 0,
  tiltMin: 0,
  tiltMax: 1,
  velocityMin: 0,
  randomMin: 0,
  fadeMin: 0,
  pressureGraphId: null,
  tiltGraphId: null,
  velocityGraphId: null,
  pressureGraph: null,
  tiltGraph: null,
  velocityGraph: null,
};
const manual = (overrides: Partial<ClipBrushEffector>): ClipBrushEffector => ({ ...NO_EFFECT, ...overrides });

// 그래프 값의 기준은 설계 문서 3.13절의 식을 따로 옮긴 Python 배정밀도 구현으로 구했다.
const SIX: readonly (readonly [number, number])[] = [
  [0, 0.1],
  [0.2, 0.5],
  [0.35, 0.2],
  [0.6, 0.9],
  [0.8, 0.4],
  [1, 1],
];

describe("parseClipBrushEffector", () => {
  it("NULL·빈 BLOB은 효과가 없는 기본값이다(비트 0, 기울기 최대 1)", () => {
    expect(parsed(null)).toEqual(NO_EFFECT);
    expect(parseClipBrushEffector(undefined)).toEqual(NO_EFFECT);
    expect(parsed(new Uint8Array(0))).toEqual(NO_EFFECT);
  });

  it("비트 차례로 필압·기울기·속도·난수·입출을 읽고, 기울기 최대와 속도 그래프 번호를 그 뒤에서 읽는다", () => {
    const pressure = graphWith(7, [[0, 0], [0.4, 0.7], [1, 1]]);
    const tilt = graphWith(8, [[0, 1], [1, 0.5]]);
    const velocity = graphWith(9, [[0, 0.2], [1, 0.9]]);
    const graphs = new Map([[7, pressure], [8, tilt], [9, velocity]]);
    const bytes = effectorBytes(0x1f1, f(0.3), u(7), f(0.59), u(8), f(0.25), f(0.5), f(0.8), f(0.9), u(9), u(0xdead));

    const effector = parsed(bytes, graphs);
    expect(effector).toEqual({
      flags: 0x1f1,
      pressureMin: Math.fround(0.3),
      pressureGraphId: 7,
      tiltMin: Math.fround(0.59),
      tiltGraphId: 8,
      tiltMax: Math.fround(0.9),
      velocityMin: 0.25,
      velocityGraphId: 9,
      randomMin: 0.5,
      fadeMin: Math.fround(0.8),
      pressureGraph: pressure,
      tiltGraph: tilt,
      velocityGraph: velocity,
    });
    expect(effector.pressureGraph).toBe(pressure);
    // 뒤의 4바이트(0xDEAD)는 읽지 않는다.
  });

  it("기울기 최대 칸은 0x20이고 바이트가 남았을 때만 읽고, 속도 그래프 번호는 그 다음이다", () => {
    expect(parsed(effectorBytes(0x21, f(0.5), u(3))).tiltMax).toBe(1);
    expect(parsed(effectorBytes(0x21, f(0.5), u(3), f(0.75))).tiltMax).toBe(0.75);
    const both = parsed(effectorBytes(0x61, f(0.5), u(3), f(0.25), f(0.75), u(4)));
    expect([both.tiltMax, both.velocityMin, both.velocityGraphId]).toEqual([0.75, 0.25, 4]);
    // 0x20이 없으면 남은 칸은 속도 그래프 번호다.
    const velocityOnly = parsed(effectorBytes(0x41, f(0.25), u(6)));
    expect([velocityOnly.tiltMax, velocityOnly.velocityGraphId]).toEqual([1, 6]);
    // 0x20·0x40이 없으면 남은 바이트를 읽지 않는다.
    expect(parsed(effectorBytes(0x11, f(0.5), u(3), u(0xffffffff), u(1)))).toMatchObject({ tiltMax: 1, velocityGraphId: null });
  });

  it("옛 배치의 속도 효과(번호 칸 없음)와 찾지 못한 번호는 그 효과의 기본 곡선을 쓴다", () => {
    const defaults = createClipBrushDefaultGraphs();
    const effector = parsed(effectorBytes(0x71, f(0.5), u(70), f(0.25), u(80), f(0.5)), new Map(), defaults);
    expect(effector.velocityGraphId).toBeNull();
    expect([effector.pressureGraph, effector.tiltGraph, effector.velocityGraph]).toEqual([defaults.pressure, defaults.tilt, defaults.velocity]);
    expect(effector.pressureGraph).toBe(defaults.pressure);
    expect(effector.tiltGraph).toBe(defaults.tilt);
    expect(effector.velocityGraph).toBe(defaults.velocity);
    expect([defaults.pressure.id, pointsOf(defaults.pressure), pointsOf(defaults.tilt), pointsOf(defaults.velocity)]).toEqual([
      null,
      CLIP_BRUSH_DEFAULT_GRAPH_POINTS.pressure,
      CLIP_BRUSH_DEFAULT_GRAPH_POINTS.tilt,
      CLIP_BRUSH_DEFAULT_GRAPH_POINTS.velocity,
    ]);
    // 기본 곡선은 부를 때마다 새로 만든다.
    expect(createClipBrushDefaultGraphs().pressure).not.toBe(defaults.pressure);
    // 비트가 없으면 그래프도 없다.
    expect(parsed(effectorBytes(0x181, f(0.5), f(0.5)))).toMatchObject({ pressureGraph: null, tiltGraph: null, velocityGraph: null });
  });

  it("칸이 BLOB 밖으로 나가거나 BLOB이 아니면 이유를 돌려준다", () => {
    expect(parseClipBrushEffector(Uint8Array.of(0, 0, 1))).toBe("비트 칸(4바이트)보다 짧다(3바이트)");
    expect(parseClipBrushEffector(effectorBytes(0x10, f(0.5)))).toBe("필압 칸(8바이트)이 8바이트 BLOB 밖으로 나간다");
    expect(parseClipBrushEffector(effectorBytes(0x20, f(0.5)))).toBe("기울기 칸(8바이트)이 8바이트 BLOB 밖으로 나간다");
    expect(parseClipBrushEffector(effectorBytes(0x40))).toBe("속도 칸이 4바이트 BLOB 밖으로 나간다");
    expect(parseClipBrushEffector(effectorBytes(0x80))).toBe("난수 칸이 4바이트 BLOB 밖으로 나간다");
    expect(parseClipBrushEffector(effectorBytes(0x100))).toBe("입·출 칸이 4바이트 BLOB 밖으로 나간다");
    const short = (bytes: Uint8Array, extra: number): Uint8Array => Uint8Array.from([...bytes, ...new Array<number>(extra).fill(0)]);
    expect(parseClipBrushEffector(short(effectorBytes(0x20, f(0.5), u(1)), 3))).toBe("기울기 최대 칸에 바이트가 3개만 남았다");
    expect(parseClipBrushEffector(short(effectorBytes(0x40, f(0.5)), 1))).toBe("속도 그래프 번호 칸에 바이트가 1개만 남았다");
    expect(parseClipBrushEffector(short(effectorBytes(0x60, f(0.5), u(1), f(0.5), f(1)), 2))).toBe("속도 그래프 번호 칸에 바이트가 2개만 남았다");
    expect(parseClipBrushEffector(3)).toBe("BLOB이 아니다");
    expect(parseClipBrushEffector("0x11")).toBe("BLOB이 아니다");
  });
});

describe("parseClipBrushGraph", () => {
  it("점 i를 i × ControlDataSize 자리에서 읽는다", () => {
    expect(parseClipBrushGraph(5, 3, 16, graphBytes([[0, 0.25], [0.5, 1], [1, 0]]))).toEqual(graphWith(5, [[0, 0.25], [0.5, 1], [1, 0]]));
    expect(pointsOf(parseClipBrushGraph(5, 2, 24, graphBytes([[0, 1], [1, 0]], 24)) as ClipBrushGraph)).toEqual([[0, 1], [1, 0]]);
    // 간격 0이면 모든 점이 첫 자리다.
    expect(pointsOf(parseClipBrushGraph(5, 3, 0, graphBytes([[0.25, 0.75]])) as ClipBrushGraph)).toEqual([[0.25, 0.75], [0.25, 0.75], [0.25, 0.75]]);
    expect(parseClipBrushGraph(5, 3n, 16n, graphBytes([[0, 0], [0.5, 1], [1, 0]]))).toMatchObject({ id: 5 });
  });

  it("ControlNumber가 17 이상이면 16개만 읽고, 0 이하면 점이 없는 그래프다", () => {
    const points = Array.from({ length: 17 }, (_, index) => [index / 16, index % 2] as const);
    const clamped = parseClipBrushGraph(5, 40, 16, graphBytes(points)) as ClipBrushGraph;
    expect(pointsOf(clamped)).toEqual(points.slice(0, 16));
    // 16개만큼만 있으면 된다.
    expect(pointsOf(parseClipBrushGraph(5, 17, 16, graphBytes(points.slice(0, 16))) as ClipBrushGraph)).toHaveLength(16);
    expect(parseClipBrushGraph(5, 0, null, null)).toEqual(graphWith(5, []));
    expect(parseClipBrushGraph(5, -3, "x", "y")).toEqual(graphWith(5, []));
  });

  it("칸이 맞지 않으면 이유를, 판독기 한도에서 잘렸을 수 있으면 tooLarge를 돌려준다", () => {
    expect(parseClipBrushGraph(5, null, 16, graphBytes([[0, 0]]))).toBe("ControlNumber가 정수가 아니다");
    expect(parseClipBrushGraph(5, 2.5, 16, graphBytes([[0, 0]]))).toBe("ControlNumber가 정수가 아니다");
    expect(parseClipBrushGraph(5, 2, -16, graphBytes([[0, 0]]))).toBe("ControlDataSize가 0 이상의 정수가 아니다");
    expect(parseClipBrushGraph(5, 2, 16.5, graphBytes([[0, 0]]))).toBe("ControlDataSize가 0 이상의 정수가 아니다");
    expect(parseClipBrushGraph(5, 2, null, graphBytes([[0, 0]]))).toBe("ControlDataSize가 0 이상의 정수가 아니다");
    expect(parseClipBrushGraph(5, 1, 16, "points")).toBe("ControlPoints가 BLOB이 아니다");
    const twoPoints = graphBytes([[0, 0], [1, 1]]);
    expect(parseClipBrushGraph(5, 3, 16, twoPoints)).toBe("점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다");
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 33)).toBe("점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다");
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 32)).toEqual({ tooLarge: true });
    // 다 들어 있으면 한도와 상관없다.
    expect(parseClipBrushGraph(5, 2, 16, twoPoints, 32)).toMatchObject({ id: 5 });
  });
});

describe("evaluateClipBrushGraph", () => {
  it("점이 둘이면 직선(x가 1e-8 안으로 같으면 첫 y), 하나 이하면 0이다", () => {
    expect(evaluateClipBrushGraph(curve([[0, 0.25], [0.5, 0.75]]), 0.2)).toBe(0.45);
    expect(evaluateClipBrushGraph(curve([[0.3, 0.25], [0.3 + 5e-9, 0.75]]), 0.9)).toBe(0.25);
    expect(evaluateClipBrushGraph(curve([[0.3, 0.25], [0.30000002, 0.75]]), 0.30000001)).toBeCloseTo(0.5, 6);
    expect(evaluateClipBrushGraph(curve([[0.5, 0.7]]), 0.5)).toBe(0);
    expect(evaluateClipBrushGraph(curve([]), 0.5)).toBe(0);
  });

  it("점이 셋이면 2차 베지에 하나이고, 근은 차례로 처음 [0, 1)에 든 것을 쓴다", () => {
    // 2차 항이 0이면 1차 근이다.
    expect(evaluateClipBrushGraph(curve([[0, 0], [0.5, 1], [1, 0]]), 0.25)).toBe(0.375);
    const bent = curve([[0, 0.2], [1, 1], [0.5, 0]]);
    // 두 근(0.877…, 0.456…)이 다 [0, 1)이면 첫 근이다.
    expect(evaluateClipBrushGraph(bent, 0.6)).toBe(0.21801185812435303);
    // 첫 근이 밖이면 둘째 근이다.
    expect(evaluateClipBrushGraph(bent, 0.3)).toBe(0.422197252645102);
    // 범위는 [0, 1)이다: 첫 근이 0이면 그 근(시작점)을, 첫 근이 1이면 둘째 근(0.5)을 쓴다.
    expect(evaluateClipBrushGraph(curve([[0, 0.2], [-0.25, 1], [1, 0.6]]), 0)).toBe(0.2);
    expect(evaluateClipBrushGraph(curve([[0, 0.2], [1.5, 1], [1, 0.6]]), 1)).toBe(0.7000000000000001);
    // 근이 없으면 시작·끝점을 잇는 직선이다.
    expect(evaluateClipBrushGraph(bent, 0.9)).toBe(-0.16000000000000003);
    // 판별식이 0이면 중근이다.
    expect(evaluateClipBrushGraph(curve([[0, 0.2], [-0.5, 1], [0, 0.6]]), -0.25)).toBe(0.7000000000000001);
    // x가 모두 같으면 근이 없고, 직선도 첫 y다.
    expect(evaluateClipBrushGraph(curve([[0.5, 0], [0.5, 1], [0.5, 2]]), 0.7)).toBe(0);
    // 입력이 NaN이면 판별식도 NaN이라 중근 갈래로 가고, CSP처럼 유한한 값이 나온다.
    expect(evaluateClipBrushGraph(bent, Number.NaN)).toBe(0.4666666666666667);
  });

  it("점이 넷 이상이면 이웃 점의 중점을 이음매로 조각을 고른다(갈래마다)", () => {
    const six = curve(SIX);
    const cases: readonly (readonly [number, number])[] = [
      [0.1, 0.27758391949647354], // 첫 조각(둘째 점 x > 입력)
      [-0.5, -0.3545454545454545], // 첫 조각의 직선
      [0.25, 0.3823982182605968], // 이음매 앞, 첫 점부터
      [0.3, 0.31503768868014015], // 이음매 뒤, 가운데 조각
      [0.4, 0.37699095081339395], // 이음매 앞, 앞 이음매부터
      [0.5, 0.614591273501688], // 이음매 뒤, 가운데 조각
      [0.7, 0.65], // 이음매 위, 마지막 점까지
      [0.75, 0.5805612829385041], // 이음매 뒤, 마지막 점까지
      [0.85, 0.6464945738147827], // 마지막 조각(입력 ≥ 끝에서 둘째 점 x)
      [1, 1],
      [1.5, 1.5833333333333333],
    ];
    expect(cases.map(([x]) => evaluateClipBrushGraph(six, x))).toEqual(cases.map(([, y]) => y));
    expect(evaluateClipBrushGraph(six, Number.NaN)).toBeNaN();

    const tilt = createClipBrushDefaultGraphs().tilt;
    expect([0, 0.3, 0.6, 0.65, 0.9, 1].map((x) => evaluateClipBrushGraph(tilt, x))).toEqual([1, 0.9419945114007977, 0.6326530612244898, 0.5, 0.03337045290423453, 0]);
  });
});

describe("applyClipBrushEffector", () => {
  const graphs = new Map([[7, graphWith(7, [[0, 0], [0.4, 0.7], [1, 1]])]]);
  // 필압(그래프 7), 기울기(그래프 8은 없어 기본 곡선), 속도(옛 배치), 난수, 입출.
  const every = parsed(effectorBytes(0x1f1, f(0.3), u(7), f(0.59), u(8), f(0.25), f(0.5), f(0.8)), graphs);
  const point = input({ pressure: 0.62, tilt: 0.33, velocity: 0.4, fade: 0.7 });

  it("필압·기울기·속도·입출을 차례로 곱하고, 난수는 random을 줄 때만 상태를 넘기며 곱한다", () => {
    expect(applyClipBrushEffector(10, every, point)).toBe(5.2839308264054985);
    const random = { state: 12345 };
    expect(applyClipBrushEffector(10, every, point, random)).toBe(4.374303940670836);
    expect(random.state).toBe(3555638476);
    const wrapped = { state: 0xffffffff };
    expect(applyClipBrushEffector(3.5, every, point, wrapped)).toBe(1.3747282554429565);
    expect(wrapped.state).toBe(3192686618);
  });

  it("난수는 상태를 선형 합동으로 넘기고 비트 16~30을 32768로 나눈다", () => {
    const random = { state: 7 };
    const draws = manual({ flags: CLIP_BRUSH_EFFECTOR_FLAG.random });
    expect([applyClipBrushEffector(1, draws, input({}), random), random.state, applyClipBrushEffector(1, draws, input({}), random), random.state]).toEqual([
      0.59759521484375, 3430873986, 0.588409423828125, 1263634657,
    ]);
    // 0x80이 없으면 상태를 건드리지 않는다.
    const untouched = { state: 7 };
    expect(applyClipBrushEffector(2, manual({ flags: 0x1 }), input({}), untouched)).toBe(2);
    expect(untouched.state).toBe(7);
  });

  it("효과마다 배율은 최소 + (1 − 최소) × 입력이고, 기울기는 f32(최대 − 최소)를 쓴다", () => {
    const defaults = createClipBrushDefaultGraphs();
    expect(applyClipBrushEffector(2, manual({ flags: 0x10, pressureMin: 0.25, pressureGraph: defaults.pressure }), input({ pressure: 0.5 }))).toBe(1.25);
    expect(applyClipBrushEffector(2, manual({ flags: 0x40, velocityMin: 0.25, velocityGraph: defaults.velocity }), input({ velocity: 0.5 }))).toBe(1.25);
    expect(applyClipBrushEffector(8, manual({ flags: 0x100, fadeMin: 0.5 }), input({ fade: 0.5 }))).toBe(6);
    // 최대 1, 최소 f32(0.001): f32로 줄이지 않으면 0.942052516892152다.
    expect(applyClipBrushEffector(1, parsed(effectorBytes(0x21, f(0.001), u(0))), input({ tilt: 0.3 }))).toBe(0.9420525290646999);
    // 손으로 만든 효과의 최소도 f32로 읽은 값처럼 쓴다(배정밀도 그대로면 1.2999999999999998).
    expect(applyClipBrushEffector(2, manual({ flags: 0x10, pressureMin: 0.3, pressureGraph: defaults.pressure }), input({ pressure: 0.5 }))).toBe(1.300000011920929);
  });

  it("비트가 있어도 그래프가 null이면 그 효과는 건너뛴다", () => {
    expect(applyClipBrushEffector(3, manual({ flags: 0x70, pressureMin: 0.5, tiltMin: 0.5, velocityMin: 0.5 }), input({ pressure: 0, tilt: 1, velocity: 1 }))).toBe(3);
  });
});

describe("clipBrushThickness·clipBrushFlow·clipBrushSize", () => {
  const fade = manual({ flags: 0x101, fadeMin: 0.5 });
  const half = input({ fade: 0.5 });

  it("두께는 0x1이 없으면 1, 0x1뿐이면 기준값, 아니면 효과를 건 값이다", () => {
    expect(clipBrushThickness(7, NO_EFFECT, half)).toBe(1);
    expect(clipBrushThickness(7, manual({ flags: 0x100, fadeMin: 0.5 }), half)).toBe(1);
    expect(clipBrushThickness(7, manual({ flags: 0x1 }), half)).toBe(7);
    expect(clipBrushThickness(8, fade, half)).toBe(6);
  });

  it("흐름은 0x1뿐이거나 direct면 기준값, 아니면 효과를 건 값을 1로 누른다(NaN은 그대로)", () => {
    expect(clipBrushFlow(1.5, manual({ flags: 0x1 }), half, false)).toBe(1.5);
    expect(clipBrushFlow(1.5, fade, half, true)).toBe(1.5);
    expect(clipBrushFlow(1.5, NO_EFFECT, half, false)).toBe(1);
    expect(clipBrushFlow(0.5, fade, half, false)).toBe(0.375);
    expect(clipBrushFlow(Number.NaN, NO_EFFECT, half, false)).toBeNaN();
  });

  it("크기는 0x1뿐이거나 direct면 그대로, 아니면 효과를 건 값이다", () => {
    expect(clipBrushSize(9, manual({ flags: 0x1 }), half, false)).toBe(9);
    expect(clipBrushSize(9, fade, half, true)).toBe(9);
    expect(clipBrushSize(9, fade, half, false)).toBe(6.75);
    expect(clipBrushSize(9, NO_EFFECT, half, false)).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// 문서에서 읽기
// ---------------------------------------------------------------------------

type Run = (sql: string, ...params: FixtureSqlValue[]) => void;

/** R0 표 정의에서 시험에 쓰는 열만 남긴 브러시 표 셋. `OpacityEffector` 등 나머지 효과 열은 없다. */
function createBrushTables(run: Run, graphColumns = "ControlNumber INTEGER DEFAULT NULL, ControlDataSize INTEGER DEFAULT NULL, ControlPoints BLOB DEFAULT NULL"): void {
  run("CREATE TABLE BrushStyleManager(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, FirstGraphData INTEGER DEFAULT NULL, FirstBrushStyle INTEGER DEFAULT NULL)");
  run(
    "CREATE TABLE BrushStyle(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, NextIndex INTEGER DEFAULT NULL, StyleFlag INTEGER DEFAULT NULL, PenRadius REAL DEFAULT NULL, SizeEffector BLOB DEFAULT NULL, FlowBase REAL DEFAULT NULL, FlowEffector BLOB DEFAULT NULL, ThicknessEffector BLOB DEFAULT NULL, RotationEffector INTEGER DEFAULT NULL)",
  );
  run(`CREATE TABLE BrushEffectorGraphData(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, NextIndex INTEGER DEFAULT NULL, ${graphColumns})`);
}

const addManager = (run: Run, mainId: number, canvasId: number, firstGraph: FixtureSqlValue, firstStyle: FixtureSqlValue): void =>
  run("INSERT INTO BrushStyleManager (MainId, CanvasId, FirstGraphData, FirstBrushStyle) VALUES (?, ?, ?, ?)", mainId, canvasId, firstGraph, firstStyle);

interface StyleRow {
  readonly id: FixtureSqlValue;
  readonly next: FixtureSqlValue;
  readonly size?: FixtureSqlValue;
  readonly flow?: FixtureSqlValue;
  readonly thickness?: FixtureSqlValue;
  readonly penRadius?: FixtureSqlValue;
  readonly flowBase?: FixtureSqlValue;
  readonly styleFlag?: FixtureSqlValue;
  readonly rotationEffector?: FixtureSqlValue;
}

const addStyle = (run: Run, row: StyleRow): void =>
  run(
    "INSERT INTO BrushStyle (MainId, CanvasId, NextIndex, StyleFlag, PenRadius, SizeEffector, FlowBase, FlowEffector, ThicknessEffector, RotationEffector) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.id,
    FIXTURE_CANVAS_ID,
    row.next,
    row.styleFlag ?? null,
    row.penRadius ?? null,
    row.size ?? null,
    row.flowBase ?? null,
    row.flow ?? null,
    row.thickness ?? null,
    row.rotationEffector ?? null,
  );

const addGraph = (run: Run, id: number, next: FixtureSqlValue, count: FixtureSqlValue, stride: FixtureSqlValue, points: FixtureSqlValue): void =>
  run("INSERT INTO BrushEffectorGraphData (MainId, CanvasId, NextIndex, ControlNumber, ControlDataSize, ControlPoints) VALUES (?, ?, ?, ?, ?, ?)", id, FIXTURE_CANVAS_ID, next, count, stride, points);

type VectorObjects = Parameters<typeof encodeVectorData>[0];
const at = { x: 0, y: 0 };
/** 머리 88 객체(브러시 설정 하나). */
const stroke = (brushStyleId: number): VectorObjects[number] => ({ brushStyleId, brushSize: 4, points: [at] });
/** 머리 96 객체(브러시 설정 둘). */
const shape = (first: number, second: number): VectorObjects[number] => ({ headerSize: 96, shapeType: 0x130, shapeBrushStyleIds: [first, second], points: [at] });

function brushSpec(objects: VectorObjects, afterBuild?: (run: Run) => void): FixtureDocumentSpec {
  return {
    layers: [{ id: 1, children: [2] }, { id: 2, name: "pen", layerType: 0, overrides: { VectorNormalStrokeIndex: 21 } }],
    vectorLists: [{ id: 21, layerId: 2, data: encodeVectorData(objects) }],
    ...(afterBuild === undefined ? {} : { afterBuild }),
  };
}

const isBrushRequest = (request: ClipSqliteSelect): boolean => request.table.startsWith("Brush");
const newLog = (): NodeSqliteCallLog => ({ selects: [], tableColumnCalls: 0, closed: false });
const messages = (issues: readonly { readonly code: string; readonly message: string }[]): string[][] => issues.map((issue) => [issue.code, issue.message]);

/** 사슬 13 → 11 → 12인 설정 셋, 사슬 밖의 14, 그래프 사슬 32 → 31. */
function standardBrushes(run: Run): void {
  createBrushTables(run);
  addManager(run, 1, FIXTURE_CANVAS_ID, 32, 13);
  addStyle(run, { id: 11, next: 12, styleFlag: 3, penRadius: 5.5, flowBase: 0.75, rotationEffector: 1, size: effectorBytes(0x11, f(0.25), u(31)), flow: effectorBytes(0x1), thickness: null });
  addStyle(run, { id: 12, next: 0, penRadius: "wide", size: effectorBytes(0x21, f(0.5), u(32), f(0.75)), flow: new Uint8Array(0) });
  addStyle(run, { id: 13, next: 11, size: effectorBytes(0x41, f(0.25)), flow: effectorBytes(0x51, f(0.5), u(31), f(0.25)) });
  addStyle(run, { id: 14, next: 0, size: effectorBytes(0x11, f(0.1), u(31)) });
  addGraph(run, 32, 31, 4, 24, graphBytes([[0, 1], [0.3, 0.6], [0.7, 0.2], [1, 0]], 24));
  addGraph(run, 31, 0, 3, 16, graphBytes([[0, 0], [0.4, 0.7], [1, 1]]));
}

describe("importChunkedSqliteDocument: 브러시 설정(vectorBrushStyles)", () => {
  it("벡터 객체가 가리키는 설정을 관리자 사슬에서 찾아 효과·그래프·값과 함께 싣는다", async () => {
    const result = await importSpec(brushSpec([stroke(11), shape(12, 13), stroke(11), shape(0, 0)], standardBrushes), { vectorBrushStyles: true });

    expect(result.warnings).toEqual([]);
    expect(result.unsupported.filter((issue) => issue.code.startsWith("clip-brush"))).toEqual([]);
    const styles = result.brushStyles!;
    expect([...styles.keys()]).toEqual([11, 12, 13]);

    const first = styles.get(11)!;
    expect(first.id).toBe(11);
    expect(first.values).toEqual({ PenRadius: 5.5, FlowBase: 0.75 });
    expect(first.integers).toEqual({ StyleFlag: 3, RotationEffector: 1 });
    expect(Object.keys(first.effectors)).toEqual([...CLIP_BRUSH_EFFECTOR_COLUMNS]);
    const size = first.effectors.SizeEffector!;
    expect([size.flags, size.pressureMin, size.pressureGraphId, size.pressureGraph?.id, pointsOf(size.pressureGraph)]).toEqual([0x11, 0.25, 31, 31, [[0, 0], [0.4, 0.7], [1, 1]]]);
    expect(first.effectors.FlowEffector).toEqual({ ...NO_EFFECT, flags: 1 });
    // NULL 칸과 없는 열은 효과가 없는 기본값이다.
    expect(first.effectors.ThicknessEffector).toEqual(NO_EFFECT);
    expect(first.effectors.OpacityEffector).toEqual(NO_EFFECT);

    const second = styles.get(12)!;
    expect(second.effectors.SizeEffector).toMatchObject({ flags: 0x21, tiltMin: 0.5, tiltGraphId: 32, tiltMax: 0.75 });
    expect(pointsOf(second.effectors.SizeEffector?.tiltGraph)).toEqual([[0, 1], [0.3, 0.6], [0.7, 0.2], [1, 0]]);
    expect(second.effectors.FlowEffector).toEqual(NO_EFFECT);
    expect([second.values, second.integers]).toEqual([{}, {}]);

    const third = styles.get(13)!;
    const velocity = third.effectors.SizeEffector!.velocityGraph!;
    expect([velocity.id, pointsOf(velocity)]).toEqual([null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.velocity]);
    // 같은 그래프는 한 객체를 함께 쓴다.
    expect(third.effectors.FlowEffector?.pressureGraph).toBe(size.pressureGraph);
    expect(clipBrushSize(10, third.effectors.SizeEffector!, input({ velocity: 0.5 }), false)).toBe(6.25);
  });

  it("옵션이 거짓이면 null이고 브러시 표를 읽지 않는다", async () => {
    const log = newLog();
    const result = await importSpec(brushSpec([stroke(11)], standardBrushes), { openSqlite: createNodeSqliteOpener({ log }) });

    expect(result.brushStyles).toBeNull();
    expect(log.selects.filter(isBrushRequest)).toEqual([]);
  });

  it("가리키는 설정이 없으면(0만) 표가 없어도 빈 결과이고 묻지 않는다", async () => {
    const log = newLog();
    const result = await importSpec(brushSpec([stroke(0), shape(0, 0)]), { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log }) });

    expect(result.brushStyles).toEqual(new Map());
    expect(result.warnings).toEqual([]);
    expect(log.selects.filter(isBrushRequest)).toEqual([]);
  });

  it("관리자 사슬 밖이거나 표에 없는 설정은 CSP처럼 읽지 않고 알린다", async () => {
    const result = await importSpec(brushSpec([stroke(99), stroke(14), shape(13, 0)], standardBrushes), { vectorBrushStyles: true });

    expect([...result.brushStyles!.keys()]).toEqual([13]);
    expect(messages(result.warnings)).toEqual([
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 14가 BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다"],
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 99가 BrushStyle 표에 없어 CSP처럼 읽지 않았다"],
    ]);
  });

  it("이 캔버스의 관리자 행이 없거나 표·열이 없으면 알리고 빈 결과다", async () => {
    const noTable = await importSpec(brushSpec([stroke(11)]), { vectorBrushStyles: true });
    expect(noTable.brushStyles).toEqual(new Map());
    expect(messages(noTable.warnings)).toEqual([["clip-brush-manager-missing", "BrushStyleManager 표나 그 MainId·CanvasId·FirstBrushStyle 열이 없어 브러시 설정을 찾지 못했다"]]);

    const noColumn = await importSpec(
      brushSpec([stroke(11)], (run) => {
        run("CREATE TABLE BrushStyleManager(_PW_ID INTEGER PRIMARY KEY AUTOINCREMENT, MainId INTEGER DEFAULT NULL, CanvasId INTEGER DEFAULT NULL, FirstGraphData INTEGER DEFAULT NULL)");
      }),
      { vectorBrushStyles: true },
    );
    expect(codes(noColumn.warnings)).toEqual(["clip-brush-manager-missing"]);

    const otherCanvas = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyleManager SET CanvasId = 2");
      }),
      { vectorBrushStyles: true },
    );
    expect(otherCanvas.brushStyles).toEqual(new Map());
    expect(messages(otherCanvas.warnings)).toEqual([["clip-brush-manager-missing", "캔버스 1의 BrushStyleManager 행이 없어 브러시 설정을 찾지 못했다"]]);
  });

  it("관리자 행이 둘 이상이면 MainId가 가장 작은 행을 따르고 알린다", async () => {
    const result = await importSpec(
      brushSpec([stroke(11), stroke(14)], (run) => {
        standardBrushes(run);
        addManager(run, 0, FIXTURE_CANVAS_ID, 0, 14);
      }),
      { vectorBrushStyles: true },
    );

    expect([...result.brushStyles!.keys()]).toEqual([14]);
    // 사슬 14에는 그래프 사슬이 없어(FirstGraphData 0) 그래프 31은 기본 곡선이다.
    expect(result.brushStyles!.get(14)!.effectors.SizeEffector?.pressureGraph?.id).toBeNull();
    expect(messages(result.warnings)).toEqual([
      ["clip-brush-manager-ambiguous", "캔버스 1의 BrushStyleManager 행이 둘 이상이라 MainId가 가장 작은 행을 따랐다"],
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 11가 BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다"],
      ["clip-brush-graph-missing", "브러시 설정 14의 SizeEffector가 가리키는 그래프 31가 그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다"],
    ]);
  });

  it("사슬의 첫 번호가 NULL이면 빈 사슬, 정수가 아니면 알리고 빈 사슬이다", async () => {
    const nullStart = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyleManager SET FirstBrushStyle = NULL");
      }),
      { vectorBrushStyles: true },
    );
    expect(codes(nullStart.warnings)).toEqual(["clip-brush-style-unresolved"]);

    const textStart = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyleManager SET FirstBrushStyle = 'first', FirstGraphData = 31.5");
      }),
      { vectorBrushStyles: true },
    );
    expect(messages(textStart.warnings)).toEqual([
      ["clip-brush-chain-invalid", "BrushStyleManager.FirstBrushStyle가 정수가 아니라 그 사슬을 비웠다"],
      ["clip-brush-chain-invalid", "BrushStyleManager.FirstGraphData가 정수가 아니라 그 사슬을 비웠다"],
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 11가 BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다"],
    ]);
  });

  it("사슬이 돌아오거나 끊기거나 NextIndex가 정수가 아니면 거기서 멈추고 알린다", async () => {
    const withChain = (sql: string) =>
      importSpec(
        brushSpec([stroke(11), stroke(12)], (run) => {
          standardBrushes(run);
          run(sql);
        }),
        { vectorBrushStyles: true },
      );

    const cycle = await withChain("UPDATE BrushStyle SET NextIndex = 13 WHERE MainId = 12");
    expect([...cycle.brushStyles!.keys()]).toEqual([11, 12]);
    expect(messages(cycle.warnings)).toEqual([["clip-brush-chain-invalid", "BrushStyle 사슬이 MainId 13로 돌아와 거기서 멈췄다"]]);

    const broken = await withChain("UPDATE BrushStyle SET NextIndex = 15 WHERE MainId = 11");
    expect([...broken.brushStyles!.keys()]).toEqual([11]);
    expect(messages(broken.warnings)).toEqual([
      ["clip-brush-chain-invalid", "BrushStyle 사슬이 가리키는 MainId 15 행이 없어 거기서 끝났다"],
      ["clip-brush-style-unresolved", "벡터 객체가 가리키는 브러시 설정 12가 BrushStyle 표에는 있지만 관리자 사슬 밖이라 CSP처럼 읽지 않았다"],
    ]);

    const fractional = await withChain("UPDATE BrushStyle SET NextIndex = 12.5 WHERE MainId = 11");
    expect([...fractional.brushStyles!.keys()]).toEqual([11]);
    expect(messages(fractional.warnings)[0]).toEqual(["clip-brush-chain-invalid", "BrushStyle MainId 11의 NextIndex가 정수가 아니라 사슬을 거기서 끝냈다"]);

    // NULL은 사슬의 끝(0)이다.
    const ended = await withChain("UPDATE BrushStyle SET NextIndex = NULL WHERE MainId = 11");
    expect(codes(ended.warnings)).toEqual(["clip-brush-style-unresolved"]);
  });

  it("MainId가 겹치는 행은 알리고, 겹친 행 수만큼 더 받아 다른 설정을 놓치지 않는다", async () => {
    const result = await importSpec(
      brushSpec([stroke(11), stroke(12)], (run) => {
        standardBrushes(run);
        addStyle(run, { id: 11, next: 12, size: effectorBytes(0x11, f(0.25), u(31)) });
      }),
      { vectorBrushStyles: true },
    );

    expect([...result.brushStyles!.keys()]).toEqual([11, 12]);
    expect(messages(result.warnings)).toEqual([["clip-brush-chain-invalid", "BrushStyle에서 MainId가 겹치는 행이 1종 있어 MainId마다 처음 행을 따랐다"]]);
  });

  it("MainId가 겹치면 사슬 칸과 설정 칸 모두 판독기가 먼저 준 행을 따른다", async () => {
    // 겹친 11의 둘째 행은 사슬을 거기서 끝내고(NextIndex 0) 펜 반지름도 다르다. 판독기가 주는 차례를 정해 두고 본다.
    const spec = brushSpec([stroke(11), stroke(12)], (run) => {
      standardBrushes(run);
      addStyle(run, { id: 11, next: 0, penRadius: 9.5 });
    });
    const isSecond = (request: ClipSqliteSelect, row: readonly unknown[]): boolean =>
      request.where === undefined ? Number(row[1]) === 0 : Number(row[request.columns.findIndex((column) => column.name === "PenRadius")]) === 9.5;
    const read = (secondFirst: boolean) =>
      importSpec(spec, {
        vectorBrushStyles: true,
        openSqlite: createNodeSqliteOpener({
          transformRows: (request, rows) => {
            if (request.table !== "BrushStyle") return rows;
            const rank = (row: readonly unknown[]): number => (Number(row[0]) === 11 && isSecond(request, row) === secondFirst ? 0 : 1);
            return [...rows].sort((left, right) => Number(left[0]) - Number(right[0]) || rank(left) - rank(right));
          },
        }),
      });

    const original = await read(false);
    expect([...original.brushStyles!.keys()]).toEqual([11, 12]);
    expect(original.brushStyles!.get(11)!.values.PenRadius).toBe(5.5);
    const second = await read(true);
    expect([...second.brushStyles!.keys()]).toEqual([11]);
    expect(second.brushStyles!.get(11)!.values.PenRadius).toBe(9.5);
    expect(codes(second.warnings)).toEqual(["clip-brush-chain-invalid", "clip-brush-style-unresolved"]);
  });

  it("효과 칸을 풀지 못하면 그 효과만 null이고 알린다", async () => {
    const result = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyle SET SizeEffector = ?, FlowEffector = 'flow', ThicknessEffector = 5 WHERE MainId = 11", Uint8Array.of(0, 0, 0));
      }),
      { vectorBrushStyles: true },
    );

    const effectors = result.brushStyles!.get(11)!.effectors;
    expect([effectors.SizeEffector, effectors.FlowEffector, effectors.ThicknessEffector, effectors.OpacityEffector]).toEqual([null, null, null, NO_EFFECT]);
    expect(messages(result.warnings)).toEqual([
      ["clip-brush-effector-invalid", "브러시 설정 11의 SizeEffector를 읽지 못해 null로 두었다: 비트 칸(4바이트)보다 짧다(3바이트)"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 FlowEffector를 읽지 못해 null로 두었다: BLOB이 아니다"],
      ["clip-brush-effector-invalid", "브러시 설정 11의 ThicknessEffector를 읽지 못해 null로 두었다: BLOB이 아니다"],
    ]);
  });

  it("효과 BLOB은 앞 64바이트만 받아도 같은 뜻이다", async () => {
    const long = new Uint8Array(200).fill(0x77);
    long.set(effectorBytes(0x61, f(0.5), u(31), f(0.25), f(0.75), u(32)));
    const result = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyle SET SizeEffector = ? WHERE MainId = 11", long);
      }),
      { vectorBrushStyles: true },
    );

    expect(result.warnings).toEqual([]);
    expect(result.brushStyles!.get(11)!.effectors.SizeEffector).toMatchObject({ tiltMax: 0.75, velocityGraphId: 32, tiltGraph: { id: 31 }, velocityGraph: { id: 32 } });
  });

  it("그래프를 풀지 못하거나 한도를 넘거나 그래프 사슬에 없으면 기본 곡선을 쓰고 알린다", async () => {
    const withGraphs = (prepare: (run: Run) => void, objects: VectorObjects = [stroke(11)]) =>
      importSpec(
        brushSpec(objects, (run) => {
          standardBrushes(run);
          prepare(run);
        }),
        { vectorBrushStyles: true },
      );
    const pressureGraphOf = (result: Awaited<ReturnType<typeof importSpec>>) => result.brushStyles!.get(11)!.effectors.SizeEffector!.pressureGraph!;

    const short = await withGraphs((run) => run("UPDATE BrushEffectorGraphData SET ControlPoints = ? WHERE MainId = 31", graphBytes([[0, 0], [1, 1]])));
    expect([pressureGraphOf(short).id, pointsOf(pressureGraphOf(short))]).toEqual([null, CLIP_BRUSH_DEFAULT_GRAPH_POINTS.pressure]);
    expect(messages(short.warnings)).toEqual([
      ["clip-brush-graph-invalid", "그래프 31를 읽지 못해 이 그래프를 가리키는 효과는 기본 곡선을 썼다: 점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다"],
    ]);

    const wide = Array.from({ length: 16 }, (_, index) => [index / 15, index / 15] as const);
    const large = await withGraphs((run) => run("UPDATE BrushEffectorGraphData SET ControlNumber = 16, ControlDataSize = 300, ControlPoints = ? WHERE MainId = 31", graphBytes(wide, 300)));
    expect(pressureGraphOf(large).id).toBeNull();
    expect(large.warnings).toEqual([]);
    expect(messages(large.unsupported.filter((issue) => issue.code.startsWith("clip-brush")))).toEqual([
      ["clip-brush-graph-too-large", "그래프 31의 점이 4096바이트 밖까지 있어 읽지 않고 기본 곡선을 썼다"],
    ]);
    expect(large.unsupported.find((issue) => issue.code === "clip-brush-graph-too-large")?.scope).toBe("resource");

    const offChain = await withGraphs((run) => run("UPDATE BrushEffectorGraphData SET NextIndex = 0 WHERE MainId = 32"));
    expect(pressureGraphOf(offChain).id).toBeNull();
    expect(messages(offChain.warnings)).toEqual([["clip-brush-graph-missing", "브러시 설정 11의 SizeEffector가 가리키는 그래프 31가 그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다"]]);

    // 그래프 표는 효과가 그래프를 가리킬 때만 읽는다.
    const log = newLog();
    await importSpec(brushSpec([stroke(12)], standardBrushes), { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log }) });
    expect(log.selects.filter(isBrushRequest).map((request) => request.table)).toEqual(["BrushStyleManager", "BrushStyle", "BrushStyle", "BrushEffectorGraphData", "BrushEffectorGraphData"]);
    const none = newLog();
    await importSpec(brushSpec([stroke(14), stroke(12)], (run) => {
      standardBrushes(run);
      run("UPDATE BrushStyle SET SizeEffector = NULL WHERE MainId = 12");
    }), { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log: none }) });
    expect(none.selects.filter(isBrushRequest).map((request) => request.table)).toEqual(["BrushStyleManager", "BrushStyle", "BrushStyle"]);
    // 사슬 밖의 14는 묻지 않는다.
    expect(none.selects.find((request) => request.table === "BrushStyle" && request.where !== undefined)?.where?.in).toEqual([12]);
  });

  it("관리자의 그래프 사슬이 없으면(열이 없거나 0) 그래프 표를 읽지 않고 기본 곡선을 쓴다", async () => {
    const graphMissing = [["clip-brush-graph-missing", "브러시 설정 11의 SizeEffector가 가리키는 그래프 31가 그래프 사슬에 없어 CSP처럼 기본 곡선을 썼다"]];
    for (const prepare of ["ALTER TABLE BrushStyleManager DROP COLUMN FirstGraphData", "UPDATE BrushStyleManager SET FirstGraphData = 0"]) {
      const log = newLog();
      const result = await importSpec(
        brushSpec([stroke(11)], (run) => {
          standardBrushes(run);
          run(prepare);
        }),
        { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log }) },
      );
      expect(result.brushStyles!.get(11)!.effectors.SizeEffector!.pressureGraph!.id).toBeNull();
      expect(messages(result.warnings)).toEqual(graphMissing);
      expect(log.selects.filter(isBrushRequest).map((request) => request.table)).toEqual(["BrushStyleManager", "BrushStyle", "BrushStyle"]);
    }
  });

  it("효과 칸은 앞 64바이트만 받아도 기울기 최대·속도 그래프 번호까지 모두 읽는다", async () => {
    const full = effectorBytes(0x1f1, f(0.3), u(31), f(0.59), u(32), f(0.25), f(0.5), f(0.8), f(0.75), u(31));
    const long = new Uint8Array(full.length + 30).fill(0xee);
    long.set(full);
    const log = newLog();
    const result = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("UPDATE BrushStyle SET SizeEffector = ? WHERE MainId = 11", long);
      }),
      { vectorBrushStyles: true, openSqlite: createNodeSqliteOpener({ log }) },
    );

    const size = result.brushStyles!.get(11)!.effectors.SizeEffector!;
    expect([full.length, size.tiltMax, size.velocityGraphId, size.velocityGraph?.id, size.tiltGraph?.id]).toEqual([40, 0.75, 31, 31, 32]);
    expect(result.warnings).toEqual([]);
    const batch = log.selects.find((request) => request.table === "BrushStyle" && request.where !== undefined)!;
    expect(batch.columns.find((column) => column.name === "SizeEffector")).toEqual({ name: "SizeEffector", limit: 64, textLimit: 0 });
  });

  it("그래프 표·열이 없으면 알리고 모든 효과가 기본 곡선을 쓴다", async () => {
    const noColumn = await importSpec(
      brushSpec([stroke(11)], (run) => {
        createBrushTables(run, "ControlNumber INTEGER DEFAULT NULL, ControlPoints BLOB DEFAULT NULL");
        addManager(run, 1, FIXTURE_CANVAS_ID, 31, 11);
        addStyle(run, { id: 11, next: 0, size: effectorBytes(0x11, f(0.25), u(31)) });
        run("INSERT INTO BrushEffectorGraphData (MainId, CanvasId, NextIndex, ControlNumber, ControlPoints) VALUES (31, 1, 0, 2, ?)", graphBytes([[0, 1], [1, 0]]));
      }),
      { vectorBrushStyles: true },
    );
    expect(noColumn.brushStyles!.get(11)!.effectors.SizeEffector?.pressureGraph?.id).toBeNull();
    expect(messages(noColumn.warnings)).toEqual([["clip-brush-graph-invalid", "BrushEffectorGraphData에 ControlDataSize 열이 없어 그래프를 읽지 않고 기본 곡선을 썼다"]]);

    const noTable = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("DROP TABLE BrushEffectorGraphData");
      }),
      { vectorBrushStyles: true },
    );
    expect(noTable.brushStyles!.get(11)!.effectors.SizeEffector?.pressureGraph?.id).toBeNull();
    expect(messages(noTable.warnings)).toEqual([["clip-brush-table-missing", "BrushEffectorGraphData 표나 그 MainId·NextIndex 열이 없어 이 표의 행을 읽지 않았다"]]);

    const noStyles = await importSpec(
      brushSpec([stroke(11)], (run) => {
        standardBrushes(run);
        run("ALTER TABLE BrushStyle DROP COLUMN NextIndex");
      }),
      { vectorBrushStyles: true },
    );
    expect(noStyles.brushStyles).toEqual(new Map());
    expect(messages(noStyles.warnings)).toEqual([["clip-brush-table-missing", "BrushStyle 표나 그 MainId·NextIndex 열이 없어 이 표의 행을 읽지 않았다"]]);
  });

  it("판독기가 실패하면 알리고 나머지 가져오기는 계속하며, 중단은 그대로 던진다", async () => {
    const failing = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (request.table === "BrushEffectorGraphData" && request.where !== undefined) throw new Error("그래프 읽기 실패");
        return rows;
      },
    });
    const failed = await importSpec(brushSpec([stroke(11)], standardBrushes), { vectorBrushStyles: true, openSqlite: failing });
    expect(failed.brushStyles).toEqual(new Map());
    expect(failed.layers.find((layer) => layer.id === 2)?.kind).toBe("vector");
    expect(messages(failed.warnings)).toEqual([["clip-brush-unreadable", "브러시 설정을 끝까지 읽지 못했다: SQLite 판독기가 실패했다: 그래프 읽기 실패"]]);

    const controller = new AbortController();
    const aborting = createNodeSqliteOpener({
      transformRows: (request, rows) => {
        if (request.table === "BrushStyleManager") controller.abort();
        return rows;
      },
    });
    await expect(importSpec(brushSpec([stroke(11)], standardBrushes), { vectorBrushStyles: true, openSqlite: aborting, signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
  });
});

describe("readClipBrushStyles: 한도와 묶음", () => {
  const batchSelects = (log: NodeSqliteCallLog): ClipSqliteSelect[] => log.selects.filter((request) => isBrushRequest(request) && request.where?.column === "MainId");

  /** `pace`를 부를 때마다 그때까지 끝난 묶음 조회 수를 `paces`에 적고, `abortAtPace`번째 호출에서는 중단을 던진다. */
  async function readDirect(afterBuild: (run: Run) => void, styleIds: Iterable<number>, maxChainRows = CLIP_BRUSH_LIMITS.maxChainRows, abortAtPace = 0) {
    const built = buildClipDocument({ layers: [{ id: 1, children: [] }], afterBuild });
    const log = newLog();
    const db = await createNodeSqliteOpener({ log })(built.databaseBytes, {});
    try {
      const ctx = { db, limits: CLIP_DOCUMENT_LIMITS, warnings: new ClipIssueList(100), signal: undefined };
      const unsupported = new ClipIssueList(100);
      const paces: number[] = [];
      const pace = async (): Promise<void> => {
        paces.push(batchSelects(log).length);
        if (paces.length === abortAtPace) throw new ClipDocumentError("중단", "aborted");
      };
      const styles = await readClipBrushStyles(ctx, unsupported, FIXTURE_CANVAS_ID, styleIds, { limits: { maxChainRows }, pace });
      return { styles, warnings: ctx.warnings.toArray(), unsupported: unsupported.toArray(), selects: log.selects.filter(isBrushRequest), batches: batchSelects(log), paces };
    } finally {
      await db.close();
    }
  }

  it("사슬을 만들 행이 한도를 넘으면 그 표를 읽지 않고 resource로 알린다(한도와 같으면 읽는다)", async () => {
    const twoStyles = (run: Run): void => {
      createBrushTables(run);
      addManager(run, 1, FIXTURE_CANVAS_ID, 0, 1);
      addStyle(run, { id: 1, next: 2 });
      addStyle(run, { id: 2, next: 0 });
    };
    const exact = await readDirect(twoStyles, [1, 2], 2);
    expect([...exact.styles.keys()]).toEqual([1, 2]);
    expect(exact.unsupported).toEqual([]);
    // 효과가 그래프를 가리키지 않아 그래프 묶음은 없다: 설정 묶음 앞 한 번, 설정을 만들기 시작할 때 한 번.
    expect(exact.paces).toEqual([0, 1]);

    const over = await readDirect(twoStyles, [1, 2], 1);
    expect(over.styles).toEqual(new Map());
    expect(over.unsupported).toEqual([{ scope: "resource", code: "clip-brush-chain-too-long", message: "BrushStyle 행이 한도 1개를 넘어 이 표의 행을 읽지 않았다" }]);
    expect(over.warnings).toEqual([]);
    expect(CLIP_BRUSH_LIMITS.maxChainRows).toBe(65_536);
  });

  it("설정과 그래프를 500개씩 묶어 읽는다", async () => {
    const count = 501;
    const result = await readDirect(
      (run) => {
        createBrushTables(run);
        addManager(run, 1, FIXTURE_CANVAS_ID, 1001, 1);
        for (let id = 1; id <= count; id += 1) {
          addStyle(run, { id, next: id < count ? id + 1 : 0, size: effectorBytes(0x11, f(0.5), u(1000 + id)) });
          addGraph(run, 1000 + id, id < count ? 1001 + id : 0, 2, 16, graphBytes([[0, id], [1, 0]]));
        }
      },
      Array.from({ length: count }, (_, index) => count - index),
    );

    expect(result.warnings).toEqual([]);
    expect(result.styles.size).toBe(count);
    expect([...result.styles.values()].every((style) => style.effectors.SizeEffector?.pressureGraph?.id === 1000 + style.id && style.effectors.SizeEffector.pressureGraph.y[0] === style.id)).toBe(true);
    expect(result.batches.map((request) => [request.table, request.where?.in.length, request.limit])).toEqual([
      ["BrushStyle", 500, 500],
      ["BrushStyle", 1, 1],
      ["BrushEffectorGraphData", 500, 500],
      ["BrushEffectorGraphData", 1, 1],
    ]);
    // 묶음 조회마다 그 앞에서, 설정을 만들 때는 0번째와 500번째 앞에서 양보한다.
    expect(result.paces).toEqual([0, 1, 2, 3, 4, 4]);
  });

  it("pace가 던진 중단은 판독 실패로 바꾸지 않고 그대로 던진다", async () => {
    const twoStyles = (run: Run): void => {
      createBrushTables(run);
      addManager(run, 1, FIXTURE_CANVAS_ID, 0, 1);
      addStyle(run, { id: 1, next: 2 });
      addStyle(run, { id: 2, next: 0 });
    };
    await expect(readDirect(twoStyles, [1, 2], undefined, 1)).rejects.toMatchObject({ code: "aborted" });
    await expect(readDirect(twoStyles, [1, 2], undefined, 2)).rejects.toMatchObject({ code: "aborted" });
  });
});
