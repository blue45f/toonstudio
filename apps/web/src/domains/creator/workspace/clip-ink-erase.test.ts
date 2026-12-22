import { describe, expect, it } from "vitest";
import type { ClipInk } from "./clip-ink";
import { clipInkEraser, eraseClipInk } from "./clip-ink-erase";

type Vertex = readonly [x: number, y: number, radius: number];
const inkOf = (...vertices: readonly Vertex[]): ClipInk => ({ x: vertices.map(([x]) => x), y: vertices.map(([, y]) => y), radius: vertices.map(([, , radius]) => radius) });

const STEP = 0.1;
/** 지우고 남은 선들. `checks`는 쓸 수 있는 계산 횟수다. */
function erase(ink: ClipInk, eraser: ClipInk, checks = 1_000_000): readonly ClipInk[] | null {
  const shape = clipInkEraser(eraser);
  if (shape === null) throw new Error("지우개에 폭이 없다");
  return eraseClipInk(ink, shape, { step: STEP, budget: { checks } });
}
const rest = (ink: ClipInk, eraser: ClipInk): readonly ClipInk[] => erase(ink, eraser)!;

/** 점에서 선의 둘레까지의 거리(안쪽이면 음수). 원을 촘촘히 놓아 직접 잰다. */
function distanceTo(ink: ClipInk, px: number, py: number): number {
  let nearest = Infinity;
  const count = ink.x.length;
  for (let index = 0; index < Math.max(1, count - 1); index += 1) {
    const next = Math.min(count - 1, index + 1);
    for (let step = 0; step <= 60; step += 1) {
      const t = step / 60;
      const x = ink.x[index]! + (ink.x[next]! - ink.x[index]!) * t;
      const y = ink.y[index]! + (ink.y[next]! - ink.y[index]!) * t;
      nearest = Math.min(nearest, Math.hypot(px - x, py - y) - (ink.radius[index]! + (ink.radius[next]! - ink.radius[index]!) * t));
    }
  }
  return nearest;
}

/** x에서 선의 폭과 가운데(가로로 가는 선에만 쓴다). */
function sectionAt(ink: ClipInk, x: number): readonly [middle: number, radius: number] {
  const at = ink.x.findIndex((value, index) => index > 0 && value >= x);
  const share = (x - ink.x[at - 1]!) / (ink.x[at]! - ink.x[at - 1]!);
  return [ink.y[at - 1]! + (ink.y[at]! - ink.y[at - 1]!) * share, ink.radius[at - 1]! + (ink.radius[at]! - ink.radius[at - 1]!) * share];
}

describe("clipInkEraser", () => {
  it("지나간 자리 전체를 담는 사각형을 갖는다", () => {
    expect(clipInkEraser(inkOf([0, 0, 1], [10, 5, 3]))).toMatchObject({ left: -1, top: -1, right: 13, bottom: 8 });
    expect(clipInkEraser(inkOf([4, 5, 2]))).toMatchObject({ left: 2, top: 3, right: 6, bottom: 7 });
  });

  it("폭이 없는 구간은 빼고, 모두 폭이 없으면 null이다", () => {
    expect(clipInkEraser(inkOf([0, 0, 0], [10, 0, 0], [20, 0, 2]))).toMatchObject({ hulls: [{ x: 10 }], left: 10, right: 22 });
    expect(clipInkEraser(inkOf([0, 0, 0], [10, 0, 0]))).toBeNull();
    expect(clipInkEraser(inkOf())).toBeNull();
  });

  it("한 원이 다른 원을 품으면 큰 원만 남긴다", () => {
    for (const eraser of [inkOf([0, 0, 5], [1, 0, 1]), inkOf([1, 0, 1], [0, 0, 5])]) {
      expect(clipInkEraser(eraser)).toMatchObject({ hulls: [{ x: 0, y: 0, radius: 5, length: 0 }], left: -5, right: 5 });
    }
  });
});

