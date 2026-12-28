import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import {
  fitStudioBg3dCameraToBounds,
  resolveStudioBg3dOrthographicZoom,
} from "./studio-bg3d-camera-framing";
import type { StudioBg3dCameraFramingBounds } from "./studio-bg3d-camera-framing";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const CAMERA = Object.freeze({
  position: [4, 3, 6] as const,
  target: [0, 0, 0] as const,
  fovDegrees: 50,
  projection: "perspective" as const,
  zoom: 1,
});

const UNIT_BOUNDS = Object.freeze({
  min: [-1, -1, -1] as const,
  max: [1, 1, 1] as const,
});

function cameraForProjection(
  view: StudioBg3dCameraSettings,
  aspect: number,
  frustum = { width: 20, height: 10 },
  exportAspectRatio?: number,
) {
  const camera = view.projection === "orthographic"
    ? new THREE.OrthographicCamera(-frustum.width / 2, frustum.width / 2, frustum.height / 2, -frustum.height / 2, 0.1, 20_000)
    : new THREE.PerspectiveCamera(view.fovDegrees, aspect, 0.1, 20_000);
  expect(applyStudioBg3dViewToThreeCamera(camera, null, view)).toBe(true);
  if (camera instanceof THREE.PerspectiveCamera) expect(camera.aspect).toBeCloseTo(aspect);
  if (exportAspectRatio !== undefined) {
    const viewport = { width: aspect * 1_000, height: 1_000 };
    const frame = resolveStudioBg3dCaptureFrame({
      viewportWidth: viewport.width, viewportHeight: viewport.height, aspectRatio: exportAspectRatio,
    });
    if (!frame) throw new Error("삽입 프레임을 계산하지 못했습니다.");
    expect(applyStudioBg3dCaptureFrameViewOffset(camera, frame, viewport)).not.toBeNull();
  }
  return camera;
}

function projectedCorners(
  view: StudioBg3dCameraSettings,
  bounds: StudioBg3dCameraFramingBounds,
  aspect: number,
  frustum = { width: 20, height: 10 },
  exportAspectRatio?: number,
) {
  const camera = cameraForProjection(view, aspect, frustum, exportAspectRatio);
  const points: THREE.Vector3[] = [];
  for (const x of [bounds.min[0], bounds.max[0]]) {
    for (const y of [bounds.min[1], bounds.max[1]]) {
      for (const z of [bounds.min[2], bounds.max[2]]) {
        const point = new THREE.Vector3(x, y, z).project(camera);
        expect(Math.abs(point.x)).toBeLessThanOrEqual(1 + 1e-10);
        expect(Math.abs(point.y)).toBeLessThanOrEqual(1 + 1e-10);
        expect(Math.abs(point.z)).toBeLessThanOrEqual(1 + 1e-10);
        points.push(point);
      }
    }
  }
  return points;
}

