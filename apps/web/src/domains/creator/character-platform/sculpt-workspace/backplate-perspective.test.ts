import { Euler, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  applyBackplatePerspectiveToCamera,
  placeBackplateCharacterOnGround,
  readBackplateCameraAngles,
} from "./backplate-camera";
import {
  backplateFovToLensMm,
  backplateLensToFovDeg,
  solveOnePointBackplatePerspective,
  solveTwoPointBackplatePerspective,
} from "./backplate-perspective";

import type { BackplatePoint, BackplateSegment } from "./backplate-perspective";
import type { StudioVrmCameraSettings } from "../../vrm/studio-vrm-scene-document";

const SIZE = { width: 1200, height: 800 } as const;
const DEG = Math.PI / 180;

interface Truth { readonly fov: number; readonly pitch: number; readonly yaw: number; readonly roll: number }

/** 정답 카메라: 요 → 피치 → 롤(YXZ) 순서로 돌린 three 원근 카메라. */
function truthCamera(truth: Truth, position = new Vector3(0.4, 1.5, 4)): PerspectiveCamera {
  const camera = new PerspectiveCamera(truth.fov, SIZE.width / SIZE.height, 0.05, 100);
  camera.position.copy(position);
  camera.quaternion.setFromEuler(new Euler(truth.pitch * DEG, truth.yaw * DEG, truth.roll * DEG, "YXZ"));
  camera.updateMatrixWorld(true);
  return camera;
}

function project(camera: PerspectiveCamera, point: Vector3): BackplatePoint {
  const ndc = point.clone().project(camera);
  return { x: (ndc.x + 1) / 2 * SIZE.width, y: (1 - ndc.y) / 2 * SIZE.height };
}

/** 카메라 앞의 바닥 근처 상자 모서리 두 개를 한 방향(axis)으로 그은 소실선. */
function edges(camera: PerspectiveCamera, axis: Vector3): [BackplateSegment, BackplateSegment] {
  const forward = camera.getWorldDirection(new Vector3());
  const base = camera.position.clone().add(forward.multiplyScalar(6));
  const side = new Vector3().crossVectors(axis, new Vector3(0, 1, 0)).normalize();
  const line = (offset: Vector3): BackplateSegment => {
    const start = base.clone().add(offset).addScaledVector(axis, -1.2);
    const end = base.clone().add(offset).addScaledVector(axis, 1.2);
    return { a: project(camera, start), b: project(camera, end) };
  };
  return [line(side.clone().multiplyScalar(0.9).setY(-1)), line(side.clone().multiplyScalar(-0.7).setY(0.8))];
}

function settingsFrom(camera: PerspectiveCamera): StudioVrmCameraSettings {
  const forward = camera.getWorldDirection(new Vector3());
  const target = camera.position.clone().addScaledVector(forward, 3);
  const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  return {
    projection: "perspective",
    position: [camera.position.x, camera.position.y, camera.position.z],
    target: [target.x, target.y, target.z],
    up: [up.x, up.y, up.z],
    fovDegrees: camera.fov, near: camera.near, far: camera.far,
  };
}

function cameraFromSettings(settings: StudioVrmCameraSettings): PerspectiveCamera {
  const camera = new PerspectiveCamera(settings.fovDegrees, SIZE.width / SIZE.height, settings.near, settings.far);
  camera.position.set(...settings.position);
  camera.up.set(...settings.up).normalize();
  camera.lookAt(new Vector3(...settings.target));
  camera.updateMatrixWorld(true);
  return camera;
}

const CASES: readonly Truth[] = [
  { fov: 40, pitch: -12, yaw: 35, roll: 0 },
  { fov: 55, pitch: 8, yaw: -50, roll: 4 },
  { fov: 28, pitch: -25, yaw: 20, roll: -7 },
  { fov: 70, pitch: -3, yaw: 60, roll: 2.5 },
];

