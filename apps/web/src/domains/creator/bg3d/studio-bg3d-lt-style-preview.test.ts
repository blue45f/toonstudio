import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dLtStylePreview } from "./studio-bg3d-lt-style-preview";
import { renderStudioBg3dLtLayersInWorker } from "./studio-bg3d-lt-render-worker-client";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import {
  STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1,
  type StudioBg3dCaptureAdapter, type StudioBg3dCapturedRaster, type StudioBg3dCaptureRequest,
} from "./studio-bg3d-capture-adapter";

vi.mock("./studio-bg3d-lt-render-worker-client", () => ({ renderStudioBg3dLtLayersInWorker: vi.fn() }));
const environmentDisposals: (() => void)[] = [];
afterEach(() => {
  vi.useRealTimers(); vi.mocked(renderStudioBg3dLtLayersInWorker).mockReset();
  for (const dispose of environmentDisposals.splice(0)) dispose();
});

function raster(request: StudioBg3dCaptureRequest): StudioBg3dCapturedRaster {
  return { width: request.width, height: request.height, rgba: new Uint8Array(request.width * request.height * 4),
    ...(request.includeDepth ? { depth: new Float32Array(request.width * request.height),
      depthProjection: { kind: "perspective" as const, nearMeters: 0.1, farMeters: 100 } } : {}) };
}

function fixture() {
  const camera = new PerspectiveCamera(50, 4 / 3, 0.1, 100);
  camera.setViewOffset(800, 600, 5, 7, 600, 450);
  camera.aspect = 1.6; camera.updateProjectionMatrix();
  const originalView = structuredClone(camera.view);
  const originalProjection = camera.projectionMatrix.clone();
  const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(async (request) => raster(request));
  const adapter: StudioBg3dCaptureAdapter = {
    backend: "three-webgl", engineId: "three", engineVersion: "184",
    implementationRevision: STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1,
    graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 800, height: 600 }), capture,
  };
  environmentDisposals.push(installCaptureSubmissionEnvironment(adapter).dispose);
  const release = vi.fn();
  const acquire = vi.fn(() => release);
  const controller = new AbortController();
  const document = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    output: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, exportAspectRatio: 1,
      line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, depthEnabled: false, distanceWidth: { nearPx: 4, farPx: 1, referenceMeters: 20 } } } };
  const input = { document, signal: controller.signal, readCapture: () => ({ adapter, camera }),
    isActive: () => true, waitForPaint: async () => undefined, acquire };
  vi.mocked(renderStudioBg3dLtLayersInWorker).mockImplementation(async (image) => ({ width: image.width, height: image.height, layers: [] }));
  const assertRestored = () => {
    expect(camera.view).toEqual(originalView); expect(camera.aspect).toBe(1.6);
    expect(camera.projectionMatrix.equals(originalProjection)).toBe(true);
    expect(release).toHaveBeenCalledOnce();
  };
  return { camera, capture, adapter, release, acquire, controller, input, originalView, assertRestored };
}