describe("인물 컷의 가로 위치", () => {
  const bounds = { min: [1, -1, 3], max: [3, 3, 5] } as const;
  const center = new THREE.Vector3(2, 1, 4);
  const padding = 1.25;
  const padded = { min: [0.75, -1.5, 2.75], max: [3.25, 3.5, 5.25] } as const;
  const anchors = [["left", 1 / 3], ["center", 1 / 2], ["right", 2 / 3]] as const;

  for (const projection of ["perspective", "orthographic"] as const) {
    it.each([
      [1440 / 900, 9 / 16, 0.22, -0.11],
      [375 / 812, 16 / 9, -0.24, 0.035],
      [1, 0.25, -2, 0.075],
      [1, 4, 2, -0.04],
    ])(`${projection} 화면비 %s에서 출력비 %s로 잘라도 중심과 여덟 모서리의 여백을 지킨다`, (aspect, ratio, sx, sy) => {
      const camera = { ...CAMERA, projection, zoom: 1.75, lensShift: [sx, sy], up: [0.6, 0.8, 0],
        ...(projection === "orthographic" && { orthographicHeight: 12 }) } as const;
      const frustum = { width: 12 * aspect, height: 12 };
      const backward = new THREE.Vector3(...camera.position).sub(new THREE.Vector3(...camera.target)).normalize();
      const right = new THREE.Vector3(...camera.up).cross(backward).normalize();
      for (const [subjectAnchor, fraction] of anchors) {
        const view = fitStudioBg3dCameraToBounds({
          camera, bounds, padding, subjectAnchor, viewportAspect: aspect, exportAspectRatio: ratio,
          orthographicFrustumAtZoomOne: frustum,
        });
        if (!view) throw new Error("가로 위치를 맞추지 못했습니다.");
        expect(view).toMatchObject({ projection, up: camera.up, lensShift: camera.lensShift, fovDegrees: camera.fovDegrees });
        if (projection === "perspective") expect(view.zoom).toBe(camera.zoom);
        else expect(view.orthographicHeight).toBe(12);
        const target = new THREE.Vector3(...view.target);
        const direction = new THREE.Vector3(...view.position).sub(target).normalize();
        expect(direction.distanceTo(backward)).toBeLessThan(1e-10);
        expect(target.sub(center).cross(right).length()).toBeLessThan(1e-10);
        const point = center.clone().project(cameraForProjection(view, aspect, frustum, ratio));
        expect((point.x + 1) / 2).toBeCloseTo(fraction, 10);
        expect(point.y).toBeCloseTo(2 * sy * Math.max(1, ratio / aspect), 10);
        projectedCorners(view, padded, aspect, frustum, ratio);
      }
    });

    it(`${projection} 가로 위치를 생략한 구도는 수평 렌즈 이동을 그대로 보여 준다`, () => {
      const camera = { ...CAMERA, projection, lensShift: [0.12, -0.05] } as const;
      const input = { camera, bounds, viewportAspect: 2, exportAspectRatio: 1, orthographicFrustumAtZoomOne: { width: 20, height: 10 } };
      const original = fitStudioBg3dCameraToBounds(input);
      const centered = fitStudioBg3dCameraToBounds({ ...input, subjectAnchor: "center" });
      if (!original || !centered) throw new Error("중앙 구도를 계산하지 못했습니다.");
      expect(original.target).toEqual(center.toArray());
      expect(center.clone().project(cameraForProjection(original, 2, undefined, 1)).x).toBeCloseTo(-0.48, 10);
      expect(center.clone().project(cameraForProjection(centered, 2, undefined, 1)).x).toBeCloseTo(0, 10);
      const neutral = { ...input, camera: { ...camera, lensShift: [0, 0] as const } };
      expect(fitStudioBg3dCameraToBounds({ ...neutral, subjectAnchor: "center" })).toEqual(fitStudioBg3dCameraToBounds(neutral));
    });
  }

  it("화면 회전 직후 직교 카메라의 이전 폭 대신 실제 삽입 프레임의 폭을 따른다", () => {
    const camera = { ...CAMERA, projection: "orthographic", lensShift: [0.08, 0.03] } as const;
    const frustum = { width: 16, height: 9 };
    const view = fitStudioBg3dCameraToBounds({
      camera, bounds, padding, subjectAnchor: "right", viewportAspect: 9 / 16, exportAspectRatio: 0.5,
      orthographicFrustumAtZoomOne: frustum,
    });
    if (!view) throw new Error("세로 화면으로 회전한 구도를 계산하지 못했습니다.");
    const point = center.clone().project(cameraForProjection(view, 9 / 16, frustum, 0.5));
    expect(point.x).toBeCloseTo(1 / 3, 10);
    projectedCorners(view, padded, 9 / 16, frustum, 0.5);
  });

  it("깊이가 큰 피사체의 앞쪽 모서리까지 담되 남는 공간만큼 불필요하게 물러나지 않는다", () => {
    const camera = { ...CAMERA, position: [0, 0, 8], lensShift: [-0.3, 0], twoPointLocked: true } as const;
    const deep = { min: [-1, -0.25, -2], max: [1, 0.25, 2] } as const;
    const view = fitStudioBg3dCameraToBounds({ camera, bounds: deep, viewportAspect: 1, padding: 1, subjectAnchor: "left" });
    if (!view) throw new Error("깊이가 있는 피사체를 맞추지 못했습니다.");
    expect(view.twoPointLocked).toBe(true);
    expect(Math.min(...projectedCorners(view, deep, 1).map(point => point.x))).toBeCloseTo(-1, 10);
    expect(new THREE.Vector3().project(cameraForProjection(view, 1)).x).toBeCloseTo(-1 / 3, 10);
  });

  it("정수직 시점과 가까운 절단면에서도 위쪽 축과 가로 위치를 지킨다", () => {
    const camera = { ...CAMERA, position: [0, 10, 0], nearClip: 50 } as const;
    const flat = { min: [-1, 0, -1], max: [1, 0, 1] } as const;
    const view = fitStudioBg3dCameraToBounds({ camera, bounds: flat, viewportAspect: 1, subjectAnchor: "right" });
    if (!view) throw new Error("수직 구도를 계산하지 못했습니다.");
    expect(view.position[1] - view.target[1]).toBeGreaterThanOrEqual(50.5);
    expect(new THREE.Vector3().project(cameraForProjection(view, 1)).x).toBeCloseTo(1 / 3, 10);
    projectedCorners(view, flat, 1);
  });

  it("카메라 위치·거리·줌 또는 수직 렌즈 이동 한계 안에 담을 수 없으면 적용하지 않는다", () => {
    const camera = { ...CAMERA, position: [0, 0, 5] } as const;
    const input = { camera, bounds: UNIT_BOUNDS, viewportAspect: 1, subjectAnchor: "left", padding: 1 } as const;
    expect(fitStudioBg3dCameraToBounds({ ...input, bounds: { min: [9999.8, -1, -1], max: [10000, 1, 1] } })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({ ...input, maxDistance: 4 })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({ ...input, camera: { ...camera, projection: "orthographic" },
      orthographicFrustumAtZoomOne: { width: 2, height: 2 }, minZoom: 0.8 })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({ ...input, camera: { ...camera, lensShift: [0, 0.25] }, exportAspectRatio: 2 })).toBeNull();
  });
});

