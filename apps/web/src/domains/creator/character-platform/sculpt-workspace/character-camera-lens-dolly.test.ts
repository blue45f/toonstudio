import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { characterLensFocalToFovDeg } from "./character-camera-lens";
import { characterLensDollyScale, planCharacterLensChange } from "./character-camera-lens-dolly";

import type { CharacterLensSubjectBounds } from "./character-camera-lens-dolly";
import type { StudioVrmCameraSettings, StudioVrmVec3 } from "../../vrm/studio-vrm-scene-document";

/** 서 있는 캐릭터 크기의 경계 상자(키 1.6m, 앞뒤 두께 0.3m). */
const BODY: CharacterLensSubjectBounds = { min: [-0.3, 0, -0.15], max: [0.3, 1.6, 0.15] };

function cameraAt(position: StudioVrmVec3, target: StudioVrmVec3, focalMm: number): StudioVrmCameraSettings {
  return { projection: "perspective", position, target, up: [0, 1, 0], fovDegrees: characterLensFocalToFovDeg(focalMm), near: 0.1, far: 50 };
}

function corners(bounds: CharacterLensSubjectBounds): Vector3[] {
  const result: Vector3[] = [];
  for (const x of [bounds.min[0], bounds.max[0]]) {
    for (const y of [bounds.min[1], bounds.max[1]]) {
      for (const z of [bounds.min[2], bounds.max[2]]) result.push(new Vector3(x, y, z));
    }
  }
  return result;
}

