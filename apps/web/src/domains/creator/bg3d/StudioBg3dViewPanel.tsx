import { useEffect, useState } from "react";
import { readStorySceneCues } from "../scene-3d/story-scene-cues";
import {
  BG3D_REF_CAMERA_QUERY,
  BG3D_REF_CAMERA_TTL_MS,
  consumeBg3dCameraHandoff,
  type Bg3dCameraHandoffPayload,
} from "../reverse-kit/reverse-perspective-estimator";
import { computeStageCameraMatrixTransform, STAGE_ARTWORK_SHIFT_LIMIT } from "./studio-bg3d-camera-matrix";
import {
  StudioBg3dProSuiteRuntimeContext,
  type StudioBg3dProSuiteRuntimeValue,
} from "./studio-bg3d-suite-runtime-context";
import {
  evaluateStudioBg3dProductionPassReadiness,
  summarizeStudioBg3dProductionLook,
} from "./studio-bg3d-production-pass-readiness";
import { summarizeStudioBg3dProductionScene } from "./studio-bg3d-production-workflow";
import { composeStudioBg3dLens } from "./studio-bg3d-lens-composition";
import { StudioBg3dSpatialStoryboardLauncher } from "./StudioBg3dSpatialStoryboardLauncher";

import { useApp } from "@/shared/lib/store";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "../studio-bg3d-panel-status-i18n";
import { StudioBg3dSceneSnapshotPanel } from "./StudioBg3dSceneSnapshotPanel";
import { StudioBg3dSceneryPanel } from "./StudioBg3dSceneryPanel";
import { StudioBg3dRenderEffectsPanel } from "./StudioBg3dRenderEffectsPanel";
import { StudioBg3dStoryCutsPanel } from "./StudioBg3dStoryCutsPanel";
import { StudioBg3dStoryGallery } from "./StudioBg3dStoryGallery";
import { useStoryRenderInputs } from "./useStoryRenderInputs";
import { StudioBg3dViewPanel as StudioBg3dViewPanelContent } from "./StudioBg3dViewPanelContent";

import type { StudioBg3dSceneSnapshotPorts } from "./studio-bg3d-scene-snapshot-ports";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import type { StudioBg3dViewPanelProps } from "./StudioBg3dViewPanelContent";

export {
  StudioBg3dAiReferenceAction,
  StudioBg3dBabylonDiagnostic,
} from "./StudioBg3dViewPanelContent";
export type {
  StudioBg3dAiReferenceActionProps,
  StudioBg3dBabylonDiagnosticBackend,
  StudioBg3dBabylonDiagnosticProps,
  StudioBg3dBabylonDiagnosticState,
  StudioBg3dViewPanelProps,
} from "./StudioBg3dViewPanelContent";

function normalizeSelectedPasses(
  availablePasses: readonly StudioBg3dShotBatchPass[],
  requestedPasses: readonly StudioBg3dShotBatchPass[],
): Set<StudioBg3dShotBatchPass> {
  const available = new Set(availablePasses);
  return new Set(requestedPasses.filter((pass) => available.has(pass)));
}

/**
 * Production bridge for the view-panel layout.
 *
 * The dense camera/environment presentation stays isolated in the content component while this
 * thin shell publishes its existing SceneDocument commands to nested 3D specialist tools. This
 * avoids duplicating shot state and keeps every director and batch action on the editor's undo,
 * recovery and archive-integrity paths.
 */
export type StudioBg3dViewPanelBridgeProps = StudioBg3dViewPanelProps & {
  readonly artworkCamera?: { readonly scope: string; readonly locked: boolean };
  readonly outputPreview?: StudioBg3dProSuiteRuntimeValue["outputPreview"];
  readonly onSetSixPassLt?: StudioBg3dProSuiteRuntimeValue["onSetSixPassLt"];
  readonly sixPassLtUnavailableReason?: string | null;
  readonly sceneSnapshotPorts?: StudioBg3dSceneSnapshotPorts;
  readonly renderEffects?: import("./studio-bg3d-render-effects-ports").StudioBg3dRenderEffectsPorts;
  readonly dollyZoom?: import("./useStudioBg3dDollyZoom").StudioBg3dDollyZoom;
};

