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
import {
  studioLiveBrushEffectiveDiameter,
  studioLiveBrushPressure,
} from "../brush/studio-draw-rendering";
import { claimStudioStrokeSurfaceLifecycle } from "../brush/studio-stroke-surface-route";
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
import type { StudioGpuLiveStrokePlan, StudioGpuLiveStrokePlanner } from "../render/studio-webgpu-live-stroke-plan";
import type { StudioGpuStroke } from "../render/studio-webgpu-stroke";
import type { StudioWebGpuViewportSurfacePlan } from "../render/studio-webgpu-viewport";
import type { StudioLivingInkMaterialControls } from "../runtime-leaves/studio-living-ink-gpu-constants";
import type { StudioAppSettings } from "../studio-app-settings";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import {
  loadStudioWatermarkPreferencesSqliteModule,
  studioHokusaiSamplesFromDrawElement,
  studioHokusaiStrokeSeed,
  studioLivingInkSamplesFromDrawElement,
} from "../studio-legacy-editor-runtime-helpers";
import type { StudioLivingInkExecutionConfig } from "../studio-living-ink-execution-protocol";
import type {
  StudioHokusaiLiveOverlaySurfaceState,
  StudioHokusaiPinnedLiveStroke,
  StudioLivingInkOverlaySurfaceState,
  StudioLivingInkPinnedStroke,
} from "../project/page-editor-types";
import { selectStudioCausalInkSamples } from "../workspace/causal-ink";
import { containingPanel } from "../workspace/element-geometry";
import { isStudioLocalDatabaseOwnershipBusyError, isStudioLocalDatabaseSoftDegradeError, STUDIO_WATERMARK_PREFERENCES_OWNERSHIP_BUSY_HINT } from "../workspace/local-database-ownership";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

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
    setLivingInkStateMessage(translateBilingualPair("studio.watercolor", "일반 수채처럼 각 획을 독립 레이어로 저장해요.", "Each stroke is saved on its own layer, like normal watercolor."));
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
    ? translateBilingualPair("studio.watercolor", "저장된 수채 번짐 필드가 현재 제품 해상도 하한보다 낮아 PNG만 보존하고 번짐 편집은 열지 않았어요.", "This wash layer was saved too small to keep spreading, so only its picture was kept.")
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
      setLivingInkStateMessage(translateBilingualPair("studio.watercolor", "저장 PNG 실제 바이트와 물리 영수증을 확인하는 중이에요.", "Checking the saved wash layer."));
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

export function buildStudioGpuLiveStrokePlan({
  el, options, gpuLiveStrokePlannerRef, gpuLiveOperationOrderKeyRef,
}: {
  readonly el: DrawEl;
  readonly options?: { sealEndpoint?: boolean; correctedEl?: DrawEl | null };
  readonly gpuLiveStrokePlannerRef: MutableRefObject<StudioGpuLiveStrokePlanner | null>;
  readonly gpuLiveOperationOrderKeyRef: MutableRefObject<string | null>;
}): StudioGpuLiveStrokePlan | null {
  const planner = gpuLiveStrokePlannerRef.current;
  if (!planner) return null;
  const opts = options ?? {};
  const samples = selectStudioCausalInkSamples({
    points: el.points,
    pressures: el.pressures,
    pressureModel: el.pressureModel,
    minDistance: el.sampleSpacing ?? 0,
    sealEndpoint: opts.sealEndpoint ?? false,
  });
  const correctedSamples = opts.correctedEl
    ? selectStudioCausalInkSamples({
        points: opts.correctedEl.points,
        pressures: opts.correctedEl.pressures,
        pressureModel: opts.correctedEl.pressureModel,
        minDistance: opts.correctedEl.sampleSpacing ?? 0,
        sealEndpoint: true,
      })
    : null;
  return planner({
    id: el.id,
    points: samples.flatMap(({ x, y }) => [x, y]),
    pressures: samples.map(({ pressure }) => studioLiveBrushPressure(el, pressure)),
    ...(correctedSamples
      ? {
          correctedPoints: correctedSamples.flatMap(({ x, y }) => [x, y]),
          correctedPressures: correctedSamples.map(({ pressure }) =>
            studioLiveBrushPressure(opts.correctedEl ?? el, pressure),
          ),
        }
      : {}),
    color: el.stroke,
    size: studioLiveBrushEffectiveDiameter(el),
    pressureModel: el.pressureModel,
    paintModel: el.paintModel,
    opacity: el.opacity ?? 1,
    composite: el.mode === "eraser" ? "erase" : "normal",
    ...(typeof el.brush === "string" && el.brush ? { brushId: el.brush } : {}),
    orderKey: gpuLiveOperationOrderKeyRef.current ?? el.id,
    symmetry: el.symmetry,
    destination: "transparent-overlay",
  });
}

