import { describe, expect, it } from "vitest";
import type { ClipVectorStrokeLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3 } from "../brush/studio-ink-pressure-model";
import { clipInkDrawFields, clipInkStroke, simplifyClipInk, type ClipInk } from "./clip-ink";
import { planStudioPerfectFreehandRender, resolveStudioOutlineStrokeContract } from "./outline-stroke-contract";

const PLACE = { scale: 1, offsetX: 0, offsetY: 0 };

/** 가로로 10px마다 꼭짓점이 있는 선. */
function lineOf(radius: readonly number[], density: readonly number[] = radius.map(() => 1)): ClipVectorStrokeLine {
  return { x: Float64Array.from(radius, (_value, index) => index * 10), y: new Float64Array(radius.length), radius: Float64Array.from(radius), density: Float64Array.from(density) };
}

const inkOf = (vertices: readonly (readonly [number, number, number])[]): ClipInk => ({
  x: vertices.map(([x]) => x),
  y: vertices.map(([, y]) => y),
  radius: vertices.map(([, , radius]) => radius),
});
const rows = ({ x, y, radius }: ClipInk): number[][] => x.map((value, index) => [value, y[index]!, radius[index]!]);

/** 칠한 양: 폭 × 진하기를 길이로 더한 것. */
function paint(ink: ClipInk, density: number): number {
  let sum = 0;
  for (let index = 1; index < ink.x.length; index += 1) {
    sum += Math.hypot(ink.x[index]! - ink.x[index - 1]!, ink.y[index]! - ink.y[index - 1]!) * (ink.radius[index]! + ink.radius[index - 1]!) * density;
  }
  return sum;
}

describe("clipInkStroke", () => {
  it("레이어 오프셋을 더한 다음 페이지 배율로 줄인다", () => {
    const stroke = clipInkStroke(lineOf([4, 2]), { scale: 0.5, offsetX: 6, offsetY: -8 });
    expect(rows(stroke!.ink)).toEqual([[3, -4, 2], [8, -4, 1]]);
    expect(stroke!.density).toBe(1);
  });

  it("거의 다 채운 선은 불투명하게 본다", () => {
    expect(clipInkStroke(lineOf([4, 4], [0.95, 0.96]), PLACE)!.density).toBe(1);
    expect(clipInkStroke(lineOf([4, 4], [0.94, 0.94]), PLACE)!.density).toBeCloseTo(0.94, 6);
  });

  it("진하기가 다르면 칠한 양으로 무게를 준 평균을 쓴다", () => {
    // 넓이가 같은 두 구간: 진하기 0.8인 쪽이 칠한 양도 네 배라 평균은 (0.8² + 0.2²) ÷ (0.8 + 0.2)이다.
    const line: ClipVectorStrokeLine = { x: Float64Array.of(0, 10, 10, 20), y: new Float64Array(4), radius: Float64Array.of(3, 3, 3, 3), density: Float64Array.of(0.8, 0.8, 0.2, 0.2) };
    expect(clipInkStroke(line, PLACE)!.density).toBeCloseTo(0.68, 6);
  });

  it("점 하나는 그 점의 진하기다", () => {
    expect(clipInkStroke(lineOf([3], [0.4]), PLACE)!.density).toBeCloseTo(0.4, 6);
  });

  it("가는 선은 진하기의 차이를 폭으로 바꿔 칠하는 양을 지킨다", () => {
    const line = lineOf([0.5, 0.5, 0.5, 0.5], [0.9, 0.9, 0.3, 0.3]);
    const { ink, density } = clipInkStroke(line, PLACE)!;
    expect(ink.radius[0]! / ink.radius[3]!).toBeCloseTo(3, 6);
    const before = paint(inkOf([[0, 0, 0.5 * 0.9], [10, 0, 0.5 * 0.9], [20, 0, 0.5 * 0.3], [30, 0, 0.5 * 0.3]]), 1);
    expect(paint(ink, density)).toBeCloseTo(before, 6);
  });

  it("굵은 선은 폭을 바꾸지 않고, 사이의 굵기에서는 조금만 바꾼다", () => {
    expect(clipInkStroke(lineOf([2, 2], [0.9, 0.3]), PLACE)!.ink.radius).toEqual([2, 2]);
    // 굵기 2.75는 1.5와 4의 가운데라 배율의 제곱근만큼 바꾼다.
    const { ink, density } = clipInkStroke(lineOf([1.375, 1.375], [0.9, 0.3]), PLACE)!;
    expect(ink.radius[0]).toBeCloseTo(1.375 * Math.sqrt(0.9 / density), 9);
    expect(ink.radius[1]).toBeCloseTo(1.375 * Math.sqrt(0.3 / density), 9);
  });

  it("보이지 않는 선은 null이다", () => {
    expect(clipInkStroke(lineOf([0, 0]), PLACE)).toBeNull();
    expect(clipInkStroke(lineOf([5, 5], [0, 0]), PLACE)).toBeNull();
    expect(clipInkStroke(lineOf([0.019, 0.019]), PLACE)).toBeNull();
    expect(clipInkStroke(lineOf([0.021, 0]), PLACE)).not.toBeNull();
  });
});