export function StudioBg3dViewPanel(props: StudioBg3dViewPanelBridgeProps) {
  const t = useT();
  const bt = useBilingual("Bg3dSixPass");
  const { context } = props;
  const [storyCuts] = useState(readStorySceneCues);
  const owner = useApp(s => s.userId);
  const generation = useApp(s => s.authGeneration);
  const refCameraId = currentReferenceCameraId();
  const disabled =
    context.isCapturing ||
    context.isBatchRenderingShots ||
    context.isRestoringScene ||
    context.physicsInteractionLocked || Boolean(props.dollyZoom?.active);

  const sceneSummary = summarizeStudioBg3dProductionScene({
    document: context.sceneBaseDocument,
    selectedNodeCount: context.selectedIds.size,
    lineArtPreview: context.lineArtPreview,
    transparentBackground: context.transparentInsert,
  });
  const productionLook = summarizeStudioBg3dProductionLook(
    context.sceneBaseDocument.output,
  );
  const passReadiness = evaluateStudioBg3dProductionPassReadiness(
    context.selectedShotBatchPasses,
    productionLook,
  );
  const productionBlockedReason =
    context.shotBatchBlockedReason ?? passReadiness.blockingReason;
  const runtime: StudioBg3dProSuiteRuntimeValue = {
    disabled,
    characterBookmarkScope: context.recoveryScope?.durability === "durable"
      ? JSON.stringify([context.recoveryScope.authUserId, context.recoveryScope.workId, context.recoveryScope.pageId, context.recoveryScope.elementId])
      : undefined,
    outputPreview: props.outputPreview,
    outputStyle: props.outputStyle,
    renderEffects: props.renderEffects, dollyZoom: props.dollyZoom,
    proSuiteActive: !props.hidden && context.viewEditorSection === "prosuite",
    baseCamera: context.sceneBaseDocument.camera,
    captureAspectRatio: context.sceneBaseDocument.output.exportAspectRatio ?? null,
    onSetCaptureAspectRatio: props.onSetCaptureAspectRatio,
    productionShots: context.savedShots,
    sceneSummary,
    professionalReadiness: props.professionalReadiness,
    inplaceTools: props.inplaceTools,
    onSetLineArtPreview: context.setLineArtPreview,
    onSetTransparentBackground: context.updateBackgroundTransparency,
    productionBatch: {
      selectedShotIds: context.shotBatchSelectedIds,
      availablePasses: context.STUDIO_BG3D_SHOT_BATCH_PASSES,
      selectedPasses: context.selectedShotBatchPasses,
      passLabels: context.STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
      look: productionLook,
      exportHeight: context.shotBatchExportHeight,
      exportHeightOptions: context.LT_EXPORT_HEIGHTS,
      includeLayeredPsd: context.shotBatchIncludeLayeredPsd,
      includeContactSheet: context.shotBatchIncludeContactSheet,
      recoveryReady: context.recoveryScope !== null,
      blockedReason: productionBlockedReason,
      isRendering: context.isBatchRenderingShots,
      progress: context.shotBatchProgress,
      recoverySummary: context.shotBatchRecoverySummary,
      selectAllShots: () => context.setShotBatchExcludedIds(new Set()),
      clearShotSelection: () => context.setShotBatchExcludedIds(
        new Set(context.savedShots.map((shot) => shot.id)),
      ),
      setShotSelected: (shotId, selected) => {
        if (!context.savedShots.some((shot) => shot.id === shotId)) return;
        context.setShotBatchExcludedIds((current) => {
          const next = new Set(current);
          if (selected) next.delete(shotId);
          else next.add(shotId);
          return next;
        });
      },
      setSelectedPasses: (passes) => context.setShotBatchPasses(
        normalizeSelectedPasses(context.STUDIO_BG3D_SHOT_BATCH_PASSES, passes),
      ),
      setPassSelected: (pass, selected) => {
        if (!context.STUDIO_BG3D_SHOT_BATCH_PASSES.includes(pass)) return;
        context.setShotBatchPasses((current) => {
          const next = new Set(current);
          if (selected) next.add(pass);
          else next.delete(pass);
          return next;
        });
      },
      setExportHeight: (height) => {
        if (
          height !== "per-shot" &&
          !context.LT_EXPORT_HEIGHTS.some((candidate) => candidate === height)
        ) return;
        context.setShotBatchExportHeight(height);
      },
      setIncludeLayeredPsd: context.setShotBatchIncludeLayeredPsd,
      setIncludeContactSheet: context.setShotBatchIncludeContactSheet,
      startExport: context.exportSavedShotsAsZip,
    },
    onComposeLens: (fovDegrees, preserveSubjectSize) => {
      const unavailableReason = t("studio.bg3dPanelStatus.viewPanel.cameraChangeUnavailable", "지금은 카메라를 변경할 수 없어요. 진행 중인 작업을 마친 뒤 다시 시도해 주세요.");
      let reason: string | null = unavailableReason;
      if (disabled) return reason;
      const accepted = context.updateCameraLens((liveCamera) => {
        const next = composeStudioBg3dLens(liveCamera, fovDegrees, preserveSubjectSize);
        reason = next ? null : liveCamera.projection === "orthographic"
          ? t("studio.bg3dPanelStatus.viewPanel.orthographicFov", "평행 투영에서는 화각을 바꾸지 않아요. 원근 투영을 선택해 주세요.")
          : t("studio.bg3dPanelStatus.viewPanel.subjectSizeUnavailable", "현재 거리에서는 피사체 크기를 유지할 수 없어요. 거리 조절 옵션을 끄고 화각만 바꿔 주세요.");
        return next ?? liveCamera;
      });
      return accepted ? reason : reason ?? unavailableReason;
    },
    onApplyCameraView: (camera) => {
      if (disabled) return false;
      return context.updateCameraLens(() => camera);
    },
    sixPassLt: context.sceneBaseDocument.output.sixPassLt,
    onSetSixPassLt: props.onSetSixPassLt,
    sixPassLtUnavailableReason: props.sixPassLtUnavailableReason === "six-pass-unsupported-renderer"
      ? bt("현재 렌더러는 6패스 분리 캡처를 지원하지 않아요. Three.js WebGL 렌더러가 필요해요.", "This renderer does not support six-pass capture. Select the Three.js WebGL renderer.")
      : props.sixPassLtUnavailableReason,
    onPreviewCameraView: (camera) => context.previewCameraLens(() => camera),
    onFinishCameraViewPreview: context.finishCameraLensGesture,
    onCaptureCurrentShot: context.captureCurrentShot,
    onApplyProductionShot: context.applySavedShot,
    onMoveProductionShot: context.moveSavedShot,
    onRemoveProductionShot: context.removeSavedShot,
    onUseCurrentFrameAsAiReference: props.onUseCurrentFrameAsAiReference,
    onOpenPrecisionModeler: props.onOpenPrecisionModeler,
    aiReferenceBusy: props.aiReferenceBusy ?? false,
    aiReferenceDisabled: (props.aiReferenceDisabled ?? false) || disabled,
  };

  return (
    <StudioBg3dProSuiteRuntimeContext.Provider value={runtime}>
      {refCameraId && <ReferenceCameraReview
        key={JSON.stringify([owner, generation, props.artworkCamera?.scope, context.recoveryScope, context.sceneBaseDocument.activeShotId, refCameraId])}
        id={refCameraId} context={context} disabled={disabled || Boolean(props.artworkCamera?.locked)} hidden={props.hidden}
      />}
      {storyCuts ? <div hidden={props.hidden}>
        <StudioBg3dStoryCutsPanel
          cuts={storyCuts}
          disabled={disabled}
          onInsertScenePrimitives={props.onInsertScenePrimitives}
          onApplyCamera={(camera) => !disabled && context.updateCameraLens((live) => ({ ...live, ...camera }))}
          onApplyLighting={(patch) => { if (!disabled) context.updateLightingSettings(patch); }}
        />
      </div> : <div hidden={props.hidden || context.viewEditorSection !== "camera"}>
        <StandaloneRenderInputs disabled={disabled} />
        <StudioBg3dStoryGallery disabled={disabled} />
      </div>}
      {props.sceneSnapshotPorts ? (
        <StudioBg3dSceneSnapshotPanel
          ports={props.sceneSnapshotPorts}
          hidden={props.hidden || context.viewEditorSection !== "camera"}
        />
      ) : null}
      <StudioBg3dViewPanelContent {...props} />
      <StudioBg3dSceneryPanel document={context.sceneBaseDocument} disabled={disabled} hidden={props.hidden || context.viewEditorSection !== "camera"}
        onBackground={context.updateBackgroundSettings} onLighting={context.updateLightingSettings} onCommit={context.finishLtDocumentGesture} />
      {!props.hidden && props.renderEffects && context.viewEditorSection === "camera" ? <StudioBg3dRenderEffectsPanel ports={props.renderEffects} disabled={disabled} /> : null}
      <StudioBg3dSpatialStoryboardLauncher
        hidden={props.hidden}
        disabled={disabled}
        organization={props.organization}
        roomDimensions={props.roomDimensions}
        onInsertScenePrimitives={props.onInsertScenePrimitives}
        arraySelection={props.arraySelection}
        onExecuteSelectionArray={props.onExecuteSelectionArray}
        skpSourceSelection={props.skpSourceSelection}
        onReadSkpSceneSource={props.onReadSkpSceneSource}
        onApplySkpSourceCamera={props.onApplySkpSourceCamera}
        onImportSkpSourceShots={props.onImportSkpSourceShots}
        selectedMaterialId={props.selectedMaterialId}
        applyReady={props.applyReady}
        onApplySurfaceMaterial={props.onApplySurfaceMaterial}
        primitiveEditSelection={props.primitiveEditSelection}
        onBeginPrimitiveEdit={props.onBeginPrimitiveEdit}
        onApplyPrimitiveEdit={props.onApplyPrimitiveEdit}
        sceneGlbExportUnavailableReason={props.sceneGlbExportUnavailableReason}
        onExportCurrentSceneGlb={props.onExportCurrentSceneGlb}
        atmospherePorts={props.atmospherePorts}
      />
    </StudioBg3dProSuiteRuntimeContext.Provider>
  );
}

