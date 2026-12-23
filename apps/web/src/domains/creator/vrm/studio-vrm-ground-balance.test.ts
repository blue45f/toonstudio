import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  applyStudioVrmGroundBalanceTranslation,
  planStudioVrmGroundBalance,
} from "./studio-vrm-ground-balance";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";

const centered = {
  leftFoot: [-0.12, 0, 0] as const,
  rightFoot: [0.12, 0, 0] as const,
  hips: [0, 0.92, 0] as const,
  spine: [0, 1.12, 0] as const,
  chest: [0, 1.34, 0] as const,
  upperChest: [0, 1.46, 0] as const,
  head: [0, 1.68, 0] as const,
};

describe("studio VRM ground balance", () => {
  it("leaves a centered standing pose unchanged", () => {
    const plan = planStudioVrmGroundBalance(centered, 0);
    expect(plan).not.toBeNull();
    expect(plan?.outsideDistanceM).toBe(0);
    expect(plan?.correctionDistanceM).toBe(0);
    expect(plan?.floorDeltaM).toBe(0);
  });

  it("moves a leaning upper body toward the two-foot support segment", () => {
    const leaning = {
      ...centered,
      hips: [0.3, 0.92, 0.06] as const,
      spine: [0.36, 1.12, 0.08] as const,
      chest: [0.42, 1.34, 0.1] as const,
      upperChest: [0.45, 1.46, 0.12] as const,
      head: [0.49, 1.68, 0.14] as const,
    };
    const plan = planStudioVrmGroundBalance(leaning, 0);
    expect(plan?.outsideDistanceM ?? 0).toBeGreaterThan(0.2);
    expect(plan?.correctionWorld[0] ?? 0).toBeLessThan(0);
    expect(plan?.correctionWorld[2] ?? 0).toBeLessThan(0);
    expect(plan?.correctionDistanceM ?? 0).toBeLessThanOrEqual(0.08);
  });
  it("handles a narrow or coincident support stance deterministically", () => {
    const plan = planStudioVrmGroundBalance({
      ...centered,
      leftFoot: [0, 0.03, 0],
      rightFoot: [0, 0.03, 0],
      hips: [0.16, 0.9, 0],
      head: [0.22, 1.65, 0],
    }, 0);
    expect(plan).not.toBeNull();
    expect(plan?.supportRadiusM).toBeGreaterThanOrEqual(0.035);
    expect(plan?.correctionDistanceM ?? 0).toBeGreaterThan(0);
    expect(plan?.floorDeltaM).toBeCloseTo(-0.03, 6);
  });

  it("바닥에 닿은 부위를 알면 두 발목이 아니라 그 넓이로 균형을 본다", () => {
    const seat = [[-0.2, -0.5], [0.2, -0.5], [0.2, -0.2], [-0.2, -0.2]] as const;
    const sitting = (x: number, supportMargin: number) => planStudioVrmGroundBalance({
      ...centered,
      lowestBodyY: 0,
      stance: { centerOfMass: [x, 0.5, -0.35], supportMargin, supportPolygon: seat },
    }, 0)!;
    const settled = sitting(0, 0.19);
    expect([settled.balanced, settled.correctionDistanceM]).toEqual([true, 0]);
    // 무게중심이 의자 오른쪽으로 2cm 나갔다. 상체는 몸무게의 절반쯤이라 그보다 더 옮긴다.
    const tipping = sitting(0.22, 0.02);
    expect(tipping.balanced).toBe(true);
    expect(tipping.correctionWorld[0]).toBeLessThan(-0.03);
    expect(tipping.correctionWorld[0]).toBeGreaterThan(-0.06);
    expect(tipping.correctionWorld[2]).toBeCloseTo(0, 9);
    // 상체를 다 옮겨도 닿지 않으면 자세를 건드리지 않는다.
    const falling = sitting(0.5, -0.26);
    expect([falling.balanced, falling.correctionDistanceM]).toEqual([false, 0]);
  });

  it("겉면을 읽지 못한 리그도 상체를 다 옮겨 모자라면 맞았다고 하지 않는다", () => {
    const leaning = (x: number) => planStudioVrmGroundBalance({ ...centered, chest: [x, 1.34, 0], head: [x, 1.68, 0] }, 0)!;
    expect([0, 0.4, 1.2].map((x) => leaning(x).balanced)).toEqual([true, true, false]);
  });

  it("rejects invalid coordinates and floor heights", () => {
    expect(planStudioVrmGroundBalance({
      ...centered,
      hips: [Number.NaN, 1, 0],
    }, 0)).toBeNull();
    expect(planStudioVrmGroundBalance(centered, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("converts a world correction into scene-local spine translation", () => {
    const scene = new THREE.Group();
    scene.rotation.y = Math.PI / 2;
    scene.scale.setScalar(2);
    scene.updateMatrixWorld(true);
    const result = applyStudioVrmGroundBalanceTranslation(
      scene,
      EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
      [0.06, 0, 0],
    );
    expect(result).not.toBeNull();
    expect(result?.appliedWorld[0]).toBeCloseTo(0.06, 6);
    expect(result?.appliedWorld[1]).toBeCloseTo(0, 6);
    expect(result?.appliedWorld[2]).toBeCloseTo(0, 6);
    expect(Math.hypot(...(result?.translations.spine ?? [0, 0, 0]))).toBeCloseTo(0.03, 6);
  });

  it("respects the canonical spine translation limit", () => {
    const scene = new THREE.Group();
    scene.updateMatrixWorld(true);
    const result = applyStudioVrmGroundBalanceTranslation(scene, {
      ...EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
      spine: [0.74, 0, 0],
    }, [0.08, 0, 0]);
    expect(result?.translations.spine[0]).toBe(0.75);
    expect(result?.limited).toBe(true);
    expect(result?.appliedWorld[0]).toBeCloseTo(0.01, 6);
  });
});