describe("simplifyClipInk", () => {
  it("곧은 선에서 폭이 곧게 변하는 꼭짓점은 뺀다", () => {
    const ink = inkOf(Array.from({ length: 11 }, (_value, index) => [index, index * 2, 1 + index / 10] as const));
    expect(rows(simplifyClipInk(ink))).toEqual([[0, 0, 1], [10, 20, 2]]);
  });

  it("자리가 0.05px 넘게 벗어난 꼭짓점은 남긴다", () => {
    expect(simplifyClipInk(inkOf([[0, 0, 1], [5, 0.04, 1], [10, 0, 1]])).x).toEqual([0, 10]);
    expect(simplifyClipInk(inkOf([[0, 0, 1], [5, 0.06, 1], [10, 0, 1]])).x).toEqual([0, 5, 10]);
  });

  it("폭이 벗어난 꼭짓점은 남긴다. 허용하는 차이는 폭의 5%이고 0.01~0.05px로 제한한다", () => {
    const bump = (radius: number, by: number): number => simplifyClipInk(inkOf([[0, 0, radius], [5, 0, radius + by], [10, 0, radius]])).x.length;
    expect([bump(0.5, 0.02), bump(0.5, 0.03)]).toEqual([2, 3]);
    expect([bump(5, 0.045), bump(5, 0.055)]).toEqual([2, 3]);
    expect([bump(0.05, 0.009), bump(0.05, 0.012)]).toEqual([2, 3]);
  });

  it("한자리에서 폭이 바뀌는 두 꼭짓점과 닫힌 둘레의 끝을 지킨다", () => {
    const jump = inkOf([[0, 0, 1], [5, 0, 1], [5, 0, 3], [10, 0, 3]]);
    expect(rows(simplifyClipInk(jump))).toEqual(rows(jump));
    const loop = inkOf([[0, 0, 1], [10, 0, 1], [10, 10, 1], [0, 10, 1], [0, 0, 1]]);
    expect(rows(simplifyClipInk(loop))).toEqual(rows(loop));
  });

  it("1,024꼭짓점마다 끊어 줄여, 긴 선도 양 끝과 끊은 자리를 지킨다", () => {
    const ink = inkOf(Array.from({ length: 2_500 }, (_value, index) => [index, 0, 1] as const));
    expect(simplifyClipInk(ink).x).toEqual([0, 1024, 2048, 2499]);
  });

  it("줄인 선은 원래 꼭짓점 모두에서 0.05px 안에 있다", () => {
    const ink = inkOf(Array.from({ length: 400 }, (_value, index) => [index / 4, 20 * Math.sin(index / 40), 1 + 0.8 * Math.sin(index / 25)] as const));
    const simple = simplifyClipInk(ink);
    expect(simple.x.length).toBeLessThan(120);
    ink.x.forEach((x, index) => {
      const at = simple.x.findIndex((value, next) => next > 0 && value >= x);
      const share = (x - simple.x[at - 1]!) / (simple.x[at]! - simple.x[at - 1]!);
      expect(Math.abs(simple.y[at - 1]! + (simple.y[at]! - simple.y[at - 1]!) * share - ink.y[index]!)).toBeLessThan(0.08);
      expect(Math.abs(simple.radius[at - 1]! + (simple.radius[at]! - simple.radius[at - 1]!) * share - ink.radius[index]!)).toBeLessThan(0.08);
    });
  });
});

describe("clipInkDrawFields", () => {
  it("가장 굵은 자리를 획의 굵기로, 나머지는 필압으로 적는다", () => {
    expect(clipInkDrawFields(inkOf([[0, 1, 3], [10, 1, 1.5], [20, 1.004, 0]]))).toMatchObject({
      type: "draw",
      mode: "pen",
      points: [0, 1, 10, 1, 20, 1],
      strokeWidth: 6,
      pressures: [1, 0.5, 0],
      pressureModel: STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3,
    });
  });

  it("1px보다 가는 선은 굵기 1에 필압을 낮춰 적는다", () => {
    expect(clipInkDrawFields(inkOf([[0, 0, 0.2], [10, 0, 0.1]]))).toMatchObject({ strokeWidth: 1, pressures: [0.4, 0.2] });
  });

  it("굵기를 0.01 단위로 올려 적어도 필압은 1을 넘지 않는다", () => {
    const { strokeWidth, pressures } = clipInkDrawFields(inkOf([[0, 0, 1.2345], [10, 0, 1.2345]]));
    expect(strokeWidth).toBe(2.47);
    expect(pressures).toEqual([0.9996, 0.9996]);
  });

  it("같은 꼭짓점은 한 번만 적고, 한자리에서 폭이 바뀌면 0.01px 비켜 적는다", () => {
    expect(clipInkDrawFields(inkOf([[0, 0, 2], [5, 0, 2], [5.001, 0, 2], [5, 0, 1], [9, 0, 1]]))).toMatchObject({ points: [0, 0, 5, 0, 5.01, 0, 9, 0], pressures: [1, 1, 0.5, 0.5] });
  });

  it("점 하나는 같은 자리의 두 점으로 적는다", () => {
    expect(clipInkDrawFields(inkOf([[4, 5, 3]]))).toMatchObject({ points: [4, 5, 4, 5], pressures: [1, 1] });
  });

  it("Studio가 받아들이는 윤곽 규약이고, 그린 윤곽의 폭이 선의 폭과 같다", () => {
    const { points, pressures, strokeWidth, outlineStroke } = clipInkDrawFields(inkOf([[0, 0, 0.3], [40, 0, 0.3]]));
    expect(resolveStudioOutlineStrokeContract(outlineStroke).status).toBe("ready");
    const plan = planStudioPerfectFreehandRender({ contract: outlineStroke, stroker: null, points, pressures, strokeWidth });
    if (plan.kind !== "outline") throw new Error(plan.kind);
    const numbers = plan.pathData.match(/-?\d+(?:\.\d+)?/gu)!.map(Number);
    const ys = numbers.filter((_value, index) => index % 2 === 1);
    expect(Math.min(...ys)).toBeCloseTo(-0.3, 2);
    expect(Math.max(...ys)).toBeCloseTo(0.3, 2);
  });
});
