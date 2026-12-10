import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dFramedBatchShot } from "./studio-bg3d-framed-batch-capture";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1, STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, type StudioBg3dCaptureAdapter, type StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import { FRAMING_OWNER } from "./studio-bg3d-shot-framing.test-fixture";
import { resolveStudioBg3dBatchTileShape, studioBg3dTilePipelineId } from "./studio-bg3d-tiled-batch-policy";
import type { StudioBg3dShotBatchPlannedShot } from "./studio-bg3d-shot-batch-plan";
import type { buildStudioBg3dTiledShotArtifacts } from "./studio-bg3d-tiled-shot-artifacts";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";

const environmentDisposals: (() => void)[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dispose of environmentDisposals.splice(0)) dispose();
});

describe("배치 실행기의 일반·타일 프레임 연결", () => {
  it.each([false, true])("타일=%s에서 캡처 진입 전 동일 구도를 적용하고 반환 후 복원한다", async tiled => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100), point = new Vector3(0.3, 0.2, -3);
    camera.updateMatrixWorld(true); const original = camera.projectionMatrix.clone(), before = point.clone().project(camera);
    const checkFrame = () => {
      const projected = point.clone().project(camera);
      expect(projected.x).toBeCloseTo(before.x * 16 / 9, 10); expect(projected.y).toBeCloseTo(before.y, 10);
    };
    const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(async request => {
      checkFrame(); expect(request.includeDepth).toBe(true); expect(request.includeNormals).toBe(true);
      return { width: request.width, height: request.height, rgba: new Uint8ClampedArray(request.width * request.height * 4),
        depth: new Float32Array(request.width * request.height), normalRgba: new Uint8ClampedArray(request.width * request.height * 4) };
    });
    const adapter: StudioBg3dCaptureAdapter = {
      backend: FRAMING_OWNER.backend, engineId: FRAMING_OWNER.engineId, engineVersion: FRAMING_OWNER.engineRevision,
      implementationRevision: FRAMING_OWNER.implementationRevision, graphicsApi: FRAMING_OWNER.graphicsApi,
      profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, normalProfile: STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1,
      getSourceSize: () => ({ width: 1600, height: 900 }), capture,
    };
    environmentDisposals.push(installCaptureSubmissionEnvironment(adapter, "test-frame").dispose);
    const artifacts = { images: [], skippedArtifacts: [], layeredPsds: [], psdFallbacks: [], artifactBytes: 0 };
    const buildTiles = vi.fn<typeof buildStudioBg3dTiledShotArtifacts>(async input => {
      checkFrame(); expect(input.includeNormals).toBe(true);
      expect(input.passes).toEqual(["beauty", "depth", "normal"]);
      await input.assertCurrent?.(); return artifacts;
    });
    const shot: StudioBg3dShotBatchPlannedShot = { shotId: "shot-1", shotName: "컷", shotIndex: 1, files: [],
      capture: { exportAspectRatio: 1, width: 4, height: 4, requestedHeight: 4, wasReduced: false,
        includeDepth: true, shadows: false, shadowMapSize: 0, background: { color: "#ffffff", alpha: 1 } } };
    const result = await captureStudioBg3dFramedBatchShot({
      runtime: { studioBg3dBatchNeedsTiles: () => tiled, studioBg3dTilePipelineId, resolveStudioBg3dBatchTileShape, buildStudioBg3dTiledShotArtifacts: buildTiles },
      adapter, camera, owner: { ...FRAMING_OWNER, ltPipelineId: studioBg3dTilePipelineId(4096) }, shot,
      output: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, maxRenderPixels: 4096, passes: ["beauty", "depth", "normal"],
      includeLayeredPsd: false, committedArtifactBytes: 0, signal: new AbortController().signal,
      expectedEnvironmentFingerprint: "test-frame", assertCurrent: checkFrame, onProgress: vi.fn(),
    });
    expect(camera.projectionMatrix.equals(original)).toBe(true);
    expect(capture).toHaveBeenCalledTimes(tiled ? 0 : 1); expect(buildTiles).toHaveBeenCalledTimes(tiled ? 1 : 0);
    if (tiled) expect(result.tiledArtifacts).toBe(artifacts);
    else { expect(result.captured?.depth).toHaveLength(16); expect(result.captured?.normalRgba).toHaveLength(64); }
  });

  it.each(["abort-resolve", "abort-reject", "timeout-resolve", "timeout-reject", "gpu-failure"] as const)("%s에서 제출 정착 전까지 실제 컷 프레임과 caller 잠금을 유지한다", async mode => {
    vi.useFakeTimers();
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100), original = camera.projectionMatrix.clone();
    const submitted = deferredCapture<StudioBg3dCapturedRaster>();
    const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(() => submitted.promise);
    const adapter: StudioBg3dCaptureAdapter = {
      backend: FRAMING_OWNER.backend, engineId: FRAMING_OWNER.engineId, engineVersion: FRAMING_OWNER.engineRevision,
      implementationRevision: FRAMING_OWNER.implementationRevision, graphicsApi: FRAMING_OWNER.graphicsApi,
      profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, getSourceSize: () => ({ width: 1600, height: 900 }), capture,
    };
    const authority = installCaptureSubmissionEnvironment(adapter, "test-frame"); environmentDisposals.push(authority.dispose);
    const controller = new AbortController(), release = vi.fn();
    const buildTiles = vi.fn<typeof buildStudioBg3dTiledShotArtifacts>();
    const job = captureStudioBg3dFramedBatchShot({
      runtime: { studioBg3dBatchNeedsTiles: () => false, studioBg3dTilePipelineId, resolveStudioBg3dBatchTileShape, buildStudioBg3dTiledShotArtifacts: buildTiles },
      adapter, camera, owner: FRAMING_OWNER,
      shot: { shotId: "shot-1", shotName: "컷", shotIndex: 1, files: [], capture: { exportAspectRatio: 1,
        width: 4, height: 4, requestedHeight: 4, wasReduced: false, includeDepth: false,
        shadows: false, shadowMapSize: 0, background: { color: "#ffffff", alpha: 1 } } },
      output: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, maxRenderPixels: 4096, passes: ["beauty"],
      includeLayeredPsd: false, committedArtifactBytes: 0, signal: controller.signal,
      expectedEnvironmentFingerprint: authority.fingerprint, assertCurrent: vi.fn(), onProgress: vi.fn(),
    }).finally(release);
    const rejected = mode === "gpu-failure" ? expect(job).rejects.toThrow("GPU failed")
      : expect(job).rejects.toMatchObject({ name: mode.startsWith("abort") ? "AbortError" : "TimeoutError" });
    await vi.advanceTimersByTimeAsync(0); expect(capture).toHaveBeenCalledOnce();
    if (mode.startsWith("abort")) controller.abort();
    await vi.advanceTimersByTimeAsync(mode.startsWith("timeout") ? 30_001 : 0);
    expect(camera.projectionMatrix.equals(original)).toBe(false); expect(release).not.toHaveBeenCalled();
    if (mode.endsWith("reject") || mode === "gpu-failure") submitted.reject(new Error("GPU failed"));
    else submitted.resolve({ width: 4, height: 4, rgba: new Uint8Array(64) });
    await rejected;
    expect(camera.projectionMatrix.equals(original)).toBe(true); expect(release).toHaveBeenCalledOnce();
    expect(buildTiles).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("취소한 컷의 GPU %s 뒤 새 장면의 동일 카메라 렌즈 창을 유지한다", async mode => {
    vi.useFakeTimers();
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const submitted = deferredCapture<StudioBg3dCapturedRaster>();
    const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(() => submitted.promise);
    const adapter: StudioBg3dCaptureAdapter = {
      backend: FRAMING_OWNER.backend, engineId: FRAMING_OWNER.engineId, engineVersion: FRAMING_OWNER.engineRevision,
      implementationRevision: FRAMING_OWNER.implementationRevision, graphicsApi: FRAMING_OWNER.graphicsApi,
      profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, getSourceSize: () => ({ width: 1600, height: 900 }), capture,
    };
    const authority = installCaptureSubmissionEnvironment(adapter, "test-frame"); environmentDisposals.push(authority.dispose);
    const controller = new AbortController(), release = vi.fn();
    const job = captureStudioBg3dFramedBatchShot({
      runtime: { studioBg3dBatchNeedsTiles: () => false, studioBg3dTilePipelineId, resolveStudioBg3dBatchTileShape,
        buildStudioBg3dTiledShotArtifacts: vi.fn<typeof buildStudioBg3dTiledShotArtifacts>() },
      adapter, camera, owner: FRAMING_OWNER,
      shot: { shotId: "shot-1", shotName: "컷", shotIndex: 1, files: [], capture: { exportAspectRatio: 1,
        width: 4, height: 4, requestedHeight: 4, wasReduced: false, includeDepth: false,
        shadows: false, shadowMapSize: 0, background: { color: "#ffffff", alpha: 1 } } },
      output: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, maxRenderPixels: 4096, passes: ["beauty"],
      includeLayeredPsd: false, committedArtifactBytes: 0, signal: controller.signal,
      expectedEnvironmentFingerprint: authority.fingerprint, assertCurrent: vi.fn(), onProgress: vi.fn(),
    }).finally(release);
    const rejected = expect(job).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(0); expect(capture).toHaveBeenCalledOnce();
    expect(applyStudioBg3dViewToThreeCamera(camera, null, {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, lensShift: [0.2, -0.1], fovDegrees: 55,
    })).toBe(true);
    const replacement = camera.clone();
    controller.abort(); await vi.advanceTimersByTimeAsync(0);
    expect(release).not.toHaveBeenCalled();
    if (mode === "reject") submitted.reject(new Error("늦은 GPU 실패"));
    else submitted.resolve({ width: 4, height: 4, rgba: new Uint8Array(64) });
    await rejected;

    expect(camera.view).toEqual(replacement.view);
    expect(camera.aspect).toBe(replacement.aspect);
    expect(camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);
    expect(release).toHaveBeenCalledOnce();
  });
});
