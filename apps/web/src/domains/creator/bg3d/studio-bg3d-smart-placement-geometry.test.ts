import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createStudioBg3dSmartPlacementGeometry, resolveStudioBg3dAssetPlacementTransform, resolveStudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-geometry";
import type { StudioBg3dPlacementPose } from "./studio-bg3d-placement-session";
import type { StudioBg3dPlacementMatrix } from "./studio-bg3d-smart-placement-types";

const base: StudioBg3dPlacementPose = { targetKind: "surface", worldPosition: [10, 3, 5], worldNormal: [1, 0, 0], yawDegrees: 30, scaleFactor: 2, axisLock: "none" };
describe("표면에 붙은 실제 배치 행렬", () => {
  it("회전과 배율 변경 뒤에도 원본 경계의 지지점이 벽에서 정확히 0.01m에 머문다", () => {
    const geometry = createStudioBg3dSmartPlacementGeometry({ bounds: { min: [-2, -1, -3], max: [4, 5, 2] } }); if (!geometry) throw new Error("원본 경계 누락");
    for (const scaleFactor of [0.1, 1, 2]) for (const yawDegrees of [-90, 0, 45]) {
      const result = resolveStudioBg3dSmartPlacementTransform(geometry, { ...base, scaleFactor, yawDegrees }); if (!result) throw new Error("배치 변환 누락");
      const world = new Matrix4().fromArray(result.worldDelta), distances = geometry.corners.map(point => point.clone().applyMatrix4(world).x - 10);
      expect(Math.min(...distances)).toBeCloseTo(0.01, 10); expect(distances.every(distance => distance >= 0.01 - 1e-10)).toBe(true);
    }
  });

  it("원본 계층의 미러·전단을 보존하며 시작 preview는 원래 월드 행렬과 같다", () => {
    const matrix: StudioBg3dPlacementMatrix = [-2, 0, 0, 0, 0.4, 3, 0, 0, 0, 0.2, 1, 0, 4, 5, 6, 1];
    const geometry = createStudioBg3dSmartPlacementGeometry({ bounds: { min: [-1, 0, -1], max: [1, 2, 1] }, baseTransform: matrix });
    if (!geometry) throw new Error("미러 원본 누락");
    const identity = resolveStudioBg3dSmartPlacementTransform(geometry, { ...base, worldPosition: geometry.initialHit.point, worldNormal: geometry.initialHit.normal, yawDegrees: 0, scaleFactor: 1 });
    if (!identity) throw new Error("초기 배치 누락");
    identity.worldMatrix.forEach((value, index) => expect(value).toBeCloseTo(matrix[index], 10));
    identity.worldDelta.forEach((value, index) => expect(value).toBeCloseTo(new Matrix4().elements[index], 10));
    const moved = resolveStudioBg3dSmartPlacementTransform(geometry, base); if (!moved) throw new Error("벽 배치 누락");
    expect(new Matrix4().fromArray(moved.worldMatrix).determinant()).toBeLessThan(0); expect(new Matrix4().fromArray(moved.worldDelta).determinant()).toBeCloseTo(8, 9);
    expect(geometry.base.elements).toEqual(matrix);
  });

  it("등록 미터 축척과 삽입 원점을 같은 사용자 배율로 바꾸어 실제 모델 바닥이 접촉한다", () => {
    const asset = { modelId: "model", name: "의자", size: [20, 12, 8] as const, localInsertionPoint: [3, -2, 5] as const, instanceScale: [10, 10, 10] as const };
    const result = resolveStudioBg3dAssetPlacementTransform(asset, base); if (!result) throw new Error("모델 배치 누락");
    expect(result.scale).toEqual([20, 20, 20]);
    const bottom = new Vector3(...asset.localInsertionPoint).multiplyScalar(base.scaleFactor)
      .applyQuaternion(new Quaternion().setFromEuler(new Euler(...result.rotation))).add(new Vector3(...result.position));
    expect(bottom.distanceTo(new Vector3(10.01, 3, 5))).toBeLessThan(1e-9);
    expect(resolveStudioBg3dAssetPlacementTransform(asset, { ...base, scaleFactor: -1 })).toBeNull();
    expect(resolveStudioBg3dAssetPlacementTransform(asset, { ...base, scaleFactor: 101 })).toBeNull();
  });

  it("특이 원본 행렬·비유한 경계·세계 예산 초과는 미리보기를 만들지 않는다", () => {
    const bounds = { min: [-1, 0, -1] as const, max: [1, 2, 1] as const };
    expect(createStudioBg3dSmartPlacementGeometry({ bounds, baseTransform: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] })).toBeNull();
    expect(createStudioBg3dSmartPlacementGeometry({ bounds: { ...bounds, min: [NaN, 0, 0] } })).toBeNull();
    const source = createStudioBg3dSmartPlacementGeometry({ bounds }); if (!source) throw new Error("원본 누락");
    expect(resolveStudioBg3dSmartPlacementTransform(source, { ...base, worldPosition: [10_000, 0, 0] })).toBeNull();
  });
});
