import { describe, expect, it } from "vitest";

import {
  clipVectorFillPolygon,
  clipVectorPolyline,
  clipVectorSegmentCount,
  clipVectorSegmentCurve,
  clipVectorSegmentTangent,
  clipVectorShape,
  isClipVectorPathFinite,
  isInsideClipVectorShape,
  type ClipVectorPosition,
} from "../chunked-sqlite-vector-path";
import { CLIP_VECTOR_POINT_FLAG, type ClipVectorCurve, type ClipVectorObject } from "../chunked-sqlite-vector-types";

type Path = Pick<ClipVectorObject, "curve" | "closed" | "points" | "bounds">;
/** 점 하나: x, y, 플래그(없으면 0). */
type PointSpec = readonly [number, number, number?];

function path(curve: ClipVectorCurve, points: readonly PointSpec[], options: { closed?: boolean; controls?: readonly number[]; bounds?: ClipVectorObject["bounds"] } = {}): Path {
  return {
    curve,
    closed: options.closed ?? false,
    bounds: options.bounds ?? { left: -1000, top: -1000, right: 1000, bottom: 1000 },
    points: {
      count: points.length,
      x: Float64Array.from(points, ([x]) => x),
      y: Float64Array.from(points, ([, y]) => y),
      flags: Uint32Array.from(points, ([, , flags]) => flags ?? 0),
      pressure: new Float32Array(points.length).fill(1),
      controls: options.controls === undefined ? null : Float64Array.from(options.controls),
      details: null,
    },
  };
}

const pairs = (polygon: Float64Array): number[][] => Array.from({ length: polygon.length / 2 }, (_, at) => [polygon[at * 2]!, polygon[at * 2 + 1]!]);
const near = (position: ClipVectorPosition, x: number, y: number): void => {
  expect(position.x).toBeCloseTo(x, 10);
  expect(position.y).toBeCloseTo(y, 10);
};

/** 점에서 꺾은선까지의 가장 짧은 거리. */
function distanceToPolyline(line: { readonly x: ArrayLike<number>; readonly y: ArrayLike<number> }, x: number, y: number): number {
  let best = Infinity;
  for (let at = 1; at < line.x.length; at += 1) {
    const dx = line.x[at]! - line.x[at - 1]!;
    const dy = line.y[at]! - line.y[at - 1]!;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - line.x[at - 1]!) * dx + (y - line.y[at - 1]!) * dy) / length));
    best = Math.min(best, Math.hypot(x - line.x[at - 1]! - t * dx, y - line.y[at - 1]! - t * dy));
  }
  return best;
}

describe("구간의 수와 유한한 좌표", () => {
  it("닫힌 모양은 점 수만큼, 아니면 하나 적게 구간이 있다", () => {
    const three: PointSpec[] = [[0, 0], [10, 0], [10, 10]];
    expect(clipVectorSegmentCount(path("polyline", three))).toBe(2);
    expect(clipVectorSegmentCount(path("polyline", three, { closed: true }))).toBe(3);
    expect(clipVectorSegmentCount(path("polyline", [[0, 0]]))).toBe(0);
    expect(clipVectorSegmentCount(path("polyline", [[0, 0]], { closed: true }))).toBe(1);
    expect(clipVectorSegmentCount(path("spline", []))).toBe(0);
  });

  it("점과 조종점이 모두 유한해야 유한한 길이다", () => {
    expect(isClipVectorPathFinite(path("polyline", [[0, 0], [1, 1]]))).toBe(true);
    expect(isClipVectorPathFinite(path("polyline", [[0, 0], [Number.NaN, 1]]))).toBe(false);
    expect(isClipVectorPathFinite(path("polyline", [[0, 0], [1, Infinity]]))).toBe(false);
    expect(isClipVectorPathFinite(path("quadratic-bezier", [[0, 0], [1, 1]], { controls: [0, 1, 2, 3] }))).toBe(true);
    expect(isClipVectorPathFinite(path("quadratic-bezier", [[0, 0], [1, 1]], { controls: [0, 1, 2, -Infinity] }))).toBe(false);
  });
});

