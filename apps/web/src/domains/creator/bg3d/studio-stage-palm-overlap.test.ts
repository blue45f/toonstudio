import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { palmSurfaceOverlap, type PalmSurface } from "./studio-stage-palm-overlap";

type Point = [number, number, number];
function face(a: Point, b: Point, c: Point): PalmSurface {
  return { points: [a, b, c].map(point => new Vector3(...point)), faces: [0, 1, 2] };
}

const depth = (a: PalmSurface, b: PalmSurface) => palmSurfaceOverlap(a, b).peak;

describe("맞닿는 두 손의 삼각형 사이 깊이", () => {
  const sloped = face([-2, 0, 0], [2, 0, 4], [0, 2, 2]);

  it("어느 꼭짓점도 상대 면 안에 없는 경우 두 변의 교차점에서 가장 깊은 지점을 찾는다", () => {
    const across = face([-2, 1, 0], [2, 1, 0], [0, -1, 0]);
    // x=1.5, y=0.5에서 첫 면의 깊이는 x+2이고 둘째 면의 깊이는 0이다.
    expect(depth(sloped, across)).toBeCloseTo(3.5, 10);
    expect(depth({ ...across, faces: [2, 1, 0] }, sloped)).toBeCloseTo(3.5, 10);
  });

  it("다른 면에 둘러싸인 삼각형의 깊이를 보간하고 떨어진 거리를 음수로 남긴다", () => {
    const inside = face([-0.5, 0.5, -4], [0.5, 0.5, -3], [0, 1, -4]);
    expect(depth(sloped, inside)).toBeCloseTo(-0.5, 10);
    expect(depth(inside, sloped)).toBeCloseTo(-0.5, 10);
  });

  it("손끝과 손바닥이 모두 마주 볼 때만 한쪽에 쏠린 접촉을 나눌 기울기를 구한다", () => {
    const hand = (heel: number, tip: number): PalmSurface => ({
      points: [[-0.01, -0.06, heel], [0.01, -0.06, heel], [0, -0.04, heel],
        [-0.01, 0.04, tip], [0.01, 0.04, tip], [0, 0.06, tip]].map(([x, y, z]) => new Vector3(x, y, z)),
      faces: [0, 1, 2, 3, 4, 5],
    });
    const flat = hand(0, 0);
    const contact = palmSurfaceOverlap(hand(0.006, -0.004), flat);
    expect(contact.peak).toBeCloseTo(0.006);
    expect(contact.tilt).toBeCloseTo(0.05);
    expect(contact.nextDepth).toBeCloseTo(0.001);
    expect(palmSurfaceOverlap(hand(0.006, -0.004), { ...flat, faces: [0, 1, 2] }).tilt).toBe(0);
    expect(palmSurfaceOverlap(hand(-0.03, 0.02), flat).tilt).toBeCloseTo(-0.08);
  });

  it("같은 꼭짓점만 닿는 경계와 투영 면적이 만나지 않는 경우를 구분한다", () => {
    expect(depth(sloped, face([0, 2, -2], [2, 3, 1], [2, 4, 1]))).toBeCloseTo(0, 10);
    expect(depth(sloped, face([1, 1.5, 1], [1, 2, 1], [2, 1.5, 1]))).toBe(-Infinity);
    expect(depth(sloped, face([3, 0, 1], [3, 2, 1], [4, 0, 1]))).toBe(-Infinity);
  });
});
