// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { captureStudioBg3dShotThumbnails, type StudioBg3dShotThumbnailCapturePorts } from "./studio-bg3d-shot-thumbnail-capture";
import { createStudioBg3dShotBatchExportRunner, type StudioBg3dShotBatchExportRunContext } from "./studio-bg3d-shot-batch-export-run";
import { createStudioBg3dShotBatchRecoveryStore } from "./studio-bg3d-shot-batch-recovery-store";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt, assertStudioBg3dCaptureEnvironmentCurrent, publishStudioBg3dCaptureEnvironment, type StudioBg3dCaptureEnvironmentAcquireOptions } from "./studio-bg3d-capture-environment-receipt";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS, type StudioBg3dDeviceProfile } from "./studio-bg3d-device-quality";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";

afterEach(() => { vi.restoreAllMocks(); });

/** GPU 렌더만 fixture로 대신하고, 실제 환경 권위·receipt·요청 fingerprint 경계는 유지한다. */
function recoveryCapture(recoveryCeiling: boolean, renderedProfile: StudioBg3dDeviceProfile = recoveryCeiling ? "mobile" : "desktop") {
  const fixture = createShotThumbnailFixture(), scene = {}, renderer = {};
  const session = studioBg3dModalOperationCoordinator.beginSession();
  const physicsRuntimeSourceRef = { current: fixture.original }, modalAssetSessionRef = { current: session };
  const adapter = fixture.ports.readCapture().adapter;
  if (!adapter) throw new Error("Fixture capture adapter is missing.");
  const fingerprint = (document: StudioBg3dSceneDocument) => createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, renderedProfile);
  const publish = (document: StudioBg3dSceneDocument) => publishStudioBg3dCaptureEnvironment(scene, renderer, {
    fingerprint: fingerprint(document), ready: Promise.resolve(true), isApplied: () => true,
  });
  let producer = publish(fixture.original.document);
  const acquireReceipt = vi.fn((options: StudioBg3dCaptureEnvironmentAcquireOptions) => acquireStudioBg3dCaptureEnvironmentReceipt(scene, renderer, options));
  registerStudioBg3dCaptureEnvironmentAdapter(adapter, acquireReceipt);
  const ports: StudioBg3dShotThumbnailCapturePorts = { ...fixture.ports, recoveryCeiling,
    replaceScene(mutation) {
      const next = fixture.ports.replaceScene(mutation); physicsRuntimeSourceRef.current = next;
      producer.dispose(); producer = publish(next.document); return next;
    },
  };
  return { ...fixture, ports, adapter, acquireReceipt, fingerprint, physicsRuntimeSourceRef, modalAssetSessionRef,
    dispose: () => { producer.dispose(); studioBg3dModalOperationCoordinator.endSession(session); } };
}