describe("구간의 좌표 식", () => {
  it("꺾은선은 두 점을 곧게 잇는다", () => {
    const line = path("polyline", [[2, 3], [12, 23], [0, 0]]);
    near(clipVectorSegmentCurve(line, 0)(0.25), 4.5, 8);
    near(clipVectorSegmentCurve(line, 1)(1), 0, 0);
  });

  it("2차 베지에는 점마다 조종점 하나를 쓰고, 닫는 구간은 마지막 점의 조종점을 쓴다", () => {
    const curve = path("quadratic-bezier", [[0, 0], [8, 0], [8, 8]], { closed: true, controls: [4, 8, 16, 4, -4, -4] });
    near(clipVectorSegmentCurve(curve, 0)(0.5), 4, 4);
    near(clipVectorSegmentCurve(curve, 1)(0.25), 8 * 0.5625 + 16 * 0.375 + 8 * 0.0625, 4 * 0.375 + 8 * 0.0625);
    near(clipVectorSegmentCurve(curve, 2)(0.5), 0, 0);
    near(clipVectorSegmentCurve(curve, 2)(1), 0, 0);
  });

  it("3차 베지에는 점마다 조종점 둘을 쓴다", () => {
    const curve = path("cubic-bezier", [[0, 0], [8, 8], [0, 16]], { controls: [0, 8, 16, 0, 1, 2, 3, 4, 9, 9, 9, 9] });
    near(clipVectorSegmentCurve(curve, 0)(0.5), (3 * 0 + 3 * 16 + 8) / 8, (3 * 8 + 3 * 0 + 8) / 8);
    // t = 0.25의 가중치는 27, 27, 9, 1(÷ 64)이다.
    near(clipVectorSegmentCurve(curve, 1)(0.25), (27 * 8 + 27 * 1 + 9 * 3 + 0) / 64, (27 * 8 + 27 * 2 + 9 * 4 + 16) / 64);
  });

  it("조종점이 없으면 곡선 종류와 상관없이 곧게 잇는다", () => {
    near(clipVectorSegmentCurve(path("quadratic-bezier", [[0, 0], [10, 20]]), 0)(0.5), 5, 10);
    near(clipVectorSegmentCurve(path("cubic-bezier", [[0, 0], [10, 20]]), 0)(0.1), 1, 2);
  });
});

