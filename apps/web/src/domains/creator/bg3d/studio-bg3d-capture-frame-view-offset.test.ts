import { describe, expect, it, vi } from "vitest";
import { OrthographicCamera, PerspectiveCamera } from "three";

import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import {
  applyStudioBg3dCaptureFrameViewOffset,
  type StudioBg3dCaptureFrameCameraView,
  type StudioBg3dCaptureFrameViewCamera,
} from "./studio-bg3d-capture-frame-view-offset";

const VIEWPORT = Object.freeze({ width: 1_600, height: 900 });

function captureFrame(aspectRatio?: number) {
  const frame = resolveStudioBg3dCaptureFrame({
    viewportWidth: VIEWPORT.width,
    viewportHeight: VIEWPORT.height,
    aspectRatio,
  });
  if (!frame) throw new Error("Test capture frame should resolve.");
  return frame;
}

function cameraWithView(view: StudioBg3dCaptureFrameCameraView | null = null) {
  const camera = {
    isCamera: true,
    aspect: VIEWPORT.width / VIEWPORT.height,
    view,
    setViewOffset: vi.fn(),
    clearViewOffset: vi.fn(),
    updateProjectionMatrix: vi.fn(),
  } satisfies StudioBg3dCaptureFrameViewCamera;
  camera.setViewOffset.mockImplementation((fullWidth, fullHeight) => {
    // Mirror Three PerspectiveCamera's otherwise surprising side effect.
    camera.aspect = fullWidth / fullHeight;
  });
  return camera;
}

