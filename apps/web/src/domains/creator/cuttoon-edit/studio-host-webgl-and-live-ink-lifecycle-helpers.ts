import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type Konva from "konva";
import { verifyStudioLivingInkCanonicalImageAuthority } from "../brush/living-ink-document";
import {
  studioLivingInkCanReuseAcceptedAuthority,
  type StudioLivingInkAcceptedAuthority,
} from "../brush/living-ink-product-admission";
import {
  planStudioLivingInkProductExecutionConfig,
  studioLivingInkConfigMeetsProductQualityFloor,
} from "../brush/living-ink-product-policy";
import type {
  StudioLivingInkStudioCoordinator,
  StudioLivingInkStudioState,
} from "../brush/living-ink-studio-coordinator";
import type { StudioBrushSnapshot } from "../brush/studio-brush-library";
import { StudioPendingCatalogInput } from "../brush/studio-pending-catalog-input";
import {
  acquireStudioCatalogInputRecoveryRepository,
  restoreStudioCatalogInputRecovery,
  serializeStudioCatalogInputRecovery,
} from "../brush/studio-pending-catalog-input-persistence";
import type { StudioHokusaiLiveOverlaySurfaceBinding } from "../canvas/StudioCanvasViewport";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import type { StudioRasterOverlaySourceElement } from "../live/studio-crdt-raster-ui-bridge";
import type { StudioLiveStrokeGpuFailureReason, StudioLiveStrokeUnavailableReason } from "../live/studio-live-stroke-render-backend";
import type { WatermarkSettings } from "../publishing/watermark";
import type {
  StudioWatermarkPreferenceRuntime,
  StudioWatermarkPreferenceSnapshot,
} from "../publishing/watermark-preferences-sqlite";
import { publishStudioRenderBackend } from "../render/render-backend-beacon";
import { StudioHokusaiLiveOverlayRenderer } from "../render/studio-hokusai-live-brush-overlay";
import { STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED } from "../render/studio-raster-publication-feature";
import { projectStudioRasterOverlayElements } from "../render/studio-raster-publication-projection";
import { isStudioWebGpuAuthorityCurrent, type StudioWebGpuAuthorityFrame } from "../render/studio-webgpu-authority";
import type { StudioGpuBackend } from "../render/studio-webgpu-frame-contract";
import type { StudioGpuLiveStrokePlanner } from "../render/studio-webgpu-live-stroke-plan";
import type { StudioGpuStroke } from "../render/studio-webgpu-stroke";
import type { StudioWebGpuViewportSurfacePlan } from "../render/studio-webgpu-viewport";
import type { StudioLivingInkMaterialControls } from "../runtime-leaves/studio-living-ink-gpu-constants";
import type { StudioAppSettings } from "../studio-app-settings";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import { loadStudioWatermarkPreferencesSqliteModule, studioHokusaiStrokeSeed } from "../studio-legacy-editor-runtime-helpers";
import type { StudioLivingInkExecutionConfig } from "../studio-living-ink-execution-protocol";
import { containingPanel } from "../workspace/element-geometry";
import { isStudioLocalDatabaseOwnershipBusyError, isStudioLocalDatabaseSoftDegradeError, STUDIO_WATERMARK_PREFERENCES_OWNERSHIP_BUSY_HINT } from "../workspace/local-database-ownership";

