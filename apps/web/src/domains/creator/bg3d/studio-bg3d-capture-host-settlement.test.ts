import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import { captureSoftwareManuscript } from "./studio-bg3d-manuscript-bands";
import { STUDIO_BG3D_TILE_PROFILE } from "./studio-bg3d-tile-plan";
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
import { createStudioShared3dSceneSession, type StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { studioCutVrmDocumentScope } from "../workspace/shared-3d-scene-runtime";
import { createStudioBg3dLinkedCharacterCapture } from "./studio-bg3d-shared-stage-projection";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

// 전체 편집기 UI import만 비운다. 아래 host는 실제 핸들러·환경·raw capture·frame을 실행한다.
vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
const disposals: (() => void)[] = [];
afterEach(() => { vi.useRealTimers(); for (const dispose of disposals.splice(0)) dispose(); });

interface InsertActor {
  readonly source: "bundled" | "attachment";
  readonly included: boolean;
  readonly linked?: StudioShared3dCharacterSource;
}

function fixture(pinned = false, actor?: InsertActor, mobileColor = false, edge = 256) {
  const base = createDefaultStudioBg3dSceneDocument();
  const profile = mobileColor ? "mobile" : "desktop";
  let document: StudioBg3dSceneDocument = { ...base, output: { ...base.output, exportAspectRatio: 1, exportHeight: edge,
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
  const linked = actor?.linked;
  if (linked) document = { ...document, camera: { ...document.camera, position: [0, 0, 0], target: [0, 0, -4], fovDegrees: 50 } };
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100), originalProjection = camera.projectionMatrix.clone();
  const submitted = deferredCapture<StudioBg3dCapturedRaster>();
  const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>(() => submitted.promise);
  const adapter: StudioBg3dCaptureAdapter = { backend: "three-webgl", engineId: "three", engineVersion: "184",
    implementationRevision: "host-settlement-test", graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 1600, height: 900 }), capture };
  const environment = installCaptureSubmissionEnvironment(adapter, createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, profile));
  disposals.push(environment.dispose);
  const session = studioBg3dModalOperationCoordinator.beginSession();
  disposals.push(() => { studioBg3dModalOperationCoordinator.endSession(session); });
  const sharedStageSessionScopeKey = `insert-session-${session.epoch}`;
  disposals.push(() => clearStudioBg3dUnappliedDraft(sharedStageSessionScopeKey));
  const abortRef: { current: AbortController | null } = { current: null };
  const setIsCapturing = vi.fn(), setCaptureBackgroundSnapshot = vi.fn(), setLineArtPreview = vi.fn();
  const applyFrame = vi.fn(applyStudioBg3dCaptureFrameViewOffset);
  const worker = vi.fn(), insert = vi.fn(), handoff = vi.fn();
  const host = {
    sceneBaseDocument: document, frozenCut: null, primitives: [], customModels: [],
    sharedCharacters: linked ? [linked] : actor ? [{ elementId: "hero", scene: { model: { source: actor.source } } }] : [],
    includeSharedCharactersInCapture: Boolean(actor?.included), sharedStageMutationKind: "connect",
    sharedStageMaterializationKind: "editable-lt-bundle", sharedCharacterStatuses: linked ? { [linked.runtimeKey]: "ready" } : {},
    deviceQuality: { profile, maxRenderPixels: edge ** 2 },
    captureRef: { current: { adapter, camera } }, viewportApiRef: { current: null }, viewportHostRef: { current: null },
    placementSessionRef: { current: { phase: "idle" } }, placementActive: false, insertBlocked: false,
    insertBackgroundIntent: { ok: true }, transparentInsert: false, lineArtPreview: true,
    captureInFlightRef: { current: false }, isCapturing: false, componentActiveRef: { current: true },
    destructiveMutationGuardRef: { current: { blocksClose: false } }, physicsPhaseRef: { current: "idle" },
    isStudioBg3dPhysicsTransientPhase: () => false,
    modalAssetSessionRef: { current: session }, isModalAssetSessionCurrent: (value: typeof session) => studioBg3dModalOperationCoordinator.isCurrent(value),
    sharedStageSessionScopeKey, setSceneBaseDocument: vi.fn(), invalidateModalAssetSession: vi.fn(), onClose: vi.fn(),
    modelThumbnailGpuLeaseRef: { current: null }, invalidateModelThumbnailCaptures: vi.fn(),
    webXrCloseRequestedRef: { current: false }, disposeCurrentWebXrControllerGeneration: vi.fn(),
    measurementActiveRef: { current: false }, surfaceSnapArmedRef: { current: false }, cancelSurfaceSnap: vi.fn(),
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
    resolveStudioBg3dLtCaptureSize, STUDIO_BG3D_LT_RENDER_MAX_PIXELS: edge ** 2, StudioBg3dLtRenderWorkerError,
    waitForStudioBg3dPaintFrame: async () => undefined,
    setError: vi.fn(), setLibrarySaveNotice: vi.fn(), setIsCapturing, setCaptureBackgroundSnapshot, setLineArtPreview,
    encodeStudioBg3dLtLayers: () => ({ layers: [{ role: mobileColor ? "color" : "main-line", pngDataUrl: "layer" }], compositePngDataUrl: "composite" }),
    deriveStudioBg3dVanishingPoints: () => [],
    createStudioBg3dLinkedCharacterCapture: linked ? createStudioBg3dLinkedCharacterCapture : () => undefined,
    renderStudioBg3dLtLayersInWorker: worker, onInsert: insert, onUseAsAiMethodReference: handoff,
    handleInsert: undefined as (() => Promise<void>) | undefined,
    handleUseAsAiMethodReference: undefined as (() => Promise<void>) | undefined,
  };
  const editor = host as unknown as StudioBg3dEditorHostBag;
  attachStudioBg3dEditorInsertHost(editor);
  attachStudioBg3dEditorCaptureHost(editor);
  const raster = (request: StudioBg3dCaptureRequest): StudioBg3dCapturedRaster => ({ width: request.width, height: request.height,
    rgba: new Uint8Array(request.width * request.height * 4), ...(request.includeDepth ? { depth: new Float32Array(request.width * request.height) } : {}) });
  return { host, editor, camera, originalProjection, submitted, capture, abortRef, applyFrame, worker, insert, handoff, raster, environment };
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