describe("스플라인 구간", () => {
  /** 8px마다 놓인 여섯 점 가운데 하나만 y = 1이면 y × 99가 그 점의 가중치다(당기기는 10px부터라 일어나지 않는다). */
  const weights = (t: number): number[] =>
    Array.from({ length: 6 }, (_, one) => {
      const points = Array.from({ length: 6 }, (_, at): PointSpec => [at * 8, at === one ? 1 : 0]);
      return clipVectorSegmentCurve(path("spline", points), 2)(t).y * 99;
    });

  it("여섯 점의 가중치로 자리를 정한다", () => {
    const expected: readonly (readonly [number, readonly number[]])[] = [
      [0, [0, 0, 99, 0, 0, 0]],
      [0.25, [1.625, -11, 88.75, 23, -4, 0.625]],
      [0.5, [1.5, -10, 58, 58, -10, 1.5]],
      [0.75, [0.625, -4, 23, 88.75, -11, 1.625]],
      [1, [0, 0, 0, 99, 0, 0]],
    ];
    for (const [t, row] of expected) {
      weights(t).forEach((weight, at) => {
        expect(weight).toBeCloseTo(row[at]!, 10);
      });
    }
  });

  it("같은 간격으로 곧게 놓인 점은 곧고, 가운데 자리는 가운데다", () => {
    const curve = clipVectorSegmentCurve(path("spline", Array.from({ length: 6 }, (_, at): PointSpec => [at * 8, at * 4])), 2);
    near(curve(0.5), 20, 10);
    const quarter = curve(0.25);
    expect(quarter.y).toBeCloseTo(quarter.x / 2, 10);
  });

  it("없는 이웃과 모서리 점 너머의 이웃 자리에는 그 점 자신을 쓴다", () => {
    const points: readonly PointSpec[] = [[0, 0], [8, 0], [16, 1], [24, 0], [32, 0], [40, 0]];
    const flagged = (at: number, flag: number): PointSpec[] => points.map(([x, y], index) => (index === at ? [x, y, flag] : [x, y]));
    const middle = (spec: readonly PointSpec[], segment = 2): number => clipVectorSegmentCurve(path("spline", spec), segment)(0.5).x * 99;
    const sum = (xs: readonly number[]): number => [1.5, -10, 58, 58, -10, 1.5].reduce((total, weight, at) => total + weight * xs[at]!, 0);
    expect(middle(points)).toBeCloseTo(sum([0, 8, 16, 24, 32, 40]), 9);
    // 시작 점이 모서리: 앞의 두 자리가 시작 점이다.
    expect(middle(flagged(2, CLIP_VECTOR_POINT_FLAG.corner))).toBeCloseTo(sum([16, 16, 16, 24, 32, 40]), 9);
    // 끝 점이 모서리: 뒤의 두 자리가 끝 점이다.
    expect(middle(flagged(3, CLIP_VECTOR_POINT_FLAG.corner))).toBeCloseTo(sum([0, 8, 16, 24, 24, 24]), 9);
    // 바로 앞(뒤) 점이 모서리: 그 너머 자리만 그 점이다.
    expect(middle(flagged(1, CLIP_VECTOR_POINT_FLAG.corner))).toBeCloseTo(sum([8, 8, 16, 24, 32, 40]), 9);
    expect(middle(flagged(4, CLIP_VECTOR_POINT_FLAG.corner))).toBeCloseTo(sum([0, 8, 16, 24, 32, 32]), 9);
    // 더 먼 점의 모서리와 모서리 연장(0x2)은 곡선을 끊지 않는다.
    expect(middle(flagged(0, CLIP_VECTOR_POINT_FLAG.corner))).toBeCloseTo(sum([0, 8, 16, 24, 32, 40]), 9);
    expect(middle(flagged(2, CLIP_VECTOR_POINT_FLAG.cornerExtension))).toBeCloseTo(sum([0, 8, 16, 24, 32, 40]), 9);
    // 열린 획의 처음과 끝 구간에는 이웃이 없다.
    expect(middle(points, 0)).toBeCloseTo(sum([0, 0, 0, 8, 16, 24]), 9);
    expect(middle(points, 1)).toBeCloseTo(sum([0, 0, 8, 16, 24, 32]), 9);
    expect(middle(points, 3)).toBeCloseTo(sum([8, 16, 24, 32, 40, 40]), 9);
    expect(middle(points, 4)).toBeCloseTo(sum([16, 24, 32, 40, 40, 40]), 9);
  });

  it("닫힌 모양은 처음과 끝을 돌아 이웃을 찾는다", () => {
    const points: readonly PointSpec[] = [[0, 0], [8, 0], [8, 8], [0, 8]];
    const closed = path("spline", points, { closed: true });
    const mixed = (order: readonly number[]): [number, number] => {
      const weight = [1.5, -10, 58, 58, -10, 1.5];
      return [order.reduce((total, at, index) => total + weight[index]! * points[at]![0], 0) / 99, order.reduce((total, at, index) => total + weight[index]! * points[at]![1], 0) / 99];
    };
    near(clipVectorSegmentCurve(closed, 0)(0.5), ...mixed([2, 3, 0, 1, 2, 3]));
    near(clipVectorSegmentCurve(closed, 3)(0.5), ...mixed([1, 2, 3, 0, 1, 2]));
    // 열린 모양에서는 돌지 않는다.
    near(clipVectorSegmentCurve(path("spline", points), 0)(0.5), ...mixed([0, 0, 0, 1, 2, 3]));
  });

  it("먼 이웃은 구간 길이의 2.5배와 10px 가운데 큰 거리로 당긴다", () => {
    /** 앞 점이 시작 점에서 `distance`만큼 떨어져 있을 때, 식에 든 앞 점까지의 거리. */
    const pulled = (distance: number, length: number): number => {
      const points: PointSpec[] = [[-distance, 0, CLIP_VECTOR_POINT_FLAG.corner], [0, 0], [length, 0, CLIP_VECTOR_POINT_FLAG.corner]];
      // 앞의 앞 자리도 당긴 앞 점이다(앞 점이 모서리). t = 0.5에서 앞 두 자리의 가중치 합은 -8.5, 구간 끝 쪽 셋의 합은 49.5다.
      const x = clipVectorSegmentCurve(path("spline", points), 1)(0.5).x * 99;
      return (x - 49.5 * length) / 8.5;
    };
    expect(pulled(9.5, 1)).toBeCloseTo(9.5, 9);
    expect(pulled(30, 1)).toBeCloseTo(10, 9);
    expect(pulled(30, 4)).toBeCloseTo(10, 9);
    expect(pulled(30, 6)).toBeCloseTo(15, 9);
    expect(pulled(30, 11.9)).toBeCloseTo(29.75, 9);
    expect(pulled(30, 12.1)).toBeCloseTo(30, 9);
    expect(pulled(30, 0)).toBeCloseTo(10, 9);
  });

  it("바깥 이웃은 당긴 안쪽 이웃을 기준으로 당기고, 뒤쪽도 같다", () => {
    // 앞 점은 (0, 0)에서 100px 왼쪽 → 10px로 당겨진다. 앞의 앞 점은 당긴 앞 점(-10, 0)에서 잰다: 그 구간 길이는 10이라 25px로 당겨진다.
    const points: PointSpec[] = [[-10, 300], [-100, 0], [0, 0], [2, 0], [102, 0], [12, -300]];
    const middle = clipVectorSegmentCurve(path("spline", points), 2)(0.5);
    expect(middle.y * 99).toBeCloseTo(1.5 * 25 + 1.5 * -25, 9);
    expect(middle.x * 99).toBeCloseTo(1.5 * -10 + -10 * -10 + 58 * 0 + 58 * 2 + -10 * 12 + 1.5 * 12, 9);
    // 앞쪽만 있으면 y가 그대로 드러난다.
    const front = clipVectorSegmentCurve(path("spline", points.slice(0, 4)), 2)(0.5);
    expect(front.y * 99).toBeCloseTo(37.5, 9);
    const back = clipVectorSegmentCurve(path("spline", points.slice(2)), 0)(0.5);
    expect(back.y * 99).toBeCloseTo(-37.5, 9);
  });

  it("점의 차례를 뒤집으면 같은 곡선을 거꾸로 지난다", () => {
    const points: PointSpec[] = [[0, 0], [30, 5], [36, 40], [90, 44], [92, 10], [140, 0]];
    const forward = path("spline", points);
    const backward = path("spline", [...points].reverse());
    for (const segment of [0, 1, 2, 3, 4]) {
      for (const t of [0.1, 0.35, 0.5, 0.8]) {
        const position = clipVectorSegmentCurve(forward, segment)(t);
        near(clipVectorSegmentCurve(backward, 4 - segment)(1 - t), position.x, position.y);
      }
    }
  });
});

