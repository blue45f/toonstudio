import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { palmSurfaceOverlap, type PalmSurface } from "./studio-stage-palm-overlap";

type Point = [number, number, number];
function face(a: Point, b: Point, c: Point): PalmSurface {
  return { points: [a, b, c].map(point => new Vector3(...point)), faces: [0, 1, 2] };
}

describe("맞닿는 두 손의 삼각형 사이 깊이", () => {
  const sloped = face([-2, 0, 0], [2, 0, 4], [0, 2, 2]);

  it("어느 꼭짓점도 상대 면 안에 없는 경우 두 변의 교차점에서 가장 깊은 지점을 찾는다", () => {
    const across = face([-2, 1, 0], [2, 1, 0], [0, -1, 0]);
    // x=1.5, y=0.5에서 첫 면의 깊이는 x+2이고 둘째 면의 깊이는 0이다.
    expect(palmSurfaceOverlap(sloped, across)).toBeCloseTo(3.5, 10);
    expect(palmSurfaceOverlap({ ...across, faces: [2, 1, 0] }, sloped)).toBeCloseTo(3.5, 10);
  });

  it("다른 면에 둘러싸인 삼각형의 깊이를 보간하고 떨어진 거리를 음수로 남긴다", () => {
    const inside = face([-0.5, 0.5, -4], [0.5, 0.5, -3], [0, 1, -4]);
    expect(palmSurfaceOverlap(sloped, inside)).toBeCloseTo(-0.5, 10);
    expect(palmSurfaceOverlap(inside, sloped)).toBeCloseTo(-0.5, 10);
  });

  it("같은 꼭짓점만 닿는 경계와 투영 면적이 만나지 않는 경우를 구분한다", () => {
    expect(palmSurfaceOverlap(sloped, face([0, 2, -2], [2, 3, 1], [2, 4, 1]))).toBeCloseTo(0, 10);
    expect(palmSurfaceOverlap(sloped, face([1, 1.5, 1], [1, 2, 1], [2, 1.5, 1]))).toBe(-Infinity);
    expect(palmSurfaceOverlap(sloped, face([3, 0, 1], [3, 2, 1], [4, 0, 1]))).toBe(-Infinity);
  });
});