describe("Studio BG3D camera framing", () => {
  it("명시한 높이를 보존한 채 실제 장면 절두체의 화면 맞춤 zoom을 계산한다", () => {
    const camera = { ...CAMERA, projection: "orthographic" as const, orthographicHeight: 8, zoom: 2 };
    const result = fitStudioBg3dCameraToBounds({ camera, bounds: UNIT_BOUNDS, viewportAspect: 2,
      orthographicFrustumAtZoomOne: { width: 16, height: 8 }, padding: 1 });
    expect(result?.orthographicHeight).toBe(8);
    expect(Object.isFrozen(result)).toBe(true);
    expect(camera.zoom).toBe(2);
    if (!result) throw new Error("평행 화면 맞춤 결과가 필요합니다.");
    projectedCorners(result, UNIT_BOUNDS, 2, { width: 16, height: 8 });
    expect(fitStudioBg3dCameraToBounds({ camera: { ...camera, orthographicHeight: 100_000 }, bounds: UNIT_BOUNDS,
      viewportAspect: 10, orthographicFrustumAtZoomOne: { width: 1_000_000, height: 100_000 } })?.orthographicHeight).toBe(100_000);
    expect(fitStudioBg3dCameraToBounds({ camera: { ...camera, orthographicHeight: 0 }, bounds: UNIT_BOUNDS,
      viewportAspect: 2, orthographicFrustumAtZoomOne: { width: 16, height: 8 } })).toBeNull();
  });
  it("fits projected bounds while preserving the camera direction and composition fields", () => {
    const result = fitStudioBg3dCameraToBounds({
      camera: {
        ...CAMERA,
        lensShift: [0.1, -0.05],
        nearClip: 0.025,
        up: [0, 0.8, 0.6],
      },
      bounds: { min: [9, 19, 29], max: [11, 21, 31] },
      viewportAspect: 16 / 9,
      padding: 1,
    });

    expect(result).not.toBeNull();
    expect(result?.target).toEqual([10, 20, 30]);
    expect(result).toMatchObject({
      fovDegrees: 50,
      projection: "perspective",
      zoom: 1,
      lensShift: [0.1, -0.05],
      nearClip: 0.025,
      up: [0, 0.8, 0.6],
    });
    const originalDirection = CAMERA.position.map((value, index) => value - CAMERA.target[index]);
    const nextDirection = result!.position.map((value, index) => value - result!.target[index]);
    const cross = [
      originalDirection[1] * nextDirection[2] - originalDirection[2] * nextDirection[1],
      originalDirection[2] * nextDirection[0] - originalDirection[0] * nextDirection[2],
      originalDirection[0] * nextDirection[1] - originalDirection[1] * nextDirection[0],
    ];
    expect(Math.hypot(...cross)).toBeCloseTo(0, 10);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result?.position)).toBe(true);
    expect(Object.isFrozen(result?.target)).toBe(true);
    expect(Object.isFrozen(result?.up)).toBe(true);
  });

  it("moves farther back for a narrow viewport and an off-centre lens shift", () => {
    const distance = (position: readonly number[], target: readonly number[]) => Math.hypot(
      position[0] - target[0],
      position[1] - target[1],
      position[2] - target[2],
    );
    const wide = fitStudioBg3dCameraToBounds({
      camera: CAMERA,
      bounds: UNIT_BOUNDS,
      viewportAspect: 16 / 9,
      padding: 1,
    });
    const narrow = fitStudioBg3dCameraToBounds({
      camera: CAMERA,
      bounds: UNIT_BOUNDS,
      viewportAspect: 9 / 16,
      padding: 1,
    });
    const shifted = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, lensShift: [0, 0.2] },
      bounds: UNIT_BOUNDS,
      viewportAspect: 16 / 9,
      padding: 1,
    });

    expect(distance(narrow!.position, narrow!.target)).toBeGreaterThan(
      distance(wide!.position, wide!.target),
    );
    expect(distance(shifted!.position, shifted!.target)).toBeGreaterThan(
      distance(wide!.position, wide!.target),
    );
  });

  it("uses a minimum subject radius for point-like bounds and a minimum camera distance", () => {
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [0, 0, 5] },
      bounds: { min: [2, 3, 4], max: [2, 3, 4] },
      viewportAspect: 1,
      padding: 1,
      minimumRadius: 0.01,
      minDistance: 3,
    });
    expect(result?.target).toEqual([2, 3, 4]);
    expect(Math.hypot(
      result!.position[0] - result!.target[0],
      result!.position[1] - result!.target[1],
      result!.position[2] - result!.target[2],
    )).toBeCloseTo(3);
  });

  it("fits orthographic bounds from the live zoom-one frustum and preserves camera distance", () => {
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [0, 0, 6], projection: "orthographic", zoom: 7 },
      bounds: UNIT_BOUNDS,
      viewportAspect: 2,
      orthographicFrustumAtZoomOne: { width: 20, height: 10 },
      padding: 1,
    });
    expect(result?.zoom).toBeCloseTo(5);
    expect(result?.projection).toBe("orthographic");
    expect(Math.hypot(
      result!.position[0] - result!.target[0],
      result!.position[1] - result!.target[1],
      result!.position[2] - result!.target[2],
    )).toBeCloseTo(6);
    projectedCorners(result!, UNIT_BOUNDS, 2);
  });

  it("moves a perspective fit beyond the persisted near plane", () => {
    const nearClip = 50;
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, nearClip },
      bounds: UNIT_BOUNDS,
      viewportAspect: 16 / 9,
      padding: 1,
    });

    expect(result).not.toBeNull();
    const distance = Math.hypot(
      result!.position[0] - result!.target[0],
      result!.position[1] - result!.target[1],
      result!.position[2] - result!.target[2],
    );
    expect(distance).toBeGreaterThan(nearClip);
    const corners = projectedCorners(result!, UNIT_BOUNDS, 16 / 9);
    expect(Math.min(...corners.map((corner) => corner.z))).toBeCloseTo(-1);
  });

  it("moves an orthographic fit beyond the near plane without changing its fitted zoom", () => {
    const nearClip = 50;
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [0, 0, 6], projection: "orthographic", nearClip, zoom: 7 },
      bounds: UNIT_BOUNDS,
      viewportAspect: 2,
      orthographicFrustumAtZoomOne: { width: 20, height: 10 },
      padding: 1,
    });

    expect(result).not.toBeNull();
    const distance = Math.hypot(
      result!.position[0] - result!.target[0],
      result!.position[1] - result!.target[1],
      result!.position[2] - result!.target[2],
    );
    expect(result?.zoom).toBeCloseTo(5);
    expect(distance).toBeCloseTo(nearClip + 1);
    projectedCorners(result!, UNIT_BOUNDS, 2);
  });

  it("clamps orthographic button zoom with the perspective distance-factor convention", () => {
    expect(resolveStudioBg3dOrthographicZoom({
      currentZoom: 1,
      distanceFactor: 0.82,
    })).toBeCloseTo(1 / 0.82);
    expect(resolveStudioBg3dOrthographicZoom({
      currentZoom: 1,
      distanceFactor: 1.22,
    })).toBeCloseTo(1 / 1.22);
    expect(resolveStudioBg3dOrthographicZoom({
      currentZoom: 99,
      distanceFactor: 0.05,
    })).toBe(100);
    expect(resolveStudioBg3dOrthographicZoom({
      currentZoom: 0.1,
      distanceFactor: 20,
    })).toBe(0.1);
  });

  it.each([
    ["portrait subject", 9 / 16, [-0.4, -3, -0.2], [0.4, 3, 0.2], "y"],
    ["wide room", 16 / 9, [-6, -1, -0.2], [6, 1, 0.2], "x"],
  ] as const)("uses the available frame around a %s", (_label, aspect, min, max, axis) => {
    const bounds = { min, max };
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [0, 0, 10] }, bounds, viewportAspect: aspect,
    });
    expect(result).not.toBeNull();
    const corners = projectedCorners(result!, bounds, aspect);
    const occupied = Math.max(...corners.map((point) => point[axis]))
      - Math.min(...corners.map((point) => point[axis]));
    // At least 82.5% of the limiting frame dimension, with the full requested margin retained.
    // The previous sphere fit shrank the portrait subject to roughly half the frame height.
    expect(occupied).toBeGreaterThan(1.65);
    expect(occupied).toBeLessThan(1.8);
  });

  for (const projection of ["perspective", "orthographic"] as const) {
    it.each([
      [16 / 9, 9 / 16], [9 / 16, 16 / 9], [1, 0.25], [1, 4],
    ])(`${projection} keeps the selection inside the actual export crop from %s to %s`, (aspect, exportAspectRatio) => {
      const bounds = { min: [-3, -1, -2], max: [4, 5, 1] } as const;
      const frustum = { width: 10 * aspect, height: 10 };
      const result = fitStudioBg3dCameraToBounds({
        camera: { ...CAMERA, projection, zoom: 1.75, lensShift: [0.03, -0.02], up: [0.6, 0.8, 0] },
        bounds, viewportAspect: aspect, exportAspectRatio, orthographicFrustumAtZoomOne: frustum,
      });
      expect(result).not.toBeNull();
      projectedCorners(result!, bounds, aspect, frustum, exportAspectRatio);
    });

    it.each([9 / 16, 1, 16 / 9])(`${projection} contains every corner at aspect %s with roll, shift and zoom`, (aspect) => {
      const bounds = { min: [-3, -1, -7], max: [1, 5, 2] } as const;
      for (const up of [[0, 1, 0], [0.6, 0.8, 0], [-0.8, 0.6, 0]] as const) {
        const result = fitStudioBg3dCameraToBounds({
          camera: { ...CAMERA, projection, up, zoom: 2.5, lensShift: [0.18, -0.12] },
          bounds,
          viewportAspect: aspect,
          orthographicFrustumAtZoomOne: { width: 10 * aspect, height: 10 },
        });
        expect(result).not.toBeNull();
        projectedCorners(result!, bounds, aspect, { width: 10 * aspect, height: 10 });
      }
    });
  }

  it("frames a vertical legacy camera with the same stable up fallback as the live camera", () => {
    const result = fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [0, 10, 0] },
      bounds: UNIT_BOUNDS,
      viewportAspect: 9 / 16,
    });
    expect(result).not.toBeNull();
    projectedCorners(result!, UNIT_BOUNDS, 9 / 16);
  });

  it("fails closed when a bounded perspective fit is impossible", () => {
    expect(fitStudioBg3dCameraToBounds({
      camera: CAMERA,
      bounds: { min: [-100, -100, -100], max: [100, 100, 100] },
      viewportAspect: 1,
      maxDistance: 10,
    })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, position: [9_999, 0, 0], target: [9_998, 0, 0] },
      bounds: { min: [9_998, -1, -1], max: [10_000, 1, 1] },
      viewportAspect: 1,
    })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, nearClip: 50 },
      bounds: UNIT_BOUNDS,
      viewportAspect: 1,
      maxDistance: 40,
    })).toBeNull();
    expect(fitStudioBg3dCameraToBounds({
      camera: { ...CAMERA, projection: "orthographic", nearClip: 50 },
      bounds: UNIT_BOUNDS,
      viewportAspect: 1,
      orthographicFrustumAtZoomOne: { width: 20, height: 10 },
      maxDistance: 40,
    })).toBeNull();
  });

  it.each([
    ["inverted bounds", { camera: CAMERA, bounds: { min: [1, 0, 0], max: [0, 1, 1] }, viewportAspect: 1 }],
    ["non-finite bounds", { camera: CAMERA, bounds: { min: [0, 0, 0], max: [1, Number.NaN, 1] }, viewportAspect: 1 }],
    ["degenerate direction", { camera: { ...CAMERA, position: [0, 0, 0] }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["invalid FOV", { camera: { ...CAMERA, fovDegrees: 180 }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["invalid near plane", { camera: { ...CAMERA, nearClip: 0 }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["invalid up vector", { camera: { ...CAMERA, up: [0, 0, 0] }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["invalid aspect", { camera: CAMERA, bounds: UNIT_BOUNDS, viewportAspect: 0 }],
    ["invalid subject anchor", { camera: CAMERA, bounds: UNIT_BOUNDS, viewportAspect: 1, subjectAnchor: "outside" }],
    ["unframeable lens shift", { camera: { ...CAMERA, lensShift: [0.5, 0] }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["lens target outside export crop", { camera: { ...CAMERA, lensShift: [0.2, 0] }, bounds: UNIT_BOUNDS, viewportAspect: 16 / 9, exportAspectRatio: 9 / 16 }],
    ["missing ortho frustum", { camera: { ...CAMERA, projection: "orthographic" }, bounds: UNIT_BOUNDS, viewportAspect: 1 }],
    ["invalid ortho frustum", { camera: { ...CAMERA, projection: "orthographic" }, bounds: UNIT_BOUNDS, viewportAspect: 1, orthographicFrustumAtZoomOne: { width: 0, height: 10 } }],
  ] as const)("rejects %s", (_label, input) => {
    expect(fitStudioBg3dCameraToBounds(input as never)).toBeNull();
  });

  it("rejects malformed orthographic zoom requests", () => {
    expect(resolveStudioBg3dOrthographicZoom({ currentZoom: Number.NaN, distanceFactor: 1 })).toBeNull();
    expect(resolveStudioBg3dOrthographicZoom({ currentZoom: 1, distanceFactor: 0 })).toBeNull();
    expect(resolveStudioBg3dOrthographicZoom({ currentZoom: 1, distanceFactor: 1, minZoom: 2, maxZoom: 1 })).toBeNull();
  });
});