it("소재 저장은 복사할 컷의 미리보기 비율만 사본에 담고 원본 장면은 바꾸지 않는다", async () => {
  const { host, editor } = fixture();
  const page = { id: "page", canvasW: 720, canvasH: 1280, bg: "#fff", bgGrad: null, groups: [], elements: [] };
  editor.cutCopy = { source: { page, bundleId: "backdrop" }, frameId: null, previewAspectRatio: 16 / 9 };
  const adapt = vi.spyOn(host, "tryAdaptStudioBg3dRuntimeToDocument");
  // 촬영 권한을 얻기 직전까지 실행해 실제로 소재에 넘기는 장면을 검사한다.
  editor.acquireSharedCharacterCaptureAuthority = () => null;
  attachStudioBg3dEditorCaptureHost(editor);
  await editor.handleSaveToLibrary();
  expect(adapt.mock.calls[0]?.[0].baseDocument.output.exportAspectRatio).toBe(16 / 9);
  expect(host.sceneBaseDocument.output.exportAspectRatio).toBe(1);
  expect(host.setSceneBaseDocument).not.toHaveBeenCalled();
});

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

async function visibleViewport(f: ReturnType<typeof fixture>) {
  const { JSDOM } = await import("jsdom");
  const { window } = new JSDOM('<canvas width="1600" height="900"></canvas>');
  const { document } = window;
  const canvas = document.createElement("canvas"), drawImage = vi.fn();
  const ctx = { drawImage, fillRect: vi.fn(), getImageData: () => {
    const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
    data.set([92, 61, 33, 255]);
    return { data };
  } };
  Object.defineProperty(canvas, "getContext", { value: () => ctx });
  const create = vi.spyOn(document, "createElement").mockReturnValueOnce(canvas);
  disposals.push(() => { create.mockRestore(); window.close(); });
  Object.assign(f.host.viewportHostRef, { current: document.body });
  return { live: document.querySelector("canvas"), drawImage };
}

