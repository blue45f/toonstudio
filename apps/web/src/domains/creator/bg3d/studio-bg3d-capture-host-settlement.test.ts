import { PerspectiveCamera } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachStudioBg3dEditorInsertHost } from "./studio-bg3d-editor-insert-host";
import { attachStudioBg3dEditorCaptureHost } from "./studio-bg3d-editor-capture-host";
import { acquireStudioBg3dCaptureAdapterAfterViewTransition, getStudioBg3dCaptureSourceSize, STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1 } from "./studio-bg3d-capture-adapter";
import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot } from "./studio-bg3d-capture-background";
import { resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { resolveStudioBg3dLtCaptureSize } from "./studio-bg3d-lt-capture-size";
import { StudioBg3dLtRenderWorkerError } from "./studio-bg3d-lt-render-worker-client";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { createStudioScene3dDocument } from "../scene3d/studio-scene3d-document";
import { createStudioScene3dVersionedCut } from "../scene3d/studio-scene3d-shot-versions";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { studioCutVrmDocumentScope } from "../studio-shared-3d-scene-runtime";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

// 전체 편집기 UI import만 비운다. 아래 host는 실제 핸들러·환경·raw capture·frame을 실행한다.
vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
const disposals: (() => void)[] = [];
afterEach(() => { vi.useRealTimers(); for (const dispose of disposals.splice(0)) dispose(); });

function fixture(pinned = false) {
  const base = createDefaultStudioBg3dSceneDocument();
  let document: StudioBg3dSceneDocument = { ...base, output: { ...base.output, exportAspectRatio: 1, exportHeight: 256,
    line: { ...base.output.line, depthEnabled: false, distanceWidth: { nearPx: 4, farPx: 1, referenceMeters: 20 } } } };
  if (pinned) {
    const documentScope = studioCutVrmDocumentScope("capture-document", "page-a");
    if (!documentScope) throw new Error("고정 컷 회귀의 문서 범위가 필요해요.");
    document = normalizeStudioBg3dSceneDocument({ ...document,
      output: { ...document.output, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS },
      pinnedVersionedCut: createStudioScene3dVersionedCut({ id: "cut", name: "고정 컷",
        scene: createStudioScene3dDocument("capture-settlement", "2026-12-09T00:00:00Z"), characters: {},
        linkedVrm: { version: 1, documentScope, characters: [{ elementId: "hero", label: "배우",
          stageTransform: { position: [0, 0, 0], rotationY: 0 }, vrmScene: createStudioVrmSceneDocument() }] } }),
    });
  }
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100), originalProjection = camera.projectionMatrix.clone();
  const submitted = deferredCapture<StudioBg3dCapturedRaster>();
  const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(() => submitted.promise);
  const adapter: StudioBg3dCaptureAdapter = { backend: "three-webgl", engineId: "three", engineVersion: "184",
    implementationRevision: "host-settlement-test", graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 1600, height: 900 }), capture };
  disposals.push(installCaptureSubmissionEnvironment(adapter, createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, "desktop")).dispose);
  const session = studioBg3dModalOperationCoordinator.beginSession();
  disposals.push(() => { studioBg3dModalOperationCoordinator.endSession(session); });
  const abortRef: { current: AbortController | null } = { current: null };
  const setIsCapturing = vi.fn(), setCaptureBackgroundSnapshot = vi.fn(), setLineArtPreview = vi.fn();
  const applyFrame = vi.fn(applyStudioBg3dCaptureFrameViewOffset);
  const worker = vi.fn(), insert = vi.fn(), handoff = vi.fn();
  const host = {
    sceneBaseDocument: document, frozenCut: null, primitives: [], customModels: [], sharedCharacters: [],
    deviceQuality: { profile: "desktop", maxRenderPixels: 65_536 },
    captureRef: { current: { adapter, camera } }, viewportApiRef: { current: null }, viewportHostRef: { current: null },
    placementSessionRef: { current: { phase: "idle" } }, placementActive: false, insertBlocked: false,
    insertBackgroundIntent: { ok: true }, transparentInsert: false, lineArtPreview: true,
    captureInFlightRef: { current: false }, isCapturing: false, componentActiveRef: { current: true },
    destructiveMutationGuardRef: { current: { blocksClose: false } }, physicsPhaseRef: { current: "idle" },
    isStudioBg3dPhysicsTransientPhase: () => false,
    modalAssetSessionRef: { current: session }, isModalAssetSessionCurrent: (value: unknown) => value === session,
    studioBg3dModalOperationCoordinator, attachmentByStorageModelIdRef: { current: new Map() },
    ltInsertAbortRef: abortRef, aiMethodReferenceAbortRef: abortRef,
    ltInsertSceneEpochRef: { current: 1 }, ltMagicSelectionEpochRef: { current: 1 },
    ltInsertRestoreLineArtPreviewRef: { current: null }, selectedIdsRef: { current: new Set<string>() },
    acquireSharedCharacterCaptureAuthority: () => ({ ok: true, lease: {} }),
    verifySharedCharacterCaptureAuthority: () => ({ ok: true }),
    // 후보 문서 적응은 별도 영역이다. 이 회귀는 host가 동결한 문서를 그대로 환경 fingerprint에 사용한다.
    tryAdaptStudioBg3dRuntimeToDocument: ({ baseDocument }: { baseDocument: StudioBg3dSceneDocument }) => ({ ok: true,
      value: { document: baseDocument, diagnostics: [], omittedDiagnosticCount: 0,
        counts: { droppedPrimitives: 0, droppedCustomModels: 0, emittedPrimitives: 0, emittedCustomModels: 0 } } }),
    createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot,
    acquireStudioBg3dCaptureAdapterAfterViewTransition, getStudioBg3dCaptureSourceSize,
    resolveStudioBg3dCaptureFrame, resolveStudioBg3dCaptureFrameCameraSettings, applyStudioBg3dCaptureFrameViewOffset: applyFrame,
    resolveStudioBg3dLtCaptureSize, STUDIO_BG3D_LT_RENDER_MAX_PIXELS: 65_536, StudioBg3dLtRenderWorkerError,
    waitForStudioBg3dPaintFrame: async () => undefined,
    setError: vi.fn(), setIsCapturing, setCaptureBackgroundSnapshot, setLineArtPreview,
    renderStudioBg3dLtLayersInWorker: worker, onInsert: insert, onUseAsAiMethodReference: handoff,
    handleInsert: undefined as (() => Promise<void>) | undefined,
    handleUseAsAiMethodReference: undefined as (() => Promise<void>) | undefined,
  };
  attachStudioBg3dEditorInsertHost(host); attachStudioBg3dEditorCaptureHost(host);
  const raster = (request: StudioBg3dCaptureRequest): StudioBg3dCapturedRaster => ({ width: request.width, height: request.height,
    rgba: new Uint8Array(request.width * request.height * 4), ...(request.includeDepth ? { depth: new Float32Array(request.width * request.height) } : {}) });
  return { host, camera, originalProjection, submitted, capture, abortRef, applyFrame, worker, insert, handoff, raster };
}

