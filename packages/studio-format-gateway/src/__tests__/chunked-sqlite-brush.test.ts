import { describe, expect, it } from "vitest";

import { curve, effectorBytes, f, graphBytes, graphWith, input, manual, NO_EFFECT, pointsOf, u } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { clipBrushInt32, clipBrushReal, isClipBrushUnsignedColumn } from "../chunked-sqlite-brush-defaults";
import {
  applyClipBrushEffector,
  CLIP_BRUSH_DEFAULT_GRAPH_POINTS,
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_EFFECTOR_FLAG,
  CLIP_BRUSH_INTEGER_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_COLUMNS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  clipBrushFlow,
  clipBrushSize,
  clipBrushThickness,
  createClipBrushDefaultGraphs,
  evaluateClipBrushGraph,
  nextClipBrushRandom,
  parseClipBrushEffector,
  parseClipBrushGraph,
  type ClipBrushDefaultGraphs,
  type ClipBrushEffector,
  type ClipBrushGraph,
} from "../chunked-sqlite-document";

// 문서에서 행을 읽는 시험은 `chunked-sqlite-brush-reader.test.ts`, 한 번 찍는 값의 시험은 `chunked-sqlite-brush-stamp.test.ts`에 있다.

function parsed(cell: Uint8Array | null, graphs?: ReadonlyMap<number, ClipBrushGraph>, defaults?: ClipBrushDefaultGraphs): ClipBrushEffector {
  const result = parseClipBrushEffector(cell, graphs, defaults);
  if (typeof result === "string") throw new Error(result);
  return result;
}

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

    // 칸이 더 큰 버퍼의 가운데에 있어도(byteOffset ≠ 0) 칸의 첫 바이트부터 읽는다.
    const framed = new Uint8Array(bytes.byteLength + 8).fill(0xee);
    framed.set(bytes, 4);
    expect(parsed(framed.subarray(4, 4 + bytes.byteLength), graphs)).toEqual(effector);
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
  const pointsFrom = (result: ReturnType<typeof parseClipBrushGraph>): number[][] => {
    if (typeof result === "string" || "tooLarge" in result) throw new Error(JSON.stringify(result));
    return pointsOf(result);
  };

  it("점 i를 i × ControlDataSize 자리에서 읽는다", () => {
    expect(parseClipBrushGraph(5, 3, 16, graphBytes([[0, 0.25], [0.5, 1], [1, 0]]))).toEqual(graphWith(5, [[0, 0.25], [0.5, 1], [1, 0]]));
    expect(pointsFrom(parseClipBrushGraph(5, 2, 24, graphBytes([[0, 1], [1, 0]], 24)))).toEqual([[0, 1], [1, 0]]);
    // 칸이 더 큰 버퍼의 가운데에 있어도(byteOffset ≠ 0) 칸의 첫 바이트부터 읽는다.
    const inner = graphBytes([[0, 0.25], [0.5, 1], [1, 0]]);
    const framed = new Uint8Array(inner.byteLength + 16).fill(0x7f);
    framed.set(inner, 8);
    expect(parseClipBrushGraph(5, 3, 16, framed.subarray(8, 8 + inner.byteLength))).toEqual(graphWith(5, [[0, 0.25], [0.5, 1], [1, 0]]));
    // 간격 0이면 모든 점이 첫 자리다.
    expect(pointsFrom(parseClipBrushGraph(5, 3, 0, graphBytes([[0.25, 0.75]])))).toEqual([[0.25, 0.75], [0.25, 0.75], [0.25, 0.75]]);
    expect(parseClipBrushGraph(5, BigInt(3), BigInt(16), graphBytes([[0, 0], [0.5, 1], [1, 0]]))).toMatchObject({ id: 5 });
    // 점 사이의 바이트(0x5A)는 읽지 않는다.
    expect(pointsFrom(parseClipBrushGraph(5, 2, 40, graphBytes([[0.125, 0.5], [0.75, 0.25]], 40)))).toEqual([[0.125, 0.5], [0.75, 0.25]]);
  });

  it("ControlNumber가 17 이상이면 16개만 읽고, 0 이하면 점이 없는 그래프다", () => {
    const points = Array.from({ length: 17 }, (_, index) => [index / 16, index % 2] as const);
    expect(pointsFrom(parseClipBrushGraph(5, 40, 16, graphBytes(points)))).toEqual(points.slice(0, 16));
    // 16개만큼만 있으면 된다.
    expect(pointsFrom(parseClipBrushGraph(5, 17, 16, graphBytes(points.slice(0, 16))))).toHaveLength(16);
    expect(pointsFrom(parseClipBrushGraph(5, 16, 16, graphBytes(points.slice(0, 16))))).toHaveLength(16);
    expect(parseClipBrushGraph(5, 0, null, null)).toEqual(graphWith(5, []));
    // 점이 없으면 나머지 칸은 보지 않는다.
    expect(parseClipBrushGraph(5, -3, "x", "y")).toEqual(graphWith(5, []));
  });

  it("NULL 칸과 없는 열은 0으로 읽힌다: 점 수 0, 간격 0", () => {
    expect(parseClipBrushGraph(5, null, 16, graphBytes([[0, 0]]))).toEqual(graphWith(5, []));
    expect(parseClipBrushGraph(5, undefined, undefined, undefined)).toEqual(graphWith(5, []));
    const bytes = graphBytes([[0.25, 0.75], [1, 0]]);
    expect(pointsFrom(parseClipBrushGraph(5, 2, null, bytes))).toEqual([[0.25, 0.75], [0.25, 0.75]]);
    expect(pointsFrom(parseClipBrushGraph(5, 3, undefined, bytes))).toEqual([[0.25, 0.75], [0.25, 0.75], [0.25, 0.75]]);
  });

  it("점 수와 간격은 칸의 아래 32비트(부호 있음)이고, 실수 칸은 0 쪽으로 버린다", () => {
    const bytes = graphBytes([[0, 0.5], [1, 0.25], [2, 0.125]]);
    expect(pointsFrom(parseClipBrushGraph(5, 2 ** 32 + 2, 2 ** 32 + 16, bytes))).toEqual([[0, 0.5], [1, 0.25]]);
    expect(pointsFrom(parseClipBrushGraph(5, BigInt(2 ** 32 + 3), BigInt(16), bytes))).toHaveLength(3);
    expect(pointsFrom(parseClipBrushGraph(5, 2.9, 16.9, bytes))).toEqual([[0, 0.5], [1, 0.25]]);
    // 0xFFFFFFFF는 −1이다: 점 수면 점이 없는 그래프, 간격이면 음수다.
    expect(parseClipBrushGraph(5, 0xffffffff, 16, bytes)).toEqual(graphWith(5, []));
    expect(parseClipBrushGraph(5, 2, 0xffffffff, bytes)).toBe("점이 2개인데 ControlDataSize(-1)가 음수다");
    // 0x80000010은 음수라 점이 없고, 0x100000000은 0이다.
    expect(parseClipBrushGraph(5, 0x80000010, 16, bytes)).toEqual(graphWith(5, []));
    expect(parseClipBrushGraph(5, 2 ** 32, 16, bytes)).toEqual(graphWith(5, []));
  });

  it("점이 하나면 간격 칸을 쓰지 않는다", () => {
    const one = graphBytes([[0.5, 0.25]]);
    expect(pointsFrom(parseClipBrushGraph(5, 1, "x", one))).toEqual([[0.5, 0.25]]);
    expect(pointsFrom(parseClipBrushGraph(5, 1, -16, one))).toEqual([[0.5, 0.25]]);
    expect(pointsFrom(parseClipBrushGraph(5, 1, 4096, one))).toEqual([[0.5, 0.25]]);
    expect(parseClipBrushGraph(5, 1, 16, one.subarray(0, 15))).toBe("점 1개(간격 0)에 16바이트가 필요한데 ControlPoints는 15바이트다");
  });

  it("칸이 맞지 않으면 이유를, 판독기 한도에서 잘렸을 수 있으면 tooLarge를 돌려준다", () => {
    const twoPoints = graphBytes([[0, 0], [1, 1]]);
    expect(parseClipBrushGraph(5, "3", 16, twoPoints)).toBe("ControlNumber가 수가 아니다");
    expect(parseClipBrushGraph(5, Uint8Array.of(2), 16, twoPoints)).toBe("ControlNumber가 수가 아니다");
    expect(parseClipBrushGraph(5, Number.NaN, 16, twoPoints)).toBe("ControlNumber가 수가 아니다");
    expect(parseClipBrushGraph(5, 2, "16", twoPoints)).toBe("ControlDataSize가 수가 아니다");
    expect(parseClipBrushGraph(5, 2, -16, twoPoints)).toBe("점이 2개인데 ControlDataSize(-16)가 음수다");
    expect(parseClipBrushGraph(5, 1, 16, "points")).toBe("ControlPoints가 BLOB이 아니다");
    expect(parseClipBrushGraph(5, 1, 16, null)).toBe("ControlPoints가 BLOB이 아니다");
    expect(parseClipBrushGraph(5, 1, 16, undefined)).toBe("ControlPoints가 BLOB이 아니다");
    expect(parseClipBrushGraph(5, 3, 16, twoPoints)).toBe("점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다");
    // `limit`은 셀을 limit + 1바이트까지 청했다는 뜻이다. 받은 바이트가 limit 이하면 셀을 다 받은 것이라 모자란 그래프는 깨진 그래프다.
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 33)).toBe("점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다");
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 32)).toBe("점 3개(간격 16)에 48바이트가 필요한데 ControlPoints는 32바이트다");
    // 받은 바이트가 limit을 넘으면 원래 셀이 더 길 수 있다: 마지막 점이 받은 바이트 밖이면 한도다.
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 31)).toEqual({ tooLarge: true });
    expect(parseClipBrushGraph(5, 3, 16, twoPoints, 0)).toEqual({ tooLarge: true });
    // 다 들어 있으면 한도와 상관없다(마지막 점이 꼭 맞게 끝나도 되고, 받은 바이트가 limit을 넘어도 된다).
    expect(parseClipBrushGraph(5, 2, 16, twoPoints, 32)).toMatchObject({ id: 5 });
    expect(parseClipBrushGraph(5, 2, 16, twoPoints, 31)).toMatchObject({ id: 5 });
    expect(parseClipBrushGraph(5, 2, 17, twoPoints)).toBe("점 2개(간격 17)에 33바이트가 필요한데 ControlPoints는 32바이트다");
    // limit을 주지 않으면 셀을 다 받은 것으로 본다: 판독기 한도(4096바이트)보다 긴 셀이어도 모자라면 깨진 그래프다.
    expect(parseClipBrushGraph(5, 16, 400, new Uint8Array(5000))).toBe("점 16개(간격 400)에 6016바이트가 필요한데 ControlPoints는 5000바이트다");
  });
});

