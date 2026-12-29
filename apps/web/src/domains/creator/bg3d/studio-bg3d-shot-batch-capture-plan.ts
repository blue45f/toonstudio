import { createStudioBg3dCaptureBackgroundSnapshot, studioBg3dCaptureBackgroundRequestFromSnapshot } from "./studio-bg3d-capture-background";
import { StudioBg3dCaptureFrameChangedError } from "./studio-bg3d-capture-frame-view-offset";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { resolveStudioBg3dShotCaptureSize } from "./studio-bg3d-lt-capture-size";
import { applyStudioBg3dShot, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { studioBg3dCapturedCharacterDigest, type StudioBg3dSharedCharacterCaptureAuthorityLease } from "./studio-bg3d-shared-character-capture-authority";
import { STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION } from "./studio-bg3d-shot-batch-limits";
import { studioBg3dShotBatchNeedsDepth } from "./studio-bg3d-shot-batch-pass-catalog";
import { StudioBg3dShotBatchPlanError } from "./studio-bg3d-shot-batch-plan-error";
import { STUDIO_BG3D_SHOT_FRAMING_PROFILE, STUDIO_STAGE_AUTO_FRAMING_PROFILE, STUDIO_STAGE_SHOT_FRAMING_PROFILE,
  type StudioBg3dShotFramingOwner } from "./studio-bg3d-shot-framing-contract";
import { assertStudioBg3dShotPsdCaptureSupported } from "./studio-bg3d-shot-output-contract";
import { freezeStudioBg3dShotAnimationsForBatch } from "./studio-bg3d-shot-runtime";
import { stageShotPsdHeight } from "./studio-stage-shot-file";

import type { StudioBg3dCaptureAdapter, StudioBg3dCaptureSize } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dShotBatchExportRunContext } from "./studio-bg3d-shot-batch-export-run";
import type { StudioBg3dShotBatchCaptureSpecInput, StudioBg3dShotBatchRecoveryScope } from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dShotBatchRuntime } from "./studio-bg3d-shot-batch-runtime-loader";

/** 고정 캔버스의 크기가 같아도 바깥 패널만 리사이즈되면 화면 맞춤 구도는 바뀐다. */
export function assertStageFramingViewport(owner: StudioBg3dShotFramingOwner | undefined,
  readAspect: StudioBg3dShotBatchExportRunContext["readStageAutomaticAspect"]) {
  if (owner?.framingProfileId === STUDIO_STAGE_AUTO_FRAMING_PROFILE && readAspect?.() !== owner.exportAspectRatio) {
    throw new StudioBg3dCaptureFrameChangedError();
  }
}