describe("LT 미리보기의 실제 캡처 경계", () => {
  it("선택 출력 구도를 실제 카메라에 적용하고 LT Worker 전송 전에 정확히 복원한다", async () => {
    const state = fixture();
    const viewportCamera = state.camera.clone();
    viewportCamera.aspect = 4 / 3; viewportCamera.updateProjectionMatrix();
    const world = new Vector3(0.4, 0.3, 0).unproject(viewportCamera);
    state.capture.mockImplementation(async (request) => {
      expect(state.camera.view?.enabled).toBe(true);
      const projected = world.clone().project(state.camera);
      expect(projected.x).toBeCloseTo(0.4 / 0.75, 8);
      expect(projected.y).toBeCloseTo(0.3, 8);
      expect(request).toMatchObject({ width: 640, height: 640, includeDepth: true });
      return raster(request);
    });
    vi.mocked(renderStudioBg3dLtLayersInWorker).mockImplementation(async (image, settings) => {
      expect(state.camera.view).toMatchObject({ offsetX: 5, offsetY: 7, width: 600, height: 450 });
      expect(image.depthProjection).toEqual({ kind: "perspective", nearMeters: 0.1, farMeters: 100 });
      expect(settings.line.distanceWidth).toEqual({ nearPx: 4, farPx: 1, referenceMeters: 20 });
      return { width: image.width, height: image.height, layers: [] };
    });
    expect(await captureStudioBg3dLtStylePreview(state.input)).toMatchObject({ width: 640, height: 640 });
    state.assertRestored();
  });

  it("렌더러 실패나 Worker 실패에서도 구도와 소유한 잠금을 복원한다", async () => {
    const failure = fixture();
    failure.capture.mockRejectedValue(new Error("GPU failed"));
    await expect(captureStudioBg3dLtStylePreview(failure.input)).rejects.toThrow("GPU failed");
    failure.assertRestored();
    const workerFailure = fixture();
    vi.mocked(renderStudioBg3dLtLayersInWorker).mockRejectedValue(new Error("worker failed"));
    await expect(captureStudioBg3dLtStylePreview(workerFailure.input)).rejects.toThrow("worker failed");
    workerFailure.assertRestored();
  });

  it("캡처 도중 취소되거나 문서 세대가 바뀌면 Worker에 전달하지 않는다", async () => {
    const state = fixture();
    state.capture.mockImplementation(async (request) => { state.controller.abort(); return raster(request); });
    await expect(captureStudioBg3dLtStylePreview(state.input)).rejects.toMatchObject({ name: "AbortError" });
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
    state.assertRestored();
    let active = true;
    const replacement = fixture();
    replacement.capture.mockImplementation(async (request) => { active = false; return raster(request); });
    await expect(captureStudioBg3dLtStylePreview({ ...replacement.input, isActive: () => active })).rejects.toMatchObject({ name: "AbortError" });
    replacement.assertRestored();
  });

  it.each(["abort-resolve", "abort-reject", "timeout-resolve", "timeout-reject"] as const)("%s 후 GPU 정착까지 카메라 구도·잠금을 유지하고 늦은 결과를 Worker에 전달하지 않는다", async mode => {
    vi.useFakeTimers();
    const state = fixture();
    const submitted = deferredCapture<StudioBg3dCapturedRaster>();
    state.capture.mockReturnValue(submitted.promise);
    const pending = captureStudioBg3dLtStylePreview(state.input);
    const rejected = expect(pending).rejects.toMatchObject({ name: mode.startsWith("abort") ? "AbortError" : "TimeoutError" });
    await vi.advanceTimersByTimeAsync(0);
    const request = state.capture.mock.calls[0]?.[0];
    if (!request) throw new Error("실제 캡처 제출이 필요해요.");
    const submittedView = structuredClone(state.camera.view), submittedProjection = state.camera.projectionMatrix.clone();
    expect(submittedView).not.toEqual(state.originalView);
    if (mode.startsWith("abort")) state.controller.abort();
    await vi.advanceTimersByTimeAsync(mode.startsWith("timeout") ? 30_001 : 0);
    expect(state.camera.view).toEqual(submittedView);
    expect(state.camera.projectionMatrix.equals(submittedProjection)).toBe(true);
    expect(state.release).not.toHaveBeenCalled();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
    if (mode.endsWith("reject")) submitted.reject(new Error("late GPU failure"));
    else submitted.resolve(raster(request));
    await rejected;
    state.assertRestored();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
  });

  it("이미 점유한 캡처 잠금을 가로채거나 해제하지 않는다", async () => {
    const state = fixture();
    await expect(captureStudioBg3dLtStylePreview({ ...state.input, acquire: () => null })).rejects.toThrow("다른 장면 작업");
    expect(state.capture).not.toHaveBeenCalled(); expect(state.release).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("새 장면의 같은 카메라가 적용되면 취소 뒤 GPU %s에도 새 렌즈 창을 유지한다", async mode => {
    vi.useFakeTimers();
    const state = fixture(), submitted = deferredCapture<StudioBg3dCapturedRaster>();
    state.capture.mockReturnValue(submitted.promise);
    const pending = captureStudioBg3dLtStylePreview(state.input);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(0);
    const request = state.capture.mock.calls[0]?.[0];
    if (!request) throw new Error("실제 캡처 제출이 필요해요.");
    expect(applyStudioBg3dViewToThreeCamera(state.camera, null, {
      ...state.input.document.camera, lensShift: [0.2, -0.1], fovDegrees: 55,
    })).toBe(true);
    const replacement = state.camera.clone();
    state.controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.release).not.toHaveBeenCalled();
    if (mode === "reject") submitted.reject(new Error("늦은 GPU 실패"));
    else submitted.resolve(raster(request));
    await rejected;

    expect(state.camera.view).toEqual(replacement.view);
    expect(state.camera.aspect).toBe(replacement.aspect);
    expect(state.camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);
    expect(state.release).toHaveBeenCalledOnce();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
  });

  it("View 전환 뒤 캡처 어댑터가 사라지면 오류를 알리고 잠금을 복원한다", async () => {
    const state = fixture();
    await expect(captureStudioBg3dLtStylePreview({ ...state.input,
      readCapture: () => ({ adapter: null, camera: state.camera }),
    })).rejects.toThrow("캡처를 준비하지 못했어요");
    expect(state.capture).not.toHaveBeenCalled();
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
    state.assertRestored();
  });

  it("심도·블룸 색 보정이 있어도 LT Worker에는 보정 전 색 평면을 전달한다", async () => {
    const state = fixture();
    state.capture.mockImplementation(async (request) => {
      const value = raster(request), raw = new Uint8Array(value.rgba.length);
      raw[0] = 99; raw[3] = 255; value.rgba[3] = 255;
      return { ...value, unprocessedRgba: raw };
    });
    await captureStudioBg3dLtStylePreview(state.input);
    expect(vi.mocked(renderStudioBg3dLtLayersInWorker).mock.calls[0]?.[0].rgba[0]).toBe(99);
    expect(Object.keys(vi.mocked(renderStudioBg3dLtLayersInWorker).mock.calls[0]?.[0] ?? {}).sort())
      .toEqual(["depth", "depthProjection", "height", "rgba", "width"]);
    state.assertRestored();
  });
});