describe("2점 투시 소실점 풀이", () => {
  it.each(CASES)("합성 투영에서 화각·피치·롤을 되찾는다 (%o)", (truth) => {
    const camera = truthCamera(truth);
    const yaw = truth.yaw * DEG;
    // 서로 직교하는 두 수평 방향(요에서 ±45° 돌린 모서리)이라 소실점이 화면 양쪽에 생긴다.
    const first = new Vector3(Math.cos(yaw + Math.PI / 4), 0, -Math.sin(yaw + Math.PI / 4));
    const second = new Vector3(Math.cos(yaw - Math.PI / 4), 0, -Math.sin(yaw - Math.PI / 4));
    const solve = solveTwoPointBackplatePerspective({ size: SIZE, first: edges(camera, first), second: edges(camera, second) });
    expect(solve.ok).toBe(true);
    if (!solve.ok) return;
    expect(solve.fovDeg).toBeCloseTo(truth.fov, 6);
    expect(solve.pitchDeg).toBeCloseTo(truth.pitch, 6);
    expect(solve.rollDeg).toBeCloseTo(truth.roll, 6);
    const focal = SIZE.height / 2 / Math.tan(truth.fov * DEG / 2);
    expect(solve.focalPx).toBeCloseTo(focal, 4);
  });

  it("적용한 카메라가 정답 카메라와 같은 방향·화각을 갖는다", () => {
    const truth = CASES[1]!;
    const camera = truthCamera(truth);
    const yaw = truth.yaw * DEG;
    const first = new Vector3(Math.cos(yaw + Math.PI / 4), 0, -Math.sin(yaw + Math.PI / 4));
    const second = new Vector3(Math.cos(yaw - Math.PI / 4), 0, -Math.sin(yaw - Math.PI / 4));
    const solve = solveTwoPointBackplatePerspective({ size: SIZE, first: edges(camera, first), second: edges(camera, second) });
    if (!solve.ok) throw new Error(solve.message);
    // 출발 카메라는 같은 요, 다른 피치·롤·화각이다.
    const start = settingsFrom(truthCamera({ fov: 35, pitch: 0, yaw: truth.yaw, roll: 0 }));
    const applied = applyBackplatePerspectiveToCamera(start, solve);
    expect(applied.fovDegrees).toBeCloseTo(truth.fov, 6);
    const angles = readBackplateCameraAngles(applied);
    expect(angles.pitchDeg).toBeCloseTo(truth.pitch, 6);
    expect(angles.rollDeg).toBeCloseTo(truth.roll, 6);
    const rebuilt = cameraFromSettings(applied);
    const expected = new Quaternion().setFromEuler(new Euler(truth.pitch * DEG, truth.yaw * DEG, truth.roll * DEG, "YXZ"));
    expect(rebuilt.quaternion.angleTo(expected)).toBeLessThan(1e-6);
    // 궤도 중심과 거리는 그대로다.
    expect(applied.target).toEqual(start.target);
    const distance = (s: StudioVrmCameraSettings) => Math.hypot(...s.position.map((v, i) => v - s.target[i]!));
    expect(distance(applied)).toBeCloseTo(distance(start), 9);
  });

  it("퇴화 입력을 이유와 함께 거절한다", () => {
    const flat = (y: number): BackplateSegment => ({ a: { x: 100, y }, b: { x: 900, y } });
    const ok: [BackplateSegment, BackplateSegment] = [
      { a: { x: 100, y: 300 }, b: { x: 500, y: 350 } }, { a: { x: 100, y: 600 }, b: { x: 500, y: 500 } },
    ];
    expect(solveTwoPointBackplatePerspective({ size: SIZE, first: [flat(300), flat(500)], second: ok }))
      .toMatchObject({ ok: false, code: "parallel" });
    expect(solveTwoPointBackplatePerspective({ size: SIZE, first: ok, second: ok }))
      .toMatchObject({ ok: false, code: "same-vanishing-point" });
    // 두 소실점이 모두 화면 오른쪽.
    const rightA: [BackplateSegment, BackplateSegment] = [
      { a: { x: 600, y: 300 }, b: { x: 800, y: 350 } }, { a: { x: 600, y: 500 }, b: { x: 800, y: 450 } },
    ];
    const rightB: [BackplateSegment, BackplateSegment] = [
      { a: { x: 700, y: 200 }, b: { x: 900, y: 200 + 400 / 9 } }, { a: { x: 700, y: 600 }, b: { x: 900, y: 600 - 400 / 9 } },
    ];
    expect(solveTwoPointBackplatePerspective({ size: SIZE, first: rightA, second: rightB }))
      .toMatchObject({ ok: false, code: "same-side" });
    // 양쪽에 있지만 수평선이 주점에서 멀어 f² ≤ 0.
    const farLeft: [BackplateSegment, BackplateSegment] = [
      { a: { x: 500, y: 0 }, b: { x: 400, y: -40 } }, { a: { x: 500, y: 100 }, b: { x: 400, y: 20 } },
    ];
    const farRight: [BackplateSegment, BackplateSegment] = [
      { a: { x: 700, y: 0 }, b: { x: 800, y: -40 } }, { a: { x: 700, y: 100 }, b: { x: 800, y: 20 } },
    ];
    expect(solveTwoPointBackplatePerspective({ size: SIZE, first: farLeft, second: farRight }))
      .toMatchObject({ ok: false, code: "imaginary-focal" });
    // 소실점이 아주 멀면 f 가 커져 화각이 4° 아래가 된다.
    const toward = (from: BackplatePoint, vp: BackplatePoint): BackplateSegment => ({
      a: from, b: { x: from.x + (vp.x - from.x) * 0.01, y: from.y + (vp.y - from.y) * 0.01 },
    });
    const farA = { x: 600 - 20000, y: 400 }; const farB = { x: 600 + 20000, y: 400 };
    expect(solveTwoPointBackplatePerspective({
      size: SIZE,
      first: [toward({ x: 500, y: 300 }, farA), toward({ x: 500, y: 600 }, farA)],
      second: [toward({ x: 700, y: 300 }, farB), toward({ x: 700, y: 600 }, farB)],
    })).toMatchObject({ ok: false, code: "focal-range" });
    const tiny: [BackplateSegment, BackplateSegment] = [{ a: { x: 1, y: 1 }, b: { x: 3, y: 2 } }, ok[0]];
    expect(solveTwoPointBackplatePerspective({ size: SIZE, first: tiny, second: ok }))
      .toMatchObject({ ok: false, code: "short-line" });
    expect(solveTwoPointBackplatePerspective({ size: { width: 0, height: 10 }, first: ok, second: ok }))
      .toMatchObject({ ok: false, code: "surface" });
  });
});