describe("다시 연 3D 원고 닫기", () => {
  function reopening(changed: boolean) {
    const f = fixture();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    disposals.push(() => vi.unstubAllGlobals());
    Object.assign(f.editor, { operation: "update", hasUnappliedUpdate: () => changed });
    return { ...f, confirm };
  }

  it("X와 Esc에서 취소하면 편집기와 원고를 유지하고 버리기를 선택한 뒤에만 닫는다", async () => {
    const { host, editor, confirm, insert } = reopening(true);
    const draft = saveStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey, { document: host.sceneBaseDocument });
    editor.requestModalDismiss();
    expect(await editor.requestUserClose()).toBeUndefined();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("원고"));
    expect(host.onClose).not.toHaveBeenCalled();
    expect(host.invalidateModalAssetSession).not.toHaveBeenCalled();
    expect(host.cancelSurfaceSnap).not.toHaveBeenCalled();
    expect(host.webXrCloseRequestedRef.current).toBe(false);
    confirm.mockReturnValueOnce(true);
    expect(await editor.requestUserClose()).toBe(true);
    expect(host.onClose).toHaveBeenCalledOnce();
    expect(host.invalidateModalAssetSession).toHaveBeenCalledOnce();
    expect(insert).not.toHaveBeenCalled();
    expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBe(draft);
  });

  it("변경 없이 닫을 때는 묻지 않으며 캡처 중에는 닫기와 이동을 모두 차단한다", async () => {
    const { host, editor, confirm } = reopening(false);
    host.captureInFlightRef.current = true;
    expect(await editor.requestUserClose()).toBeUndefined();
    expect(host.onClose).not.toHaveBeenCalled();
    host.captureInFlightRef.current = false;
    expect(await editor.requestUserClose()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(host.onClose).toHaveBeenCalledOnce();
  });

  it("미리보기가 GPU를 돌려줄 때 세션이 바뀌면 이동을 허용하지 않는다", async () => {
    const { host, editor, confirm } = reopening(true);
    const lease = deferredCapture<void>();
    Object.assign(host.modelThumbnailGpuLeaseRef, { current: { released: lease.promise } });
    const closing = editor.requestUserClose();
    expect(host.invalidateModelThumbnailCaptures).toHaveBeenCalledOnce();
    studioBg3dModalOperationCoordinator.endSession(host.modalAssetSessionRef.current);
    host.modelThumbnailGpuLeaseRef.current = null;
    lease.resolve();
    expect(await closing).toBeUndefined();
    expect(confirm).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
  });

  it("원고가 적용을 수락한 뒤 닫을 때는 변경을 버릴지 묻지 않는다", async () => {
    const f = await beginPendingInsert();
    const changed = vi.fn(() => true);
    Object.assign(f.editor, { operation: "update", hasUnappliedUpdate: changed });
    f.response.resolve(true);
    await f.job;
    expect(changed).not.toHaveBeenCalled();
    expect(f.host.onClose).toHaveBeenCalledOnce();
  });
});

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

  it("고해상도 두 번째 구간이 실패하면 배경만 있는 원고도 건드리지 않고 카메라와 선택을 돌려준다", async () => {
    const f = fixture(false, undefined, true, 1536);
    const { host } = f;
    const dispose = vi.fn();
    const band = vi.fn<(request: StudioBg3dCaptureRequest) => Promise<StudioBg3dCapturedRaster>>()
      .mockImplementationOnce(async request => f.raster(request))
      .mockRejectedValueOnce(new Error("촬영 중 재질 변경"));
    host.captureRef.current.adapter.captureSoftwareManuscript = (request, check) =>
      captureSoftwareManuscript(request, check, () => ({ profile: STUDIO_BG3D_TILE_PROFILE, capture: band, dispose }), () => f.capture(request));
    host.selectedIdsRef.current.add("desk");
    await host.handleInsert?.();
    expect(band).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledOnce();
    expect(f.capture).not.toHaveBeenCalled();
    expect(f.worker).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
    expect(host.setError).toHaveBeenLastCalledWith(expect.stringMatching(/원고를 변경하지 않았어요/u));
    expect(host.captureInFlightRef.current).toBe(false);
    expect(f.abortRef.current).toBeNull();
    expect(f.camera.projectionMatrix.equals(f.originalProjection)).toBe(true);
    expect(Array.from(host.selectedIdsRef.current)).toEqual(["desk"]);
    expect(host.setIsCapturing.mock.calls).toEqual([[true], [false]]);
    expect(host.setCaptureBackgroundSnapshot).toHaveBeenLastCalledWith(null);
  });

  it.each([undefined, { source: "bundled", included: false }] as const)("배경만 출력하면 기존 대체 경로를 유지한다 (%j)", async actor => {
    const f = mobileColorInsert(actor);
    const { live, drawImage } = await visibleViewport(f);
    await f.handler();
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.capture.mock.calls[0]?.[0].manuscriptCastInk).toBeUndefined();
    expect(drawImage).toHaveBeenCalledWith(live, 350, 0, 900, 900, 0, 0, 256, 256);
    expect(f.worker).toHaveBeenCalledOnce();
    expect(f.worker.mock.calls[0]?.[0].rgba[0]).toBe(92);
    expect(f.insert).toHaveBeenCalledOnce();
    expect(f.host.setError).not.toHaveBeenCalled();
  });

  it("실제 뷰포트가 없으면 읽기 실패를 임시 그림으로 채우지 않는다", async () => {
    const f = mobileColorInsert();
    await f.handler();
    expect(f.worker).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
    expect(f.host.onClose).not.toHaveBeenCalled();
    expect(f.host.setError).toHaveBeenCalledOnce();
  });

  it("대체 화면을 레이어로 변환하는 중 환경이 바뀌면 같은 설정이어도 원고에 적용하지 않는다", async () => {
    const f = mobileColorInsert();
    const { drawImage } = await visibleViewport(f);
    f.worker.mockImplementationOnce(({ width, height }: StudioBg3dCapturedRaster) => {
      disposals.push(f.environment.publish().dispose);
      return { width, height, layers: [{ role: "color" }] };
    });
    await f.handler();
    expect(drawImage).toHaveBeenCalledOnce();
    expect(f.insert).not.toHaveBeenCalled();
    expect(f.host.onClose).not.toHaveBeenCalled();
    expect(f.host.setError).toHaveBeenLastCalledWith(expect.stringMatching(/배경과 조명/u));
  });

  it.each(["환경 준비 실패", "크롭 변경", "투영 변경"] as const)(
    "환경 대기 중 %s 발생 시 제출과 대체를 막고 같은 창에서 재시도할 수 있다", async change => {
      const f = fixture(false, undefined, true, 1536);
      const { host, camera } = f;
      const { drawImage } = await visibleViewport(f);
      const ready = deferredCapture<boolean>();
      disposals.push(f.environment.publish(ready.promise).dispose);
      const software = vi.fn(async (request: StudioBg3dCaptureRequest) => f.raster(request));
      host.captureRef.current.adapter.captureSoftwareManuscript = software;
      host.selectedIdsRef.current.add("desk");
      const draft = saveStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey, { document: host.sceneBaseDocument });
      f.worker.mockImplementation(({ width, height }: StudioBg3dCapturedRaster) => ({ width, height, layers: [{ role: "color" }] }));
      vi.useFakeTimers();
      const job = host.handleInsert?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(camera.view?.enabled).toBe(true);
      expect(software).not.toHaveBeenCalled();
      if (change === "크롭 변경") {
        camera.aspect = 4 / 3;
        camera.clearViewOffset();
        host.captureRef.current.adapter.getSourceSize = () => ({ width: 1200, height: 900 });
      }
      if (change === "투영 변경") camera.projectionMatrix.elements[0] = 3;
      const previous = change === "환경 준비 실패" ? f.originalProjection : camera.projectionMatrix.clone();
      ready.resolve(change !== "환경 준비 실패");
      await job;
      expect(f.capture).not.toHaveBeenCalled();
      expect(software).not.toHaveBeenCalled();
      expect(drawImage).not.toHaveBeenCalled();
      expect(f.worker).not.toHaveBeenCalled();
      expect(f.insert).not.toHaveBeenCalled();
      expect(host.onClose).not.toHaveBeenCalled();
      expect(host.setError).toHaveBeenLastCalledWith(expect.stringMatching(change === "환경 준비 실패" ? /배경과 조명/u : /구도/u));
      expect(camera.projectionMatrix.equals(previous)).toBe(true);
      expect(host.captureInFlightRef.current).toBe(false);
      expect(f.abortRef.current).toBeNull();
      expect(host.setLineArtPreview).toHaveBeenLastCalledWith(true);
      expect([...host.selectedIdsRef.current]).toEqual(["desk"]);
      expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBe(draft);

      if (change === "투영 변경") camera.clearViewOffset();
      disposals.push(f.environment.publish().dispose);
      await host.handleInsert?.();
      expect(software).toHaveBeenCalledOnce();
      expect(camera.view?.enabled).toBe(false);
      expect(f.insert).toHaveBeenCalledOnce();
      expect(host.onClose).toHaveBeenCalledOnce();
      expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBeNull();
    },
  );
});

