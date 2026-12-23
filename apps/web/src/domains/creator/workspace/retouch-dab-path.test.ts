import { describe, expect, it } from "vitest";

import { createRetouchDabPath } from "./retouch-dab-path";
import type { SmudgePixelPoint } from "./smudge-path";

/** 멈춘 구간과 아주 짧은 구간이 섞인 구불구불한 획. */
function wander(count: number, seed: number): SmudgePixelPoint[] {
  const points: SmudgePixelPoint[] = [];
  let x = 40, y = 60, state = seed;
  const next = () => { state = Math.imul(state ^ (state >>> 13), 0x5bd1_e995) + 0x9e37_79b9 | 0; return ((state >>> 0) % 1000) / 1000; };
  for (let index = 0; index < count; index += 1) {
    points.push({ x, y });
    if (index % 7 === 3) continue;
    x += (next() - 0.35) * 18;
    y += (next() - 0.5) * 14;
  }
  return points;
}

/** 획 전체를 한 번에 보고 구한 자리: 획을 따라 step 마다 하나, 마지막 점에 하나. 멈춘 구간에는 찍지 않는다. */
function evenlySpaced(points: readonly SmudgePixelPoint[], step: number): SmudgePixelPoint[] {
  const spots = [points[0]!];
  let from = points[0]!, carried = 0;
  for (const to of points.slice(1)) {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length === 0) continue;
    let travelled = step - carried;
    for (; travelled <= length; travelled += step) {
      const t = travelled / length;
      spots.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
    }
    carried = length - (travelled - step);
    from = to;
  }
  const last = spots.at(-1)!, end = points.at(-1)!;
  if (last.x !== end.x || last.y !== end.y) spots.push(end);
  return spots;
}

describe("점이 오는 대로 구하는 도장 자리", () => {
  it.each([[1, 5.6], [2, 5.6], [60, 5.6], [60, 0.7], [60, 90]])("점 %s개, 간격 %s: 나눠 넣어도 한 번에 구한 것과 같다", (count, step) => {
    const points = wander(count, 7);
    const path = createRetouchDabPath(step, 2000);
    for (let index = 0; index < points.length; index += 1 + (index % 3)) path.extend(points.slice(index, index + 1 + (index % 3)));
    path.end();
    expect(path.dabs.map(({ x, y }) => ({ x, y }))).toEqual(evenlySpaced(points, step));
  });

  it("획을 따라 고르게 찍는다", () => {
    const path = createRetouchDabPath(2.5, 2000);
    path.extend([{ x: 0, y: 0 }, { x: 6, y: 8 }]);
    expect(path.dabs.map(({ x, y }) => [Number(x.toFixed(6)), Number(y.toFixed(6))])).toEqual([[0, 0], [1.5, 2], [3, 4], [4.5, 6], [6, 8]]);
  });

  it("멈춘 구간에는 겹쳐 찍지 않는다", () => {
    const path = createRetouchDabPath(3, 2000);
    path.extend([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }]);
    path.end();
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 3, 6, 9, 10]);
  });

  it("끝점 도장은 획이 끝날 때만 더해지고, 그전까지 나온 자리는 바뀌지 않는다", () => {
    const path = createRetouchDabPath(8, 2000);
    path.extend([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 8]);
    path.extend([{ x: 25, y: 0 }]);
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 8, 16, 24]);
    path.end();
    path.end();
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 8, 16, 24, 25]);
  });

  it("점에 적힌 크기와 세기를 점 사이에서 이어 잰다. 적지 않은 점은 1이다", () => {
    const path = createRetouchDabPath(10, 2000);
    path.extend([{ x: 0, y: 0, strength: 0.2 }, { x: 40, y: 0, strength: 1 }, { x: 60, y: 0 }]);
    expect(path.dabs.map(({ x, size, strength }) => [x, size, Number(strength.toFixed(6))])).toEqual([
      [0, 1, 0.2], [10, 1, 0.4], [20, 1, 0.6], [30, 1, 0.8], [40, 1, 1], [50, 1, 1], [60, 1, 1],
    ]);
  });

  it("작아진 도장은 그만큼 촘촘히 찍는다: 가볍게 그은 획이 점선이 되지 않는다", () => {
    const path = createRetouchDabPath(8, 2000);
    path.extend([{ x: 0, y: 0, size: 0.25 }, { x: 10, y: 0, size: 0.25 }]);
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it("크기가 계속 바뀌는 획도 점을 나눠 넣은 결과가 한 번에 넣은 것과 같다", () => {
    const points = wander(80, 3).map((point, index) => ({ ...point, size: 0.2 + (index * 7 % 9) / 10, strength: (index * 5 % 11) / 10 }));
    const whole = createRetouchDabPath(5.6, 2000), parts = createRetouchDabPath(5.6, 2000);
    whole.extend(points);
    for (let index = 0; index < points.length; index += 1 + (index % 3)) parts.extend(points.slice(index, index + 1 + (index % 3)));
    whole.end();
    parts.end();
    expect(parts.dabs).toEqual(whole.dabs);
    expect(new Set(whole.dabs.map(({ size }) => size)).size).toBeGreaterThan(20);
  });

  it("도장 수의 상한에 닿으면 끝점도 더하지 않는다", () => {
    const path = createRetouchDabPath(1, 5);
    path.extend([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    path.end();
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 1, 2, 3, 4]);
  });
});
