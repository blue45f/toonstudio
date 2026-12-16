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
import { clearStudioBg3dUnappliedDraft, readStudioBg3dUnappliedDraft, saveStudioBg3dUnappliedDraft } from "./studio-bg3d-draft-session";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { resolveStudioBg3dLtCaptureSize } from "./studio-bg3d-lt-capture-size";
import { StudioBg3dLtRenderWorkerError } from "./studio-bg3d-lt-render-worker-client";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { createStudioScene3dDocument } from "../scene-3d/core-runtime/studio-scene3d-document";
import { createStudioScene3dVersionedCut } from "../scene-3d/core-runtime/studio-scene3d-shot-versions";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { studioCutVrmDocumentScope } from "../workspace/shared-3d-scene-runtime";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

// 전체 편집기 UI import만 비운다. 아래 host는 실제 핸들러·환경·raw capture·frame을 실행한다.
vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
const disposals: (() => void)[] = [];
afterEach(() => { vi.useRealTimers(); for (const dispose of disposals.splice(0)) dispose(); });

interface InsertActor { readonly source: "bundled" | "attachment"; readonly included: boolean }

function fixture(pinned = false, actor?: InsertActor, mobileColor = false) {
  const base = createDefaultStudioBg3dSceneDocument();
  const profile = mobileColor ? "mobile" : "desktop";
  let document: StudioBg3dSceneDocument = { ...base, output: { ...base.output, exportAspectRatio: 1, exportHeight: 256,
    line: mobileColor
      ? { ...base.output.line, enabled: false, depthEnabled: false, depthOutlineOnly: false, distanceWidth: null, interiorSuppressionEnabled: false }
      : { ...base.output.line, depthEnabled: false, distanceWidth: { nearPx: 4, farPx: 1, referenceMeters: 20 } },
    tone: mobileColor ? { ...base.output.tone, mode: "flat", type: "color", opacity: 1 } : base.output.tone,
  } };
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
  disposals.push(installCaptureSubmissionEnvironment(adapter, createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, profile)).dispose);
  const session = studioBg3dModalOperationCoordinator.beginSession();
  disposals.push(() => { studioBg3dModalOperationCoordinator.endSession(session); });
  const sharedStageSessionScopeKey = `insert-session-${session.epoch}`;
  disposals.push(() => clearStudioBg3dUnappliedDraft(sharedStageSessionScopeKey));
  const abortRef: { current: AbortController | null } = { current: null };
  const setIsCapturing = vi.fn(), setCaptureBackgroundSnapshot = vi.fn(), setLineArtPreview = vi.fn();
  const applyFrame = vi.fn(applyStudioBg3dCaptureFrameViewOffset);
  const worker = vi.fn(), insert = vi.fn(), handoff = vi.fn();
  const host = {
    sceneBaseDocument: document, frozenCut: null, primitives: [], customModels: [], sharedCharacters: actor ? [{ elementId: "hero", scene: { model: { source: actor.source } } }] : [],
    deviceQuality: { profile, maxRenderPixels: 65_536 },
    captureRef: { current: { adapter, camera } }, viewportApiRef: { current: null }, viewportHostRef: { current: null },
    placementSessionRef: { current: { phase: "idle" } }, placementActive: false, insertBlocked: false,
    insertBackgroundIntent: { ok: true }, transparentInsert: false, lineArtPreview: true,
    captureInFlightRef: { current: false }, isCapturing: false, componentActiveRef: { current: true },
    destructiveMutationGuardRef: { current: { blocksClose: false } }, physicsPhaseRef: { current: "idle" },
    isStudioBg3dPhysicsTransientPhase: () => false,
    modalAssetSessionRef: { current: session }, isModalAssetSessionCurrent: (value: typeof session) => studioBg3dModalOperationCoordinator.isCurrent(value),
    sharedStageSessionScopeKey, setSceneBaseDocument: vi.fn(), invalidateModalAssetSession: vi.fn(), onClose: vi.fn(),
    studioBg3dModalOperationCoordinator, attachmentByStorageModelIdRef: { current: new Map() },
    ltInsertAbortRef: abortRef, aiMethodReferenceAbortRef: abortRef,
    ltInsertSceneEpochRef: { current: 1 }, ltMagicSelectionEpochRef: { current: 1 },
    ltInsertRestoreLineArtPreviewRef: { current: null }, selectedIdsRef: { current: new Set<string>() },
    acquireSharedCharacterCaptureAuthority: () => ({ ok: true, lease: {} }),
    verifySharedCharacterCaptureAuthority: () => ({ ok: true, captureElementIds: actor?.included ? ["hero"] : [] }),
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
    encodeStudioBg3dLtLayers: () => ({ layers: [{ role: mobileColor ? "color" : "main-line", pngDataUrl: "layer" }], compositePngDataUrl: "composite" }),
    deriveStudioBg3dVanishingPoints: () => [], createStudioBg3dLinkedCharacterCapture: () => undefined,
    renderStudioBg3dLtLayersInWorker: worker, onInsert: insert, onUseAsAiMethodReference: handoff,
    handleInsert: undefined as (() => Promise<void>) | undefined,
    handleUseAsAiMethodReference: undefined as (() => Promise<void>) | undefined,
  };
  attachStudioBg3dEditorInsertHost(host as unknown as StudioBg3dEditorHostBag);
  attachStudioBg3dEditorCaptureHost(host as unknown as StudioBg3dEditorHostBag);
  const raster = (request: StudioBg3dCaptureRequest): StudioBg3dCapturedRaster => ({ width: request.width, height: request.height,
    rgba: new Uint8Array(request.width * request.height * 4), ...(request.includeDepth ? { depth: new Float32Array(request.width * request.height) } : {}) });
  return { host, camera, originalProjection, submitted, capture, abortRef, applyFrame, worker, insert, handoff, raster };
}