/** 실제 three 원근 카메라로 경계 상자를 투영한 화면 높이(NDC, 0~2). */
function screenHeight(settings: StudioVrmCameraSettings, bounds: CharacterLensSubjectBounds): number {
  const camera = new PerspectiveCamera(settings.fovDegrees, 1, settings.near, settings.far);
  camera.position.set(...settings.position);
  camera.up.set(...settings.up);
  camera.lookAt(...settings.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const ys = corners(bounds).map((corner) => corner.clone().project(camera).y);
  return Math.max(...ys) - Math.min(...ys);
}

function viewDirection(settings: StudioVrmCameraSettings): Vector3 {
  return new Vector3(...settings.target).sub(new Vector3(...settings.position)).normalize();
}

describe("피사체 크기 유지 렌즈 전환(돌리 줌)", () => {
  it("거리 배율은 tan(이전/2)/tan(새/2)이고 35mm 환산에서는 초점거리 비와 같다", () => {
    expect(characterLensDollyScale(characterLensFocalToFovDeg(50), characterLensFocalToFovDeg(35))).toBeCloseTo(0.7, 12);
    expect(characterLensDollyScale(characterLensFocalToFovDeg(50), characterLensFocalToFovDeg(85))).toBeCloseTo(1.7, 12);
    expect(() => characterLensDollyScale(0, 30)).toThrow(RangeError);
    expect(() => characterLensDollyScale(30, 180)).toThrow(RangeError);
  });

  it.each([[50, 35], [50, 85], [35, 135], [24, 35]])("%smm → %smm에서 캐릭터 화면 높이를 지킨다", (from, to) => {
    const before = cameraAt([0.4, 1.2, 3], [0, 0.85, 0], from);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(to), keepSubjectSize: true, bounds: BODY });
    expect(plan.outcome).toBe("subject");
    expect(plan.camera.fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(to), 12);
    const ratio = screenHeight(plan.camera, BODY) / screenHeight(before, BODY);
    // 앞뒤 두께 때문에 원근이 조금 바뀌는 것(광각 과장 · 망원 압축)만 남는다.
    expect(Math.abs(ratio - 1)).toBeLessThan(0.05);
  });

  it("크게 광각으로 가면 기준 평면은 그대로이고 앞쪽이 커지는 원근 과장이 생긴다", () => {
    const before = cameraAt([0, 0.8, 3], [0, 0.8, 0], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(14), keepSubjectSize: true, bounds: BODY });
    const plane: CharacterLensSubjectBounds = { min: [-0.3, 0, 0], max: [0.3, 1.6, 0] };
    expect(screenHeight(plan.camera, plane)).toBeCloseTo(screenHeight(before, plane), 9);
    expect(screenHeight(plan.camera, BODY) / screenHeight(before, BODY)).toBeGreaterThan(1.05);
  });

  it("두께가 없는 피사체 평면은 정확히 같은 크기로 남는다", () => {
    const flat: CharacterLensSubjectBounds = { min: [-0.3, 0, 0], max: [0.3, 1.6, 0] };
    const before = cameraAt([0, 0.8, 3], [0, 0.8, 0], 50);
    for (const to of [14, 24, 85, 200]) {
      const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(to), keepSubjectSize: true, bounds: flat });
      expect(screenHeight(plan.camera, flat)).toBeCloseTo(screenHeight(before, flat), 9);
      expect(plan.distanceScale).toBeCloseTo(to / 50, 9);
    }
  });

  it("시선 방향 · 위쪽 · 회전 중심을 유지하고 시선 축으로만 움직인다", () => {
    const before = cameraAt([1.2, 1.5, 2.6], [0, 0.9, 0], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(24), keepSubjectSize: true, bounds: BODY });
    expect(viewDirection(plan.camera).dot(viewDirection(before))).toBeCloseTo(1, 12);
    expect(plan.camera.up).toEqual(before.up);
    expect(plan.camera.target).toEqual(before.target);
    const moved = new Vector3(...plan.camera.position).sub(new Vector3(...before.position));
    expect(moved.clone().normalize().dot(viewDirection(before))).toBeCloseTo(1, 9);
    // 광각으로 가면 다가가고, 망원으로 가면 물러난다.
    const tele = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(135), keepSubjectSize: true, bounds: BODY });
    expect(new Vector3(...tele.camera.position).distanceTo(new Vector3(...before.target)))
      .toBeGreaterThan(new Vector3(...before.position).distanceTo(new Vector3(...before.target)));
    expect(before.position).toEqual([1.2, 1.5, 2.6]);
  });

  it("near · far를 넓혀 옮긴 뒤에도 캐릭터 전체가 클립 범위 안에 있다", () => {
    const before = cameraAt([0, 0.9, 6], [0, 0.85, 0], 135);
    for (const to of [12, 200]) {
      const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(to), keepSubjectSize: true, bounds: BODY });
      expect(plan.camera.near).toBeLessThanOrEqual(before.near);
      expect(plan.camera.near).toBeGreaterThan(0);
      expect(plan.camera.far).toBeGreaterThanOrEqual(before.far);
      const forward = viewDirection(plan.camera);
      for (const corner of corners(BODY)) {
        const depth = corner.clone().sub(new Vector3(...plan.camera.position)).dot(forward);
        expect(depth).toBeGreaterThan(plan.camera.near);
        expect(depth).toBeLessThan(plan.camera.far);
      }
    }
  });

  it("캐릭터 안으로 들어가지 않게 상자 앞에서 멈추고 결과를 알린다", () => {
    const before = cameraAt([0, 0.85, 0.5], [0, 0.85, 0], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(12), keepSubjectSize: true, bounds: BODY });
    expect(plan.outcome).toBe("clamped");
    const front = BODY.max[2];
    expect(plan.camera.position[2]).toBeGreaterThan(front);
    expect(plan.camera.position[2] - front).toBeGreaterThanOrEqual(0.02 - 1e-9);
    // 필요한 만큼 다가가지 못했으니 기준 평면(회전 중심)의 캐릭터는 조금 작아진다.
    expect(plan.distanceScale).toBeGreaterThan(12 / 50);
    const plane: CharacterLensSubjectBounds = { min: [-0.3, 0, 0], max: [0.3, 1.6, 0] };
    expect(screenHeight(plan.camera, plane)).toBeLessThan(screenHeight(before, plane));
  });

  it("회전 중심이 캐릭터 밖이면 캐릭터 경계 상자 중심을 기준 평면으로 쓴다", () => {
    // 배경 맞춤으로 회전 중심이 캐릭터 뒤 멀리 있는 경우.
    const before = cameraAt([0, 0.8, 4], [0, 0.8, -6], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(28), keepSubjectSize: true, bounds: BODY });
    expect(plan.outcome).toBe("subject");
    expect(Math.abs(screenHeight(plan.camera, BODY) / screenHeight(before, BODY) - 1)).toBeLessThan(0.05);
    expect(plan.camera.target).toEqual(before.target);
  });

  it("카메라가 회전 중심을 지나치면 회전 중심을 피사체 평면으로 옮겨 계속 앞을 본다", () => {
    const before = cameraAt([0, 0.8, 4], [0, 0.8, 3.5], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(24), keepSubjectSize: true, bounds: BODY });
    const forward = viewDirection(before);
    const targetDepth = new Vector3(...plan.camera.target).sub(new Vector3(...plan.camera.position)).dot(forward);
    expect(targetDepth).toBeGreaterThan(0);
    expect(viewDirection(plan.camera).dot(forward)).toBeCloseTo(1, 9);
    expect(plan.camera.target[2]).toBeCloseTo(0, 9);
  });

  it("경계를 모르면 회전 중심 평면을 기준으로 유지한다", () => {
    const before = cameraAt([0, 0.8, 3], [0, 0.8, 0], 50);
    const plan = planCharacterLensChange({ camera: before, nextFovDeg: characterLensFocalToFovDeg(35), keepSubjectSize: true, bounds: null });
    expect(plan.outcome).toBe("target");
    expect(plan.camera.position[2]).toBeCloseTo(3 * 0.7, 12);
    const plane: CharacterLensSubjectBounds = { min: [-0.3, 0, 0], max: [0.3, 1.6, 0] };
    expect(screenHeight(plan.camera, plane)).toBeCloseTo(screenHeight(before, plane), 9);
  });

  it("유지를 끄거나 카메라가 회전 중심 위에 있으면 화각만 바꾼다", () => {
    const before = cameraAt([0, 0.8, 3], [0, 0.8, 0], 50);
    const off = planCharacterLensChange({ camera: before, nextFovDeg: 40, keepSubjectSize: false, bounds: BODY });
    expect(off).toEqual({ camera: { ...before, fovDegrees: 40 }, outcome: "fov-only", distanceScale: 1 });
    const degenerate = cameraAt([0, 0.8, 0], [0, 0.8, 0], 50);
    expect(planCharacterLensChange({ camera: degenerate, nextFovDeg: 40, keepSubjectSize: true, bounds: BODY }).outcome).toBe("fov-only");
    const invalid: CharacterLensSubjectBounds = { min: [1, 1, 1], max: [0, 0, 0] };
    expect(planCharacterLensChange({ camera: before, nextFovDeg: 40, keepSubjectSize: true, bounds: invalid }).outcome).toBe("target");
    // 지금 화각을 읽을 수 없는 카메라는 옮기지 않는다.
    const unknownFov = { ...before, fovDegrees: Number.NaN };
    expect(planCharacterLensChange({ camera: unknownFov, nextFovDeg: 40, keepSubjectSize: true, bounds: BODY }).camera.position).toEqual(before.position);
  });

  it("새 화각이 범위 밖이면 거절한다", () => {
    const before = cameraAt([0, 0.8, 3], [0, 0.8, 0], 50);
    for (const bad of [0, 180, Number.NaN]) {
      expect(() => planCharacterLensChange({ camera: before, nextFovDeg: bad, keepSubjectSize: false, bounds: null })).toThrow(RangeError);
    }
  });
});