export function runStudioLivingInkUnmountCleanup({
  livingInkOverlaySurfaceRef, livingInkStrokeRef, livingInkOverlayVisibleRef,
  livingInkAcceptedAuthorityRef, livingInkRejectedAuthorityRef,
  livingInkAuthorityVerificationEpochRef, livingInkAuthorityVerificationAbortRef,
  livingInkWaterNoopStrokeIdsRef, livingInkCanonicalHandoffTimerRef, livingInkCoordinatorRef,
}: {
  readonly livingInkOverlaySurfaceRef: MutableRefObject<StudioLivingInkOverlaySurfaceState | null>;
  readonly livingInkStrokeRef: MutableRefObject<StudioLivingInkPinnedStroke | null>;
  readonly livingInkOverlayVisibleRef: MutableRefObject<boolean>;
  readonly livingInkAcceptedAuthorityRef: MutableRefObject<StudioLivingInkAcceptedAuthority | null>;
  readonly livingInkRejectedAuthorityRef: MutableRefObject<StudioLivingInkAcceptedAuthority | null>;
  readonly livingInkAuthorityVerificationEpochRef: MutableRefObject<number>;
  readonly livingInkAuthorityVerificationAbortRef: MutableRefObject<AbortController | null>;
  readonly livingInkWaterNoopStrokeIdsRef: MutableRefObject<Set<string>>;
  readonly livingInkCanonicalHandoffTimerRef: MutableRefObject<ReturnType<typeof globalThis.setTimeout> | null>;
  readonly livingInkCoordinatorRef: MutableRefObject<StudioLivingInkStudioCoordinator>;
}): () => void {
  return () => {
    livingInkOverlaySurfaceRef.current?.renderer.dispose();
    livingInkOverlaySurfaceRef.current = null;
    livingInkStrokeRef.current = null;
    livingInkOverlayVisibleRef.current = false;
    livingInkAcceptedAuthorityRef.current = null;
    livingInkRejectedAuthorityRef.current = null;
    livingInkAuthorityVerificationEpochRef.current += 1;
    livingInkAuthorityVerificationAbortRef.current?.abort();
    livingInkAuthorityVerificationAbortRef.current = null;
    livingInkWaterNoopStrokeIdsRef.current.clear();
    if (livingInkCanonicalHandoffTimerRef.current !== null) {
      globalThis.clearTimeout(livingInkCanonicalHandoffTimerRef.current);
      livingInkCanonicalHandoffTimerRef.current = null;
    }
    void livingInkCoordinatorRef.current.dispose();
  };
}

export function runStudioFailHokusaiLiveStroke({
  state, errorMessage, releaseStudioHokusaiLivePresentation,
  hokusaiLiveOverlaySurfaceRef, hokusaiLiveOverlayVisibleRef,
  clearStudioHokusaiRetainedDraftPixels, setError,
}: {
  readonly state: StudioHokusaiPinnedLiveStroke;
  readonly errorMessage: string;
  readonly releaseStudioHokusaiLivePresentation: (state: StudioHokusaiPinnedLiveStroke) => void;
  readonly hokusaiLiveOverlaySurfaceRef: MutableRefObject<StudioHokusaiLiveOverlaySurfaceState | null>;
  readonly hokusaiLiveOverlayVisibleRef: MutableRefObject<boolean>;
  readonly clearStudioHokusaiRetainedDraftPixels: (state: StudioHokusaiPinnedLiveStroke) => void;
  readonly setError: Dispatch<SetStateAction<string | null>>;
}): void {
  if (state.failed) return;
  if (state.transactionCommitted) {
    releaseStudioHokusaiLivePresentation(state);
    return;
  }
  state.failed = true;
  state.abortController.abort();
  hokusaiLiveOverlaySurfaceRef.current?.renderer.clear();
  hokusaiLiveOverlayVisibleRef.current = false;
  clearStudioHokusaiRetainedDraftPixels(state);
  setError(errorMessage);
}