/** 촬영하기 전에 각 컷의 비율, 실제 픽셀 크기와 복구할 때 비교할 렌더링 조건을 확정한다. */
export async function planStudioBg3dBatchCapture({
  ctx, runtime, planningAdapter, sourceSize, currentDocument, batchSourceRevision, recoveryScope, sharedCharacterAuthorityLease,
}: {
  ctx: Pick<StudioBg3dShotBatchExportRunContext, "deviceSignals" | "recoveryCeiling" | "markedFramingExport" | "currentSceneFile" | "isBundledActor"
    | "readStageAutomaticAspect" | "shotBatchExportHeight" | "selectedShotBatchPasses" | "shotBatchSelectedIds" | "shotBatchIncludeContactSheet" | "shotBatchIncludeLayeredPsd">;
  runtime: StudioBg3dShotBatchRuntime;
  planningAdapter: StudioBg3dCaptureAdapter;
  sourceSize: StudioBg3dCaptureSize;
  currentDocument: StudioBg3dSceneDocument;
  batchSourceRevision: string;
  recoveryScope: StudioBg3dShotBatchRecoveryScope;
  sharedCharacterAuthorityLease: StudioBg3dSharedCharacterCaptureAuthorityLease;
}) {
  const { deviceSignals, selectedShotBatchPasses, shotBatchSelectedIds, shotBatchIncludeContactSheet, shotBatchIncludeLayeredPsd } = ctx;
  const { STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1, STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1, STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
    studioBg3dBatchOutputPixelBudget, studioBg3dBatchNeedsTiles, studioBg3dTilePipelineId, STUDIO_BG3D_TILED_PNG_PROFILE,
    createStudioBg3dShotBatchPlan } = runtime;
  const shots = currentDocument.shots ?? [];
  // 캡처 권한을 받은 번들 인물의 작화 보정 여부까지 고정해야 무보정 파일을 복구하지 않는다.
  const manuscriptCastInk = (ctx.currentSceneFile === "lt-composite" || ctx.currentSceneFile === "psd")
    && !currentDocument.output.sixPassLt && sharedCharacterAuthorityLease.captureElementIds.some(id => ctx.isBundledActor?.(id));
  const stage = ctx.markedFramingExport && !ctx.currentSceneFile;
  const useAutomatic = stage && shots.some(shot => shotBatchSelectedIds.includes(shot.id) && (
    shot.output?.exportAspectRatio === null || (shot.output?.exportAspectRatio === undefined && currentDocument.output.exportAspectRatio == null)
  ));
  const automaticAspect = useAutomatic ? ctx.readStageAutomaticAspect?.() : undefined;
  if (automaticAspect === null) throw new StudioBg3dCaptureFrameChangedError();
  const captureQuality = resolveStudioBg3dDeviceQuality({
    document: currentDocument,
    mode: "capture",
    signals: deviceSignals, recoveryCeiling: ctx.recoveryCeiling,
  });
  const maxPixels = studioBg3dBatchOutputPixelBudget(planningAdapter, captureQuality.maxRenderPixels);
  const shotBatchExportHeight = ctx.currentSceneFile === "psd"
    ? stageShotPsdHeight(sourceSize, currentDocument.output.exportAspectRatio, captureQuality.maxRenderPixels) : ctx.shotBatchExportHeight;
  const captureSpecs: StudioBg3dShotBatchCaptureSpecInput[] = shots.map((sourceShot) => {
    const appliedShot = applyStudioBg3dShot(currentDocument, sourceShot.id);
    const applied = appliedShot ? freezeStudioBg3dShotAnimationsForBatch(appliedShot) : null;
    if (!applied) throw new Error("컷의 고정 캡처 계획을 만들 수 없어요.");
    const requestedHeight = shotBatchExportHeight === "per-shot"
      ? applied.output.exportHeight
      : shotBatchExportHeight;
    const size = resolveStudioBg3dShotCaptureSize({
      sourceWidth: sourceSize.width,
      sourceHeight: sourceSize.height,
      exportAspectRatio: applied.output.exportAspectRatio ?? automaticAspect,
      requestedHeight,
      maxPixels,
      maxEdge: STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION,
    });
    if (!size) throw new Error("컷 출력 해상도를 안전한 예산 안에서 동결하지 못했어요.");
    const background = createStudioBg3dCaptureBackgroundSnapshot({
      background: applied.background,
      transparent: applied.output.transparentBackground,
    });
    const shotQuality = resolveStudioBg3dDeviceQuality({
      document: applied,
      mode: "capture",
      signals: deviceSignals, recoveryCeiling: ctx.recoveryCeiling,
    });
    if (shotQuality.profile !== captureQuality.profile ||
      shotQuality.maxRenderPixels !== captureQuality.maxRenderPixels ||
      shotQuality.textureScale !== captureQuality.textureScale ||
      shotQuality.lodBias !== captureQuality.lodBias) {
      throw new Error("컷별 캡처 품질이 공통 기기 프로필과 일치하지 않아요.");
    }
    return {
      shotId: sourceShot.id, exportAspectRatio: applied.output.exportAspectRatio ?? null,
      width: size.width,
      height: size.height,
      requestedHeight,
      wasReduced: size.wasReduced,
      includeDepth: studioBg3dShotBatchNeedsDepth(applied.output.line, selectedShotBatchPasses, applied.output.tone),
      shadows: shotQuality.shadows,
      shadowMapSize: shotQuality.shadowMapSize,
      background: studioBg3dCaptureBackgroundRequestFromSnapshot(background),
    };
  });
  const batchPlanResult = await createStudioBg3dShotBatchPlan(shots, {
    selectedShotIds: shotBatchSelectedIds,
    passes: selectedShotBatchPasses,
    sourceRevision: batchSourceRevision,
    characterDigest: studioBg3dCapturedCharacterDigest(sharedCharacterAuthorityLease),
    scope: recoveryScope,
    capture: {
      owner: {
        backend: planningAdapter.backend,
        engineId: planningAdapter.engineId,
        engineRevision: planningAdapter.engineVersion,
        implementationRevision: planningAdapter.implementationRevision,
        graphicsApi: planningAdapter.graphicsApi,
        profileId: planningAdapter.profileId,
        sourceWidth: sourceSize.width,
        sourceHeight: sourceSize.height,
        maxPixels,
        maxEdge: STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION,
        deviceProfile: captureQuality.profile,
        textureScale: captureQuality.textureScale,
        lodBias: captureQuality.lodBias,
        ...(manuscriptCastInk && { manuscriptCastInk: true as const }),
        framingProfileId: automaticAspect !== undefined ? STUDIO_STAGE_AUTO_FRAMING_PROFILE
          : stage ? STUDIO_STAGE_SHOT_FRAMING_PROFILE : STUDIO_BG3D_SHOT_FRAMING_PROFILE,
        ...(automaticAspect !== undefined && { exportAspectRatio: automaticAspect }),
        ltPipelineId: planningAdapter.createTiledCapture ? studioBg3dTilePipelineId(captureQuality.maxRenderPixels) : STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1,
        pngEncodingId: planningAdapter.createTiledCapture ? STUDIO_BG3D_TILED_PNG_PROFILE : STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1,
        psdEncodingId: STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
      },
      shots: captureSpecs,
    },
    layeredPsd: shotBatchIncludeLayeredPsd,
    contactSheet: shotBatchIncludeContactSheet,
    exportHeight: shotBatchExportHeight,
  });
  if (!batchPlanResult.ok) throw new StudioBg3dShotBatchPlanError(batchPlanResult.subcode);
  const { plan: batchPlan } = batchPlanResult;
  assertStudioBg3dShotPsdCaptureSupported({
    includeLayeredPsd: batchPlan.includeLayeredPsd,
    shots: batchPlan.shots,
    needsTiles: (width, height) => studioBg3dBatchNeedsTiles(planningAdapter, width * height, captureQuality.maxRenderPixels, false),
  });
  return batchPlan;
}