describe("구간의 방향", () => {
  const curved: readonly (readonly [string, Path, number])[] = [
    ["2차 베지에", path("quadratic-bezier", [[0, 0], [100, 20]], { controls: [40, 90, 0, 0] }), 0],
    ["3차 베지에", path("cubic-bezier", [[0, 0], [100, 20]], { controls: [10, 90, 70, -60, 0, 0, 0, 0] }), 0],
    ["스플라인의 첫 구간", path("spline", [[0, 0], [40, 50], [90, 10], [120, 70]]), 0],
    ["스플라인의 가운데 구간", path("spline", [[0, 0], [40, 50], [90, 10], [120, 70]]), 1],
    ["닫힌 스플라인의 닫는 구간", path("spline", [[0, 0], [40, 50], [90, 10], [120, 70]], { closed: true }), 3],
  ];

  it.each(curved)("%s: 곡선을 따라 나아가는 방향이다", (_name, object, segment) => {
    const curve = clipVectorSegmentCurve(object, segment);
    const tangent = clipVectorSegmentTangent(object, segment);
    for (const t of [0.05, 0.2, 0.45, 0.55, 0.8, 0.95]) {
      const [before, after] = [curve(t - 1e-4), curve(t + 1e-4)];
      const expected = Math.atan2(after.y - before.y, after.x - before.x);
      const { x, y } = tangent(t);
      expect(Math.cos(Math.atan2(y, x) - expected)).toBeGreaterThan(1 - 1e-10);
    }
  });

  it("꺾은선과 조종점이 없는 곡선은 두 점을 잇는 방향이다", () => {
    const points: PointSpec[] = [[0, 0], [30, 40]];
    for (const curve of ["polyline", "quadratic-bezier", "cubic-bezier"] as const) expect(clipVectorSegmentTangent(path(curve, points), 0)(0.3)).toEqual({ x: 30, y: 40 });
    expect(clipVectorSegmentTangent(path("polyline", [[0, 0], [30, 40]], { closed: true }), 1)(0.3)).toEqual({ x: -30, y: -40 });
  });

  it("접선이 없는 자리에서는 두 끝 점을 잇는 방향이다", () => {
    // 조종점이 시작점과 겹치면 시작에서 접선의 길이가 0이다.
    const held = path("quadratic-bezier", [[0, 0], [30, 40]], { controls: [0, 0, 0, 0] });
    expect(clipVectorSegmentTangent(held, 0)(0)).toEqual({ x: 30, y: 40 });
    const later = clipVectorSegmentTangent(held, 0)(0.5);
    expect(later.y / later.x).toBeCloseTo(4 / 3, 12);
  });
});

