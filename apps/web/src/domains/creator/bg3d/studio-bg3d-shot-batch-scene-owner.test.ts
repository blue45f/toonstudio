// @vitest-environment jsdom
import { STUDIO_STAGE_AUTO_FRAMING_PROFILE, STUDIO_STAGE_SHOT_FRAMING_PROFILE } from "./studio-bg3d-shot-framing-contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { createStudioBg3dShotBatchExportRunner, type StudioBg3dShotBatchExportRunContext, type StudioBg3dShotBatchProgress } from "./studio-bg3d-shot-batch-export-run";
import { useI18n } from "@/shared/lib/i18n-core";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { describeShotBatchRecovery } from "./studio-bg3d-shot-batch-recovery-notice";
import { createStudioBg3dShotBatchRecoveryStore } from "./studio-bg3d-shot-batch-recovery-store";
import { hydrateStudioBg3dShotBatchPlan } from "./studio-bg3d-shot-batch-plan";
import { createStudioBg3dShotBatchSceneOwner } from "./studio-bg3d-shot-batch-scene-owner";
import { createStageFramingExport, markedFramingOverviewLayout, projectMarkedFraming } from "./studio-stage-framing-export";
import { createStageShotFileExport, selectStageShotFile, stageShotPsdHeight } from "./studio-stage-shot-file";
import { STUDIO_BG3D_SHOT_PSD_MIME } from "./studio-bg3d-shot-psd-contract";
import { resolveStudioBg3dShotContactSheetLayout } from "./studio-bg3d-shot-contact-sheet-contract";
import {
  acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
  studioBg3dCapturedCharacterDigest,
  verifyStudioBg3dSharedCharacterCaptureAuthorityLease,
  type StudioBg3dSharedCharacterCaptureAuthorityInput,
} from "./studio-bg3d-shared-character-capture-authority";
import { deferredCapture } from "./studio-bg3d-capture-submission.test-fixture";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, publishStudioBg3dCaptureEnvironment } from "./studio-bg3d-capture-environment-receipt";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { createStudioBg3dCaptureBackgroundSnapshot, type StudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import { applyStudioBg3dShot, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dCanonicalDocumentMutation } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dCapturedRaster, StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";

const disposals: (() => void)[] = [];
const receiptFor = (format: string) => format === "psd"
  ? { name: "toonstudio-scene.psd", width: 608, height: 1080 }
  : { name: format === "beauty" ? "toonstudio-scene.png" : "toonstudio-scene-art.png", width: 1215, height: 2160 };

afterEach(() => { for (const dispose of disposals.splice(0)) dispose(); vi.restoreAllMocks(); });

/** GPU만 지연시킨다. 실제 상위 runner·계획·메모리 복구 저장소·환경 영수증·카메라를 실행한다. */
function fixture() {
  const f = createShotThumbnailFixture(), adapter = f.ports.readCapture().adapter;
  if (!adapter) throw new Error("실제 캡처 계약 fixture가 필요해요.");
  const session = studioBg3dModalOperationCoordinator.beginSession();
  const captureRef = { current: f.ports.readCapture() }, viewportApiRef = { current: f.ports.readViewport() };
  const physicsRuntimeSourceRef = { current: f.original }, scene = {}, renderer = {};
  const publish = () => publishStudioBg3dCaptureEnvironment(scene, renderer, {
    fingerprint: createStudioBg3dCaptureDocumentEnvironmentFingerprint(physicsRuntimeSourceRef.current.document, "desktop"),
    ready: Promise.resolve(true), isApplied: () => true,
  });
  let environment = publish();
  registerStudioBg3dCaptureEnvironmentAdapter(adapter, options => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, options));
  const replace = (mutation: StudioBg3dCanonicalDocumentMutation) => {
    physicsRuntimeSourceRef.current = f.ports.replaceScene(mutation);
    captureRef.current = f.ports.readCapture(); viewportApiRef.current = f.ports.readViewport();
    environment.dispose(); environment = publish(); return physicsRuntimeSourceRef.current;
  };
  const submitted = deferredCapture<StudioBg3dCaptureRequest>(), gpu = deferredCapture<StudioBg3dCapturedRaster>();
  const capture = vi.spyOn(adapter, "capture").mockImplementation(request => { submitted.resolve(request); return gpu.promise; });
  const store = createStudioBg3dShotBatchRecoveryStore({ indexedDB: null, heartbeat: false, storageManager: null });
  const release = vi.spyOn(store, "release"), complete = vi.spyOn(store, "completeShot"), download = vi.spyOn(store, "markDownloadRequested");
  const presentation: { capturing: boolean; lineArt: boolean; background: StudioBg3dCaptureBackgroundSnapshot | null } = {
    capturing: false, lineArt: true, background: null,
  };
  const setError = vi.fn<(value: string | null) => void>(), setProgress = vi.fn();
  const context: StudioBg3dShotBatchExportRunContext = {
    physicsRuntimeSourceRef, modalAssetSessionRef: { current: session }, captureRef, viewportApiRef,
    captureInFlightRef: { current: false }, componentActiveRef: { current: true }, pendingInitialCameraRef: f.ports.pendingCamera,
    shotBatchAbortRef: { current: null }, shotBatchAuthorizationEpochRef: { current: 0 }, shotBatchRecoveryRef: { current: null },
    shotBatchRecoveryScopeRef: { current: null }, shotBatchRecoveryStoreRef: { current: store },
    primitives: f.original.primitives, customModels: f.original.customModels, deviceSignals: f.ports.deviceSignals,
    sceneBaseDocument: f.original.document, lineArtPreview: true, selectedShotBatchPasses: ["beauty"],
    recoveryScope: { durability: "memory", authUserId: "guest", workId: "batch-owner", pageId: "page", elementId: "background" },
    shotBatchBlockedReason: null, shotBatchExportHeight: 256, shotBatchIncludeContactSheet: false, shotBatchIncludeLayeredPsd: false,
    shotBatchSelectedIds: ["portrait"],
    setCaptureBackgroundSnapshot: value => { presentation.background = typeof value === "function" ? value(presentation.background) : value; },
    setLineArtPreview: vi.fn((value: boolean) => { presentation.lineArt = value; }),
    setIsCapturing: vi.fn((value: boolean) => { presentation.capturing = value; }), setError,
    setPrimitives: value => { replace({ primitives: value }); }, setCustomModels: value => { replace({ customModels: value }); },
    setSceneBaseDocument: value => { replace({ document: value }); }, setShotBatchProgress: setProgress, setShotBatchRecoverySummary: vi.fn(),
    acquireSharedCharacterCaptureAuthority: f.ports.acquireCharacterAuthority,
    readCurrentCanonicalSceneForShot: f.ports.readCanonical, validateRecoveryAccess: async () => true,
    verifySharedCharacterCaptureAuthority: f.ports.verifyCharacterAuthority,
  };
  disposals.push(() => {
    environment.dispose();
    if (context.modalAssetSessionRef.current) studioBg3dModalOperationCoordinator.endSession(context.modalAssetSessionRef.current);
  });
  const replaceWithExternalScene = (replacePresentation = true) => {
    const document = normalizeStudioBg3dSceneDocument({ ...f.original.document,
      camera: { ...f.original.document.camera, lensShift: [0.3, -0.2], fovDegrees: 55 },
      background: { ...f.original.document.background, mode: "color", color: "#112233" },
    });
    const snapshot = replace({ document, primitives: f.original.primitives.map(value => ({ ...value, color: "#990022" })), customModels: [] });
    if (!viewportApiRef.current?.applyView(document.camera)) throw new Error("새 장면의 실제 카메라가 필요해요.");
    if (replacePresentation) {
      presentation.lineArt = false;
      presentation.background = createStudioBg3dCaptureBackgroundSnapshot({ background: document.background, transparent: true });
    }
    return { snapshot, view: f.readView(), matrix: f.readCamera().projectionMatrix.clone(), background: presentation.background };
  };
  const settle = (request: StudioBg3dCaptureRequest) => gpu.resolve({ width: request.width, height: request.height,
    rgba: new Uint8Array(request.width * request.height * 4),
    ...(request.includeDepth ? { depth: new Float32Array(request.width * request.height) } : {}) });
  const waitForSubmission = async () => {
    await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce(), { timeout: 5_000 });
    return submitted.promise;
  };
  return { f, context, captureRef, presentation, setError, setProgress, capture, waitForSubmission, gpu, release, complete, download, replaceWithExternalScene, settle };
}

