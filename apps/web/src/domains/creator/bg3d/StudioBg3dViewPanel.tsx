import { useEffect, useRef, useState } from "react";
import { readStorySceneCues } from "../scene-3d/story-scene-cues";
import {
  BG3D_REF_CAMERA_QUERY,
  consumeBg3dCameraHandoff,
  describePerspectiveEstimateKo,
  type Bg3dCameraHandoffPayload,
} from "../reverse-kit/reverse-perspective-estimator";
import { computeStageCameraMatrixTransform } from "./studio-bg3d-camera-matrix";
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
  const [appliedRefCamera, setAppliedRefCamera] = useState<Bg3dCameraHandoffPayload | null>(null);
  const consumedRefCameraIdRef = useRef<string | null>(null);
  const disabled =
    context.isCapturing ||
    context.isBatchRenderingShots ||
    context.isRestoringScene ||
    context.physicsInteractionLocked || Boolean(props.dollyZoom?.active);

  useEffect(() => {
    if (disabled || typeof window === "undefined") return;
    const refCameraId = new URLSearchParams(window.location.search).get(BG3D_REF_CAMERA_QUERY)?.trim() || null;
    if (!refCameraId || consumedRefCameraIdRef.current === refCameraId) return;
    consumedRefCameraIdRef.current = refCameraId;
    const handoff = consumeBg3dCameraHandoff(window.sessionStorage, refCameraId);
    if (!handoff) return;
    const transform = computeStageCameraMatrixTransform({
      shotId: handoff.shotId,
      angleId: handoff.estimate.angleId,
      orbitId: handoff.orbitId,
      lensId: handoff.estimate.lensId,
    });
    const applied = context.updateCameraLens((liveCamera) => ({
      ...liveCamera,
      projection: "perspective",
      position: transform.position,
      target: transform.target,
      fovDegrees: handoff.estimate.fovDegrees,
    }));
    if (applied) {
      setAppliedRefCamera(handoff);
    }
  }, [context, disabled]);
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
      {!props.hidden && appliedRefCamera ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="bg3d-ref-camera-applied-notice"
          className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent-soft/60 px-2.5 py-2 text-xs text-fg [word-break:keep-all]"
        >
          <span>
            <strong>{appliedRefCamera.labelKo}</strong> · {describePerspectiveEstimateKo(appliedRefCamera.estimate)} 카메라를 적용했어요.
          </span>
          <button
            type="button"
            onClick={() => setAppliedRefCamera(null)}
            className="min-h-11 shrink-0 rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised"
          >
            닫기
          </button>
        </div>
      ) : null}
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

function StandaloneRenderInputs({ disabled }: { readonly disabled: boolean }) {
  const generation = useApp(s => s.authGeneration);
  const owner = useApp(s => s.userId);
  return <SingleRenderInput key={JSON.stringify([owner, generation])} disabled={disabled} />;
}

function SingleRenderInput({ disabled }: { readonly disabled: boolean }) {
  return useStoryRenderInputs(1, disabled, true).controls;
}