export function runStudioLivingInkReopenLifecycleEffect(input: {
  readonly activePageId: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly livingInkPhysicalModeEnabled: boolean;
  readonly livingInkMaterial: StudioLivingInkMaterialControls;
  readonly livingInkReplayToken: string;
  readonly activeElementsRef: MutableRefObject<El[]>;
  readonly currentPageIdRef: MutableRefObject<string>;
  readonly livingInkAuthorityVerificationEpochRef: MutableRefObject<number>;
  readonly livingInkAuthorityVerificationAbortRef: MutableRefObject<AbortController | null>;
  readonly livingInkAcceptedAuthorityRef: MutableRefObject<StudioLivingInkAcceptedAuthority | null>;
  readonly livingInkRejectedAuthorityRef: MutableRefObject<StudioLivingInkAcceptedAuthority | null>;
  readonly livingInkConfigRef: MutableRefObject<StudioLivingInkExecutionConfig | null>;
  readonly livingInkCoordinatorRef: MutableRefObject<StudioLivingInkStudioCoordinator>;
  readonly setLivingInkState: Dispatch<SetStateAction<StudioLivingInkStudioState>>;
  readonly setLivingInkStateMessage: Dispatch<SetStateAction<string | undefined>>;
  readonly setError: (message: string | null) => void;
  readonly fieldUnavailableMessage: string;
  readonly workerAcceptFailedMessage: string;
  readonly gpuReopenVerifyFailedMessage: string;
  readonly pngIntegrityFailedMessage: string;
}): () => void {
  const {
    activePageId, canvasWidth, canvasHeight, livingInkPhysicalModeEnabled, livingInkMaterial,
    livingInkReplayToken, activeElementsRef, currentPageIdRef, livingInkAuthorityVerificationEpochRef,
    livingInkAuthorityVerificationAbortRef, livingInkAcceptedAuthorityRef, livingInkRejectedAuthorityRef,
    livingInkConfigRef, livingInkCoordinatorRef, setLivingInkState, setLivingInkStateMessage, setError,
  } = input;
  const canonicalImage = activeElementsRef.current.find((element): element is ImageEl =>
    element.type === "image"
    && element.livingInkReceipt?.pageId === activePageId
  );
  const receipt = canonicalImage?.livingInkReceipt;
  if (!livingInkPhysicalModeEnabled) {
    livingInkAuthorityVerificationEpochRef.current += 1;
    livingInkAuthorityVerificationAbortRef.current?.abort();
    livingInkAuthorityVerificationAbortRef.current = null;
    livingInkAcceptedAuthorityRef.current = null;
    livingInkRejectedAuthorityRef.current = null;
    livingInkConfigRef.current = null;
    void livingInkCoordinatorRef.current.dispose();
    setLivingInkState("unavailable");
    setLivingInkStateMessage("일반 수채처럼 각 획을 독립 레이어로 저장해요.");
    return () => undefined;
  }
  const freshPlan = planStudioLivingInkProductExecutionConfig({
    documentWidth: canvasWidth,
    documentHeight: canvasHeight,
    material: livingInkMaterial,
    seed: studioHokusaiStrokeSeed({ id: activePageId } as DrawEl),
  });
  const config = receipt?.config ?? (freshPlan.ok ? freshPlan.config : null);
  const qualityFailure = receipt && !studioLivingInkConfigMeetsProductQualityFloor(receipt.config)
    ? "저장된 수채 번짐 필드가 현재 제품 해상도 하한보다 낮아 PNG만 보존하고 번짐 편집은 열지 않았어요."
    : !freshPlan.ok ? freshPlan.message : null;
  if (!config || qualityFailure) {
    livingInkAuthorityVerificationEpochRef.current += 1;
    livingInkAuthorityVerificationAbortRef.current?.abort();
    livingInkAuthorityVerificationAbortRef.current = null;
    livingInkAcceptedAuthorityRef.current = null;
    livingInkRejectedAuthorityRef.current = null;
    livingInkConfigRef.current = null;
    setLivingInkState("unavailable");
    setLivingInkStateMessage(qualityFailure ?? input.fieldUnavailableMessage);
    if (qualityFailure) setError(qualityFailure);
    void livingInkCoordinatorRef.current.dispose();
    return () => undefined;
  }
  const locallyRejected = livingInkRejectedAuthorityRef.current;
  if (
    receipt
    && canonicalImage
    && locallyRejected?.pageId === activePageId
    && locallyRejected.replayToken === livingInkReplayToken
    && locallyRejected.canonicalSrc === canonicalImage.src
  ) {
    livingInkAuthorityVerificationEpochRef.current += 1;
    livingInkAuthorityVerificationAbortRef.current?.abort();
    livingInkAuthorityVerificationAbortRef.current = null;
    livingInkConfigRef.current = null;
    setLivingInkState("failed");
    setLivingInkStateMessage(input.workerAcceptFailedMessage);
    return () => undefined;
  }
  if (locallyRejected) livingInkRejectedAuthorityRef.current = null;
  livingInkConfigRef.current = config;
  let disposed = false;
  const epoch = ++livingInkAuthorityVerificationEpochRef.current;
  livingInkAuthorityVerificationAbortRef.current?.abort();
  const controller = new AbortController();
  livingInkAuthorityVerificationAbortRef.current = controller;
  const isCurrent = () => !disposed
    && !controller.signal.aborted
    && livingInkAuthorityVerificationEpochRef.current === epoch
    && currentPageIdRef.current === activePageId;

  void (async () => {
    if (receipt && canonicalImage) {
      if (studioLivingInkCanReuseAcceptedAuthority({
        accepted: livingInkAcceptedAuthorityRef.current,
        pageId: activePageId,
        replayToken: livingInkReplayToken,
        canonicalSrc: canonicalImage.src,
        coordinatorPageId: livingInkCoordinatorRef.current.pageId,
        coordinatorState: livingInkCoordinatorRef.current.state,
      })) return;
      setLivingInkState("loading");
      setLivingInkStateMessage("저장 PNG 실제 바이트와 물리 영수증을 확인하는 중이에요.");
      const authority = await verifyStudioLivingInkCanonicalImageAuthority({
        image: canonicalImage,
        expectedPageId: activePageId,
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      if (!authority.ok) {
        const message = [
          authority.message,
          "PNG는 화면에 보존하지만 물·정착 편집 권한은 비활성화했어요.",
        ].join(" ");
        livingInkAcceptedAuthorityRef.current = null;
        livingInkRejectedAuthorityRef.current = null;
        livingInkConfigRef.current = null;
        setLivingInkState("failed");
        setLivingInkStateMessage(message);
        setError(message);
        await livingInkCoordinatorRef.current.failClosed(message);
        return;
      }
    } else {
      livingInkAcceptedAuthorityRef.current = null;
      livingInkRejectedAuthorityRef.current = null;
    }

    const ready = await livingInkCoordinatorRef.current.activate({
      pageId: activePageId,
      backend: receipt?.finalExecutionReceipt.backend === "webgl2-offscreen-half-float"
        ? "webgl2"
        : "webgpu",
      config,
      journal: receipt?.journal,
      expectedFinalReceipt: receipt?.finalExecutionReceipt,
    });
    if (!isCurrent()) return;
    if (!ready && receipt) {
      livingInkAcceptedAuthorityRef.current = null;
      setError(input.gpuReopenVerifyFailedMessage);
      return;
    }
    if (ready && receipt && canonicalImage) {
      livingInkRejectedAuthorityRef.current = null;
      livingInkAcceptedAuthorityRef.current = Object.freeze({
        pageId: activePageId,
        replayToken: livingInkReplayToken,
        canonicalSrc: canonicalImage.src,
      });
    }
  })().catch((cause) => {
    if (!isCurrent() || (cause instanceof DOMException && cause.name === "AbortError")) return;
    const message = cause instanceof Error ? cause.message : input.pngIntegrityFailedMessage;
    livingInkAcceptedAuthorityRef.current = null;
    livingInkRejectedAuthorityRef.current = null;
    livingInkConfigRef.current = null;
    setLivingInkState("failed");
    setLivingInkStateMessage(message);
    setError(message);
    void livingInkCoordinatorRef.current.failClosed(message);
  });
  return () => {
    disposed = true;
    controller.abort();
    if (livingInkAuthorityVerificationAbortRef.current === controller) {
      livingInkAuthorityVerificationAbortRef.current = null;
    }
  };
}

export function createOrGetStudioPendingCatalogInput(input: {
  readonly pendingCatalogInputRef: MutableRefObject<StudioPendingCatalogInput | null>;
  readonly announceDrawingShortcutRef: MutableRefObject<(message: string) => void>;
  readonly saveFailedMessage: () => string;
}): StudioPendingCatalogInput {
  input.pendingCatalogInputRef.current ??= new StudioPendingCatalogInput(
    (message) => input.announceDrawingShortcutRef.current(message),
    (gesture, restoredStrokeId) => {
      const record = serializeStudioCatalogInputRecovery(gesture, restoredStrokeId);
      void acquireStudioCatalogInputRecoveryRepository()
        .then((repository) => repository.save(record))
        .catch((cause: unknown) => {
          if (isStudioLocalDatabaseSoftDegradeError(cause)) return;
          input.announceDrawingShortcutRef.current(input.saveFailedMessage());
        });
    },
  );
  return input.pendingCatalogInputRef.current;
}

export function runStudioRestoreCatalogInputRecoveryEffect(input: {
  readonly catalogInputOwnerScope: string;
  readonly catalogInputScope: string;
  readonly autosaveKey: string;
  readonly stageRef: MutableRefObject<Konva.Stage | null>;
  readonly pendingCatalogInput: () => StudioPendingCatalogInput;
  readonly announceDrawingShortcutRef: MutableRefObject<(message: string) => void>;
  readonly readFailedMessage: () => string;
}): () => void {
  let cancelled = false;
  void acquireStudioCatalogInputRecoveryRepository()
    .then(async (repository) => {
      const records = await repository.loadUnrestored(input.catalogInputOwnerScope, input.autosaveKey);
      if (cancelled || !input.stageRef.current) return;
      input.pendingCatalogInput().restore(
        records.map((record) =>
          restoreStudioCatalogInputRecovery(record, input.stageRef.current!, input.catalogInputScope),
        ),
      );
    })
    .catch((cause: unknown) => {
      if (!cancelled && !isStudioLocalDatabaseSoftDegradeError(cause)) {
        input.announceDrawingShortcutRef.current(input.readFailedMessage());
      }
    });
  return () => {
    cancelled = true;
  };
}

export function runStudioCapturePendingCatalogInput(input: {
  readonly pointer: PointerEvent;
  readonly stage: Konva.Stage | null;
  readonly drawingRef: MutableRefObject<DrawEl | null>;
  readonly pendingCatalogInputRef: MutableRefObject<StudioPendingCatalogInput | null>;
  readonly catalogInputScope: string;
  readonly catalogInputOwnerScope: string;
  readonly appSettingsRef: MutableRefObject<StudioAppSettings>;
  readonly currentBrushSnapshotRef?: MutableRefObject<StudioBrushSnapshot | null>;
}): boolean {
  if (!input.stage || input.drawingRef.current) return false;
  return input.pendingCatalogInputRef.current?.capture({
    pointer: input.pointer,
    stage: input.stage,
    scope: input.catalogInputScope,
    ownerScope: input.catalogInputOwnerScope,
    touchDraw: input.appSettingsRef.current.touch.oneFingerDrag === "draw",
  }) ?? false;
}

export function runStudioWebGpuBackendChange(input: {
  readonly backend: StudioGpuBackend;
  readonly webGpuBackendRef: MutableRefObject<StudioGpuBackend | null>;
  readonly gpuLiveStrokePlannerRef: MutableRefObject<StudioGpuLiveStrokePlanner | null>;
}): void {
  input.webGpuBackendRef.current = input.backend;
  publishStudioRenderBackend(input.backend);
  if (input.backend !== "webgpu" || input.gpuLiveStrokePlannerRef.current) return;
  void import("../render/studio-webgpu-live-stroke-plan")
    .then(({ planStudioGpuLiveStroke }) => {
      input.gpuLiveStrokePlannerRef.current = planStudioGpuLiveStroke;
    })
    .catch(() => {
      // A later WebGPU selection will be rejected explicitly until this provider chunk exists.
    });
}

export function runStudioFailSelectedGpuLiveInk(input: {
  readonly reason: StudioLiveStrokeGpuFailureReason;
  readonly strokeId: string;
  readonly reportLiveStrokeGpuAuditFailure: (
    reason: Exclude<StudioLiveStrokeGpuFailureReason, "request-failed" | "frame-invalid"> | "surface-lost",
    detail: undefined,
    strokeId: string,
  ) => boolean;
  readonly onSelectedGpuLiveInkUnavailable: (reason: StudioLiveStrokeUnavailableReason, strokeId: string) => void;
}): void {
  const recorded = input.reportLiveStrokeGpuAuditFailure(
    input.reason === "request-failed" || input.reason === "frame-invalid" ? "surface-lost" : input.reason,
    undefined,
    input.strokeId,
  );
  if (!recorded) input.onSelectedGpuLiveInkUnavailable(input.reason, input.strokeId);
}

export function runAcquireStudioWatermarkPreferenceRuntime(input: {
  readonly setWatermarkPreferenceWanted: (wanted: boolean) => void;
  readonly watermarkPreferenceRuntimeRef: MutableRefObject<StudioWatermarkPreferenceRuntime | null>;
  readonly watermarkPreferenceRuntimePromiseRef: MutableRefObject<Promise<StudioWatermarkPreferenceRuntime> | null>;
  readonly watermarkPendingSettingsRef: MutableRefObject<WatermarkSettings>;
  readonly watermarkPreferenceDirtyRef: MutableRefObject<boolean>;
}): Promise<StudioWatermarkPreferenceRuntime> {
  input.setWatermarkPreferenceWanted(true);
  if (input.watermarkPreferenceRuntimeRef.current) {
    return Promise.resolve(input.watermarkPreferenceRuntimeRef.current);
  }
  if (input.watermarkPreferenceRuntimePromiseRef.current) {
    return input.watermarkPreferenceRuntimePromiseRef.current;
  }
  const pending = loadStudioWatermarkPreferencesSqliteModule()
    .then((module) => {
      const runtime = module.createStudioWatermarkPreferenceRuntime({
        initialSettings: input.watermarkPendingSettingsRef.current,
      });
      input.watermarkPreferenceRuntimeRef.current = runtime;
      if (input.watermarkPreferenceDirtyRef.current) {
        runtime.update(input.watermarkPendingSettingsRef.current);
      }
      return runtime;
    })
    .catch((cause: unknown) => {
      input.watermarkPreferenceRuntimePromiseRef.current = null;
      throw cause;
    });
  input.watermarkPreferenceRuntimePromiseRef.current = pending;
  return pending;
}

export function runStudioWatermarkSubscriptionEffect(input: {
  readonly watermarkPreferenceWanted: boolean;
  readonly acquireWatermarkPreferenceRuntime: () => Promise<StudioWatermarkPreferenceRuntime>;
  readonly watermarkPendingSettingsRef: MutableRefObject<WatermarkSettings>;
  readonly watermarkPreferenceDirtyRef: MutableRefObject<boolean>;
  readonly setWatermarkPreferenceSnapshot: Dispatch<SetStateAction<StudioWatermarkPreferenceSnapshot>>;
  readonly formatWatermarkLoadFailedMessage: (detail: string) => string;
}): () => void {
  if (!input.watermarkPreferenceWanted) return () => undefined;
  let active = true;
  let unsubscribe: () => void = () => undefined;
  void input.acquireWatermarkPreferenceRuntime()
    .then((runtime) => {
      if (!active) return;
      const publish = () => {
        const snapshot = runtime.getSnapshot();
        input.watermarkPendingSettingsRef.current = snapshot.settings;
        if (snapshot.durable) input.watermarkPreferenceDirtyRef.current = false;
        input.setWatermarkPreferenceSnapshot(snapshot);
      };
      unsubscribe = runtime.subscribe(publish);
      publish();
      void runtime.hydrate();
    })
    .catch((cause: unknown) => {
      if (!active) return;
      const ownershipBusy = isStudioLocalDatabaseOwnershipBusyError(cause);
      const detail = cause instanceof Error ? cause.message : String(cause);
      input.setWatermarkPreferenceSnapshot((current) => ({
        ...current,
        state: "memory-only",
        durable: false,
        message: ownershipBusy
          ? STUDIO_WATERMARK_PREFERENCES_OWNERSHIP_BUSY_HINT
          : input.formatWatermarkLoadFailedMessage(detail),
        cause,
      }));
    });
  return () => {
    active = false;
    unsubscribe();
  };
}

export interface StudioCommittedGroupDrawResetPending {
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly sourceElements: readonly El[];
  readonly drawIds: readonly string[];
}

export interface StudioHokusaiLiveOverlaySurfaceRefState {
  readonly binding: StudioHokusaiLiveOverlaySurfaceBinding;
  readonly renderer: StudioHokusaiLiveOverlayRenderer;
}

export function deriveStudioWebGpuPreviewAuthorized(input: {
  readonly viewport: StudioWebGpuViewportSurfacePlan | null;
  readonly authority: StudioWebGpuAuthorityFrame | null;
  readonly strokes: readonly StudioGpuStroke[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}): boolean {
  return (
    input.viewport !== null
    && isStudioWebGpuAuthorityCurrent(input.authority, {
      strokes: input.strokes,
      committedElementIds: [],
      draftElementId: null,
      documentWidth: input.canvasWidth,
      documentHeight: input.canvasHeight,
      viewport: input.viewport,
    })
  );
}

export function deriveStudioRasterOverlayElements(input: {
  readonly elements: readonly El[];
  readonly groups: LayerGroup[];
  readonly masterEditMode: boolean;
}): readonly StudioRasterOverlaySourceElement[] {
  return projectStudioRasterOverlayElements({
    enabled: STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED,
    project: () =>
      input.elements.map((element) => ({
        ...element,
        hidden: isEffectivelyHidden(element, input.groups),
        panelClip: !input.masterEditMode && containingPanel(element, input.elements)
          ? ("clipped" as const)
          : ("none" as const),
      })),
  });
}