async function beginPendingInsert(actor?: InsertActor) {
  vi.useFakeTimers();
  const f = fixture(false, actor);
  const handler = f.host.handleInsert;
  if (!handler) throw new Error("실제 삽입 핸들러가 필요해요.");
  const response = deferredCapture<boolean | void>();
  f.insert.mockReturnValueOnce(response.promise);
  f.worker.mockImplementation(({ width, height }: StudioBg3dCapturedRaster) => ({
    width, height, layers: [{ role: "main-line" }],
  }));
  const job = handler();
  await vi.advanceTimersByTimeAsync(0);
  const request = f.capture.mock.calls[0]?.[0];
  if (!request) throw new Error("삽입할 컷을 캡처하지 못했어요.");
  f.submitted.resolve(f.raster(request));
  await vi.advanceTimersByTimeAsync(0);
  expect(f.insert).toHaveBeenCalledOnce();
  expect(f.host.captureInFlightRef.current).toBe(true);
  return { ...f, handler, response, job, scope: f.host.sharedStageSessionScopeKey };
}

it.each([
  { source: "bundled", included: true, enabled: true },
  { source: "attachment", included: true, enabled: false },
  { source: "bundled", included: false, enabled: false },
] as const)("원고에 포함한 번들 모델만 외곽선을 보완한다 ($source, $included)", async actor => {
  const f = await beginPendingInsert(actor);
  f.response.resolve(true);
  await f.job;
  expect(f.capture.mock.calls[0]?.[0].manuscriptCastInk).toBe(actor.enabled ? true : undefined);
  expect(f.insert.mock.calls[0]?.[0].bg3dScene).not.toHaveProperty("manuscriptCastInk");
  expect(f.insert.mock.calls[0]?.[0].bg3dScene.output).not.toHaveProperty("manuscriptCastInk");
});

function mobileColorInsert(actor?: InsertActor) {
  const f = fixture(false, actor, true);
  const handler = f.host.handleInsert;
  if (!handler) throw new Error("실제 삽입 핸들러가 필요해요.");
  f.capture.mockRejectedValueOnce(new Error("GPU readback failed"));
  f.worker.mockImplementation(({ width, height }: StudioBg3dCapturedRaster) => ({
    width, height, layers: [{ role: "color" }],
  }));
  return { ...f, handler };
}

describe("선화 추출을 끈 모바일 컬러 원고", () => {
  it.each(["bundled", "attachment"] as const)("%s 인물을 포함하면 대체 화면을 넣지 않고 같은 창에서 다시 캡처한다", async source => {
    const f = mobileColorInsert({ source, included: true });
    const { host, handler } = f;
    const draft = saveStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey, { document: host.sceneBaseDocument });
    await handler();
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.capture.mock.calls[0]?.[0].includeDepth).toBe(false);
    expect(f.capture.mock.calls[0]?.[0].manuscriptCastInk).toBe(source === "bundled" ? true : undefined);
    expect(f.worker).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
    expect(host.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
    expect(host.setError).toHaveBeenLastCalledWith(expect.stringMatching(/캐릭터.*다시 시도/u));
    expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBe(draft);
    expect(f.camera.projectionMatrix.equals(f.originalProjection)).toBe(true);
    expect(host.captureInFlightRef.current).toBe(false);
    expect(f.abortRef.current).toBeNull();
    expect(host.setIsCapturing).toHaveBeenLastCalledWith(false);
    expect(host.setLineArtPreview).toHaveBeenLastCalledWith(true);
    expect(host.setCaptureBackgroundSnapshot).toHaveBeenLastCalledWith(null);

    f.capture.mockImplementationOnce(async request => {
      const raster = f.raster(request);
      raster.rgba.set([73, 34, 55, 255]);
      return raster;
    });
    await handler();
    expect(f.capture).toHaveBeenCalledTimes(2);
    expect(f.worker).toHaveBeenCalledOnce();
    expect(f.worker.mock.calls[0]?.[0].rgba[0]).toBe(73);
    expect(f.worker.mock.calls[0]?.[1].line.enabled).toBe(false);
    expect(f.insert).toHaveBeenCalledOnce();
    expect(host.onClose).toHaveBeenCalledOnce();
    expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBeNull();
  });

  it.each([undefined, { source: "bundled", included: false }] as const)("배경만 출력하면 기존 대체 경로를 유지한다 (%j)", async actor => {
    const f = mobileColorInsert(actor);
    await f.handler();
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.capture.mock.calls[0]?.[0].manuscriptCastInk).toBeUndefined();
    expect(f.worker).toHaveBeenCalledOnce();
    expect(f.insert).toHaveBeenCalledOnce();
    expect(f.host.setError).not.toHaveBeenCalled();
  });
});