describe("안쪽을 채우는 다각형", () => {
  it("꺾은선은 점만 넣고, 닫힌 모양은 첫 점을 한 번 더 넣는다", () => {
    const points: PointSpec[] = [[0, 0], [100, 0], [100, 50]];
    expect(pairs(clipVectorFillPolygon(path("polyline", points)))).toEqual([[0, 0], [100, 0], [100, 50]]);
    expect(pairs(clipVectorFillPolygon(path("polyline", points, { closed: true })))).toEqual([[0, 0], [100, 0], [100, 50], [0, 0]]);
    expect(clipVectorFillPolygon(path("spline", [], { closed: true }))).toHaveLength(0);
    expect(pairs(clipVectorFillPolygon(path("spline", [[5, 6]])))).toEqual([[5, 6]]);
  });

  /** 곧은 2차 베지에(조종점이 가운데)의 다각형 꼭짓점 수. 현 길이 합이 곧 `length`다. */
  const vertices = (length: number): number =>
    clipVectorFillPolygon(path("quadratic-bezier", [[0, 0], [length, 0]], { controls: [length / 2, 0, 0, 0] })).length / 2;

  it("곡선 구간은 길이 4px마다 한 조각이고, 4조각에서 255조각까지다", () => {
    expect(vertices(1)).toBe(5);
    expect(vertices(19.9)).toBe(5);
    expect(vertices(20.1)).toBe(6);
    expect(vertices(400.1)).toBe(101);
    expect(vertices(1019)).toBe(255);
    expect(vertices(1020.1)).toBe(256);
    expect(vertices(50_000)).toBe(256);
  });

  it("몫이 32비트 정수에 담기지 않으면 4조각이다", () => {
    expect(vertices(2 ** 33 - 8)).toBe(256);
    expect(vertices(2 ** 33 + 8)).toBe(5);
    expect(vertices(Infinity)).toBe(5);
    expect(vertices(Number.NaN)).toBe(5);
  });

  it("t는 1 ÷ 조각 수를 더해 가며 정한다", () => {
    const curve = path("quadratic-bezier", [[0, 0], [40.1, 0]], { controls: [20, 3, 0, 0] });
    const polygon = pairs(clipVectorFillPolygon(curve));
    expect(polygon).toHaveLength(11);
    const at = clipVectorSegmentCurve(curve, 0);
    let t = 0;
    for (let piece = 1; piece < 10; piece += 1) {
      t += 1 / 10;
      const position = at(t);
      expect(polygon[piece]).toEqual([position.x, position.y]);
    }
    expect(polygon[10]).toEqual([40.1, 0]);
  });

  it("꼭짓점 한도를 넘으면 null이고, 한도까지는 그대로다", () => {
    const line: PointSpec[] = [[0, 0], [10, 0], [10, 10]];
    expect(clipVectorFillPolygon(path("polyline", line), 3)).toHaveLength(6);
    expect(clipVectorFillPolygon(path("polyline", line), 2)).toBeNull();
    // 닫힌 모양은 첫 점을 한 번 더 세고, 곡선은 안쪽 자리까지 센다.
    expect(clipVectorFillPolygon(path("polyline", line, { closed: true }), 4)).toHaveLength(8);
    expect(clipVectorFillPolygon(path("polyline", line, { closed: true }), 3)).toBeNull();
    const curve = path("quadratic-bezier", [[0, 0], [16, 0]], { controls: [8, 1, 0, 0] });
    expect(clipVectorFillPolygon(curve, 5)).toHaveLength(10);
    expect(clipVectorFillPolygon(curve, 4)).toBeNull();
    expect(clipVectorFillPolygon(path("polyline", []), 0)).toHaveLength(0);
  });

  it("닫힌 모양은 마지막 점에서 첫 점으로도 곡선을 넣고, 아니면 마지막 점에서 끝난다", () => {
    const controls = [10, 10, 30, 10, 20, -10];
    const points: PointSpec[] = [[0, 0], [20, 0], [40, 0]];
    const closed = pairs(clipVectorFillPolygon(path("quadratic-bezier", points, { closed: true, controls })));
    const open = pairs(clipVectorFillPolygon(path("quadratic-bezier", points, { controls })));
    expect(open.at(-1)).toEqual([40, 0]);
    expect(closed.slice(0, open.length)).toEqual(open);
    expect(closed.at(-1)).toEqual([0, 0]);
    // 닫는 구간의 안쪽 자리는 셋째 점의 조종점 쪽으로 휜다.
    const closing = closed.slice(open.length, -1);
    expect(closing.length).toBeGreaterThan(3);
    expect(closing.every(([, y]) => y! < 0)).toBe(true);
  });
});

