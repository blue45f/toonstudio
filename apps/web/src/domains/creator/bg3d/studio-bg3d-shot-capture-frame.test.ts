import { STUDIO_STAGE_AUTO_FRAMING_PROFILE, STUDIO_STAGE_SHOT_FRAMING_PROFILE } from "./studio-bg3d-shot-framing-contract";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { withStudioBg3dShotCaptureFrame } from "./studio-bg3d-shot-capture-frame";
import { createStudioBg3dTileCamera, snapshotStudioBg3dCaptureCamera } from "./studio-bg3d-tile-camera";
import { FRAMING_OWNER } from "./studio-bg3d-shot-framing.test-fixture";
import type { StudioBg3dShotBatchCaptureOwner, StudioBg3dShotBatchFrozenCaptureSpec } from "./studio-bg3d-shot-batch-plan";

function captureSpec(exportAspectRatio: number | null): StudioBg3dShotBatchFrozenCaptureSpec {
  return { exportAspectRatio, width: Math.round(640 * (exportAspectRatio ?? 16 / 9)), height: 640, requestedHeight: 640, wasReduced: false,
    includeDepth: true, shadows: false, shadowMapSize: 0, background: { color: "#ffffff", alpha: 1 } };
}

function cameraFor(kind: "perspective" | "orthographic") {
  const camera = kind === "perspective" ? new PerspectiveCamera(48, 16 / 9, 0.1, 100)
    : new OrthographicCamera(-16 / 9, 16 / 9, 1, -1, 0.1, 100);
  camera.position.set(2, 3, 7); camera.lookAt(0, 1, 0); camera.zoom = 1.15;
  camera.setViewOffset(1600, 900, 90, -35, 1600, 900);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return camera;
}

const points = [new Vector3(0, 1, 0), new Vector3(0.6, 1.2, -1), new Vector3(-0.5, 0.7, 0.3)];