describe("적용 단계의 현재 장면 파일", () => {
  it.each(["beauty", "lt-composite", "psd"] as const)("%s는 원본과 컷 목록을 유지하고 현재 구도만 내보낸다", async format => {
    const { context } = fixture(), original = context.sceneBaseDocument;
    const live = normalizeStudioBg3dSceneDocument({ ...original,
      camera: { ...original.camera, fovDegrees: 52 },
      output: { ...original.output, transparentBackground: true, exportAspectRatio: 9 / 16,
        line: { ...original.output.line, enabled: true, textureLineEnabled: true, depthEnabled: false },
        tone: { ...original.output.tone, mode: "flat", type: "color", opacity: 1 } },
      shots: Array.from({ length: 64 }, (_, index) => ({ id: `saved-${index}`, name: `구도 ${index}`, camera: original.camera })),
      activeShotId: "saved-2",
    });
    const before = JSON.stringify(live);
    const start = vi.fn((options: StudioBg3dShotBatchExportRunContext) => async () => {
      const projected = options.readCurrentCanonicalSceneForShot();
      expect(projected?.shots?.map(shot => shot.id)).toEqual(["stage-current"]);
      const applied = applyStudioBg3dShot(projected, "stage-current");
      expect(applied?.camera.fovDegrees).toBe(52);
      expect(applied?.nodes).toEqual(original.nodes);
      expect(applied?.output).toMatchObject({ transparentBackground: true, exportAspectRatio: 9 / 16 });
      expect(applied?.output.line.enabled).toBe(format === "beauty");
      expect(options.acquireSharedCharacterCaptureAuthority).toBe(context.acquireSharedCharacterCaptureAuthority);
      expect(options.validateRecoveryAccess).toBe(context.validateRecoveryAccess);
      expect(options.shotBatchRecoveryStoreRef).toBe(context.shotBatchRecoveryStoreRef);
      options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory", downloadRequested: true, sceneFile: receiptFor(format) });
    });
    const save = createStageShotFileExport({ ...context, readCurrentCanonicalSceneForShot: () => live,
      shotBatchIncludeContactSheet: true }, start, "insert", () => false);
    await expect(save(format, new AbortController().signal)).resolves.toEqual(receiptFor(format));
    expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      currentSceneFile: format, markedFramingExport: true, shotBatchSelectedIds: ["stage-current"],
      selectedShotBatchPasses: [format === "psd" ? "lt-composite" : format],
      shotBatchIncludeLayeredPsd: format === "psd", shotBatchIncludeContactSheet: false,
      shotBatchExportHeight: format === "psd" ? 1080 : 2160,
    }));
    expect(context.setShotBatchRecoverySummary).not.toHaveBeenCalled();
    expect(context.shotBatchSelectedIds).toEqual(["portrait"]);
    expect(live.shots).toHaveLength(64);
    expect(live.activeShotId).toBe("saved-2");
    expect(JSON.stringify(live)).toBe(before);
  });

  it.each(["lt-composite", "psd"] as const)("새 컷의 %s에도 직접 조정한 톤과 재질선을 그대로 담는다", async format => {
    const { context } = fixture(), source = context.sceneBaseDocument;
    const live = normalizeStudioBg3dSceneDocument({ ...source, output: {
      ...source.output, tone: { ...source.output.tone, opacity: 0.25 },
    } });
    const before = structuredClone(live.output);
    const save = createStageShotFileExport({ ...context, readCurrentCanonicalSceneForShot: () => live },
      options => async () => {
        const projected = applyStudioBg3dShot(options.readCurrentCanonicalSceneForShot(), "stage-current");
        expect(projected?.output).toEqual(before);
        options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory", downloadRequested: true, sceneFile: receiptFor(format) });
      }, "insert", () => false);
    await expect(save(format, new AbortController().signal)).resolves.toEqual(receiptFor(format));
    expect(live.output).toEqual(before);
  });

  it("저장한 컷이 없어도 원고 갱신의 작화 설정을 따르고 다운로드 전의 복구 알림은 성공으로 보지 않는다", async () => {
    const { context } = fixture();
    const live = normalizeStudioBg3dSceneDocument({ ...context.sceneBaseDocument, shots: [] });
    const save = createStageShotFileExport({ ...context, readCurrentCanonicalSceneForShot: () => live },
      options => async () => {
        expect(options.readCurrentCanonicalSceneForShot()?.output.line).toEqual(live.output.line);
        options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory" });
        options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory", downloadRequested: true });
      }, "update", () => false);
    await expect(save("lt-composite", new AbortController().signal)).resolves.toBe("stopped");
  });

  it.each(["beauty", "lt-composite", "psd"] as const)("%s에서 원고 배경만 투명해도 미리보기와 같은 캡처 계획을 사용한다", async format => {
    const { context } = fixture(), original = context.sceneBaseDocument;
    const live = normalizeStudioBg3dSceneDocument({
      ...original, background: { ...original.background, mode: "transparent" },
      output: { ...original.output, transparentBackground: false, exportAspectRatio: 9 / 16 },
    });
    const save = createStageShotFileExport({ ...context, readCurrentCanonicalSceneForShot: () => live },
      options => async () => {
        const projected = applyStudioBg3dShot(options.readCurrentCanonicalSceneForShot(), "stage-current");
        if (!projected) throw new Error("현재 장면 촬영 계획이 필요해요.");
        const background = createStudioBg3dCaptureBackgroundSnapshot({
          background: projected.background, transparent: projected.output.transparentBackground,
        });
        expect(background.insertPlan.captureAlpha).toBe(0);
        expect(projected.output.exportAspectRatio).toBe(9 / 16);
        expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(projected, "desktop"))
          .toBe(createStudioBg3dCaptureDocumentEnvironmentFingerprint(live, "desktop"));
        options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory", downloadRequested: true, sceneFile: receiptFor(format) });
      }, "update", () => false);
    await expect(save(format, new AbortController().signal)).resolves.toEqual(receiptFor(format));
    expect(live.output.transparentBackground).toBe(false);
  });

  it.each([
    { format: "lt-composite", bundled: true, included: true, expected: true },
    { format: "psd", bundled: true, included: true, expected: true },
    { format: "beauty", bundled: true, included: true, expected: undefined },
    { format: "lt-composite", bundled: false, included: true, expected: undefined },
    { format: "psd", bundled: true, included: false, expected: undefined },
  ] as const)("$format에서 번들 인물=$bundled, 촬영 포함=$included 조건을 복구 계획과 실제 외곽선 요청에 함께 적용한다", async ({
    format, bundled, included, expected,
  }) => {
    const s = fixture(), controller = new AbortController();
    const hash = `sha256:${"a".repeat(64)}` as const;
    const authority: StudioBg3dSharedCharacterCaptureAuthorityInput = {
      revision: 1, includeCharactersInCapture: included, readinessPhase: "ready",
      expectedCharacters: [{ elementId: "hero", sourceHash: hash, placementHash: hash, runtimeKey: `hero:${hash}`, modelRuntimeKey: `hero:${hash}` }],
      capturableElementIds: ["hero"], previewOnlyElementIds: [], pendingElementIds: [], unavailableElementIds: [],
    };
    const save = createStageShotFileExport({
      ...s.context, isBundledActor: id => bundled && id === "hero",
      acquireSharedCharacterCaptureAuthority: () => acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority),
      verifySharedCharacterCaptureAuthority: (lease, checkpoint) =>
        verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, authority, checkpoint),
    }, createStudioBg3dShotBatchExportRunner, "insert", () => false);
    const run = save(format, controller.signal);
    const request = await s.waitForSubmission();
    const owner = s.context.shotBatchRecoveryRef.current?.plan.captureOwner;
    controller.abort();
    s.gpu.reject(new DOMException("촬영 취소", "AbortError"));
    await expect(run).resolves.toBe("cancelled");
    expect(owner).toBeDefined();
    expect(owner?.manuscriptCastInk).toBe(expected);
    expect(request.manuscriptCastInk).toBe(expected);
    expect(s.complete).not.toHaveBeenCalled();
  });

  it("6패스 원고의 작화 파일은 일반 외곽선 요청을 시작하지 않는다", async () => {
    const s = fixture(), source = s.context.sceneBaseDocument;
    const save = createStageShotFileExport({
      ...s.context, isBundledActor: () => true,
      readCurrentCanonicalSceneForShot: () => ({ ...source, output: { ...source.output, sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT } }),
    }, createStudioBg3dShotBatchExportRunner, "insert", () => false);
    await expect(save("lt-composite", new AbortController().signal)).resolves.toBe("stopped");
    expect(s.capture).not.toHaveBeenCalled();
  });

  it("권한이 사라지면 캡처와 파일 요청을 시작하지 않는다", async () => {
    const s = fixture(), denied = vi.fn(async () => false);
    const save = createStageShotFileExport({ ...s.context, validateRecoveryAccess: denied },
      createStudioBg3dShotBatchExportRunner, "insert", () => false);
    await expect(save("beauty", new AbortController().signal)).resolves.toBe("stopped");
    expect(denied).toHaveBeenCalled();
    expect(s.capture).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.context.physicsRuntimeSourceRef.current).toBe(s.f.original);
    expect(s.context.captureInFlightRef.current).toBe(false);
  });

  it("취소 중에도 편집 원본과 구도 목록에 임시 컷을 게시하지 않고 GPU가 끝난 뒤 복원한다", async () => {
    const s = fixture(), signal = new AbortController(), view = s.f.readView();
    const save = createStageShotFileExport(s.context, createStudioBg3dShotBatchExportRunner, "update", () => false);
    const run = save("psd", signal.signal);
    const request = await s.waitForSubmission();
    expect(request.width * request.height).toBeLessThanOrEqual(2_097_152);
    expect(s.context.physicsRuntimeSourceRef.current).toBe(s.f.original);
    await expect(save("beauty", new AbortController().signal)).resolves.toBe("stopped");
    signal.abort();
    expect(s.context.shotBatchAbortRef.current?.signal.aborted).toBe(true);
    expect(s.context.captureInFlightRef.current).toBe(true);
    s.settle(request);
    await expect(run).resolves.toBe("cancelled");
    expect(s.context.physicsRuntimeSourceRef.current).toBe(s.f.original);
    expect(s.f.readView()).toEqual(view);
    expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.release).toHaveBeenCalledOnce();
  });

  it("취소한 파일의 늦은 응답이 교체된 원고나 다음 촬영에 영향을 주지 않는다", async () => {
    const s = fixture(), signal = new AbortController();
    const save = createStageShotFileExport(s.context, createStudioBg3dShotBatchExportRunner, "insert", () => false);
    const run = save("lt-composite", signal.signal);
    const request = await s.waitForSubmission(), external = s.replaceWithExternalScene();
    const next = new AbortController();
    s.context.shotBatchAbortRef.current = next;
    signal.abort();
    s.settle(request);
    await run;
    expect(next.signal.aborted).toBe(false);
    expect(s.context.shotBatchAbortRef.current).toBe(next);
    expect(s.context.physicsRuntimeSourceRef.current).toBe(external.snapshot);
    expect(s.f.readView()).toEqual(external.view);
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
  });

  it("헤더에서 한 장만 취소하면 실패 알림 없이 GPU를 정리하고 다음 저장을 잠그지 않는다", async () => {
    const s = fixture(), progress: StudioBg3dShotBatchProgress[] = [];
    const save = createStageShotFileExport({
      ...s.context, setShotBatchProgress: value => { if (value) progress.push(value); },
    }, createStudioBg3dShotBatchExportRunner, "insert", () => false);
    const run = save("psd", new AbortController().signal);
    const request = await s.waitForSubmission();
    const action = progress.at(-1)?.sceneFile;
    if (!action) throw new Error("저장 중인 파일의 헤더 작업이 없어요.");
    expect(action.phase).toBe("saving");
    action.cancel();
    expect(progress.at(-1)?.sceneFile?.phase).toBe("cancelling");
    expect(s.context.shotBatchAbortRef.current?.signal.aborted).toBe(true);
    expect(s.context.captureInFlightRef.current).toBe(true);
    s.settle(request);
    await expect(run).resolves.toBe("cancelled");
    expect(s.setError).toHaveBeenCalledExactlyOnceWith(null);
    expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
    expect(s.download).not.toHaveBeenCalled();
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.context.shotBatchAbortRef.current).toBeNull();
    const next = new AbortController();
    s.context.shotBatchAbortRef.current = next;
    action.cancel();
    expect(next.signal.aborted).toBe(false);
  });

  it("촬영 중 구도가 달라지면 새 위치는 그대로 두고 같은 장면의 선화 미리보기만 복원한다", async () => {
    const s = fixture();
    const save = createStageShotFileExport(s.context, createStudioBg3dShotBatchExportRunner, "update", () => false);
    const run = save("psd", new AbortController().signal);
    const request = await s.waitForSubmission();
    expect(s.presentation.lineArt).toBe(false);
    const camera = s.f.readCamera();
    camera.position.x += 0.2;
    const changed = camera.position.clone();
    s.settle(request);
    await expect(run).resolves.toBe("camera-changed");
    expect(camera.position).toEqual(changed);
    expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
    expect(s.download).not.toHaveBeenCalled();
  });

  it("현재 화면 비율과 픽셀 예산에 맞는 PSD 크기를 고른다", () => {
    expect(stageShotPsdHeight({ width: 1600, height: 900 })).toBe(1080);
    expect(stageShotPsdHeight({ width: 375, height: 812 }, 2)).toBe(1024);
    expect(stageShotPsdHeight({ width: 1920, height: 600 }, 9 / 16)).toBe(1080);
    expect(stageShotPsdHeight({ width: 375, height: 812 }, 2, 524288)).toBe(512);
    expect(() => stageShotPsdHeight({ width: 375, height: 812 }, 2, 32000)).toThrow();
  });

  it("단일 출력만 허용하고 PSD가 빠지거나 다른 컷이면 합성 PNG를 대신 내보내지 않는다", () => {
    const identity = { shotId: "stage-current", shotName: "현재 장면", width: 8, height: 8 };
    const art = { ...identity, pass: "lt-composite" as const, png: new Blob(["png"], { type: "image/png" }) };
    const psd = { ...identity, psd: new Blob(["psd"], { type: STUDIO_BG3D_SHOT_PSD_MIME }) };
    expect(selectStageShotFile("psd", [art], [psd])).toEqual({ name: "toonstudio-scene.psd", blob: psd.psd });
    expect(selectStageShotFile("beauty", [{ ...art, pass: "beauty" }], [])).toEqual({ name: "toonstudio-scene.png", blob: art.png });
    expect(selectStageShotFile("lt-composite", [art], [])).toEqual({ name: "toonstudio-scene-art.png", blob: art.png });
    expect(() => selectStageShotFile("psd", [art], [])).toThrow();
    expect(() => selectStageShotFile("psd", [art], [{ ...psd, width: 1 }])).toThrow();
    expect(() => selectStageShotFile("psd", [art], [{ ...psd, psd: art.png }])).toThrow();
    expect(() => selectStageShotFile("psd", [art], [{ ...psd, shotId: "other" }])).toThrow();
    expect(() => selectStageShotFile("beauty", [art], [])).toThrow();
    expect(() => selectStageShotFile("lt-composite", [art, art], [])).toThrow();
  });
});