describe("applyStudioBg3dCaptureFrameViewOffset", () => {
  it("leaves an exact frame untouched even when no camera is available", () => {
    const release = applyStudioBg3dCaptureFrameViewOffset(
      null,
      captureFrame(),
      VIEWPORT,
    );

    expect(release).toBeTypeOf("function");
    expect(() => release?.()).not.toThrow();
  });

  it("fails closed when a cropped frame cannot be applied", () => {
    expect(
      applyStudioBg3dCaptureFrameViewOffset(null, captureFrame(1), VIEWPORT),
    ).toBeNull();
    expect(
      applyStudioBg3dCaptureFrameViewOffset(
        { isCamera: true },
        captureFrame(1),
        VIEWPORT,
      ),
    ).toBeNull();
    expect(
      applyStudioBg3dCaptureFrameViewOffset(
        {
          isCamera: true,
          aspect: VIEWPORT.width / VIEWPORT.height,
          setViewOffset: vi.fn(),
          clearViewOffset: vi.fn(),
        },
        captureFrame(1),
        VIEWPORT,
      ),
    ).toBeNull();
  });

  it("applies a centred crop without letting Three overwrite the live aspect", () => {
    const camera = cameraWithView();
    const originalAspect = camera.aspect;
    const release = applyStudioBg3dCaptureFrameViewOffset(
      camera,
      captureFrame(1),
      VIEWPORT,
    );

    expect(release).toBeTypeOf("function");
    expect(camera.setViewOffset).toHaveBeenCalledOnce();
    expect(camera.setViewOffset).toHaveBeenCalledWith(
      1_000,
      1_000,
      218.75,
      0,
      562.5,
      1_000,
    );
    expect(camera.aspect).toBe(originalAspect);
    expect(camera.updateProjectionMatrix).toHaveBeenCalledOnce();

    release?.();
    expect(camera.clearViewOffset).toHaveBeenCalledOnce();
    expect(camera.setViewOffset).toHaveBeenCalledOnce();
    expect(camera.aspect).toBe(originalAspect);
    expect(camera.updateProjectionMatrix).toHaveBeenCalledTimes(2);
  });

  it("composes with and exactly restores an existing camera view", () => {
    const previous = Object.freeze({
      enabled: true,
      fullWidth: 1_000,
      fullHeight: 1_000,
      offsetX: 100,
      offsetY: 50,
      width: 800,
      height: 900,
    });
    const camera = cameraWithView(previous);
    const originalAspect = camera.aspect;
    const release = applyStudioBg3dCaptureFrameViewOffset(
      camera,
      captureFrame(1),
      VIEWPORT,
    );

    expect(camera.setViewOffset).toHaveBeenNthCalledWith(
      1,
      1_000,
      1_000,
      275,
      50,
      450,
      900,
    );

    release?.();
    expect(camera.setViewOffset).toHaveBeenNthCalledWith(
      2,
      previous.fullWidth,
      previous.fullHeight,
      previous.offsetX,
      previous.offsetY,
      previous.width,
      previous.height,
    );
    expect(camera.clearViewOffset).not.toHaveBeenCalled();
    expect(camera.aspect).toBe(originalAspect);
    expect(camera.updateProjectionMatrix).toHaveBeenCalledTimes(2);
  });

  it("synchronizes drifted perspective and orthographic camera aspect to the capture viewport and restores on release", () => {
    const driftedPerspective = cameraWithView();
    driftedPerspective.aspect = 1; // quad-view / pre-resize drift vs 16:9 viewport
    const releaseExact = applyStudioBg3dCaptureFrameViewOffset(
      driftedPerspective,
      captureFrame(),
      VIEWPORT,
    );
    expect(driftedPerspective.aspect).toBeCloseTo(VIEWPORT.width / VIEWPORT.height, 6);
    expect(driftedPerspective.updateProjectionMatrix).toHaveBeenCalledOnce();
    releaseExact?.();
    expect(driftedPerspective.aspect).toBe(1);
    expect(driftedPerspective.updateProjectionMatrix).toHaveBeenCalledTimes(2);

    const driftedOrtho = {
      isCamera: true,
      left: -5,
      right: 5,
      top: 5,
      bottom: -5,
      view: null,
      setViewOffset: vi.fn(),
      clearViewOffset: vi.fn(),
      updateProjectionMatrix: vi.fn(),
    } satisfies StudioBg3dCaptureFrameViewCamera;
    const releaseOrtho = applyStudioBg3dCaptureFrameViewOffset(
      driftedOrtho,
      captureFrame(),
      VIEWPORT,
    );
    expect((driftedOrtho.right - driftedOrtho.left) / (driftedOrtho.top - driftedOrtho.bottom))
      .toBeCloseTo(VIEWPORT.width / VIEWPORT.height, 6);
    releaseOrtho?.();
    expect(driftedOrtho.left).toBe(-5);
    expect(driftedOrtho.right).toBe(5);
  });

  it("같은 카메라의 새 렌즈 창을 보존하고 이미 해제한 옛 복원을 다시 적용하지 않는다", () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, captureFrame(1), VIEWPORT);
    const captured = camera.clone();
    camera.setViewOffset(1600, 900, 120, -45, 1600, 900);
    const replacement = camera.clone();

    release?.();
    expect(camera.view).toEqual(replacement.view);
    expect(camera.aspect).toBe(replacement.aspect);
    expect(camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);

    camera.copy(captured);
    release?.();
    expect(camera.view).toEqual(captured.view);
    expect(camera.projectionMatrix.equals(captured.projectionMatrix)).toBe(true);
  });

  it.each(["exact", "crop"] as const)("%s 프레임에서도 새 투영행렬을 이전 종횡비로 다시 계산하지 않는다", fit => {
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, captureFrame(fit === "crop" ? 1 : undefined), VIEWPORT);
    expect(camera.aspect).toBe(16 / 9);
    camera.fov = 35;
    camera.updateProjectionMatrix();
    const replacement = camera.clone();

    release?.();
    expect(camera.aspect).toBe(replacement.aspect);
    expect(camera.view).toEqual(replacement.view);
    expect(camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);
  });

  it.each(["exact", "crop"] as const)("%s 직교 프레임의 새 경계를 이전 가로 범위로 덮어쓰지 않는다", fit => {
    const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, captureFrame(fit === "crop" ? 1 : undefined), VIEWPORT);
    camera.left = -4; camera.right = 6; camera.top = 8; camera.bottom = -8;
    camera.updateProjectionMatrix();
    const replacement = camera.clone();

    release?.();
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-4, 6, 8, -8]);
    expect(camera.view).toEqual(replacement.view);
    expect(camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);
  });

  it("투영행렬을 제공하지 않는 어댑터도 변경된 종횡비를 보존한다", () => {
    const camera = cameraWithView();
    camera.aspect = 1;
    const release = applyStudioBg3dCaptureFrameViewOffset(camera, captureFrame(), VIEWPORT);
    camera.aspect = 2;
    release?.();
    expect(camera.aspect).toBe(2);
    expect(camera.updateProjectionMatrix).toHaveBeenCalledOnce();
  });
});
