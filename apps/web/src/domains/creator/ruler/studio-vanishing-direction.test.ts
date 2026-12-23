/** 방향을 뜻하는 먼 소실점: 각도와 자리의 환산. */
import { describe, expect, it } from "vitest";

import { isDistantVanishingPoint, resolvePerspectiveRay } from "../studio-perspective-guide";
import { vanishingPointAngle, vanishingPointToward } from "./studio-vanishing-direction";

const CANVAS = { width: 720, height: 30_000 };

describe("방향을 뜻하는 소실점", () => {
  it("캔버스 가운데에서 그 각도로 아주 먼 자리다", () => {
    expect(vanishingPointToward(0, CANVAS)).toEqual({ x: 9_000_360, y: 15_000 });
    expect(vanishingPointToward(90, CANVAS)).toEqual({ x: 360, y: 9_015_000 });
    expect(vanishingPointToward(180, CANVAS)).toEqual({ x: -8_999_640, y: 15_000 });
    expect(vanishingPointToward(30, CANVAS)).toEqual({ x: 7_794_588.63, y: 4_515_000 });
    for (const angle of [0, 45, 90, 200, 300]) expect(isDistantVanishingPoint(vanishingPointToward(angle, CANVAS))).toBe(true);
  });

  it("아주 긴 캔버스의 끝에서 시작한 획도 0.1도 안에서 그 방향에 붙는다", () => {
    for (const [startX, startY] of [[0, 0], [720, 30_000], [360, 15_000]] as const) {
      const ray = resolvePerspectiveRay([{ id: "vp", ...vanishingPointToward(0, CANVAS) }], startX, startY, startX + 50, startY + 5)!;
      expect(Math.abs((Math.atan2(ray.dirY, ray.dirX) * 180) / Math.PI)).toBeLessThan(0.1);
    }
  });

  it("먼 소실점의 각도를 0도 이상 180도 미만으로 되돌린다", () => {
    const back = (angle: number): number => vanishingPointAngle(vanishingPointToward(angle, CANVAS), CANVAS);
    expect([0, 12.34, 90, 179.99, 180, 192.34, 270, 359.996, 360, -45].map(back)).toEqual([0, 12.34, 90, 179.99, 0, 12.34, 90, 0, 0, 135]);
    expect(vanishingPointAngle({ x: 360 - 2_000_000, y: 15_000 + 2_000_000 }, CANVAS)).toBe(135);
  });
});