describe("원고 삽입 응답의 편집 세션 소유권", () => {
  it.each(["성공", "거절", "예외"] as const)("이전 창의 늦은 %s 응답이 같은 원고에서 진행 중인 다음 삽입에 영향을 주지 않는다", async outcome => {
    const f = await beginPendingInsert();
    const { host, scope } = f;
    f.abortRef.current?.abort();
    f.abortRef.current = null;
    host.captureInFlightRef.current = false;
    const next = studioBg3dModalOperationCoordinator.beginSession();
    disposals.push(() => { studioBg3dModalOperationCoordinator.endSession(next); });
    host.modalAssetSessionRef.current = next;
    const draft = saveStudioBg3dUnappliedDraft(scope, { document: host.sceneBaseDocument });
    const nextResponse = deferredCapture<boolean>();
    f.insert.mockReturnValueOnce(nextResponse.promise);
    const nextJob = f.handler();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.insert).toHaveBeenCalledTimes(2);
    const owner = host.ltInsertAbortRef.current;
    if (!owner) throw new Error("두 번째 삽입 요청의 취소 핸들이 필요해요.");
    if (outcome === "예외") f.response.reject(new Error("이전 창의 저장 실패"));
    else f.response.resolve(outcome === "성공");
    await f.job;

    expect(host.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(host.setError).not.toHaveBeenCalled();
    expect(host.invalidateModalAssetSession).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
    expect(readStudioBg3dUnappliedDraft(scope)).toBe(draft);
    expect(host.modalAssetSessionRef.current).toBe(next);
    expect(f.abortRef.current).toBe(owner);
    expect(owner.signal.aborted).toBe(false);
    expect(host.captureInFlightRef.current).toBe(true);
    expect(host.setIsCapturing).not.toHaveBeenCalledWith(false);
    expect(host.setLineArtPreview).not.toHaveBeenCalledWith(true);
    expect(host.setCaptureBackgroundSnapshot).not.toHaveBeenCalledWith(null);

    nextResponse.resolve(true);
    await nextJob;
    expect(host.setSceneBaseDocument).toHaveBeenCalledOnce();
    expect(host.onClose).toHaveBeenCalledOnce();
    expect(readStudioBg3dUnappliedDraft(scope)).toBeNull();
  });

  it.each(["창", "요청"] as const)("%s만 교체되어도 이전 삽입은 잠금과 미리보기를 해제하지 않는다", async change => {
    const f = await beginPendingInsert();
    if (change === "창") {
      const next = studioBg3dModalOperationCoordinator.beginSession();
      disposals.push(() => { studioBg3dModalOperationCoordinator.endSession(next); });
      f.host.modalAssetSessionRef.current = next;
    } else {
      f.abortRef.current = new AbortController();
    }
    const owner = f.abortRef.current;
    f.response.resolve(true);
    await f.job;
    expect(f.abortRef.current).toBe(owner);
    expect(f.host.captureInFlightRef.current).toBe(true);
    expect(f.host.ltInsertRestoreLineArtPreviewRef.current).toBe(true);
    expect(f.host.setIsCapturing).not.toHaveBeenCalledWith(false);
    expect(f.host.onClose).not.toHaveBeenCalled();
  });

  it.each(["성공", "반환값 없음", "거절", "예외"] as const)("현재 창의 %s 처리 중 다시 눌러도 한 번만 제출하고 성공해야 초안을 지운다", async outcome => {
    const f = await beginPendingInsert();
    const draft = saveStudioBg3dUnappliedDraft(f.scope, { document: f.host.sceneBaseDocument });
    await f.handler();
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.insert).toHaveBeenCalledOnce();
    if (outcome === "예외") f.response.reject(new Error("저장 실패"));
    else f.response.resolve(outcome === "반환값 없음" ? undefined : outcome === "성공");
    await f.job;
    const success = outcome === "성공" || outcome === "반환값 없음";
    expect(f.host.setSceneBaseDocument).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(f.host.onClose).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(f.host.invalidateModalAssetSession).toHaveBeenCalledTimes(success ? 1 : 0);
    expect(f.host.setError).toHaveBeenCalledTimes(success ? 0 : 1);
    expect(readStudioBg3dUnappliedDraft(f.scope)).toBe(success ? null : draft);
    expect(f.abortRef.current).toBeNull();
    expect(f.host.captureInFlightRef.current).toBe(false);
    expect(f.host.setIsCapturing.mock.calls).toEqual([[true], [false]]);
    expect(f.host.setLineArtPreview.mock.calls).toEqual([[false], [true]]);
  });
});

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
