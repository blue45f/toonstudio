// 헤어 심기 모듈(G07 에서 지운 시험 전용 모듈)의 시험 가운데, 그 모듈이 다시 내보내던 하이브리드 스플라인 모듈을
// 검사하던 사례를 그대로 옮겼다. 하이브리드 스플라인 모듈은 헤어 패널(ui/CharacterGroomPanel.tsx)이 쓴다.
import { describe, expect, it } from "vitest";

import {
  calibrateShaperHairBaseZoneUv,
  createShaperDiamondHairBaseMesh,
  evaluateShaperHybridHairSpline,
  resolveShaperDynamicBoneCapsuleCollision,
} from "./character-shaper-hair-hybrid-spline";

describe("character-shaper-hair-hybrid-spline", () => {
  it("evaluates 50/50 hybrid hair spline, builds 4-vertex diamond base mesh with 0.8 ridge sharpness, calibrates 4-zone UV, and resolves DynamicBone capsule collisions", () => {
    const spline = evaluateShaperHybridHairSpline(
      [
        [0, 1.6, 0.1],
        [0, 1.45, 0.14],
        [0, 1.25, 0.12],
        [0, 1.05, 0.08],
      ],
      4,
    );
    expect(spline).toHaveLength(13);
    expect(spline[0]).toEqual([0, 1.6, 0.1]);
    expect(spline[12]).toEqual([0, 1.05, 0.08]);

    const diamond = createShaperDiamondHairBaseMesh({
      centerline: spline,
      baseWidth: 0.04,
      thicknessRatio: 0.5,
    });
    expect(diamond.rings).toHaveLength(13);
    expect(diamond.rings[0]!.vertexSharpness).toEqual([1, 1, 1, 1]);
    expect(diamond.rings[6]!.vertexSharpness).toEqual([0, 0.8, 0, 0.8]);
    expect(diamond.rings[6]!.sinTaper).toBeGreaterThan(diamond.rings[0]!.sinTaper);

    expect(calibrateShaperHairBaseZoneUv([0.5, 0.5], 0)).toEqual([0.5, 0.5]);
    expect(calibrateShaperHairBaseZoneUv([0.5, 0.5], 1)).toEqual([0.5, 0.5]);

    const pushedOut = resolveShaperDynamicBoneCapsuleCollision(
      [0.02, 1.3, 0],
      0.01,
      {
        colliderId: "neck_capsule",
        center: [0, 1.3, 0],
        radius: 0.06,
        height: 0.24,
        direction: "Y",
        bound: "outside",
      },
    );
    expect(pushedOut.collided).toBe(true);
    expect(pushedOut.position[0]).toBeCloseTo(0.07, 5);
  });
});