describe("선을 옮기는 꺾은선", () => {
  it("꺾은선은 점마다 꼭짓점 하나이고, 자리는 구간 번호와 t로 적는다", () => {
    const line = clipVectorPolyline(path("polyline", [[0, 0], [10, 0], [10, 10]]), 0.1);
    expect([...line.x]).toEqual([0, 10, 10]);
    expect([...line.y]).toEqual([0, 0, 10]);
    expect([...line.segment]).toEqual([0, 1, 1]);
    expect([...line.t]).toEqual([0, 0, 1]);
    const closed = clipVectorPolyline(path("polyline", [[0, 0], [10, 0], [10, 10]], { closed: true }), 0.1);
    expect([...closed.x]).toEqual([0, 10, 10, 0]);
    expect([...closed.y]).toEqual([0, 0, 10, 0]);
    expect([...closed.segment]).toEqual([0, 1, 2, 2]);
    expect([...closed.t]).toEqual([0, 0, 0, 1]);
  });

  it("점이 없으면 비고, 하나면 꼭짓점 하나다", () => {
    expect(clipVectorPolyline(path("spline", []), 0.1).x).toHaveLength(0);
    const one = clipVectorPolyline(path("spline", [[3, 4]]), 0.1);
    expect([[...one.x], [...one.y], [...one.segment], [...one.t]]).toEqual([[3], [4], [0], [0]]);
  });

  it("곧은 곡선은 나누지 않는다", () => {
    const line = clipVectorPolyline(path("quadratic-bezier", [[0, 0], [100, 40]], { controls: [50, 20, 0, 0] }), 0.1);
    expect([...line.x]).toEqual([0, 100]);
    expect([...line.t]).toEqual([0, 1]);
  });

  const curves: readonly (readonly [string, Path])[] = [
    ["2차 베지에", path("quadratic-bezier", [[0, 0], [120, 10]], { controls: [40, 160, 0, 0] })],
    ["3차 베지에", path("cubic-bezier", [[0, 0], [120, 10]], { controls: [0, 200, 150, -180, 0, 0, 0, 0] })],
    ["스플라인", path("spline", [[0, 0], [60, 5], [70, 60], [10, 50]], { closed: true })],
  ];
  for (const [name, curve] of curves) {
    it(`${name}: 곡선에서 허용 거리보다 멀어지지 않고, 넉넉할수록 덜 나눈다`, () => {
      const counts = [2, 0.5, 0.1, 0.02].map((tolerance) => {
        const line = clipVectorPolyline(curve, tolerance);
        let worst = 0;
        for (let segment = 0; segment < clipVectorSegmentCount(curve); segment += 1) {
          const at = clipVectorSegmentCurve(curve, segment);
          for (let step = 0; step <= 400; step += 1) {
            const position = at(step / 400);
            worst = Math.max(worst, distanceToPolyline(line, position.x, position.y));
          }
        }
        expect(worst).toBeLessThanOrEqual(tolerance);
        // 지나치게 잘게 나누지도 않는다.
        expect(worst).toBeGreaterThan(tolerance / 6);
        return line.x.length;
      });
      expect(counts).toEqual([...counts].sort((a, b) => a - b));
      expect(counts[3]!).toBeGreaterThan(counts[0]! * 2);
    });
  }

  it("꼭짓점은 적힌 구간과 t의 자리에 있고, t는 구간 안에서 늘어난다", () => {
    for (const [, curve] of curves) {
      const line = clipVectorPolyline(curve, 0.1);
      expect(line.y).toHaveLength(line.x.length);
      expect(line.segment).toHaveLength(line.x.length);
      expect(line.t).toHaveLength(line.x.length);
      for (let at = 0; at < line.x.length; at += 1) {
        const position = clipVectorSegmentCurve(curve, line.segment[at]!)(line.t[at]!);
        near(position, line.x[at]!, line.y[at]!);
        if (at === 0) continue;
        const before = line.segment[at - 1]! + line.t[at - 1]!;
        expect(line.segment[at]! + line.t[at]!).toBeGreaterThan(before);
      }
      expect(line.segment.at(-1)).toBe(clipVectorSegmentCount(curve) - 1);
      expect(line.t.at(-1)).toBe(1);
    }
  });

  it("꼭짓점 한도를 넘으면 null이고, 한도까지는 그대로다", () => {
    const line: PointSpec[] = [[0, 0], [10, 0], [10, 10]];
    expect(clipVectorPolyline(path("polyline", line), 0.1, 3)?.x).toHaveLength(3);
    expect(clipVectorPolyline(path("polyline", line), 0.1, 2)).toBeNull();
    expect(clipVectorPolyline(path("polyline", line, { closed: true }), 0.1, 4)?.x).toHaveLength(4);
    expect(clipVectorPolyline(path("polyline", line, { closed: true }), 0.1, 3)).toBeNull();
    const curve = path("quadratic-bezier", [[0, 0], [100, 0]], { controls: [50, 60, 0, 0] });
    const size = clipVectorPolyline(curve, 0.1).x.length;
    expect(size).toBeGreaterThan(4);
    expect(clipVectorPolyline(curve, 0.1, size)?.x).toHaveLength(size);
    expect(clipVectorPolyline(curve, 0.1, size - 1)).toBeNull();
    expect(clipVectorPolyline(path("polyline", []), 0.1, 0)?.x).toHaveLength(0);
  });

  it("구간의 절반마다 128조각을 넘기지 않는다", () => {
    const huge = path("quadratic-bezier", [[0, 0], [1e7, 0]], { controls: [0, 1e7, 0, 0] });
    expect(clipVectorPolyline(huge, 0.001).x).toHaveLength(257);
    const broken = path("quadratic-bezier", [[0, 0], [10, 0]], { controls: [Number.NaN, 5, 0, 0] });
    expect(clipVectorPolyline(broken, 0.1).x).toHaveLength(257);
  });
});

