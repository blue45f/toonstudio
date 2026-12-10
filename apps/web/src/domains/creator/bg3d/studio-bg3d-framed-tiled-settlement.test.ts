import { PerspectiveCamera } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dFramedBatchShot } from "./studio-bg3d-framed-batch-capture";
import { buildStudioBg3dTiledShotArtifacts } from "./studio-bg3d-tiled-shot-artifacts";
import { resolveStudioBg3dBatchTileShape, studioBg3dBatchNeedsTiles, studioBg3dTilePipelineId } from "./studio-bg3d-tiled-batch-policy";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1 } from "./studio-bg3d-capture-adapter";
import { STUDIO_BG3D_TILE_PROFILE } from "./studio-bg3d-tile-plan";
import { FRAMING_OWNER } from "./studio-bg3d-shot-framing.test-fixture";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dTiledWorkerLike } from "./studio-bg3d-tiled-artifact-client";
import type { StudioBg3dTiledRequest } from "./studio-bg3d-tiled-artifact-contract";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("실제 컷 프레임→타일 artifact→GPU 제출 정착", () => {
  it.each(["abort", "timeout", "gpu-failure"] as const)("%s에서 부모 환경 권위를 유지하며 세션 폐기 뒤 프레임을 복원한다", async mode => {
    vi.useFakeTimers();
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100), original = camera.projectionMatrix.clone();
    const submitted = deferredCapture<StudioBg3dCapturedRaster>(), requests: StudioBg3dTiledRequest[] = [];
    const terminate = vi.fn();
    class WorkerFixture implements StudioBg3dTiledWorkerLike {
      onmessage: StudioBg3dTiledWorkerLike["onmessage"] = null;
      onerror: StudioBg3dTiledWorkerLike["onerror"] = null;
      onmessageerror: StudioBg3dTiledWorkerLike["onmessageerror"] = null;
      terminate = terminate;
      postMessage(request: StudioBg3dTiledRequest) {
        requests.push(request);
        if (request.kind !== "init") throw new Error("중단된 캡처는 Worker에 타일을 게시하면 안 됩니다.");
        void Promise.resolve().then(() => this.onmessage?.(new MessageEvent("message", {
          data: { version: 1, id: request.id, kind: "ready" },
        })));
      }
    }
    vi.stubGlobal("Worker", WorkerFixture);
    const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(() => submitted.promise);
    const dispose = vi.fn(() => { expect(camera.projectionMatrix.equals(original)).toBe(false); });
    const adapter: StudioBg3dCaptureAdapter = {
      backend: FRAMING_OWNER.backend, engineId: FRAMING_OWNER.engineId, engineVersion: FRAMING_OWNER.engineRevision,
      implementationRevision: FRAMING_OWNER.implementationRevision, graphicsApi: FRAMING_OWNER.graphicsApi,
      profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, getSourceSize: () => ({ width: 1600, height: 900 }),
      capture: async () => { throw new Error("일반 캡처에 진입하면 안 됩니다."); },
      createTiledCapture: () => ({ profile: STUDIO_BG3D_TILE_PROFILE, capture, dispose }),
    };
    const authority = installCaptureSubmissionEnvironment(adapter), controller = new AbortController(), release = vi.fn();
    try {
      const output = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output,
        line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, enabled: false },
        tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" as const } };
      const job = captureStudioBg3dFramedBatchShot({
        runtime: { studioBg3dBatchNeedsTiles, studioBg3dTilePipelineId, resolveStudioBg3dBatchTileShape, buildStudioBg3dTiledShotArtifacts },
        adapter, camera, owner: { ...FRAMING_OWNER, ltPipelineId: studioBg3dTilePipelineId(4096) },
        shot: { shotId: "shot-1", shotName: "컷", shotIndex: 1, files: [], capture: { exportAspectRatio: 1,
          width: 256, height: 256, requestedHeight: 256, wasReduced: false, includeDepth: false,
          shadows: false, shadowMapSize: 0, background: { color: "#ffffff", alpha: 1 } } },
        output, maxRenderPixels: 4096, passes: ["beauty"], includeLayeredPsd: false, committedArtifactBytes: 0,
        signal: controller.signal, expectedEnvironmentFingerprint: authority.fingerprint,
        assertCurrent: vi.fn(), onProgress: vi.fn(),
      }).finally(release);
      const rejected = mode === "gpu-failure" ? expect(job).rejects.toThrow("GPU failed")
        : expect(job).rejects.toMatchObject({ name: mode === "abort" ? "AbortError" : "TimeoutError" });
      await vi.advanceTimersByTimeAsync(0); expect(capture).toHaveBeenCalledOnce();
      if (mode === "abort") controller.abort();
      await vi.advanceTimersByTimeAsync(mode === "timeout" ? 30_001 : 0);
      expect(dispose).not.toHaveBeenCalled(); expect(release).not.toHaveBeenCalled();
      expect(camera.projectionMatrix.equals(original)).toBe(false); expect(requests.map(request => request.kind)).toEqual(["init"]);
      submitted.reject(new Error("GPU failed")); await rejected;
      expect(dispose).toHaveBeenCalledOnce(); expect(release).toHaveBeenCalledOnce();
      expect(camera.projectionMatrix.equals(original)).toBe(true); expect(terminate).toHaveBeenCalled();
      expect(capture).toHaveBeenCalledOnce(); expect(requests.map(request => request.kind)).toEqual(["init"]);
    } finally { authority.dispose(); }
  });
});