describe("evaluateClipBrushGraph", () => {
  it("점이 둘이면 직선(x가 1e-8 안으로 같으면 첫 y), 하나 이하면 0이다", () => {
    expect(evaluateClipBrushGraph(curve([[0, 0.25], [0.5, 0.75]]), 0.2)).toBe(0.45);
    expect(evaluateClipBrushGraph(curve([[0.3, 0.25], [0.3 + 5e-9, 0.75]]), 0.9)).toBe(0.25);
    expect(evaluateClipBrushGraph(curve([[0.3, 0.25], [0.30000002, 0.75]]), 0.30000001)).toBeCloseTo(0.5, 6);
    // x가 줄어드는 두 점도 직선이다(첫 x가 둘째 x보다 1e-8 넘게 크면 같은 x가 아니다).
    expect(evaluateClipBrushGraph(curve([[1, 0], [0, 1]]), 0.5)).toBe(0.5);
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
    // x가 1e-8 안에서만 다르면 1차 계수도 0으로 보아 근이 없다(나누면 t = 0.5, 값 0.5다).
    expect(evaluateClipBrushGraph(curve([[0, 0], [1e-9, 1], [2e-9, 0]]), 1e-9)).toBe(0);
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
      [0.8, 0.5887301627791909], // 마지막 조각(입력 = 끝에서 둘째 점 x)
      [0.85, 0.6464945738147827], // 마지막 조각(입력 ≥ 끝에서 둘째 점 x)
      [1, 1],
      [1.5, 1.5833333333333333],
    ];
    expect(cases.map(([x]) => evaluateClipBrushGraph(six, x))).toEqual(cases.map(([, y]) => y));
    expect(evaluateClipBrushGraph(six, Number.NaN)).toBeNaN();
    // 조각을 찾는 비교는 "점 x > 입력"이 아니면 넘어간다: 가운데 점의 x가 NaN이어도 그 점을 넘어가 입력이 든 조각을 쓴다.
    const holed = curve([[0, 0], [0.1, 0.2], [Number.NaN, 0.4], [0.3, 0.6], [0.4, 0.8], [0.5, 1], [0.6, 0.5], [1, 0]]);
    expect(evaluateClipBrushGraph(holed, 0.475)).toBe(0.9281249999999999);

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
    expect(applyClipBrushEffector(2, manual({ flags: 0x100, fadeMin: 0.3 }), input({ fade: 0.5 }))).toBe(1.300000011920929);
    // 기울기 최대도 f32로 줄인 뒤 뺀다: f32(f32(0.9) − f32(0.1)) = 0.79999995. 최대를 줄이지 않고 빼면 0.8000000119이고 값은 0.8535956218402039다.
    expect(applyClipBrushEffector(1, manual({ flags: 0x20, tiltMin: 0.1, tiltMax: 0.9, tiltGraph: defaults.tilt }), input({ tilt: 0.3 }))).toBe(0.8535955656929557);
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

  it("두께·흐름·크기는 CSP의 값 조회 함수라 난수 비트(0x80)가 있어도 난수를 곱하지 않는다", () => {
    const random = manual({ flags: 0x81, randomMin: 0.5 });
    expect([clipBrushThickness(7, random, half), clipBrushFlow(0.5, random, half, false), clipBrushSize(9, random, half, false)]).toEqual([7, 0.5, 9]);
  });

  it("크기는 0x1뿐이거나 direct면 그대로, 아니면 효과를 건 값이다", () => {
    expect(clipBrushSize(9, manual({ flags: 0x1 }), half, false)).toBe(9);
    expect(clipBrushSize(9, fade, half, true)).toBe(9);
    expect(clipBrushSize(9, fade, half, false)).toBe(6.75);
    expect(clipBrushSize(9, NO_EFFECT, half, false)).toBe(9);
  });
});

describe("nextClipBrushRandom", () => {
  // 기준 값은 같은 식을 따로 옮긴 Python 구현으로 구했다: 상태 × 0x41C64E6D + 0x12D687(32비트), 값 = 비트 16~30 ÷ 32768.
  it("상태를 32비트 선형 합동으로 넘기고 0 이상 1 미만의 값을 낸다", () => {
    const cases: readonly (readonly [number, number, number, number, number])[] = [
      [0, 1234567, 0.00054931640625, 4175384578, 0.944305419921875],
      [7, 3430873986, 0.59759521484375, 1263634657, 0.588409423828125],
      [12345, 3555638476, 0.65570068359375, 3423035747, 0.593963623046875],
      [0xffffffff, 3192686618, 0.4866943359375, 909948313, 0.4237060546875],
      [0x80000000, 2148718215, 0.00054931640625, 2027900930, 0.944305419921875],
      [2463534242, 3415348097, 0.59039306640625, 100430452, 0.0467529296875],
    ];
    for (const [start, firstState, first, secondState, second] of cases) {
      const random = { state: start };
      expect([nextClipBrushRandom(random), random.state, nextClipBrushRandom(random), random.state]).toEqual([first, firstState, second, secondState]);
    }
  });

  it("가장 작은 값은 0, 가장 큰 값은 32767 ÷ 32768이다", () => {
    // 이 상태 다음에 비트 16~30이 모두 0, 모두 1이 된다(Python으로 찾았다).
    const low = { state: 1 };
    const high = { state: 1 };
    let least = 1;
    let most = 0;
    for (let index = 0; index < 32_000; index += 1) {
      least = Math.min(least, nextClipBrushRandom(low));
      most = Math.max(most, nextClipBrushRandom(high));
    }
    expect([least, most]).toEqual([0, 0.999969482421875]);
    expect(low.state).toBe(high.state);
  });
});

describe("브러시 설정의 수 열과 기본값", () => {
  it("실수 열 33개와 CSP의 기본값", () => {
    expect(CLIP_BRUSH_VALUE_DEFAULTS).toEqual({
      PenRadius: 0,
      FlowBase: 1,
      Hardness: 1,
      IntervalBase: 1,
      ThicknessBase: 1,
      RotationBase: 0,
      RotationInSprayBase: 0,
      RotationRandom: 1,
      RotationRandomInSpray: 1,
      TextureScale: 1,
      TextureRotate: 0,
      TextureOffsetX: 0,
      TextureOffsetY: 0,
      TextureBrightness: 0,
      TextureContrast: 0,
      TextureDensityBase: 1,
      MixColorBase: 1,
      MixAlphaBase: 1,
      ColorExtension: 0,
      BlurBase: 0,
      SubColorBase: 0,
      HueChangeBase: 0,
      SaturationChangeBase: 0,
      ValueChangeBase: 0,
      SpraySizeBase: 1,
      SprayDensityBase: 1,
      SprayBias: 1,
      WaterEdgeRadius: 1,
      WaterEdgeAlphaPower: 0,
      WaterEdgeValuePower: 0,
      WaterEdgeBlur: 0,
      WaterEdgeStrength: 1,
      WaterEdgeVividness: 0,
    });
    expect(CLIP_BRUSH_VALUE_COLUMNS).toEqual(Object.keys(CLIP_BRUSH_VALUE_DEFAULTS));
    expect(CLIP_BRUSH_VALUE_COLUMNS).toHaveLength(33);
    // 열의 차례는 CSP가 행에서 읽는 차례다(R1). `toEqual`은 객체 열쇠의 차례를 보지 않으므로 목록을 따로 고정한다.
    expect(CLIP_BRUSH_VALUE_COLUMNS).toEqual([
      "PenRadius",
      "FlowBase",
      "Hardness",
      "IntervalBase",
      "ThicknessBase",
      "RotationBase",
      "RotationInSprayBase",
      "RotationRandom",
      "RotationRandomInSpray",
      "TextureScale",
      "TextureRotate",
      "TextureOffsetX",
      "TextureOffsetY",
      "TextureBrightness",
      "TextureContrast",
      "TextureDensityBase",
      "MixColorBase",
      "MixAlphaBase",
      "ColorExtension",
      "BlurBase",
      "SubColorBase",
      "HueChangeBase",
      "SaturationChangeBase",
      "ValueChangeBase",
      "SpraySizeBase",
      "SprayDensityBase",
      "SprayBias",
      "WaterEdgeRadius",
      "WaterEdgeAlphaPower",
      "WaterEdgeValuePower",
      "WaterEdgeBlur",
      "WaterEdgeStrength",
      "WaterEdgeVividness",
    ]);
    expect([Object.isFrozen(CLIP_BRUSH_VALUE_DEFAULTS), Object.isFrozen(CLIP_BRUSH_VALUE_COLUMNS)]).toEqual([true, true]);
  });

  it("정수 열 22개와 CSP의 기본값(StyleFlag는 0x1C600)", () => {
    expect(CLIP_BRUSH_INTEGER_DEFAULTS).toEqual({
      StyleFlag: 116224,
      AntiAlias: 2,
      MipmapIndexToPlot: 0,
      AutoIntervalType: 2,
      RotationEffector: 0,
      RotationEffectorInSpray: 0,
      PatternStyle: 0,
      CompositeMode: 0,
      DualCompositeMode: 1,
      TexturePattern: 0,
      TextureFlag: 0,
      TextureComposite: 0,
      UseWaterColor: 0,
      WaterColorType: 0,
      BrushColorMixingMode: 0,
      BrushLMSLinearity: 0,
      BlurKind: 0,
      ChangeDrawColorTarget: 1,
      SprayFlag: 0,
      FixedSpray: 0,
      WaterEdgeFlag: 0,
      WaterEdgeStyle: 0,
    });
    expect(CLIP_BRUSH_INTEGER_DEFAULTS.StyleFlag).toBe(0x1c600);
    expect(CLIP_BRUSH_INTEGER_COLUMNS).toEqual(Object.keys(CLIP_BRUSH_INTEGER_DEFAULTS));
    expect(CLIP_BRUSH_INTEGER_COLUMNS).toHaveLength(22);
    // CSP가 행에서 읽는 차례(R1). 실수 열 사이에 끼어 읽히는 정수 열도 이 목록에서는 이 차례로 모인다.
    expect(CLIP_BRUSH_INTEGER_COLUMNS).toEqual([
      "StyleFlag",
      "AntiAlias",
      "MipmapIndexToPlot",
      "AutoIntervalType",
      "RotationEffector",
      "RotationEffectorInSpray",
      "PatternStyle",
      "CompositeMode",
      "DualCompositeMode",
      "TexturePattern",
      "TextureFlag",
      "TextureComposite",
      "UseWaterColor",
      "WaterColorType",
      "BrushColorMixingMode",
      "BrushLMSLinearity",
      "BlurKind",
      "ChangeDrawColorTarget",
      "SprayFlag",
      "FixedSpray",
      "WaterEdgeFlag",
      "WaterEdgeStyle",
    ]);
    expect([Object.isFrozen(CLIP_BRUSH_INTEGER_DEFAULTS), Object.isFrozen(CLIP_BRUSH_INTEGER_COLUMNS)]).toEqual([true, true]);
    // 효과 BLOB 열과 겹치는 이름이 없다(`RotationEffector`는 정수 열이다).
    expect(CLIP_BRUSH_EFFECTOR_COLUMNS.filter((name) => (CLIP_BRUSH_INTEGER_COLUMNS as readonly string[]).includes(name))).toEqual([]);
    // 효과 BLOB 열 15개(R1). 결과 `effectors`의 열쇠도 이 차례다.
    expect(CLIP_BRUSH_EFFECTOR_COLUMNS).toEqual([
      "SizeEffector",
      "OpacityEffector",
      "FlowEffector",
      "IntervalEffector",
      "ThicknessEffector",
      "TextureDensityEffector",
      "MixColorEffector",
      "MixAlphaEffector",
      "BlurEffector",
      "SubColorEffector",
      "SpraySizeEffector",
      "SprayDensityEffector",
      "HueChangeEffector",
      "SaturationChangeEffector",
      "ValueChangeEffector",
    ]);
    expect(Object.isFrozen(CLIP_BRUSH_EFFECTOR_COLUMNS)).toBe(true);
  });

  it("비트 묶음과 행 번호 열 10개만 부호 없는 32비트로 받는다", () => {
    expect(CLIP_BRUSH_INTEGER_COLUMNS.filter(isClipBrushUnsignedColumn)).toEqual([
      "StyleFlag",
      "RotationEffector",
      "RotationEffectorInSpray",
      "PatternStyle",
      "TexturePattern",
      "TextureFlag",
      "UseWaterColor",
      "SprayFlag",
      "FixedSpray",
      "WaterEdgeFlag",
    ]);
  });
});

describe("clipBrushInt32·clipBrushReal", () => {
  it("정수 칸은 64비트 값의 아래 32비트다(누르지 않는다)", () => {
    const both = (cell: Parameters<typeof clipBrushInt32>[0]): (number | null)[] => [clipBrushInt32(cell, true), clipBrushInt32(cell, false)];
    expect(both(BigInt(5))).toEqual([5, 5]);
    expect(both(BigInt(-1))).toEqual([4294967295, -1]);
    expect(both(BigInt(2 ** 31))).toEqual([2147483648, -2147483648]);
    expect(both(BigInt(2 ** 31 - 1))).toEqual([2147483647, 2147483647]);
    expect(both(BigInt(2 ** 32))).toEqual([0, 0]);
    expect(both(BigInt(2 ** 32) + BigInt(7))).toEqual([7, 7]);
    expect(both(BigInt(-(2 ** 32)) + BigInt(13))).toEqual([13, 13]);
    expect(both(BigInt("9223372036854775807"))).toEqual([4294967295, -1]);
    expect(both(BigInt("-9223372036854775808"))).toEqual([0, 0]);
    expect(both(BigInt("9223372032559808517"))).toEqual([5, 5]);
    // 수로 온 정수도 같다(2^53 안쪽은 정확하다).
    expect(both(5)).toEqual([5, 5]);
    expect(both(-1)).toEqual([4294967295, -1]);
    expect(both(2 ** 32 + 7)).toEqual([7, 7]);
    expect(both(2 ** 53 + 2)).toEqual([2, 2]);
    expect(both(-0)).toEqual([0, 0]);
  });

  it("실수 칸은 0 쪽으로 버리고 64비트 범위 밖은 끝값으로 누른 뒤 아래 32비트를 쓴다", () => {
    const both = (cell: number): (number | null)[] => [clipBrushInt32(cell, true), clipBrushInt32(cell, false)];
    expect(both(3.9)).toEqual([3, 3]);
    expect(both(-3.9)).toEqual([4294967293, -3]);
    expect(both(-0.5)).toEqual([0, 0]);
    expect(both(2 ** 32 + 0.5)).toEqual([0, 0]);
    // 2^63 이상은 가장 큰 64비트 정수(아래 32비트가 모두 1), −2^63 이하는 가장 작은 64비트 정수(아래 32비트가 0)다.
    expect(both(2 ** 63)).toEqual([4294967295, -1]);
    expect(both(1e300)).toEqual([4294967295, -1]);
    expect(both(Number.POSITIVE_INFINITY)).toEqual([4294967295, -1]);
    expect(both(-(2 ** 63))).toEqual([0, 0]);
    expect(both(-1e300)).toEqual([0, 0]);
    expect(both(Number.NEGATIVE_INFINITY)).toEqual([0, 0]);
    // 2^63 바로 아래의 실수(2^63 − 1024)는 누르지 않는다: 아래 32비트는 0xFFFFFC00이다.
    expect(both(2 ** 63 - 1024)).toEqual([4294966272, -1024]);
    expect(both(-(2 ** 63) + 1024)).toEqual([1024, 1024]);
  });

  it("수가 아닌 칸은 null이다", () => {
    for (const cell of [null, undefined, "5", "", Uint8Array.of(5), Number.NaN] as const) {
      expect([clipBrushInt32(cell, true), clipBrushInt32(cell, false)]).toEqual([null, null]);
    }
  });

  it("실수는 유한한 수만 받는다", () => {
    expect([clipBrushReal(1.5), clipBrushReal(-0.25), clipBrushReal(0), clipBrushReal(BigInt(3)), clipBrushReal(BigInt("9223372036854775807"))]).toEqual([1.5, -0.25, 0, 3, 2 ** 63]);
    expect(Object.is(clipBrushReal(-0), -0)).toBe(true);
    for (const cell of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN, null, undefined, "1.5", "", Uint8Array.of(1)] as const) {
      expect(clipBrushReal(cell)).toBeNull();
    }
  });
});