describe("배치 캡처의 실제 카메라 프레임", () => {
  it.each(["perspective", "orthographic"] as const)("%s의 기존 렌즈 이동 위에 crop을 한 번만 적용하고 모든 타일·패스를 같은 구도로 만든다", async kind => {
    for (const aspect of [1, 9 / 16, 21 / 9]) {
      const camera = cameraFor(kind), original = camera.projectionMatrix.clone(), originalView = { ...camera.view };
      const before = points.map(point => point.clone().project(camera));
      const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 1600, viewportHeight: 900, aspectRatio: aspect });
      if (!frame) throw new Error("프레임 계산 실패");
      await withStudioBg3dShotCaptureFrame({ owner: FRAMING_OWNER, capture: captureSpec(aspect), camera }, async () => {
        const frozen = snapshotStudioBg3dCaptureCamera(camera), fullWidth = Math.round(480 * aspect), fullHeight = 480;
        for (const _pass of ["beauty", "depth", "normal"]) {
          points.forEach((point, i) => {
            const projected = point.clone().project(camera);
            expect(projected.x).toBeCloseTo(before[i].x * frame.scaleX, 10);
            expect(projected.y).toBeCloseTo(before[i].y * frame.scaleY, 10);
          });
          for (const [x, y] of [[0, 0], [fullWidth / 2, 0], [0, 240], [fullWidth / 2, 240]]) {
            const width = fullWidth / 2, height = 240;
            const tileCamera = createStudioBg3dTileCamera(frozen, { x, y, width, height, fullWidth, fullHeight });
            points.forEach(point => {
              const full = point.clone().project(camera), tile = point.clone().project(tileCamera);
              const fullPixelX = ((tile.x + 1) * 0.5 * width + x) / fullWidth * 2 - 1;
              const fullPixelY = 1 - ((1 - tile.y) * 0.5 * height + y) / fullHeight * 2;
              expect(fullPixelX).toBeCloseTo(full.x, 10); expect(fullPixelY).toBeCloseTo(full.y, 10);
              expect(tile.z).toBeCloseTo(full.z, 10);
            });
          }
        }
      });
      expect(camera.projectionMatrix.equals(original)).toBe(true);
      expect(camera.view).toEqual(originalView);
    }
  });

  it.each(["perspective", "orthographic"] as const)("%s는 세로 화면에서도 가로 구도를 원래 세로 화각으로 촬영하고 복원한다", async kind => {
    const owner: StudioBg3dShotBatchCaptureOwner = { ...FRAMING_OWNER, framingProfileId: STUDIO_STAGE_SHOT_FRAMING_PROFILE, sourceWidth: 900, sourceHeight: 1600 };
    const camera = cameraFor(kind), wide = cameraFor(kind);
    if (camera instanceof PerspectiveCamera) camera.aspect = 9 / 16;
    else { camera.left = -9 / 16; camera.right = 9 / 16; }
    camera.updateProjectionMatrix();
    const portrait = camera.projectionMatrix.clone(), lens = { ...camera.view };
    const render = async () => {
      const frozen = snapshotStudioBg3dCaptureCamera(camera);
      const tile = createStudioBg3dTileCamera(frozen, { x: 640, y: 0, width: 640, height: 720, fullWidth: 1280, fullHeight: 720 });
      for (const point of points) {
        const desired = point.clone().project(wide);
        const actual = point.clone().project(camera), tiled = point.clone().project(tile);
        expect(actual.x).toBeCloseTo(desired.x, 10);
        expect(actual.y).toBeCloseTo(desired.y, 10);
        expect((tiled.x + 1) / 2).toBeCloseTo(desired.x, 10);
        expect(tiled.y).toBeCloseTo(desired.y, 10);
      }
    };
    const input = { owner, capture: captureSpec(16 / 9), camera };
    await withStudioBg3dShotCaptureFrame(input, render);
    expect(camera.projectionMatrix.equals(portrait)).toBe(true);
    const aborted = new DOMException("중단", "AbortError");
    await expect(withStudioBg3dShotCaptureFrame(input, async () => { await render(); throw aborted; })).rejects.toBe(aborted);
    expect(camera.projectionMatrix.equals(portrait)).toBe(true);
    expect(camera.view).toEqual(lens);
    await withStudioBg3dShotCaptureFrame({ ...input, capture: captureSpec(null) }, async () => {
      expect(camera.projectionMatrix.equals(portrait)).toBe(true);
    });
    const automatic: StudioBg3dShotBatchCaptureOwner = { ...owner, framingProfileId: STUDIO_STAGE_AUTO_FRAMING_PROFILE, exportAspectRatio: 16 / 9 };
    await withStudioBg3dShotCaptureFrame({ ...input, owner: automatic, capture: captureSpec(null) }, render);
    expect(camera.projectionMatrix.equals(portrait)).toBe(true);
    await withStudioBg3dShotCaptureFrame({ ...input, owner: automatic, capture: captureSpec(9 / 16) }, async () => {
      expect(camera.projectionMatrix.equals(portrait)).toBe(true);
    });
    const submit = vi.fn(async () => true);
    await expect(withStudioBg3dShotCaptureFrame({ ...input, camera: null }, submit)).rejects.toThrow("실제 카메라");
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(["Error", "AbortError", "TimeoutError"])("%s 이후 원래 렌즈·확대·뷰 창을 복원한다", async name => {
    const camera = cameraFor("perspective"), original = camera.projectionMatrix.clone(), originalView = { ...camera.view };
    const controller = new AbortController(), error = Object.assign(new Error("실패"), { name });
    await expect(withStudioBg3dShotCaptureFrame({ owner: FRAMING_OWNER, capture: captureSpec(9 / 16), camera, signal: controller.signal }, async () => {
      expect(camera.projectionMatrix.equals(original)).toBe(false);
      if (name === "AbortError") controller.abort(error);
      throw error;
    })).rejects.toBe(error);
    expect(camera.projectionMatrix.equals(original)).toBe(true); expect(camera.view).toEqual(originalView);
  });

  it("미리 취소되거나 실제 crop 카메라가 없으면 캡처를 시작하지 않는다", async () => {
    const callback = vi.fn(async () => 1), controller = new AbortController(); controller.abort();
    await expect(withStudioBg3dShotCaptureFrame({ owner: FRAMING_OWNER, capture: captureSpec(1), camera: cameraFor("perspective"), signal: controller.signal }, callback)).rejects.toMatchObject({ name: "AbortError" });
    await expect(withStudioBg3dShotCaptureFrame({ owner: FRAMING_OWNER, capture: captureSpec(1), camera: null }, callback)).rejects.toThrow("실제 카메라");
    expect(callback).not.toHaveBeenCalled();
  });

  it("이전 복구 계획은 당시의 전체 뷰포트 투영을 유지한다", async () => {
    const { framingProfileId: _profile, ...owner } = FRAMING_OWNER;
    const { exportAspectRatio: _aspect, ...capture } = captureSpec(1);
    const camera = cameraFor("orthographic"), original = camera.projectionMatrix.clone();
    await withStudioBg3dShotCaptureFrame({ owner, capture, camera }, async () => {
      expect(camera.projectionMatrix.equals(original)).toBe(true);
    });
    expect(camera.projectionMatrix.equals(original)).toBe(true);
  });
});