describe("1점 투시", () => {
  it("수평선과 렌즈값으로 피치·롤만 맞춘다", () => {
    const truth: Truth = { fov: backplateLensToFovDeg(35), pitch: -9, yaw: 10, roll: 3 };
    const camera = truthCamera(truth);
    const forward = camera.getWorldDirection(new Vector3()).setY(0).normalize();
    const side = new Vector3().crossVectors(forward, new Vector3(0, 1, 0));
    const far = camera.position.clone().addScaledVector(forward, 1e5).setY(camera.position.y);
    const horizon = { a: project(camera, far.clone().addScaledVector(side, -2e4)), b: project(camera, far.clone().addScaledVector(side, 2e4)) };
    const solve = solveOnePointBackplatePerspective({ size: SIZE, horizon, lensMm: 35 });
    if (!solve.ok) throw new Error(solve.message);
    expect(solve.pitchDeg).toBeCloseTo(truth.pitch, 3);
    expect(solve.rollDeg).toBeCloseTo(truth.roll, 3);
    expect(solve.fovDeg).toBeCloseTo(truth.fov, 9);
    expect(backplateFovToLensMm(solve.fovDeg)).toBeCloseTo(35, 9);
    expect(solveOnePointBackplatePerspective({ size: SIZE, horizon, lensMm: 2 })).toMatchObject({ ok: false, code: "lens" });
  });
});

describe("발 위치 바닥 교차", () => {
  it("누른 화면 점에 캐릭터 루트가 서도록 카메라를 수평 이동한다", () => {
    const camera = truthCamera({ fov: 45, pitch: -15, yaw: 25, roll: 2 });
    const settings = settingsFrom(camera);
    const clicked = project(camera, new Vector3(1.3, 0, -0.6));
    const placed = placeBackplateCharacterOnGround({ camera: settings, size: SIZE, point: clicked, characterRoot: [0, 0, 0] });
    if (!placed.ok) throw new Error(placed.message);
    expect(placed.hit[0]).toBeCloseTo(1.3, 6);
    expect(placed.hit[2]).toBeCloseTo(-0.6, 6);
    const moved = cameraFromSettings(placed.camera);
    const root = project(moved, new Vector3(0, 0, 0));
    expect(root.x).toBeCloseTo(clicked.x, 5);
    expect(root.y).toBeCloseTo(clicked.y, 5);
    expect(placed.camera.position[1]).toBeCloseTo(settings.position[1], 9);
  });

  it("수평선 위를 누르면 거절한다", () => {
    const camera = truthCamera({ fov: 45, pitch: 0, yaw: 0, roll: 0 });
    const placed = placeBackplateCharacterOnGround({
      camera: settingsFrom(camera), size: SIZE, point: { x: 600, y: 100 }, characterRoot: [0, 0, 0],
    });
    expect(placed).toMatchObject({ ok: false });
  });
});
