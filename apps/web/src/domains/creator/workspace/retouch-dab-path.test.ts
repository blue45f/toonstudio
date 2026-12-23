import { describe, expect, it } from "vitest";

import { createRetouchDabPath } from "./retouch-dab-path";
import { resampleSmudgePath, type SmudgePixelPoint } from "./smudge-path";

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

describe("점이 오는 대로 구하는 도장 자리", () => {
  it.each([[1, 5.6], [2, 5.6], [60, 5.6], [60, 0.7], [60, 90]])("점 %s개, 간격 %s: 나눠 넣어도 한 번에 구한 것과 같다", (count, step) => {
    const points = wander(count, 7);
    const path = createRetouchDabPath(step, 2000);
    for (let index = 0; index < points.length; index += 1 + (index % 3)) path.extend(points.slice(index, index + 1 + (index % 3)));
    path.end();
    expect(path.dabs).toEqual(resampleSmudgePath(points, step));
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

  it("도장 수의 상한에 닿으면 끝점도 더하지 않는다", () => {
    const path = createRetouchDabPath(1, 5);
    path.extend([{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    path.end();
    expect(path.dabs.map(({ x }) => x)).toEqual([0, 1, 2, 3, 4]);
  });
});