describe("복구 세션 품질과 실제 캡처 환경 계약", () => {
  it.each([true, false])("썸네일 recovery=%s가 화면 프로필 receipt와 일치하고 원래 카메라를 복원한다", async recoveryCeiling => {
    const fixture = recoveryCapture(recoveryCeiling), beforeView = fixture.readView();
    const encoded = vi.fn(async (raster: Parameters<typeof assertStudioBg3dCaptureEnvironmentCurrent>[0]) => {
      const document = fixture.ports.readScene().document;
      expect(() => assertStudioBg3dCaptureEnvironmentCurrent(raster, fixture.fingerprint(document))).not.toThrow();
      const wrongProfile = createStudioBg3dCaptureDocumentEnvironmentFingerprint(document, recoveryCeiling ? "desktop" : "mobile");
      expect(() => assertStudioBg3dCaptureEnvironmentCurrent(raster, wrongProfile)).toThrow("환경 설정");
      return new Blob(["png"], { type: "image/png" });
    });
    fixture.setEncode(encoded);
    try {
      await expect(captureStudioBg3dShotThumbnails({ ports: fixture.ports, shotIds: ["portrait", "wide"],
        signal: new AbortController().signal, onProgress: vi.fn(), stage: vi.fn() })).resolves.toMatchObject({ completed: 2 });
      expect(encoded).toHaveBeenCalledTimes(2); expect(fixture.acquireReceipt).toHaveBeenCalledTimes(2);
      expect(fixture.captures.map(value => [value.width, value.height])).toEqual([[144, 256], [256, 128]]);
      expect(fixture.ports.readScene().document).toBe(fixture.original.document); expect(fixture.readView()).toEqual(beforeView);
      expect(fixture.release).toHaveBeenCalledOnce();
    } finally { fixture.dispose(); }
  });

  it("모바일 화면에서 복구 상한을 빠뜨린 썸네일 요청은 raster 전에 실패해 회귀를 검출한다", async () => {
    const fixture = recoveryCapture(false, "mobile");
    try {
      await expect(captureStudioBg3dShotThumbnails({ ports: fixture.ports, shotIds: ["portrait"],
        signal: new AbortController().signal, onProgress: vi.fn(), stage: vi.fn() })).rejects.toMatchObject({ code: "fingerprint-mismatch" });
      expect(fixture.captures).toHaveLength(0); expect(fixture.release).toHaveBeenCalledOnce();
    } finally { fixture.dispose(); }
  });

  it.each([true, false])("배치 recovery=%s의 계획·픽셀 예산·환경 receipt가 같은 raster 요청에 연결된다", async recoveryCeiling => {
    const fixture = recoveryCapture(recoveryCeiling), beforeView = fixture.readView();
    const store = createStudioBg3dShotBatchRecoveryStore({ indexedDB: null, heartbeat: false, storageManager: null });
    const acquire = vi.spyOn(store, "acquire"), release = vi.spyOn(store, "release");
    const raster = vi.spyOn(fixture.adapter, "capture").mockImplementation(async (_request: StudioBg3dCaptureRequest) => {
      throw new Error("환경 검증 후 raster 경계에 도달함");
    });
    const captureRef = { current: fixture.ports.readCapture() }, viewportApiRef = { current: fixture.ports.readViewport() };
    const setError = vi.fn<(value: string | null) => void>();
    const context: StudioBg3dShotBatchExportRunContext = {
      physicsRuntimeSourceRef: fixture.physicsRuntimeSourceRef, modalAssetSessionRef: fixture.modalAssetSessionRef,
      captureRef, viewportApiRef, captureInFlightRef: { current: false }, componentActiveRef: { current: true },
      pendingInitialCameraRef: fixture.ports.pendingCamera, shotBatchAbortRef: { current: null }, shotBatchAuthorizationEpochRef: { current: 0 },
      shotBatchRecoveryRef: { current: null }, shotBatchRecoveryScopeRef: { current: null }, shotBatchRecoveryStoreRef: { current: store },
      customModels: [], primitives: fixture.original.primitives, deviceSignals: fixture.ports.deviceSignals, recoveryCeiling,
      sceneBaseDocument: fixture.original.document, lineArtPreview: true, selectedShotBatchPasses: ["beauty"],
      recoveryScope: { durability: "memory", authUserId: "guest", workId: "recovery-quality", pageId: "page", elementId: String(recoveryCeiling) },
      shotBatchBlockedReason: null, shotBatchExportHeight: 3840, shotBatchIncludeContactSheet: false, shotBatchIncludeLayeredPsd: false, shotBatchSelectedIds: ["portrait"],
      setCaptureBackgroundSnapshot: vi.fn(), setError, setIsCapturing: vi.fn(), setLineArtPreview: vi.fn(),
      setPrimitives: value => { fixture.ports.replaceScene({ primitives: value }); },
      setCustomModels: value => { fixture.ports.replaceScene({ customModels: value }); },
      setSceneBaseDocument: value => {
        fixture.ports.replaceScene({ document: value }); captureRef.current = fixture.ports.readCapture(); viewportApiRef.current = fixture.ports.readViewport();
      },
      setShotBatchProgress: vi.fn(), setShotBatchRecoverySummary: vi.fn(),
      acquireSharedCharacterCaptureAuthority: fixture.ports.acquireCharacterAuthority,
      readCurrentCanonicalSceneForShot: fixture.ports.readCanonical, validateRecoveryAccess: async () => true,
      verifySharedCharacterCaptureAuthority: fixture.ports.verifyCharacterAuthority,
    };
    try {
      await createStudioBg3dShotBatchExportRunner(context)();
      expect(acquire).toHaveBeenCalledOnce(); expect(fixture.acquireReceipt).toHaveBeenCalledOnce(); expect(raster).toHaveBeenCalledOnce();
      const plan = acquire.mock.calls[0]?.[0], request = raster.mock.calls[0]?.[0];
      expect(plan?.captureOwner.deviceProfile).toBe(recoveryCeiling ? "mobile" : "desktop");
      expect(plan?.captureOwner.maxPixels).toBe(recoveryCeiling ? STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS : STUDIO_BG3D_LT_RENDER_MAX_PIXELS);
      const shot = plan?.shots[0];
      expect(request).toMatchObject({ width: shot?.capture.width, height: shot?.capture.height });
      if (!request || !shot) throw new Error("Expected the real frozen plan and raster request.");
      if (recoveryCeiling) {
        expect(request.width * request.height).toBeLessThanOrEqual(STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS);
        expect(shot.capture.wasReduced).toBe(true); expect(shot.capture.shadows).toBe(false);
      } else {
        expect(request.width * request.height).toBeGreaterThan(STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS);
        expect(request.height).toBe(3840); expect(shot.capture.wasReduced).toBe(false);
      }
      expect(setError).toHaveBeenLastCalledWith(expect.stringContaining("환경 검증 후 raster 경계에 도달함"));
      expect(release).toHaveBeenCalledOnce(); expect(context.captureInFlightRef.current).toBe(false);
      expect(fixture.ports.readScene().document).toBe(fixture.original.document); expect(fixture.readView()).toEqual(beforeView);
    } finally { fixture.dispose(); }
  });
});