describe("실제 삽입·AI 참조 host의 캡처 정착", () => {
  for (const action of ["insert", "ai-reference"] as const) {
    it.each(["abort-resolve", "abort-reject", "timeout-resolve", "timeout-reject", "gpu-failure"] as const)(`${action} %s는 제출 정착 후 frame·배경·잠금을 정리한다`, async mode => {
      vi.useFakeTimers();
      const f = fixture(), handler = action === "insert" ? f.host.handleInsert : f.host.handleUseAsAiMethodReference;
      if (!handler) throw new Error("실제 편집기 핸들러가 필요해요.");
      const job = handler(), completed = vi.fn(); void job.then(completed, completed);
      await vi.advanceTimersByTimeAsync(0);
      expect(f.capture).toHaveBeenCalledOnce();
      const request = f.capture.mock.calls[0]?.[0];
      if (!request || !f.abortRef.current) throw new Error("실제 캡처와 취소 소유자가 필요해요.");
      if (mode.startsWith("abort")) f.abortRef.current.abort();
      await vi.advanceTimersByTimeAsync(mode.startsWith("timeout") ? 30_001 : 0);
      expect(completed).not.toHaveBeenCalled();
      expect(f.host.captureInFlightRef.current).toBe(true);
      expect(f.camera.projectionMatrix.equals(f.originalProjection)).toBe(false);
      expect(f.host.setIsCapturing.mock.calls).toEqual([[true]]);
      expect(f.host.setLineArtPreview.mock.calls).toEqual([[false]]);
      expect(f.host.setCaptureBackgroundSnapshot).not.toHaveBeenCalledWith(null);
      expect(f.worker).not.toHaveBeenCalled(); expect(f.insert).not.toHaveBeenCalled(); expect(f.handoff).not.toHaveBeenCalled();
      // 잠금이 유지되는 동안 동일 UI 동작을 다시 눌러도 추가 GPU 작업을 만들지 않는다.
      await handler(); expect(f.capture).toHaveBeenCalledOnce();
      if (mode.endsWith("reject") || mode === "gpu-failure") f.submitted.reject(new Error("GPU failed"));
      else f.submitted.resolve(f.raster(request));
      await job;
      expect(f.host.captureInFlightRef.current).toBe(false); expect(f.abortRef.current).toBeNull();
      expect(f.camera.projectionMatrix.equals(f.originalProjection)).toBe(true);
      expect(f.host.setIsCapturing.mock.calls).toEqual([[true], [false]]);
      expect(f.host.setLineArtPreview.mock.calls).toEqual([[false], [true]]);
      expect(f.host.setCaptureBackgroundSnapshot).toHaveBeenLastCalledWith(null);
      expect(f.worker).not.toHaveBeenCalled(); expect(f.insert).not.toHaveBeenCalled(); expect(f.handoff).not.toHaveBeenCalled();
    });

    it.each(["resolve", "reject"] as const)(`${action} 취소 후 늦은 GPU %s는 새 장면이 적용한 같은 카메라를 덮어쓰지 않는다`, async mode => {
      vi.useFakeTimers();
      const f = fixture(), handler = action === "insert" ? f.host.handleInsert : f.host.handleUseAsAiMethodReference;
      if (!handler) throw new Error("실제 편집기 핸들러가 필요해요.");
      const job = handler();
      await vi.advanceTimersByTimeAsync(0);
      const request = f.capture.mock.calls[0]?.[0];
      if (!request || !f.abortRef.current) throw new Error("실제 캡처와 취소 소유자가 필요해요.");
      expect(applyStudioBg3dViewToThreeCamera(f.camera, null, {
        ...f.host.sceneBaseDocument.camera, lensShift: [0.2, -0.1], fovDegrees: 55,
      })).toBe(true);
      const replacement = f.camera.clone();
      f.host.ltInsertSceneEpochRef.current += 1;
      f.abortRef.current.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(f.host.captureInFlightRef.current).toBe(true);
      if (mode === "reject") f.submitted.reject(new Error("늦은 GPU 실패"));
      else f.submitted.resolve(f.raster(request));
      await job;

      expect(f.camera.view).toEqual(replacement.view);
      expect(f.camera.aspect).toBe(replacement.aspect);
      expect(f.camera.projectionMatrix.equals(replacement.projectionMatrix)).toBe(true);
      expect(f.host.captureInFlightRef.current).toBe(false);
      expect(f.worker).not.toHaveBeenCalled(); expect(f.insert).not.toHaveBeenCalled(); expect(f.handoff).not.toHaveBeenCalled();
    });
  }

  it("고정 배우 원본이 없으면 실제 프레임 적용 전에 거부하고 캡처 잠금을 정리한다", async () => {
    const f = fixture(true);
    if (!f.host.handleInsert) throw new Error("실제 삽입 핸들러가 필요해요.");
    await f.host.handleInsert();
    expect(f.applyFrame).not.toHaveBeenCalled(); expect(f.capture).not.toHaveBeenCalled();
    expect(f.host.captureInFlightRef.current).toBe(false); expect(f.abortRef.current).toBeNull();
    expect(f.camera.projectionMatrix.equals(f.originalProjection)).toBe(true);
    expect(f.host.setError).toHaveBeenLastCalledWith("고정한 배우의 원본을 불러온 뒤 6패스를 만들 수 있어요.");
    expect(f.host.setIsCapturing.mock.calls).toEqual([[true], [false]]);
  });
});