export function runStudioAppendHokusaiAuthoritativeSuffix({
  element, requestedStartSampleIndex, hokusaiLiveStrokeRef,
  failStudioHokusaiLiveStroke, fallbackErrorMessage,
}: {
  readonly element: DrawEl;
  readonly requestedStartSampleIndex: number;
  readonly hokusaiLiveStrokeRef: MutableRefObject<StudioHokusaiPinnedLiveStroke | null>;
  readonly failStudioHokusaiLiveStroke: (state: StudioHokusaiPinnedLiveStroke, reason: string) => void;
  readonly fallbackErrorMessage: string;
}): void {
  const state = hokusaiLiveStrokeRef.current;
  if (!state || state.failed || state.finishing || state.strokeId !== element.id) return;
  const sampleCount = Math.floor(element.points.length / 2);
  const start = Math.max(
    state.forwardedSampleCount,
    Math.max(0, Math.floor(requestedStartSampleIndex)),
  );
  if (sampleCount <= start) return;
  const samples = studioHokusaiSamplesFromDrawElement(element, start);
  state.forwardedSampleCount = sampleCount;
  if (samples.length === 0) return;
  if (!state.session) {
    state.queuedSamples.push(...samples);
    return;
  }
  try {
    state.lastAppendedSequence = state.session.append(samples);
  } catch (cause) {
    failStudioHokusaiLiveStroke(
      state,
      cause instanceof Error ? cause.message : fallbackErrorMessage,
    );
  }
}

export function runStudioAppendLivingInkAuthoritativeSuffix({
  element, requestedStartSampleIndex, canvasW, livingInkStrokeRef, livingInkConfigRef,
  livingInkCoordinatorRef, failStudioLivingInkStroke, fallbackErrorMessage,
}: {
  readonly element: DrawEl;
  readonly requestedStartSampleIndex: number;
  /** 획을 시작할 때와 같은 너비로 좌표를 바꿔야 선이 이어진다. */
  readonly canvasW: number;
  readonly livingInkStrokeRef: MutableRefObject<StudioLivingInkPinnedStroke | null>;
  readonly livingInkConfigRef: MutableRefObject<StudioLivingInkExecutionConfig | null>;
  readonly livingInkCoordinatorRef: MutableRefObject<StudioLivingInkStudioCoordinator>;
  readonly failStudioLivingInkStroke: (state: StudioLivingInkPinnedStroke, reason: string) => void;
  readonly fallbackErrorMessage: string;
}): void {
  const state = livingInkStrokeRef.current;
  const config = livingInkConfigRef.current;
  if (!state || !config || state.failed || state.finishing || state.strokeId !== element.id) return;
  const claim = claimStudioStrokeSurfaceLifecycle(state.route, {
    phase: "append",
    routeKey: state.route.routeKey,
    strokeId: state.strokeId,
    kind: "living-ink",
  });
  if (claim.status !== "owned") {
    failStudioLivingInkStroke(state, "추가 샘플의 route가 pointer-down 영수증과 달라요.");
    return;
  }
  const sampleCount = Math.floor(element.points.length / 2);
  const start = Math.max(state.forwardedSampleCount, Math.max(0, requestedStartSampleIndex));
  if (sampleCount <= start) return;
  const samples = studioLivingInkSamplesFromDrawElement(
    element,
    start,
    config.fieldWidth / canvasW,
  );
  state.forwardedSampleCount = sampleCount;
  if (
    samples.length > 0
    && !livingInkCoordinatorRef.current.append(state.strokeId, state.route.routeKey, samples)
  ) {
    failStudioLivingInkStroke(
      state,
      livingInkCoordinatorRef.current.capacityDiagnostic ?? fallbackErrorMessage,
    );
  }
}