describe("도우미의 표시한 구도 렌더", () => {
  it("고급 설정과 원고를 유지하고 컷별 카메라·비율만 현재 배경과 인물에 적용한다", async () => {
    const s = fixture();
    const original = s.context.sceneBaseDocument;
    const before = JSON.stringify(original);
    const advanced = {
      ...s.context, shotBatchIncludeLayeredPsd: true, shotBatchIncludeContactSheet: true,
      selectedShotBatchPasses: ["lt-composite", "depth"] as const,
    };
    const start = vi.fn((options: StudioBg3dShotBatchExportRunContext) => async () => {
      const projected = options.readCurrentCanonicalSceneForShot();
      expect(projected?.shots?.map(shot => shot.id)).toEqual(["portrait", "wide"]);
      const shot = applyStudioBg3dShot(projected, "wide");
      expect(shot?.camera.projection).toBe("orthographic");
      expect(shot?.output.exportAspectRatio).toBe(2);
      expect(shot?.nodes[0].visible).toBe(true);
      expect(shot?.background).toEqual(original.background);
      expect(shot?.lighting).toEqual(original.lighting);
      expect(options.acquireSharedCharacterCaptureAuthority).toBe(s.context.acquireSharedCharacterCaptureAuthority);
      expect(options.verifySharedCharacterCaptureAuthority).toBe(s.context.verifySharedCharacterCaptureAuthority);
      expect(options.shotBatchAbortRef).toBe(s.context.shotBatchAbortRef);
      expect(options.shotBatchRecoveryStoreRef).toBe(s.context.shotBatchRecoveryStoreRef);
      options.setShotBatchRecoverySummary({ completedShots: 1, totalShots: 1, mode: "memory", downloadRequested: true });
    });
    const save = createStageFramingExport(advanced, start);
    await expect(save(["wide"])).resolves.toBe("requested");
    expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      shotBatchSelectedIds: ["wide"], selectedShotBatchPasses: ["beauty"], shotBatchExportHeight: 2160,
      shotBatchIncludeLayeredPsd: false, shotBatchIncludeContactSheet: false, markedFramingExport: true,
    }));
    expect(advanced.shotBatchSelectedIds).toEqual(["portrait"]);
    expect(advanced.selectedShotBatchPasses).toEqual(["lt-composite", "depth"]);
    expect(advanced.shotBatchExportHeight).toBe(256);
    expect(advanced.shotBatchIncludeLayeredPsd && advanced.shotBatchIncludeContactSheet).toBe(true);
    expect(advanced.setShotBatchRecoverySummary).not.toHaveBeenCalled();
    expect(JSON.stringify(original)).toBe(before);
  });

  it("세로 두 컷을 빈 행 없이 모으고 혼합 비율과 최대 컷 수도 워커의 픽셀 예산 안에 맞춘다", () => {
    const portrait = { width: 1215, height: 2160 };
    const wide = { width: 2160, height: 1215 };
    expect(markedFramingOverviewLayout([portrait])).toBeUndefined();
    const layout = (images: typeof portrait[]) =>
      resolveStudioBg3dShotContactSheetLayout(images.length, markedFramingOverviewLayout(images));
    expect(layout([portrait, portrait])).toMatchObject({
      columns: 2, rows: 1, cellWidth: 432, cellHeight: 768, sheetWidth: 928, sheetHeight: 856,
    });
    expect(layout([wide, wide, wide])).toMatchObject({ columns: 3, rows: 1, cellWidth: 768, cellHeight: 432 });
    const mixed = layout([wide, portrait]);
    expect(mixed.cellWidth).toBe(mixed.cellHeight);
    for (let count = 2; count <= 64; count++) {
      const { sheetCount, capacity } = layout(Array.from({ length: count }, (_, i) => i % 2 ? wide : portrait));
      expect(sheetCount * capacity).toBeGreaterThanOrEqual(count);
      expect(capacity).toBeLessThanOrEqual(12);
    }
  });

  it("표시한 두 컷의 색상 패스만 한 번 요청하고 ZIP에 포함된 모아보기 상태를 확인한다", async () => {
    const { context } = fixture();
    const ids = ["portrait", "wide"];
    const start = vi.fn((options: StudioBg3dShotBatchExportRunContext) => async () => {
      expect(options.shotBatchSelectedIds).toEqual(ids);
      expect(options.selectedShotBatchPasses).toEqual(["beauty"]);
      expect(options.shotBatchIncludeContactSheet).toBe(true);
      expect(options.shotBatchIncludeLayeredPsd).toBe(false);
      options.setShotBatchRecoverySummary({
        mode: "memory", completedShots: 2, totalShots: 2, downloadRequested: true, contactSheet: "included",
      });
    });
    const save = createStageFramingExport(context, start);
    await expect(save(ids, { includeContactSheet: true })).resolves.toBe("requested-with-overview");
    expect(start).toHaveBeenCalledOnce();
    expect(context.shotBatchIncludeContactSheet).toBe(false);
    expect(context.setShotBatchRecoverySummary).not.toHaveBeenCalled();
  });

  it("기기 제한·용량 초과로 모아보기만 빠진 결과와 실제 취소를 구별한다", async () => {
    const { context } = fixture();
    const ids = ["portrait", "wide"];
    const include = { includeContactSheet: true };
    for (const contactSheet of ["budget", "source-unavailable", "unavailable", "worker-failed"] as const) {
      const save = createStageFramingExport(context, options => async () => {
        options.setShotBatchRecoverySummary({
          mode: "memory", completedShots: 2, totalShots: 2, downloadRequested: true, contactSheet,
        });
      });
      await expect(save(ids, include)).resolves.toBe(contactSheet === "budget" ? "overview-too-large" : "overview-omitted");
    }
    const stopped = createStageFramingExport(context, options => async () => {
      options.setShotBatchRecoverySummary({ mode: "memory", completedShots: 2, totalShots: 2 });
    });
    await expect(stopped(ids, include)).resolves.toBe("stopped");
    const solo = createStageFramingExport(context, options => async () => {
      expect(options.shotBatchIncludeContactSheet).toBe(false);
      options.setShotBatchRecoverySummary({ mode: "memory", completedShots: 1, totalShots: 1, downloadRequested: true });
    });
    await expect(solo(["portrait"], include)).resolves.toBe("requested");
  });

  it("구도 이름이 같아도 유효한 카메라와 순서만 허용하고 누락·중복·빈 선택은 거부한다", async () => {
    const s = fixture();
    const source = s.context.sceneBaseDocument;
    const shots = source.shots?.map(shot => ({ ...shot, name: "같은 이름" })) ?? [];
    const current = { ...source, shots: [...shots, { id: "light", name: "조명" }] };
    expect(projectMarkedFraming(current, ["portrait", "wide"])?.shots?.map(shot => shot.id))
      .toEqual(["portrait", "wide", "light"]);
    const start = vi.fn(() => async () => undefined);
    const save = createStageFramingExport({ ...s.context, sceneBaseDocument: current }, start);
    for (const ids of [[], ["gone"], ["wide", "portrait"], ["wide", "wide"], ["light"]]) {
      await expect(save(ids)).resolves.toBe("stale");
    }
    await expect(createStageFramingExport({ ...s.context, recoveryScope: null }, start)(["wide"])).resolves.toBe("stopped");
    expect(start).not.toHaveBeenCalled();
  });

  it.each([
    ["viewport", "viewport-changed"], ["camera", "camera-changed"],
    ["position", "camera-changed"], ["projection", "projection-changed"],
  ] as const)("런타임 대기 중 %s 변경은 검사를 통과시키지 않고 저장 버튼에 원인만 돌려준다", async (change, reason) => {
    const s = fixture(), api = s.context.viewportApiRef.current;
    if (!api) throw new Error("뷰포트가 필요해요.");
    const save = createStageFramingExport(s.context, createStudioBg3dShotBatchExportRunner);
    const run = save(["portrait", "wide"], { includeContactSheet: true });
    expect(s.context.captureInFlightRef.current).toBe(true);
    expect(s.setProgress).toHaveBeenCalledWith(expect.objectContaining({ markedFraming: true }));
    const camera = s.f.readCamera();
    if (change === "viewport") s.context.viewportApiRef.current = { ...api };
    if (change === "camera") s.captureRef.current = { ...s.captureRef.current, camera: camera.clone() };
    if (change === "position") camera.position.x += 1e-12;
    if (change === "projection") camera.projectionMatrix.elements[0] += 1e-12;
    await expect(run).resolves.toBe(reason);
    expect(s.setError).toHaveBeenCalledExactlyOnceWith(null);
    expect(s.context.physicsRuntimeSourceRef.current).toBe(s.f.original);
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.context.shotBatchAbortRef.current).toBeNull();
    expect(s.capture).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
  });

  it.each(["abort", "inactive", "controller", "session", "epoch", "scene"] as const)(
    "잠금을 해제할 때 %s 상태가 바뀌면 이전 구도 중단 안내를 버린다", async replacement => {
      const s = fixture(), { context } = s;
      const save = createStageFramingExport({
        ...context,
        setIsCapturing(value) {
          context.setIsCapturing(value);
          if (value) return;
          if (replacement === "abort") context.shotBatchAbortRef.current?.abort();
          if (replacement === "inactive") context.componentActiveRef.current = false;
          if (replacement === "controller") context.shotBatchAbortRef.current = new AbortController();
          if (replacement === "session") context.modalAssetSessionRef.current = studioBg3dModalOperationCoordinator.beginSession();
          if (replacement === "epoch") context.shotBatchAuthorizationEpochRef.current += 1;
          if (replacement === "scene") s.replaceWithExternalScene();
        },
      }, createStudioBg3dShotBatchExportRunner);
      const run = save(["portrait"]);
      s.f.readCamera().position.y += 0.01;
      await expect(run).resolves.toBe("stopped");
      expect(s.setError).toHaveBeenCalledExactlyOnceWith(null);
      expect(s.capture).not.toHaveBeenCalled();
      expect(s.download).not.toHaveBeenCalled();
    },
  );

  it("촬영 중 바뀐 카메라를 덮지 않고 결과를 폐기한 뒤 구도 변경을 알린다", async () => {
    const s = fixture();
    const run = createStageFramingExport(s.context, createStudioBg3dShotBatchExportRunner)(["portrait"]);
    const request = await s.waitForSubmission();
    const camera = s.f.readCamera();
    camera.position.x += 0.2;
    const changed = camera.position.clone();
    s.settle(request);
    await expect(run).resolves.toBe("camera-changed");
    expect(camera.position).toEqual(changed);
    expect(s.release).toHaveBeenCalledOnce();
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.context.captureInFlightRef.current).toBe(false);
  });

  it.each(["취소", "바깥 크기 변경"])("세로 편집 중 화면 맞춤 컷은 바깥 비율로 촬영하고 %s 시 문서와 카메라를 복원한다", async reason => {
    const s = fixture(), source = s.context.sceneBaseDocument;
    const document = normalizeStudioBg3dSceneDocument({
      ...source, output: { ...source.output, exportAspectRatio: 9 / 16 },
      shots: source.shots?.map(shot => shot.id === "portrait" ? { ...shot, output: { exportAspectRatio: null } } : shot),
    });
    s.context.setSceneBaseDocument(document);
    const adapter = s.captureRef.current.adapter, camera = s.f.readCamera();
    if (!adapter || !("aspect" in camera)) throw new Error("세로 카메라가 필요해요.");
    vi.spyOn(adapter, "getSourceSize").mockReturnValue({ width: 900, height: 1600 });
    camera.aspect = 9 / 16;
    expect(s.context.viewportApiRef.current?.applyView(document.camera)).toBe(true);
    const view = s.f.readView(), projection = camera.projectionMatrix.clone();
    let automaticAspect = 4 / 3;
    const save = createStageFramingExport({ ...s.context, sceneBaseDocument: document,
      readStageAutomaticAspect: () => automaticAspect }, createStudioBg3dShotBatchExportRunner);
    const run = save(["portrait", "wide"]);
    const request = await s.waitForSubmission();
    const plan = s.context.shotBatchRecoveryRef.current?.plan;
    expect(plan?.captureOwner).toMatchObject({ framingProfileId: STUDIO_STAGE_AUTO_FRAMING_PROFILE,
      sourceWidth: 900, sourceHeight: 1600, exportAspectRatio: 4 / 3 });
    expect(plan?.shots.map(shot => shot.capture.exportAspectRatio)).toEqual([null, 2]);
    expect(request.width / request.height).toBeCloseTo(4 / 3, 2);
    expect(camera.aspect).toBeCloseTo(4 / 3, 10);
    if (reason === "취소") {
      s.context.shotBatchAbortRef.current?.abort();
      s.gpu.reject(new DOMException("취소", "AbortError"));
    } else {
      automaticAspect = 1;
      s.settle(request);
    }
    await expect(run).resolves.toBe("stopped");
    expect(s.context.physicsRuntimeSourceRef.current.document).toBe(document);
    expect(document.shots?.[0]?.output?.exportAspectRatio).toBeNull();
    expect(s.f.readView()).toEqual(view);
    expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
  });

  it("실제 고해상도 촬영 도중 취소해도 다운로드하거나 작업 카메라와 고급 설정을 덮어쓰지 않는다", async () => {
    const s = fixture(), view = s.f.readView();
    const save = createStageFramingExport(s.context, createStudioBg3dShotBatchExportRunner);
    const run = save(["portrait"]);
    const request = await s.waitForSubmission();
    expect(request.height).toBeGreaterThan(640);
    expect(request.width / request.height).toBeCloseTo(9 / 16, 2);
    expect(s.context.shotBatchRecoveryRef.current?.plan.shots.map(shot => shot.shotId)).toEqual(["portrait"]);
    expect(s.context.shotBatchRecoveryRef.current?.plan.captureOwner.framingProfileId).toBe(STUDIO_STAGE_SHOT_FRAMING_PROFILE);
    expect(s.context.setShotBatchProgress).toHaveBeenLastCalledWith(expect.objectContaining({
      markedFraming: true, viewportAspectRatio: s.f.original.document.output.exportAspectRatio ?? null,
    }));
    expect(s.context.shotBatchRecoveryRef.current?.plan.files.map(file => file.path)).toEqual(["shots/001/beauty.png"]);
    await expect(save(["wide"])).resolves.toBe("stopped");
    s.context.shotBatchAbortRef.current?.abort();
    s.gpu.reject(new DOMException("취소", "AbortError"));
    await expect(run).resolves.toBe("stopped");
    expect(s.release).toHaveBeenCalledOnce();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.context.setShotBatchRecoverySummary).not.toHaveBeenCalled();
    expect(s.context.physicsRuntimeSourceRef.current.document).toBe(s.f.original.document);
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.f.readView()).toEqual(view);
    expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
  });
});