it("원고 밖 인물을 확인할 때 취소하면 컷을 건드리지 않고 재시도에서만 같은 배치를 저장한다", async () => {
  const { characters: [linked] } = createStudioShared3dSceneSession([{
    elementId: "hero", label: "은솔", scene: createStudioVrmSceneDocument(),
    stageTransform: { position: [2.5, 0, -4], rotationY: 0.3 },
  }]);
  if (!linked) throw new Error("원고 인물이 필요합니다.");
  const f = fixture(false, { source: "bundled", included: true, linked }, true);
  const { host, camera, originalProjection } = f;
  const insert = host.handleInsert;
  if (!insert) throw new Error("실제 삽입 핸들러가 필요합니다.");
  const scene = new Scene(), actor = new Group(), head = new Group();
  scene.add(camera, actor);
  actor.position.fromArray(linked.stageTransform.position);
  actor.rotation.y = linked.stageTransform.rotationY;
  actor.add(head, new Mesh(new BoxGeometry(0.4, 1.7, 0.2)));
  rememberStagePortraitRig(actor, { getRawBoneNode: key => key === "head" ? head : null });
  const dispose = registerStudioSixPassActor(actor, linked);
  if (dispose) disposals.push(dispose);
  const draft = saveStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey, { document: host.sceneBaseDocument });
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("window", { confirm });
  try {
    f.capture.mockImplementation(async request => f.raster(request));
    f.worker.mockImplementation(({ width, height }: StudioBg3dCapturedRaster) => ({ width, height, layers: [{ role: "color" }] }));
    await insert();
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/원고 밖 인물.*은솔/u));
    expect(f.capture).not.toHaveBeenCalled();
    expect(f.worker).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
    expect(host.setSceneBaseDocument).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
    expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBe(draft);
    expect(host.captureInFlightRef.current).toBe(false);
    expect(host.setIsCapturing).toHaveBeenLastCalledWith(false);
    expect(host.setLineArtPreview).toHaveBeenLastCalledWith(true);
    expect(host.ltInsertAbortRef.current).toBeNull();
    expect(camera.projectionMatrix.equals(originalProjection)).toBe(true);
    expect(actor.position.toArray()).toEqual(linked.stageTransform.position);
    await insert();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(f.capture).toHaveBeenCalledOnce();
    expect(f.insert).toHaveBeenCalledOnce();
    expect(f.insert.mock.calls[0]?.[0]).toMatchObject({
      bg3dScene: host.sceneBaseDocument,
      linkedCharacterCapture: { elementIds: ["hero"], stagePlacements: [{ elementId: "hero", transform: linked.stageTransform }] },
    });
    expect(camera.projectionMatrix.equals(originalProjection)).toBe(true);
    expect(host.onClose).toHaveBeenCalledOnce();
    expect(readStudioBg3dUnappliedDraft(host.sharedStageSessionScopeKey)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("원고 삽입 응답의 편집 세션 소유권", () => {
  it("직접 중단한 촬영도 제출이 끝난 뒤 잠금을 풀고, 선택과 원고를 유지한다", async () => {
    vi.useFakeTimers();
    const f = fixture(false);
    const { host, abortRef, camera, originalProjection } = f;
    host.selectedIdsRef.current.add("desk");
    const job = host.handleInsert?.();
    await vi.advanceTimersByTimeAsync(0);
    const task = abortRef.current;
    if (!(task instanceof StudioBg3dInsertTask)) throw new Error("촬영 중인 삽입 요청이 없어요.");
    expect(task.read()).toBe("capturing");
    task.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(task.read()).toBe("cancelling");
    expect(host.captureInFlightRef.current).toBe(true);
    expect(host.setIsCapturing).not.toHaveBeenCalledWith(false);
    expect(host.setLibrarySaveNotice).not.toHaveBeenCalled();
    const request = f.capture.mock.calls[0]?.[0];
    if (!request) throw new Error("캡처 요청이 없어요.");
    f.submitted.resolve(f.raster(request));
    await job;
    expect(host.captureInFlightRef.current).toBe(false);
    expect(abortRef.current).toBeNull();
    expect(host.setIsCapturing.mock.calls).toEqual([[true], [false]]);
    expect(host.setLibrarySaveNotice).toHaveBeenCalledWith(expect.stringMatching(/원고 넣기를 취소/u));
    expect(host.setError).not.toHaveBeenCalled();
    expect(Array.from(host.selectedIdsRef.current)).toEqual(["desk"]);
    expect(camera.projectionMatrix.equals(originalProjection)).toBe(true);
    expect(f.worker).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
    expect(host.onClose).not.toHaveBeenCalled();
  });

  it("원고에 넘긴 뒤의 늦은 취소를 무시하고 실제 수락 여부를 기다린다", async () => {
    const f = await beginPendingInsert();
    const task = f.abortRef.current;
    if (!(task instanceof StudioBg3dInsertTask)) throw new Error("삽입 요청이 없어요.");
    expect(task.read()).toBe("applying");
    task.cancel();
    expect(task.signal.aborted).toBe(false);
    expect(f.host.onClose).not.toHaveBeenCalled();
    f.response.resolve(true);
    await f.job;
    expect(f.host.onClose).toHaveBeenCalledOnce();
    expect(f.host.setLibrarySaveNotice).not.toHaveBeenCalled();
  });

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
  it("촬영 어댑터가 크기 확인 중 교체되면 이전 픽셀을 적용하지 않고 재시도 이유를 알린다", async () => {
    const f = fixture();
    const originalAdapter = f.host.captureRef.current.adapter;
    f.host.getStudioBg3dCaptureSourceSize = adapter => {
      const size = getStudioBg3dCaptureSourceSize(adapter);
      f.host.captureRef.current.adapter = { ...originalAdapter };
      return size;
    };
    attachStudioBg3dEditorInsertHost(f.editor);
    await f.host.handleInsert?.();
    expect(f.host.setError).toHaveBeenLastCalledWith(expect.stringMatching(/촬영 크기: 촬영 화면 변경/u));
    expect(f.host.captureRef.current.adapter).not.toBe(originalAdapter);
    expect(f.host.captureInFlightRef.current).toBe(false);
    expect(f.host.onClose).not.toHaveBeenCalled();
    expect(f.capture).not.toHaveBeenCalled();
    expect(f.insert).not.toHaveBeenCalled();
  });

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