function currentReferenceCameraId() {
  return typeof window === "undefined" ? null
    : new URLSearchParams(window.location.search).get(BG3D_REF_CAMERA_QUERY)?.trim() || null;
}

// Only called from the Apply event; the expiry must be checked at click time, not during render.
function isReferenceCameraReviewExpired(id: string, expiresAt: number) {
  return id !== currentReferenceCameraId() || expiresAt <= Date.now();
}

/** 카메라 제스처 미리보기는 이력에 기록되므로 확인 전에는 원고의 구도만 그린다. */
function ReferenceCameraReview({ id, context, disabled, hidden }: {
  readonly id: string;
  readonly context: StudioBg3dViewPanelProps["context"];
  readonly disabled: boolean;
  readonly hidden?: boolean;
}) {
  const bt = useBilingual("StudioArtworkCamera");
  const [handoff, setHandoff] = useState<Bg3dCameraHandoffPayload | null>(null);
  const [status, setStatus] = useState<"preview" | "applied" | "expired" | "blocked" | "unavailable">("preview");

  useEffect(() => {
    try {
      const item = consumeBg3dCameraHandoff(window.sessionStorage, id);
      if (item && item.id === id && item.createdAt <= Date.now()
        && item.expiresAt - item.createdAt === BG3D_REF_CAMERA_TTL_MS) setHandoff(item);
    } catch {
      setStatus("unavailable");
    }
  }, [id]);

  if (hidden) return null;
  if (status === "unavailable") return <p role="alert" className="mb-2 text-xs text-fg [word-break:keep-all]">
    {bt("이 브라우저에서 원고 구도를 읽을 수 없어요. 탭 저장소 설정을 확인해 주세요.", "Could not read the framing. Check the browser’s session storage settings.")}
  </p>;
  if (!handoff) return null;

  const { estimate, labelKo } = handoff;
  const complete = status === "applied" || status === "expired";
  const dismiss = () => setHandoff(null);
  const selection = {
    shotId: handoff.shotId, orbitId: handoff.orbitId,
    angleId: estimate.angleId, lensId: estimate.lensId, measured: estimate,
  };
  const apply = () => {
    if (disabled || complete) return;
    if (isReferenceCameraReviewExpired(id, handoff.expiresAt)) {
      setStatus("expired");
      return;
    }
    const applied = context.updateCameraLens((live) => ({
      ...live,
      ...computeStageCameraMatrixTransform({
        ...selection, subjectCenter: [live.target[0], 0, live.target[2]],
      }),
      projection: "perspective", zoom: 1, twoPointLocked: false, up: [0, 1, 0],
    }));
    setStatus(applied ? "applied" : "blocked");
  };
  const horizon = estimate.horizonYRatio * 90;
  const shift = computeStageCameraMatrixTransform(selection).lensShift;
  const limited = Math.abs(shift?.[1] ?? 0) >= STAGE_ARTWORK_SHIFT_LIMIT;
  const ortho = context.isMainOrtho || context.sceneBaseDocument.camera.projection === "orthographic";
  return (
    <section data-testid="bg3d-ref-camera-review" className="mb-2 space-y-2 rounded-lg border border-accent/40 bg-card p-2.5 text-xs leading-5 text-fg [word-break:keep-all]">
      {complete ? (
        <p role="status" data-testid={status === "applied" ? "bg3d-ref-camera-applied-notice" : undefined}>
          {status === "applied"
            ? bt("이 컷에 원고 구도를 적용했어요. 실행 취소로 되돌릴 수 있어요.", "Framing applied to this shot. Use Undo to restore the previous view.")
            : bt("구도 제안이 만료됐어요. 원고에서 다시 보내 주세요.", "This suggestion expired. Send the framing from the artwork again.")}
        </p>
      ) : <>
        <p className="[overflow-wrap:anywhere]"><strong>{bt("원고 구도 미리보기", "Framing preview")}</strong> · {labelKo}</p>
        <div className="flex flex-wrap items-center gap-2">
          <svg viewBox="0 0 160 90" aria-hidden className="w-28 max-w-full rounded-md border border-line bg-panel">
            <path d={`M0 ${horizon} H160 V90 H0Z`} className="fill-accent-soft" />
            {[0, 40, 80, 120, 160].map(x => <line key={x} x1={80} x2={x} y1={horizon} y2={90} className="stroke-fg-3" />)}
            <line x1={0} x2={160} y1={horizon} y2={horizon} strokeWidth={2} className="stroke-accent" />
          </svg>
          <p className="min-w-0 flex-1 basis-24 tabular-nums">
            {bt("수평선", "Horizon")} {Math.round(estimate.horizonYRatio * 100)}%<br />
            {bt("화각", "Field of view")} {estimate.fovDegrees}°<br />
            {estimate.pitchDeg === 0 ? bt("눈높이", "Eye level")
              : estimate.pitchDeg > 0 ? bt("내려다보기", "Looking down") : bt("올려다보기", "Looking up")} {Math.abs(estimate.pitchDeg)}°
          </p>
        </div>
        <p>{bt("원고에서 추정한 구도예요. 인물과 소품은 그대로 두고 카메라만 바꿔요.", "Estimated from the artwork. Only the camera changes. Actors and props stay in place.")}</p>
        {limited && <p>{bt("화면 중심을 지키기 위해 수평선 위치가 원고와 조금 달라질 수 있어요.", "The horizon may differ to keep the subject in the frame.")}</p>}
        {estimate.confidence < 0.4 && <p>{bt("원근을 알 수 있는 선이 적어 실제 구도와 다를 수 있어요.", "Few lines were detected, so the estimate may be inaccurate.")}</p>}
        {ortho && <p>{bt("적용하면 평행 투영에서 원근 투영으로 바뀌어요.", "Applying switches from orthographic to perspective.")}</p>}
        {context.twoPointPerspectiveActive && <p>{bt("적용하면 2점 투시 고정이 풀려요.", "Applying releases the two-point perspective lock.")}</p>}
        {(disabled || status === "blocked") && <p role="alert">{bt("카메라가 잠겨 있어요. 잠금을 풀거나 진행 중인 작업을 마친 뒤 다시 시도해 주세요.", "Unlock the camera or finish the current operation and try again.")}</p>}
      </>}
      <div className="flex flex-wrap gap-2">
        {!complete && <button type="button" data-testid="bg3d-ref-camera-apply" onClick={apply} disabled={disabled}
          className="min-h-11 min-w-11 flex-1 rounded-md bg-accent px-2 font-semibold text-on-accent disabled:opacity-50">
          {bt("이 컷에 적용", "Apply to this shot")}
        </button>}
        <button type="button" data-testid="bg3d-ref-camera-dismiss" onClick={dismiss}
          className="min-h-11 min-w-11 rounded-md border border-line px-3 font-semibold hover:bg-raised">
          {complete ? bt("닫기", "Close") : bt("취소", "Cancel")}
        </button>
      </div>
    </section>
  );
}

function StandaloneRenderInputs({ disabled }: { readonly disabled: boolean }) {
  const generation = useApp(s => s.authGeneration);
  const owner = useApp(s => s.userId);
  return <SingleRenderInput key={JSON.stringify([owner, generation])} disabled={disabled} />;
}

function SingleRenderInput({ disabled }: { readonly disabled: boolean }) {
  return useStoryRenderInputs(1, disabled, true).controls;
}