describe("실제 컷 배치의 상위 복원 소유권", () => {
  it("배경만 투명한 원고의 카메라 컷은 선화 촬영과 재개 계획 모두 투명하게 유지한다", async () => {
    const s = fixture(), source = s.context.sceneBaseDocument;
    const document = normalizeStudioBg3dSceneDocument({
      ...source, background: { ...source.background, mode: "transparent" },
      output: { ...source.output, transparentBackground: false, line: { ...source.output.line, enabled: true } },
    });
    const run = createStudioBg3dShotBatchExportRunner({
      ...s.context, readCurrentCanonicalSceneForShot: () => document, selectedShotBatchPasses: ["main-line"],
    })();
    const request = await s.waitForSubmission();
    const background = s.presentation.background;
    const plan = s.context.shotBatchRecoveryRef.current?.plan;
    s.context.shotBatchAbortRef.current?.abort();
    s.settle(request);
    await run;

    expect(request.background.alpha).toBe(0);
    expect(background).toMatchObject({ transparent: true, background: { mode: "transparent" } });
    expect(plan?.shots[0].capture.background).toEqual(request.background);
    expect(await hydrateStudioBg3dShotBatchPlan(plan)).toEqual(plan);
    expect(document.output.transparentBackground).toBe(false);
    expect(s.presentation.background).toBeNull();
  });

  it("복구 조회 뒤 인물 위치가 바뀌면 이전 계획의 사진을 사용하지 않고 제어권을 돌려준다", async () => {
    const s = fixture(), view = s.f.readView();
    const store = s.context.shotBatchRecoveryStoreRef.current;
    if (!store) throw new Error("복구 저장소가 필요합니다.");
    const acquire = store.acquire.bind(store);
    let moved = false;
    const authority = (): StudioBg3dSharedCharacterCaptureAuthorityInput => ({
      revision: 1, includeCharactersInCapture: true, readinessPhase: "ready",
      expectedCharacters: [{
        elementId: "lead", sourceHash: `sha256:${"a".repeat(64)}`,
        placementHash: `sha256:${(moved ? "b" : "c").repeat(64)}`,
        runtimeKey: `lead:sha256:${"a".repeat(64)}`, modelRuntimeKey: `lead:sha256:${"d".repeat(64)}`,
      }],
      capturableElementIds: ["lead"], previewOnlyElementIds: [], pendingElementIds: [], unavailableElementIds: [],
    });
    const initial = acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority());
    if (!initial.ok) throw new Error(initial.code);
    const query = vi.spyOn(store, "acquire").mockImplementationOnce(async (...args) => {
      const session = await acquire(...args);
      moved = true;
      return session;
    });
    await createStudioBg3dShotBatchExportRunner({
      ...s.context,
      acquireSharedCharacterCaptureAuthority: () => initial,
      verifySharedCharacterCaptureAuthority: (lease, checkpoint) =>
        verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, authority(), checkpoint),
    })();
    expect(query.mock.calls[0]?.[0].characterDigest).toBe(studioBg3dCapturedCharacterDigest(initial.lease));
    expect(s.capture).not.toHaveBeenCalled();
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.release).toHaveBeenCalledOnce();
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.context.shotBatchRecoveryRef.current).toBeNull();
    expect(s.context.physicsRuntimeSourceRef.current.document).toBe(s.f.original.document);
    expect(s.f.readView()).toEqual(view);
    expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
  });

  it("GPU 대기 중 촬영 권한이 바뀌면 이전 픽셀을 저장하지 않고 카메라를 복원한다", async () => {
    const s = fixture(), view = s.f.readView();
    const run = createStudioBg3dShotBatchExportRunner(s.context)();
    const request = await s.waitForSubmission();
    s.f.changeAuthority();
    s.settle(request);
    await run;
    expect(s.complete).not.toHaveBeenCalled();
    expect(s.download).not.toHaveBeenCalled();
    expect(s.release).toHaveBeenCalledOnce();
    expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.context.physicsRuntimeSourceRef.current.document).toBe(s.f.original.document);
    expect(s.f.readView()).toEqual(view);
  });

  it("완료 수와 복구 위치는 접근할 수 있는 동안만 언어에 맞춰 표시한다", () => {
    const previous = useI18n.getState().lang;
    const info = {
      session: { mode: "durable", degradedReason: null }, completedShots: 2, transitionFailed: false,
      aborted: false, accessRevoked: false, budgetExceeded: true, failureMessage: "출력 실패",
    } as const;
    try {
      useI18n.getState().setLang("ko");
      expect(describeShotBatchRecovery(info)).toContain("완료한 컷 2개는 브라우저 복구 저장소에");
      useI18n.getState().setLang("en");
      expect(describeShotBatchRecovery(info)).toContain("browser recovery storage (2)");
      const revoked = describeShotBatchRecovery({ ...info, accessRevoked: true });
      expect(revoked).toContain("access");
      expect(revoked).not.toMatch(/storage|again|출력 실패/u);
    } finally {
      useI18n.getState().setLang(previous);
    }
  });

  it("첫 컷부터 실패하면 보관된 결과가 있다고 안내하지 않는다", async () => {
    const s = fixture(), run = createStudioBg3dShotBatchExportRunner(s.context)();
    await s.waitForSubmission();
    s.gpu.reject(new Error("타일 출력 실패"));
    await run;
    const message = s.setError.mock.calls.at(-1)?.[0];
    expect(message).toContain("같은 설정으로 다시 시도");
    expect(message).toContain("타일 출력 실패");
    expect(message).not.toMatch(/완료한 컷|남아 있어요|artifact|lease/u);
    expect(s.release).toHaveBeenCalledOnce();
    expect(s.download).not.toHaveBeenCalled();
  });

  it("정상 취소는 GPU 정착 뒤 원래 장면·카메라·표시를 복원하고 자신의 잠금을 해제한다", async () => {
    const s = fixture(), view = s.f.readView();
    const run = createStudioBg3dShotBatchExportRunner(s.context)();
    const request = await s.waitForSubmission();
    expect(s.context.physicsRuntimeSourceRef.current.document).not.toBe(s.f.original.document);
    s.context.shotBatchAbortRef.current?.abort();
    await Promise.resolve(); expect(s.release).not.toHaveBeenCalled(); expect(s.context.captureInFlightRef.current).toBe(true);
    s.settle(request); await run;
    expect(s.context.physicsRuntimeSourceRef.current.document).toBe(s.f.original.document);
    expect(s.context.physicsRuntimeSourceRef.current.primitives).toEqual(s.f.original.primitives);
    expect(s.f.readView()).toEqual(view); expect(s.presentation).toEqual({ capturing: false, lineArt: true, background: null });
    expect(s.context.captureInFlightRef.current).toBe(false); expect(s.context.shotBatchAbortRef.current).toBeNull();
    expect(s.release).toHaveBeenCalledOnce(); expect(s.complete).not.toHaveBeenCalled(); expect(s.download).not.toHaveBeenCalled();
  });

  it.each([true, false])("외부 B 장면은 abort=%s에서도 상위 finally가 A 문서·모델·카메라·새 표시로 덮지 않는다", async abort => {
    const s = fixture(), run = createStudioBg3dShotBatchExportRunner(s.context)();
    const request = await s.waitForSubmission(), external = s.replaceWithExternalScene();
    const errorsBefore = s.setError.mock.calls.length;
    if (abort) s.context.shotBatchAbortRef.current?.abort();
    s.settle(request); await run;
    expect(s.context.physicsRuntimeSourceRef.current).toBe(external.snapshot);
    expect(s.f.readView()).toEqual(external.view); expect(s.f.readCamera().projectionMatrix.equals(external.matrix)).toBe(true);
    expect(s.presentation.background).toBe(external.background); expect(s.presentation.lineArt).toBe(false);
    expect(s.setError).toHaveBeenCalledTimes(errorsBefore); expect(s.context.captureInFlightRef.current).toBe(false);
    expect(s.release).toHaveBeenCalledOnce(); expect(s.complete).not.toHaveBeenCalled(); expect(s.download).not.toHaveBeenCalled();
  });

  it("외부 B가 새 표시를 만들지 않았다면 A가 소유한 임시 배경만 해제한다", async () => {
    const s = fixture(), run = createStudioBg3dShotBatchExportRunner(s.context)();
    const request = await s.waitForSubmission(), external = s.replaceWithExternalScene(false);
    expect(s.presentation.background).not.toBeNull(); s.context.shotBatchAbortRef.current?.abort();
    s.settle(request); await run;
    expect(s.context.physicsRuntimeSourceRef.current).toBe(external.snapshot);
    expect(s.presentation.background).toBeNull(); expect(s.presentation.lineArt).toBe(false);
  });

  it.each(["controller", "session"] as const)("새 %s의 busy·progress·error는 이전 배치가 정리하지 않는다", async replacement => {
    const s = fixture(), run = createStudioBg3dShotBatchExportRunner(s.context)();
    const request = await s.waitForSubmission(), originalController = s.context.shotBatchAbortRef.current;
    const external = s.replaceWithExternalScene();
    const nextController = replacement === "controller" ? new AbortController() : originalController;
    if (!nextController) throw new Error("캡처 controller가 필요해요.");
    s.context.shotBatchAbortRef.current = nextController;
    if (replacement === "session") s.context.modalAssetSessionRef.current = studioBg3dModalOperationCoordinator.beginSession();
    s.context.captureInFlightRef.current = true; s.presentation.capturing = true;
    const errorsBefore = s.setError.mock.calls.length, progressBefore = s.setProgress.mock.calls.length;
    originalController?.abort(); s.settle(request); await run;
    expect(s.context.physicsRuntimeSourceRef.current).toBe(external.snapshot); expect(s.f.readView()).toEqual(external.view);
    expect(s.presentation).toEqual({ capturing: true, lineArt: false, background: external.background });
    expect(s.context.captureInFlightRef.current).toBe(true); expect(s.context.shotBatchAbortRef.current).toBe(nextController);
    expect(s.setProgress).toHaveBeenCalledTimes(progressBefore); expect(s.setError).toHaveBeenCalledTimes(errorsBefore);
    expect(s.release).toHaveBeenCalledOnce(); expect(s.complete).not.toHaveBeenCalled(); expect(s.download).not.toHaveBeenCalled();
  });

  it("원본 복구를 기다리는 동안 들어온 B에 지연 카메라나 pending 구도를 적용하지 않는다", async () => {
    const s = fixture(), controller = new AbortController();
    s.context.shotBatchAbortRef.current = controller;
    const owner = createStudioBg3dShotBatchSceneOwner(s.context, controller, s.context.shotBatchAuthorizationEpochRef.current);
    if (!owner) throw new Error("배치 소유자가 필요해요.");
    const paint = deferredCapture<void>(), writeScene = vi.fn();
    const restoring = owner.restore({ writeScene, view: s.f.original.document.camera, waitForPaintFrame: () => paint.promise });
    const external = s.replaceWithExternalScene(), pending = { ...external.view, fovDegrees: 37 };
    s.context.pendingInitialCameraRef.current = pending;
    paint.resolve(); await restoring;
    expect(writeScene).toHaveBeenCalledOnce(); expect(s.context.physicsRuntimeSourceRef.current).toBe(external.snapshot);
    expect(s.f.readView()).toEqual(external.view); expect(s.context.pendingInitialCameraRef.current).toBe(pending);
  });
});