describe("닫힌 모양의 안쪽 판정", () => {
  it("닫힌 모양이 아니면 안쪽이 없다", () => {
    const points: PointSpec[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(clipVectorShape(path("polyline", points), 0.1)).toBeNull();
    expect(clipVectorShape(path("polyline", points, { closed: true }), 0.1)).not.toBeNull();
  });

  it("외접 사각형은 왼쪽·위를 포함하고 오른쪽·아래를 포함하지 않는다", () => {
    const square = path("polyline", [[-10, -10], [30, -10], [30, 30], [-10, 30]], { closed: true, bounds: { left: 0, top: 2, right: 20, bottom: 12 } });
    const shape = clipVectorShape(square, 0.1)!;
    expect(isInsideClipVectorShape(shape, 0, 2)).toBe(true);
    expect(isInsideClipVectorShape(shape, 19.9, 11.9)).toBe(true);
    expect(isInsideClipVectorShape(shape, -0.1, 5)).toBe(false);
    expect(isInsideClipVectorShape(shape, 20, 5)).toBe(false);
    expect(isInsideClipVectorShape(shape, 5, 1.9)).toBe(false);
    expect(isInsideClipVectorShape(shape, 5, 12)).toBe(false);
    expect(isInsideClipVectorShape(shape, Number.NaN, 5)).toBe(false);
  });

  it("둘레를 가로지른 횟수가 홀수면 안쪽이다(겹쳐 감은 곳은 바깥이다)", () => {
    // 바깥 사각형과 안쪽 사각형을 한 획으로 이어 두 번 감는다.
    const ring = path("polyline", [[0, 0], [30, 0], [30, 30], [0, 30], [0, 0], [10, 10], [20, 10], [20, 20], [10, 20], [10, 10]], { closed: true });
    const shape = clipVectorShape(ring, 0.1)!;
    expect(isInsideClipVectorShape(shape, 5, 15)).toBe(true);
    expect(isInsideClipVectorShape(shape, 25, 15)).toBe(true);
    expect(isInsideClipVectorShape(shape, 15, 15)).toBe(false);
    expect(isInsideClipVectorShape(shape, 40, 15)).toBe(false);
  });

  it("곡선으로 닫는 구간까지 둘레로 본다", () => {
    const petal = path("quadratic-bezier", [[0, 0], [100, 0]], { closed: true, controls: [50, 60, 50, -60] });
    const shape = clipVectorShape(petal, 0.05)!;
    expect(isInsideClipVectorShape(shape, 50, 29)).toBe(true);
    expect(isInsideClipVectorShape(shape, 50, 31)).toBe(false);
    expect(isInsideClipVectorShape(shape, 50, -29)).toBe(true);
    expect(isInsideClipVectorShape(shape, 50, -31)).toBe(false);
  });
});
