/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { stageCatalogPreview } from "./studio-stage-catalog-preview";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type {
  Bg3dVerifiedStoredRecord,
  ModelThumbnailGpuLease,
  StudioBg3dCaptureAdapter,
  StudioBg3dCaptureRequest,
  StudioBg3dModalSession,
  StudioBg3dModelThumbnailCaptureController,
  StudioBg3dModelThumbnailCaptureControllerConstructor,
  StudioBg3dModelThumbnailRuntime,
  StudioBg3dModelThumbnailThreeCaptureHandle,
  StudioBg3dSharedCharacterCaptureAuthorityLease,
  StudioWebXrSessionController,
  StudioWebXrSessionState,
} from "./studio-bg3d-editor-runtime-bindings";

export function attachStudioBg3dEditorSessionHost(h: Record<string, any>) {
  const {
    Canvas, useStudioBg3dSharedCharacterStatus, studioBg3dModalOperationCoordinator,
    listBg3dModelLibraryEntries, encodeStudioBg3dModelThumbnailPng,
    acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
    verifyStudioBg3dSharedCharacterCaptureAuthorityLease, loadStudioBg3dModelThumbnailRuntime, open,
    onWebXrCleanupPendingChange, sharedCharacterCaptureAuthorityPayloadKeyRef,
    sharedCharacterCaptureAuthorityRevisionRef, sharedCharacterCaptureStatusFenceRef, setWebXrBridgeGeneration,
    setWebXrCanvasGeneration, webXrSessionStateRef, webXrControllerRef, webXrRestoreCameraRef,
    webXrCleanupPromiseRef, webXrRendererRecreationPendingRef, webXrCloseRequestedRef, webXrOpenRef,
    webXrMountedRef, error, setSurfaceSnapArmed, setSurfaceSnapStatus, setModelLibrary, modelRendererRef,
    modelThumbnailCaptureAbortRef, modelThumbnailCaptureEpochRef, modelThumbnailGpuLeaseRef,
    pendingInitialCameraRef, surfaceSnapArmedRef, modelRootCacheRef, componentActiveRef, modalAssetSessionRef,
    captureInFlightRef, invalidateModelThumbnailCaptures, ltInsertAbortRef, aiMethodReferenceAbortRef,
    updateSharedCharacterStatus, modelThumbnailCaptureControllerRef, setImmersiveStagePlan,
    setModelLibraryStatus, setWebXrController, setWebXrRendererLifetimeRetained, setWebXrSessionState,
    setWebXrSupport, sharedCharacterCaptureAuthorityRef,
  } = readStudioBg3dEditorBindings(R, h);

  const updateSharedCharacterStatusWithCaptureFence = (
    ...args: Parameters<ReturnType<typeof useStudioBg3dSharedCharacterStatus>["updateSharedCharacterStatus"]>
  ) => {
    const [runtimeKey, status] = args;
    if (sharedCharacterCaptureStatusFenceRef.current[runtimeKey] !== status) {
      sharedCharacterCaptureStatusFenceRef.current = {
        ...sharedCharacterCaptureStatusFenceRef.current,
        [runtimeKey]: status,
      };
      sharedCharacterCaptureAuthorityRevisionRef.current = Math.max(
        1,
        sharedCharacterCaptureAuthorityRevisionRef.current + 1,
      );
      sharedCharacterCaptureAuthorityPayloadKeyRef.current = null;
      sharedCharacterCaptureAuthorityRef.current = null;
    }
    updateSharedCharacterStatus(...args);
  };
  h.updateSharedCharacterStatusWithCaptureFence = updateSharedCharacterStatusWithCaptureFence;
  const acquireSharedCharacterCaptureAuthority = () => {
    const current = sharedCharacterCaptureAuthorityRef.current;
    return current
      ? acquireStudioBg3dSharedCharacterCaptureAuthorityLease(current)
      : null;
  };
  h.acquireSharedCharacterCaptureAuthority = acquireSharedCharacterCaptureAuthority;
  const verifySharedCharacterCaptureAuthority = (
    lease: StudioBg3dSharedCharacterCaptureAuthorityLease,
    checkpoint: "raster" | "receipt",
  ) => {
    const current = sharedCharacterCaptureAuthorityRef.current;
    return current
      ? verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, current, checkpoint)
      : null;
  };
  h.verifySharedCharacterCaptureAuthority = verifySharedCharacterCaptureAuthority;
  function isModalAssetSessionCurrent(session: StudioBg3dModalSession): boolean {
    return componentActiveRef.current && studioBg3dModalOperationCoordinator.isCurrent(session);
  }
  h.isModalAssetSessionCurrent = isModalAssetSessionCurrent;
  function getModelThumbnailCaptureController(
    CaptureController: StudioBg3dModelThumbnailCaptureControllerConstructor,
  ): StudioBg3dModelThumbnailCaptureController {
    const existing = modelThumbnailCaptureControllerRef.current;
    if (existing) return existing;
    const created = new CaptureController({
      dependencies: { encode: encodeStudioBg3dModelThumbnailPng },
    });
    modelThumbnailCaptureControllerRef.current = created;
    return created;
  }
  h.getModelThumbnailCaptureController = getModelThumbnailCaptureController;
  function acquireModelThumbnailGpuLease(): ModelThumbnailGpuLease | null {
    if (captureInFlightRef.current) return null;
    let resolveReleased: () => void = () => undefined;
    let didRelease = false;
    const released = new Promise<void>((resolve) => {
      resolveReleased = resolve;
    });
    const lease: ModelThumbnailGpuLease = {
      released,
      release() {
        if (didRelease) return;
        didRelease = true;
        if (modelThumbnailGpuLeaseRef.current === lease) {
          modelThumbnailGpuLeaseRef.current = null;
          captureInFlightRef.current = false;
          h.setRenderingThumbnail?.(false);
        }
        resolveReleased();
      },
    };
    modelThumbnailGpuLeaseRef.current = lease;
    captureInFlightRef.current = true;
    h.setRenderingThumbnail?.(true);
    return lease;
  }
  h.acquireModelThumbnailGpuLease = acquireModelThumbnailGpuLease;
  function startModelThumbnailCaptureBatch(
    records: readonly Bg3dVerifiedStoredRecord[],
    session: StudioBg3dModalSession,
  ): void {
    invalidateModelThumbnailCaptures();
    // 이미 검수한 사진은 즉시 표시한다. 같은 모델을 다시 찍느라 포즈 변경과 GPU를 놓고 경쟁하지 않는다.
    const pending = records.filter(record => !stageCatalogPreview(record));
    if (pending.length === 0 || !isModalAssetSessionCurrent(session)) return;
    const renderer = modelRendererRef.current;
    if (!renderer) return;
    const materialBackend = h.materialBackend;
    const isMaterialBackendCurrent = h.isMaterialBackendCurrent;
    if ((materialBackend !== "webgl" && materialBackend !== "webgpu")
      || typeof isMaterialBackendCurrent !== "function" || !isMaterialBackendCurrent()) return;

    const batchController = new AbortController();
    modelThumbnailCaptureAbortRef.current = batchController;
    const batchEpoch = modelThumbnailCaptureEpochRef.current;
    const isCurrent = () => (
      !batchController.signal.aborted &&
      modelThumbnailCaptureAbortRef.current === batchController &&
      modelThumbnailCaptureEpochRef.current === batchEpoch &&
      modelRendererRef.current === renderer &&
      isMaterialBackendCurrent() &&
      isModalAssetSessionCurrent(session)
    );

    void (async () => {
      let thumbnailRuntime: StudioBg3dModelThumbnailRuntime;
      try {
        thumbnailRuntime = await loadStudioBg3dModelThumbnailRuntime();
      } catch {
        // Runtime loading is best-effort just like capture. The imported model remains committed
        // and a later import may retry after a transient chunk/network failure.
        return;
      }
      if (!isCurrent()) return;
      const thumbnailCaptureController = getModelThumbnailCaptureController(
        thumbnailRuntime.CaptureController,
      );
      let capturedAnyThumbnail = false;
      for (const record of pending) {
        if (!isCurrent()) break;
        // Import and scene placement remain successful when another shot/LT/insert capture owns
        // the renderer. The library card simply retains its existing placeholder in that case.
        if (captureInFlightRef.current) continue;
        const cachedEntry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, record.id, materialBackend);
        if (
          !cachedEntry ||
          cachedEntry.record.contentHash !== record.contentHash ||
          cachedEntry.record.byteSize !== record.byteSize
        ) continue;

        let captureHandle: StudioBg3dModelThumbnailThreeCaptureHandle | null = null;
        try {
          captureHandle = await thumbnailRuntime.createThreeCapture({
            renderer,
            cachedRoot: cachedEntry.root,
            signal: batchController.signal,
            isCurrent,
          });
          if (!isCurrent()) continue;
          const isolatedAdapter = captureHandle.adapter;
          const leasedAdapter: StudioBg3dCaptureAdapter = Object.freeze({
            backend: isolatedAdapter.backend,
            engineId: isolatedAdapter.engineId,
            engineVersion: isolatedAdapter.engineVersion,
            implementationRevision: isolatedAdapter.implementationRevision,
            graphicsApi: isolatedAdapter.graphicsApi,
            profileId: isolatedAdapter.profileId,
            getSourceSize: () => isolatedAdapter.getSourceSize(),
            async capture(request: StudioBg3dCaptureRequest) {
              const lease = acquireModelThumbnailGpuLease();
              if (!lease) throw new Error("studio-bg3d-model-thumbnail:gpu-lease-busy");
              try {
                return await isolatedAdapter.capture(request);
              } finally {
                lease.release();
              }
            },
          });
          await thumbnailCaptureController.captureAndStore({
            storageModelId: record.id,
            adapter: leasedAdapter,
            signal: batchController.signal,
            isCurrent: () => isCurrent() && (
              R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, record.id, materialBackend) === cachedEntry
            ),
          });
          capturedAnyThumbnail = true;
        } catch {
          // Thumbnail generation is best-effort. A verified model import and its scene placement
          // stay committed; malformed bounds, a busy renderer, or a blocked Worker keep the card's
          // placeholder instead of rolling the model transaction back.
        } finally {
          captureHandle?.dispose();
        }
      }

      if (!capturedAnyThumbnail || !isCurrent()) return;
      try {
        const entries = await listBg3dModelLibraryEntries();
        if (!isCurrent()) return;
        studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
          setModelLibrary(entries);
          setModelLibraryStatus("ready");
        });
      } catch {
        // A failed refresh must not downgrade the already committed import. The next modal open
        // reads the persisted thumbnail store again.
      }
    })().finally(() => {
      if (modelThumbnailCaptureAbortRef.current === batchController) {
        modelThumbnailCaptureAbortRef.current = null;
      }
    });
  }
  h.startModelThumbnailCaptureBatch = startModelThumbnailCaptureBatch;
  function invalidateModalAssetSession(): void {
    invalidateModelThumbnailCaptures();
    ltInsertAbortRef.current?.abort();
    ltInsertAbortRef.current = null;
    aiMethodReferenceAbortRef.current?.abort();
    aiMethodReferenceAbortRef.current = null;
    const session = modalAssetSessionRef.current;
    if (!session) return;
    modalAssetSessionRef.current = null;
    studioBg3dModalOperationCoordinator.endSession(session);
  }
  h.invalidateModalAssetSession = invalidateModalAssetSession;
  function cancelSurfaceSnap(message?: string): void {
    surfaceSnapArmedRef.current = false;
    setSurfaceSnapArmed(false);
    if (message) setSurfaceSnapStatus({ tone: "info", message });
  }
  h.cancelSurfaceSnap = cancelSurfaceSnap;
  function resetWebXrPresentationUi(): void {
    setWebXrController(null);
    setWebXrSupport(null);
    const restoreCamera = webXrRestoreCameraRef.current;
    if (restoreCamera) pendingInitialCameraRef.current = restoreCamera;
    webXrRestoreCameraRef.current = null;
    webXrSessionStateRef.current = { status: "idle" };
    setWebXrSessionState({ status: "idle" });
    setImmersiveStagePlan(null);
  }
  h.resetWebXrPresentationUi = resetWebXrPresentationUi;
  function finishWebXrControllerCleanup(cleanup: Promise<void>): void {
    if (webXrCleanupPromiseRef.current !== cleanup) return;
    webXrCleanupPromiseRef.current = null;
    if (!webXrMountedRef.current) return;
    const rendererMustStayMounted = webXrOpenRef.current;
    const replacePoisonedRenderer = webXrRendererRecreationPendingRef.current;
    webXrRendererRecreationPendingRef.current = false;
    setWebXrRendererLifetimeRetained(rendererMustStayMounted);
    onWebXrCleanupPendingChange?.(false);
    if (rendererMustStayMounted && !webXrCloseRequestedRef.current) {
      if (replacePoisonedRenderer) {
        // Three can revive isPresenting after native end when its setSession continuation wins a
        // race. Its public API cannot repair that manager, so replace this one Canvas only after
        // controller.dispose() proves both attachment and native dispatch have settled.
        setWebXrCanvasGeneration((generation: number) => generation + 1);
      } else {
        // The modal was reopened before an ordinary controller generation finished. Recreate only
        // the bridge; the admitted scene and its one Canvas remain the same.
        setWebXrBridgeGeneration((generation: number) => generation + 1);
      }
    }
  }
  h.finishWebXrControllerCleanup = finishWebXrControllerCleanup;
  function disposeCurrentWebXrControllerGeneration(): Promise<void> | null {
    const existingCleanup = webXrCleanupPromiseRef.current;
    if (existingCleanup) return existingCleanup;
    const controller = webXrControllerRef.current;
    webXrControllerRef.current = null;
    resetWebXrPresentationUi();
    if (!controller) {
      if (!webXrOpenRef.current) {
        setWebXrRendererLifetimeRetained(false);
        onWebXrCleanupPendingChange?.(false);
      }
      return null;
    }

    const cleanup = controller.dispose();
    webXrCleanupPromiseRef.current = cleanup;
    // This state is committed in the same discrete close turn as the parent's logical close. It
    // renders the existing Canvas hidden, never a second renderer, until Three can be torn down.
    setWebXrRendererLifetimeRetained(true);
    onWebXrCleanupPendingChange?.(true);
    void cleanup.then(
      () => finishWebXrControllerCleanup(cleanup),
      () => finishWebXrControllerCleanup(cleanup),
    );
    return cleanup;
  }
  h.disposeCurrentWebXrControllerGeneration = disposeCurrentWebXrControllerGeneration;
  const handleWebXrControllerReady = (controller: StudioWebXrSessionController | null) => {
    const lostController = controller === null && webXrControllerRef.current !== null;
    webXrControllerRef.current = controller;
    setWebXrController(controller);
    if (!lostController) return;
    const restoreCamera = webXrRestoreCameraRef.current;
    if (restoreCamera) pendingInitialCameraRef.current = restoreCamera;
    webXrRestoreCameraRef.current = null;
    webXrSessionStateRef.current = { status: "idle" };
    setWebXrSessionState({ status: "idle" });
    setImmersiveStagePlan(null);
  };
  h.handleWebXrControllerReady = handleWebXrControllerReady;
  const handleWebXrSessionStateChange = (nextState: StudioWebXrSessionState) => {
    webXrSessionStateRef.current = nextState;
    setWebXrSessionState(nextState);
    if (
      nextState.status === "error"
      && nextState.code === "renderer-failed"
      && webXrControllerRef.current?.requiresRendererRecreation
    ) {
      webXrRendererRecreationPendingRef.current = true;
      disposeCurrentWebXrControllerGeneration();
      return;
    }
    if (nextState.status !== "idle" && nextState.status !== "error") return;
    const restoreCamera = webXrRestoreCameraRef.current;
    if (restoreCamera) pendingInitialCameraRef.current = restoreCamera;
    webXrRestoreCameraRef.current = null;
    setImmersiveStagePlan(null);
  };
  h.handleWebXrSessionStateChange = handleWebXrSessionStateChange;
}