describe("eraseClipInk", () => {
  const line = inkOf([0, 0, 1], [20, 0, 1]);

  it("닿지 않으면 같은 선을 그대로 돌려준다", () => {
    expect(rest(line, inkOf([10, 5, 2]))[0]).toBe(line);
    // 외접 사각형은 겹치지만 모양은 닿지 않는다.
    expect(rest(inkOf([0, 0, 1], [20, 20, 1]), inkOf([16, 4, 2]))[0]).toMatchObject({ x: [0, 20] });
  });

  it("모두 덮이면 남는 선이 없다", () => {
    expect(rest(line, inkOf([-5, 0, 1.5], [25, 0, 1.5]))).toEqual([]);
    expect(rest(inkOf([3, 3, 1]), inkOf([3, 4, 2.5]))).toEqual([]);
  });

  it("가로지르면 둘로 나누고, 끝을 지우개에 닿지 않게 둥글린다", () => {
    const [left, right, ...others] = rest(line, inkOf([10, -10, 2], [10, 10, 2]));
    expect(others).toEqual([]);
    expect(left!.x[0]).toBe(0);
    expect(left!.x.at(-1)).toBeCloseTo(8, 0);
    expect(right!.x[0]).toBeCloseTo(12, 0);
    expect(right!.x.at(-1)).toBe(20);
    for (const piece of [left!, right!]) {
      piece.x.forEach((x, index) => expect(piece.radius[index]).toBeCloseTo(Math.min(1, Math.max(0, Math.abs(x - 10) - 2)), 9));
    }
  });

  it("한쪽을 따라 지나가면 남은 폭만큼 가늘어지고 옆으로 비킨다", () => {
    const [piece, ...others] = rest(inkOf([0, 0, 2], [20, 0, 2]), inkOf([-20, 2, 2], [40, 2, 2]));
    expect(others).toEqual([]);
    piece!.y.forEach((y, index) => {
      expect(y).toBeCloseTo(-1, 9);
      expect(piece!.radius[index]).toBeCloseTo(1, 9);
    });
  });

  it("가운데를 따라 지나가면 나란한 두 선이 남는다", () => {
    const pieces = rest(inkOf([0, 0, 3], [20, 0, 3]), inkOf([-20, 0, 1], [40, 0, 1]));
    expect(pieces).toHaveLength(2);
    expect(pieces.map((piece) => sectionAt(piece, 10).map((value) => Math.round(value * 1e6) / 1e6)).sort(([a], [b]) => a! - b!)).toEqual([[-2, 1], [2, 1]]);
  });

  it("굵기가 변하는 지우개도 그 자리의 굵기만큼 지운다", () => {
    // 지우개는 x가 0에서 40까지 가는 동안 반지름이 0에서 4로 커진다. 위쪽 둘레는 원들에 닿는 직선이다.
    const [piece] = rest(inkOf([10, 0, 6], [30, 0, 6]), inkOf([0, 6, 0], [40, 6, 4]));
    const [middle, radius] = sectionAt(piece!, 20);
    const edge = 6 - (20 * 0.1) / Math.sqrt(1 - 0.01);
    expect(middle + radius).toBeCloseTo(edge, 1);
    expect(middle - radius).toBeCloseTo(-6, 1);
  });

  it("점 하나는 지우개에서 먼 쪽만 남긴다", () => {
    const [piece, ...others] = rest(inkOf([0, 0, 2]), inkOf([3, 0, 2]));
    expect(others).toEqual([]);
    // 남는 구간은 x가 -2에서 1까지다.
    expect(piece).toEqual({ x: [-0.5], y: [0], radius: [1.5] });
    const dot = inkOf([0, 0, 2]);
    expect(rest(dot, inkOf([9, 0, 2]))[0]).toBe(dot);
  });

  it("가운데가 겹친 점은 왼쪽과 오른쪽으로 나눈다", () => {
    const pieces = rest(inkOf([0, 0, 3]), inkOf([0, 0, 1]));
    expect(pieces.map(({ x, radius }) => [x[0], radius[0]])).toEqual([[-2, 1], [2, 1]]);
  });

  it("꺾인 선도 따라가며 지우고, 꺾인 자리에서 끊지 않는다", () => {
    const pieces = rest(inkOf([0, 0, 1], [10, 0, 1], [10, 10, 1]), inkOf([0, 5, 2], [20, 5, 2]));
    expect(pieces.map(({ x, y }) => [x[0], y[0], x.at(-1), Math.round(y.at(-1)!)])).toEqual([[0, 0, 10, 3], [10, expect.closeTo(7, 0), 10, 10]]);
  });

  it("둥근 지우개가 폭을 다 덮지 못한 자리에는 지우개 양옆의 조각도 남는다", () => {
    const pieces = rest(line, inkOf([10, 0, 1.2]));
    // 왼쪽과 오른쪽 선, 그리고 x가 9.4와 10.6 근처인 위아래 조각들이다.
    expect(pieces.filter(({ radius }) => Math.max(...radius) > 0.5)).toHaveLength(2);
    expect(pieces.length).toBeGreaterThan(2);
    for (const { x, y, radius } of pieces) x.forEach((value, index) => expect(Math.hypot(value - 10, y[index]!) - 1.2 - radius[index]!).toBeGreaterThan(-1e-9));
  });

  it("계산 횟수가 모자라면 null이고, 쓴 만큼 줄어든다", () => {
    const eraser = clipInkEraser(inkOf([10, -10, 2], [10, 10, 2]))!;
    const budget = { checks: 500 };
    expect(eraseClipInk(line, eraser, { step: STEP, budget })).toHaveLength(2);
    const used = 500 - budget.checks;
    expect(used).toBeGreaterThan(10);
    expect(eraseClipInk(line, eraser, { step: STEP, budget: { checks: used } })).toHaveLength(2);
    expect(eraseClipInk(line, eraser, { step: STEP, budget: { checks: used - 1 } })).toBeNull();
    expect(eraseClipInk(line, eraser, { step: STEP, budget: { checks: 0 } })).toBeNull();
    expect(eraseClipInk(inkOf([10, 0, 5]), eraser, { step: STEP, budget: { checks: 0 } })).toBeNull();
  });

  it("무작위 선과 지우개에서, 남은 선은 원래 선 안이면서 지운 자리 밖이고 빠진 곳은 가장자리뿐이다", () => {
    let seed = 20_261_222;
    const random = (from: number, to: number): number => {
      seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
      return from + ((seed >>> 8) / 0x1000000) * (to - from);
    };
    let kept = 0;
    let missing = 0;
    let removed = 0;
    for (let round = 0; round < 40; round += 1) {
      const vertex = (radius: number): Vertex => [random(0, 24), random(0, 24), random(radius / 3, radius)];
      const ink = inkOf(vertex(4), vertex(4), vertex(4));
      const eraser = inkOf(vertex(3), vertex(3));
      const pieces = rest(ink, eraser);
      for (let probe = 0; probe < 120; probe += 1) {
        const x = random(-4, 28);
        const y = random(-4, 28);
        const inside = distanceTo(ink, x, y);
        const erased = distanceTo(eraser, x, y);
        const left = Math.min(Infinity, ...pieces.map((piece) => distanceTo(piece, x, y)));
        if (left < -0.15) {
          expect(inside).toBeLessThan(0);
          expect(erased).toBeGreaterThan(0);
        }
        if (inside < -0.1 && erased < -0.1) removed += 1;
        if (inside < 0 && erased > 0) {
          kept += 1;
          if (left > 0) missing += 1;
        }
      }
    }
    expect(removed).toBeGreaterThan(50);
    expect(kept).toBeGreaterThan(500);
    // 둥근 끝과 꺾인 곳의 모서리에서만 조금 빠진다.
    expect(missing / kept).toBeLessThan(0.06);
  });
});
