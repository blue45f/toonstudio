import { flushSync } from "react-dom";
import { captureStudioBg3dFramedBatchShot } from "./studio-bg3d-framed-batch-capture";
import { markedFramingOverviewLayout } from "./studio-stage-framing-export";
import {
  creditedStageShotArchivePngs, creditedStageShotArchivePsds, creditedStageShotFile, stageShotFileReceipt, stageShotPsdHeight,
  type StageShotFileAction, type StageShotFileFormat, type StageShotFileReceipt,
} from "./studio-stage-shot-file";
import { STUDIO_BG3D_SHOT_FRAMING_PROFILE, STUDIO_STAGE_SHOT_FRAMING_PROFILE } from "./studio-bg3d-shot-framing-contract";
import { createStudioBg3dShotBatchSceneOwner, type StudioBg3dShotBatchSceneOwnerPorts } from "./studio-bg3d-shot-batch-scene-owner";
import type { CaptureState } from "./StudioBackground3DTypes";

import { cloneBgCustomModelInstances, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { clonePrimitives, type BgPrimitive } from "../studio-background-3d-primitives";

import { applyStudioBg3dViewportAfterTransition, type BgViewportApi } from "./studio-bg3d-camera-application";
import {
  createStudioBg3dCaptureBackgroundSnapshot,
  studioBg3dCaptureBackgroundRequestFromSnapshot,
  type StudioBg3dCaptureBackgroundSnapshot,
} from "./studio-bg3d-capture-background";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import {
  resolveStudioBg3dDeviceQuality,
  type StudioBg3dDeviceSignals,
} from "./studio-bg3d-device-quality";
import {
  acquireStudioBg3dCaptureAdapterAfterViewTransition,
  captureStudioBg3dRaster,
  getStudioBg3dCaptureSourceSize,
  SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE,
  waitForStudioBg3dPaintFrame,
} from "./studio-bg3d-editor-derivations";
import { resolveStudioBg3dShotCaptureSize } from "./studio-bg3d-lt-capture-size";
import {
  applyStudioBg3dShot,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION } from "./studio-bg3d-shot-batch-limits";
import { loadStudioBg3dShotBatchRuntime } from "./studio-bg3d-shot-batch-runtime-loader";
import { assertStudioBg3dShotPsdCaptureSupported, assertStudioBg3dShotRequestedOutput } from "./studio-bg3d-shot-output-contract";
import {
  freezeStudioBg3dShotAnimationsForBatch,
  projectStudioBg3dShotVisibilityToRuntime,
} from "./studio-bg3d-shot-runtime";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import {
  studioBg3dCapturedCharacterDigest,
  type StudioBg3dSharedCharacterCaptureAuthorityLease,
  type StudioBg3dSharedCharacterCaptureAuthorityLeaseResult,
  type StudioBg3dSharedCharacterCaptureAuthorityVerificationResult,
} from "./studio-bg3d-shared-character-capture-authority";
import type {
  StudioBg3dShotBatchBuildOptions,
  StudioBg3dShotBatchContactSheet,
  StudioBg3dShotBatchContactSheetFallback,
} from "./studio-bg3d-shot-batch";
import { studioBg3dShotBatchNeedsDepth, type StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import type {
  StudioBg3dShotBatchCaptureSpecInput,
  StudioBg3dShotBatchPlan,
  StudioBg3dShotBatchRecoveryScope,
} from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dShotBatchFailureCode } from "./studio-bg3d-shot-batch-queue";
import type {
  StudioBg3dShotBatchRecoverySession,
  StudioBg3dShotBatchRecoveryStore,
  StudioBg3dShotBatchRunToken,
} from "./studio-bg3d-shot-batch-recovery-store";
import type { StudioBg3dShotBatchRuntime } from "./studio-bg3d-shot-batch-runtime-loader";
import type { StudioBg3dShotContactSheetImage } from "./studio-bg3d-shot-contact-sheet-contract";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { resolveBg3dShotBatchPublicPlanErrorFromCause } from "../status-i18n/studio-producer-error-i18n";
import { resolveStudioBg3dShotBatchPlanErrorFromCause } from "../status-i18n/studio-producer-error-i18n-bg3d-measure";
import { describeShotBatchRecovery } from "./studio-bg3d-shot-batch-recovery-notice";
import { resolveStudioBg3dShotBatchRecoveryErrorFromCause } from "../status-i18n/studio-producer-error-i18n-shot-batch-recovery";
import { StudioBg3dShotBatchPlanError } from "./studio-bg3d-shot-batch-plan-error";
import { resolveBg3dShotBatchArchiveErrorFromCause } from "../status-i18n/studio-producer-error-i18n-bg3d-shot-batch-archive";

/** 표시한 구도의 별도 렌더 타깃을 사용할 때만 편집 화면 갱신을 잠시 멈춘다. */
export interface StudioBg3dShotBatchProgress {
  readonly markedFraming?: boolean;
  readonly viewportAspectRatio?: number | null;
  readonly sceneFile?: StageShotFileAction;
  readonly stage: "render" | "contact" | "archive";
  readonly completed: number;
  readonly total: number;
  readonly label: string;
}

/** Resumable-batch summary the editor renders once artifacts survive in a recovery store. */
export interface StudioBg3dShotBatchRecoverySummary {
  readonly completedShots: number;
  readonly totalShots: number;
  readonly mode: "durable" | "memory";
  readonly downloadRequested?: boolean;
  readonly sceneFile?: StageShotFileReceipt;
  readonly contactSheet?: "included" | StudioBg3dShotBatchContactSheetFallback;
  readonly degradedReason?: StudioBg3dShotBatchRecoverySession["degradedReason"];
}

/** 실행 시점의 편집 상태와 복구 저장소를 공유하기 위한 내보내기 컨텍스트. */
export interface StudioBg3dShotBatchExportRunContext extends StudioBg3dShotBatchSceneOwnerPorts {
  readonly captureRef: { readonly current: { readonly adapter: StudioBg3dCaptureAdapter | null; readonly camera?: CaptureState["camera"] } };
  readonly shotBatchRecoveryRef: RefObject<StudioBg3dShotBatchRecoverySession | null>;
  readonly shotBatchRecoveryScopeRef: RefObject<{
    readonly controller: AbortController;
    readonly scope: StudioBg3dShotBatchRecoveryScope;
  } | null>;
  readonly shotBatchRecoveryStoreRef: RefObject<StudioBg3dShotBatchRecoveryStore | null>;
  readonly customModels: BgCustomModelInstance[];
  readonly deviceSignals: StudioBg3dDeviceSignals; readonly recoveryCeiling?: boolean;
  readonly lineArtPreview: boolean;
  readonly primitives: BgPrimitive[];
  readonly recoveryScope: StudioBg3dShotBatchRecoveryScope | null;
  readonly sceneBaseDocument: StudioBg3dSceneDocument;
  readonly selectedShotBatchPasses: readonly StudioBg3dShotBatchPass[];
  readonly shotBatchBlockedReason: string | null;
  readonly shotBatchExportHeight: "per-shot" | number;
  readonly shotBatchIncludeContactSheet: boolean;
  readonly shotBatchIncludeLayeredPsd: boolean;
  readonly shotBatchSelectedIds: readonly string[];
  readonly markedFramingExport?: boolean;
  readonly currentSceneFile?: StageShotFileFormat;
  readonly sceneFileCancelled?: () => boolean;
  readonly setCaptureBackgroundSnapshot: Dispatch<SetStateAction<StudioBg3dCaptureBackgroundSnapshot | null>>;
  readonly setCustomModels: (value: BgCustomModelInstance[]) => void;
  readonly setError: (value: string | null) => void;
  readonly setIsCapturing: (value: boolean) => void;
  readonly setLineArtPreview: (value: boolean) => void;
  readonly setPrimitives: (value: BgPrimitive[]) => void;
  readonly setSceneBaseDocument: (value: StudioBg3dSceneDocument) => void;
  readonly setShotBatchProgress: (value: StudioBg3dShotBatchProgress | null) => void;
  readonly setShotBatchRecoverySummary: (
    value: StudioBg3dShotBatchRecoverySummary | null,
  ) => void;
  readonly acquireSharedCharacterCaptureAuthority: () =>
    StudioBg3dSharedCharacterCaptureAuthorityLeaseResult | null;
  readonly readCurrentCanonicalSceneForShot: () => StudioBg3dSceneDocument | null;
  readonly validateRecoveryAccess: (
    scope: StudioBg3dShotBatchRecoveryScope,
    signal: AbortSignal,
  ) => Promise<boolean>;
  readonly verifySharedCharacterCaptureAuthority: (
    lease: StudioBg3dSharedCharacterCaptureAuthorityLease,
    checkpoint: "raster" | "receipt",
  ) => StudioBg3dSharedCharacterCaptureAuthorityVerificationResult | null;
}
const STUDIO_BG3D_SHOT_CONTACT_SHEET_PASS_PRIORITY: readonly StudioBg3dShotBatchPass[] = [
  "lt-composite", "beauty", "color", "tone", "main-line", "texture-line", "depth",
];
/** 사용자가 내보내기를 누른 시점에 컷 범위를 확정해 렌더링, 복구, 압축 순서로 진행한다. */
export function createStudioBg3dShotBatchExportRunner(
  ctx: StudioBg3dShotBatchExportRunContext,
): () => Promise<void> {
  const {
    acquireSharedCharacterCaptureAuthority,
    captureInFlightRef,
    captureRef,
    componentActiveRef,
    customModels,
    deviceSignals,
    lineArtPreview,
    pendingInitialCameraRef,
    primitives,
    readCurrentCanonicalSceneForShot,
    recoveryScope,
    sceneBaseDocument,
    selectedShotBatchPasses,
    setCaptureBackgroundSnapshot,
    setCustomModels,
    setError,
    setIsCapturing,
    setLineArtPreview,
    setPrimitives,
    setSceneBaseDocument,
    setShotBatchProgress: writeShotBatchProgress,
    setShotBatchRecoverySummary,
    shotBatchAbortRef,
    shotBatchAuthorizationEpochRef,
    shotBatchBlockedReason,
    shotBatchIncludeContactSheet,
    shotBatchIncludeLayeredPsd,
    shotBatchRecoveryRef,
    shotBatchRecoveryScopeRef,
    shotBatchRecoveryStoreRef,
    shotBatchSelectedIds,
    validateRecoveryAccess,
    verifySharedCharacterCaptureAuthority,
    viewportApiRef,
  } = ctx;
  async function exportSavedShotsAsZip() {
    if (captureInFlightRef.current) {
      setError(frozenStatus6Text("studio.frozenStatus6.shotBatch.captureBusy", "다른 3D 캡처가 진행 중이에요. 완료하거나 취소한 뒤 컷 배치 출력을 다시 실행해 주세요."));
      return;
    }
    if (shotBatchBlockedReason) {
      setError(shotBatchBlockedReason);
      return;
    }
    // Export is read-only. Keep the persisted scene document distinct from the live Orbit view
    // that `readCurrentCanonicalSceneForShot` temporarily samples for validation.
    const originalSceneBaseDocument = sceneBaseDocument;
    const originalViewportApi = viewportApiRef.current;
    const originalLiveView = originalViewportApi?.readView() ?? sceneBaseDocument.camera;
    const currentDocument = readCurrentCanonicalSceneForShot();
    const shots = currentDocument?.shots ?? [];
    if (!currentDocument) return;
    if (shots.length === 0) {
      setError(frozenStatus6Text("studio.frozenStatus6.shotBatch.recordShotsFirst", "일괄 렌더할 컷을 먼저 기록해 주세요."));
      return;
    }
    const batchSourceRevision = serializeStudioBg3dSceneDocument(currentDocument);
    if (!batchSourceRevision) {
      setError(frozenStatus6Text("studio.frozenStatus6.shotBatch.revisionPinFailed", "컷 배치 장면 revision을 안전하게 고정하지 못했어요."));
      return;
    }
    if (!recoveryScope) {
      setError(frozenStatus6Text("studio.frozenStatus6.shotBatch.recoveryScopePreparing", "컷 배치 복구 범위를 준비하는 중이에요. 잠시 후 다시 실행해 주세요."));
      return;
    }
    if (!captureRef.current.adapter || !originalViewportApi) {
      setError(frozenStatus6Text("studio.frozenStatus6.shotBatch.viewportNotReady", "컷을 렌더할 3D 뷰포트가 아직 준비되지 않았어요."));
      return;
    }
    const sharedCharacterAuthorityResult = acquireSharedCharacterCaptureAuthority();
    if (!sharedCharacterAuthorityResult?.ok) {
      setError(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
      return;
    }
    const sharedCharacterAuthorityLease = sharedCharacterAuthorityResult.lease;
    const isCastCurrent = () => verifySharedCharacterCaptureAuthority(sharedCharacterAuthorityLease, "receipt")?.ok === true;
    const assertCastCurrent = () => {
      if (!isCastCurrent()) throw new Error(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
    };
    shotBatchAbortRef.current?.abort();
    const controller = new AbortController();
    shotBatchAuthorizationEpochRef.current += 1;
    const authorizationEpoch = shotBatchAuthorizationEpochRef.current;
    const ownership = createStudioBg3dShotBatchSceneOwner(ctx, controller, authorizationEpoch);
    if (!ownership) { setError("현재 편집 세션을 확인한 뒤 컷 배치를 다시 실행해 주세요."); return; }
    const setShotBatchProgress = (value: StudioBg3dShotBatchProgress | null) => {
      if (!ownership.isSceneCurrent()) return;
      writeShotBatchProgress(value && ctx.markedFramingExport ? {
        ...value, markedFraming: true, viewportAspectRatio: originalSceneBaseDocument.output.exportAspectRatio ?? null,
      } : value);
    };
    let ownedBackground: StudioBg3dCaptureBackgroundSnapshot | null = null;
    shotBatchAbortRef.current = controller;
    shotBatchRecoveryScopeRef.current = { controller, scope: recoveryScope };
    captureInFlightRef.current = true;
    flushSync(() => {
      setShotBatchProgress({
        stage: "render",
        completed: 0,
        total: shotBatchSelectedIds.length,
        label: frozenStatus6Text("studio.frozenStatus6.shotBatch.runtimeLoading", "컷 출력 런타임 불러오는 중"),
      });
      setIsCapturing(true);
      setError(null);
    });
    const finishOwnedShotBatch = (message?: string, restoreFailed = false) => {
      ownership.releaseControls((canPublish) => {
        flushSync(() => {
          if (ownedBackground) {
            const capturedBackground = ownedBackground;
            setCaptureBackgroundSnapshot(current => current === capturedBackground ? null : current);
          }
          if (canPublish || (ctx.currentSceneFile && ownership.isSceneCurrent())) setLineArtPreview(lineArtPreview);
          setIsCapturing(false); writeShotBatchProgress(null);
          if (canPublish && message && (restoreFailed || !ctx.sceneFileCancelled?.())) setError(message);
        });
      });
      if (shotBatchRecoveryScopeRef.current?.controller === controller) {
        shotBatchRecoveryScopeRef.current = null;
      }
    };
    let shotBatchRuntime: StudioBg3dShotBatchRuntime;
    try {
      shotBatchRuntime = await loadStudioBg3dShotBatchRuntime(controller.signal);
    } catch (cause) {
      finishOwnedShotBatch(
        cause instanceof Error && cause.name === "AbortError"
          ? frozenStatus6Text("studio.frozenStatus6.shotBatch.aborted", "컷 일괄 렌더를 중단했어요.")
          : "컷 일괄 출력 런타임을 불러오지 못했어요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
      );
      return;
    }
    if (!componentActiveRef.current || controller.signal.aborted) {
      finishOwnedShotBatch(frozenStatus6Text("studio.frozenStatus6.shotBatch.aborted", "컷 일괄 렌더를 중단했어요."));
      return;
    }
    if (!ownership.isCurrent()) { finishOwnedShotBatch(); return; }
    const {
      STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1,
      STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1,
      STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES,
      STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1,
      STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
      STUDIO_BG3D_SHOT_BATCH_RECOVERY_AUTHORIZATION_RECEIPT_MAX_TTL_MS,
      StudioBg3dShotBatchRecoveryError,
      buildStudioBg3dShotArtifacts,
      studioBg3dBatchOutputPixelBudget, studioBg3dBatchNeedsTiles,
      studioBg3dTilePipelineId, STUDIO_BG3D_TILED_PNG_PROFILE,
      buildStudioBg3dShotBatchArchiveInWorker,
      buildStudioBg3dShotContactSheetsInWorker,
      commitStudioBg3dShotBatchDownload,
      createStudioBg3dShotBatchPlan,
      createStudioBg3dShotBatchRecoveryStore,
      projectStudioBg3dShotBatchPlanForPublicArchive,
      studioBg3dShotBatchQueueCompletedCount,
      waitForStudioBg3dBatchDocumentVisible,
    } = shotBatchRuntime;
    let shotBatchRecoveryStore: StudioBg3dShotBatchRecoveryStore;
    let originalPrimitives: BgPrimitive[];
    let originalCustomModels: BgCustomModelInstance[];
    try {
      shotBatchRecoveryStore = shotBatchRecoveryStoreRef.current ??
        createStudioBg3dShotBatchRecoveryStore();
      shotBatchRecoveryStoreRef.current = shotBatchRecoveryStore;
      originalPrimitives = clonePrimitives(primitives);
      originalCustomModels = cloneBgCustomModelInstances(customModels);
    } catch (cause) {
      finishOwnedShotBatch(
        cause instanceof Error && cause.message.trim().length > 0
          ? `컷 일괄 출력 런타임을 초기화하지 못했어요. ${cause.message}`
          : "컷 일괄 출력 런타임을 초기화하지 못했어요.",
      );
      return;
    }
    let recoveryAccessRevoked = false;
    const assertRecoveryAccess = async () => {
      ownership.assertCurrent();
      let allowed = false;
      try {
        allowed = await validateRecoveryAccess(recoveryScope, controller.signal);
      } catch {
        if (controller.signal.aborted) {
          throw Object.assign(new Error("취소됨"), { name: "AbortError" });
        }
      }
      ownership.assertCurrent();
      if (allowed) return assertCastCurrent();
      if (!controller.signal.aborted) recoveryAccessRevoked = true;
      controller.abort();
      throw Object.assign(new Error("컷 배치 복구 접근 권한이 변경됐어요."), {
        name: "AbortError",
      });
    };
    flushSync(() => {
      setShotBatchProgress({
        stage: "render",
        completed: 0,
        total: shotBatchSelectedIds.length,
        label: "결정적 컷 계획 준비",
      });
      setLineArtPreview(false);
    });

    let batchPlan: StudioBg3dShotBatchPlan;
    let recoverySession: StudioBg3dShotBatchRecoverySession;
    let provisionalRecoverySession: StudioBg3dShotBatchRecoverySession | null = null;
    let planningViewportApi: BgViewportApi;
    try {
      await assertRecoveryAccess();
      ownership.beginViewTransition();
      const transitionedViewport = await applyStudioBg3dViewportAfterTransition({
        view: originalLiveView,
        previousApi: originalViewportApi,
        requireReplacement: false,
        readApi: () => viewportApiRef.current,
        isActive: () => ownership.isSceneCurrent() && !controller.signal.aborted,
        waitForPaintFrame: waitForStudioBg3dPaintFrame,
        signal: controller.signal,
        timeoutMs: 15_000,
      });
      if (!transitionedViewport) throw new Error("컷 계획용 단일 viewport를 준비하지 못했어요.");
      planningViewportApi = transitionedViewport;
      const planningAdapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
        isActive: () => ownership.isSceneCurrent() && !controller.signal.aborted,
        readAdapter: () => captureRef.current.adapter,
        waitForPaintFrame: waitForStudioBg3dPaintFrame,
        signal: controller.signal,
        timeoutMs: 15_000,
      });
      if (!planningAdapter) throw new Error("컷 계획용 3D 캡처 adapter를 준비하지 못했어요.");
      const sourceSize = await getStudioBg3dCaptureSourceSize(planningAdapter);
      ownership.rememberView(planningViewportApi);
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
          exportAspectRatio: applied.output.exportAspectRatio,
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
            framingProfileId: ctx.markedFramingExport && !ctx.currentSceneFile
              ? STUDIO_STAGE_SHOT_FRAMING_PROFILE : STUDIO_BG3D_SHOT_FRAMING_PROFILE,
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
      batchPlan = batchPlanResult.plan;
      assertStudioBg3dShotPsdCaptureSupported({
        includeLayeredPsd: batchPlan.includeLayeredPsd,
        shots: batchPlan.shots,
        needsTiles: (width, height) => studioBg3dBatchNeedsTiles(planningAdapter, width * height, captureQuality.maxRenderPixels, false),
      });
      await assertRecoveryAccess();
      recoverySession = await shotBatchRecoveryStore.acquire(batchPlan, batchSourceRevision, { signal: controller.signal });
      provisionalRecoverySession = recoverySession;
      await assertRecoveryAccess();
      if (recoverySession.plan.resumeKey !== batchPlan.resumeKey || recoverySession.plan.characterDigest !== batchPlan.characterDigest) {
        throw new StudioBg3dShotBatchRecoveryError("corrupt", "corrupt.planDigestCorrupt");
      }
      shotBatchRecoveryRef.current = recoverySession;
    } catch (cause) {
      if (provisionalRecoverySession) {
        await shotBatchRecoveryStore.release(provisionalRecoverySession);
        if (shotBatchRecoveryRef.current === provisionalRecoverySession) {
          shotBatchRecoveryRef.current = null;
        }
      }
      await ownership.restore({ writeScene: () => {}, view: originalLiveView, waitForPaintFrame: waitForStudioBg3dPaintFrame });
      finishOwnedShotBatch(resolveStudioBg3dShotBatchPlanErrorFromCause(cause) ?? resolveStudioBg3dShotBatchRecoveryErrorFromCause(cause) ?? (cause instanceof StudioBg3dShotBatchRecoveryError ? cause.message
            : cause instanceof Error && cause.name === "AbortError"
              ? recoveryAccessRevoked ? frozenStatus6Text("studio.frozenStatus6.shotBatch.accessChangedAbort", "작품 열람 권한 또는 저장 대상이 변경되어 컷 일괄 렌더를 안전하게 중단했어요.") : frozenStatus6Text("studio.frozenStatus6.shotBatch.aborted", "컷 일괄 렌더를 중단했어요.")
              : cause instanceof Error ? cause.message : frozenStatus6Text("studio.frozenStatus6.shotBatch.planFailed", "결정적 컷 계획을 만들지 못했어요.")));
      return;
    }
    const initiallyCompletedShots = studioBg3dShotBatchQueueCompletedCount(recoverySession.queue);
    setShotBatchRecoverySummary(initiallyCompletedShots > 0
      ? {
          completedShots: initiallyCompletedShots,
          totalShots: batchPlan.shots.length,
          mode: recoverySession.mode,
        }
      : null);
    setShotBatchProgress({
      stage: "render",
      completed: initiallyCompletedShots,
      total: batchPlan.shots.length,
      label: initiallyCompletedShots > 0 ? "완료한 컷 불러오기" : "컷 렌더 준비",
    });

    const images = [...recoverySession.images];
    const skippedArtifacts = [...recoverySession.skippedArtifacts];
    const layeredPsds = [...recoverySession.layeredPsds];
    const psdFallbacks = [...recoverySession.psdFallbacks];
    let accumulatedArtifactBytes =
      images.reduce((total, image) => total + image.png.size, 0) +
      layeredPsds.reduce((total, artifact) => total + artifact.psd.size, 0);
    let activeRunToken: StudioBg3dShotBatchRunToken | null = null;
    let renderedProjection = originalLiveView.projection;
    let renderedViewportApi = planningViewportApi;
    try {
      for (let index = 0; index < batchPlan.shots.length; index += 1) {
        if (controller.signal.aborted) throw Object.assign(new Error("취소됨"), { name: "AbortError" });
        const shot = batchPlan.shots[index];
        if (!shot) throw new Error("컷 순서를 읽지 못했어요.");
        const queueItem = recoverySession.queue.items[index];
        if (queueItem?.status === "succeeded") continue;
        if (document.visibilityState === "hidden") {
          setShotBatchProgress({
            stage: "render",
            completed: studioBg3dShotBatchQueueCompletedCount(recoverySession.queue),
            total: batchPlan.shots.length,
            label: "탭이 다시 표시되기를 기다리는 중",
          });
        }
        await waitForStudioBg3dBatchDocumentVisible(document, controller.signal);
        await assertRecoveryAccess();
        activeRunToken = await shotBatchRecoveryStore.startShot(recoverySession, shot.shotId);
        ownership.assertCurrent();
        const appliedShot = applyStudioBg3dShot(currentDocument, shot.shotId);
        const applied = appliedShot
          ? freezeStudioBg3dShotAnimationsForBatch(appliedShot)
          : null;
        const projected = applied
          ? projectStudioBg3dShotVisibilityToRuntime(
              originalPrimitives,
              originalCustomModels,
              applied,
            )
          : null;
        if (!applied || !projected) throw new Error("컷 장면을 렌더 상태로 복원하지 못했어요.");
        const backgroundSnapshot = createStudioBg3dCaptureBackgroundSnapshot({
          background: applied.background,
          transparent: applied.output.transparentBackground,
        });
        const plannedBackground = studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot);
        if (
          plannedBackground.color.toLowerCase() !== shot.capture.background.color.toLowerCase() ||
          plannedBackground.alpha !== shot.capture.background.alpha
        ) {
          throw new Error("컷 배경이 동결된 캡처 계획과 달라졌어요.");
        }
        const appliedCaptureQuality = resolveStudioBg3dDeviceQuality({
          document: applied,
          mode: "capture",
          signals: deviceSignals, recoveryCeiling: ctx.recoveryCeiling,
        });
        const expectedEnvironmentFingerprint = createStudioBg3dCaptureDocumentEnvironmentFingerprint(applied, appliedCaptureQuality.profile);
        if (!captureRef.current.adapter || appliedCaptureQuality.profile !== batchPlan.captureOwner.deviceProfile ||
          studioBg3dBatchOutputPixelBudget(captureRef.current.adapter!, appliedCaptureQuality.maxRenderPixels) !==
            batchPlan.captureOwner.maxPixels ||
          appliedCaptureQuality.textureScale !== batchPlan.captureOwner.textureScale ||
          appliedCaptureQuality.lodBias !== batchPlan.captureOwner.lodBias ||
          appliedCaptureQuality.shadows !== shot.capture.shadows ||
          appliedCaptureQuality.shadowMapSize !== shot.capture.shadowMapSize) {
          throw new Error("컷별 렌더 품질이 동결된 캡처 계획과 달라졌어요.");
        }
        const previousViewportApi = renderedViewportApi;
        const projectionChanged = renderedProjection !== applied.camera.projection;
        flushSync(() => {
          if (ctx.currentSceneFile) ownership.beginViewTransition();
          else ownership.applyScene(() => {
            setPrimitives(projected.primitives); setCustomModels(projected.customModels); setSceneBaseDocument(applied);
          });
          ownedBackground = backgroundSnapshot; setCaptureBackgroundSnapshot(backgroundSnapshot);
          setShotBatchProgress({
            stage: "render",
            completed: index,
            total: batchPlan.shots.length,
            label: shot.shotName,
          });
        });
        const appliedViewportApi = await applyStudioBg3dViewportAfterTransition({
          view: applied.camera,
          previousApi: previousViewportApi,
          requireReplacement: projectionChanged,
          readApi: () => viewportApiRef.current,
          isActive: () => ownership.isSceneCurrent() && !controller.signal.aborted,
          waitForPaintFrame: waitForStudioBg3dPaintFrame,
          signal: controller.signal,
          timeoutMs: 15_000,
        });
        if (!appliedViewportApi) {
          throw new Error("컷 카메라를 새 viewport에 안전하게 복원하지 못했어요.");
        }
        ownership.rememberView(appliedViewportApi);
        pendingInitialCameraRef.current = null;
        renderedViewportApi = appliedViewportApi;
        renderedProjection = applied.camera.projection;

        let captured: Awaited<ReturnType<typeof captureStudioBg3dRaster>> | null = null;
        let tiledArtifacts: Awaited<ReturnType<StudioBg3dShotBatchRuntime["buildStudioBg3dTiledShotArtifacts"]>> | null = null;
        while (!captured && !tiledArtifacts) {
          if (document.visibilityState === "hidden") {
            setShotBatchProgress({
              stage: "render",
              completed: studioBg3dShotBatchQueueCompletedCount(recoverySession.queue),
              total: batchPlan.shots.length,
              label: `${shot.shotName} · 표시 상태 대기`,
            });
          }
          await waitForStudioBg3dBatchDocumentVisible(document, controller.signal);
          try {
            const captureAdapter = await acquireStudioBg3dCaptureAdapterAfterViewTransition({
              isActive: () => ownership.isSceneCurrent() && !controller.signal.aborted,
              readAdapter: () => captureRef.current.adapter,
              waitForPaintFrame: waitForStudioBg3dPaintFrame,
              signal: controller.signal,
              timeoutMs: 15_000,
            });
            if (!captureAdapter || controller.signal.aborted) {
              throw Object.assign(new Error("취소됨"), { name: "AbortError" });
            }
            const sourceSize = await getStudioBg3dCaptureSourceSize(captureAdapter);
            ownership.assertCurrent();
            const captureOwnerMismatches = [
              captureAdapter.backend === batchPlan.captureOwner.backend
                ? null
                : `backend ${captureAdapter.backend}`,
              captureAdapter.engineId === batchPlan.captureOwner.engineId
                ? null
                : `engine ${captureAdapter.engineId}`,
              captureAdapter.engineVersion === batchPlan.captureOwner.engineRevision
                ? null
                : `engine revision ${captureAdapter.engineVersion}`,
              captureAdapter.implementationRevision ===
                  batchPlan.captureOwner.implementationRevision
                ? null
                : `adapter revision ${captureAdapter.implementationRevision}`,
              captureAdapter.graphicsApi === batchPlan.captureOwner.graphicsApi
                ? null
                : `graphics API ${captureAdapter.graphicsApi}`,
              captureAdapter.profileId === batchPlan.captureOwner.profileId
                ? null
                : `profile ${captureAdapter.profileId}`,
              sourceSize.width === batchPlan.captureOwner.sourceWidth &&
                  sourceSize.height === batchPlan.captureOwner.sourceHeight
                ? null
                : `viewport ${sourceSize.width}×${sourceSize.height} ` +
                  `(plan ${batchPlan.captureOwner.sourceWidth}×${batchPlan.captureOwner.sourceHeight})`,
            ].filter((value): value is string => value !== null);
            if (captureOwnerMismatches.length > 0) {
              throw new Error(
                `3D 캡처 소유자가 동결된 컷 계획과 달라졌어요: ${captureOwnerMismatches.join(", ")}.`,
              );
            }
            const rasterAuthority = verifySharedCharacterCaptureAuthority(
              sharedCharacterAuthorityLease,
              "raster",
            );
            if (!rasterAuthority?.ok) throw new Error(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
            const framed = await captureStudioBg3dFramedBatchShot({
              runtime: shotBatchRuntime, adapter: captureAdapter,
              camera: captureRef.current.adapter === captureAdapter ? captureRef.current.camera ?? null : null,
              owner: batchPlan.captureOwner, shot, output: applied.output, maxRenderPixels: appliedCaptureQuality.maxRenderPixels,
              passes: batchPlan.passes, includeLayeredPsd: shotBatchIncludeLayeredPsd,
              committedArtifactBytes: accumulatedArtifactBytes, signal: controller.signal, expectedEnvironmentFingerprint,
                assertCurrent: async () => {
                  await waitForStudioBg3dBatchDocumentVisible(document, controller.signal);
                  ownership.assertSceneCurrent();
                  if (!componentActiveRef.current || controller.signal.aborted || captureRef.current.adapter !== captureAdapter
                    || viewportApiRef.current !== appliedViewportApi || shotBatchAbortRef.current !== controller
                    || shotBatchAuthorizationEpochRef.current !== authorizationEpoch) throw Object.assign(new Error("Tiled capture owner changed."), { name: "AbortError" });
                  const currentSize = await getStudioBg3dCaptureSourceSize(captureAdapter);
                  ownership.assertSceneCurrent();
                  if (!componentActiveRef.current || controller.signal.aborted || captureRef.current.adapter !== captureAdapter
                    || viewportApiRef.current !== appliedViewportApi || shotBatchAbortRef.current !== controller
                    || shotBatchAuthorizationEpochRef.current !== authorizationEpoch) throw Object.assign(new Error("Tiled capture owner changed during source-size validation."), { name: "AbortError" });
                  if (currentSize.width !== batchPlan.captureOwner.sourceWidth || currentSize.height !== batchPlan.captureOwner.sourceHeight) throw new Error(`The output viewport changed during tiled capture: ${currentSize.width}x${currentSize.height} vs frozen ${batchPlan.captureOwner.sourceWidth}x${batchPlan.captureOwner.sourceHeight}.`);
                  if (!verifySharedCharacterCaptureAuthority(sharedCharacterAuthorityLease, "raster")?.ok) throw new Error(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
                },
              onProgress: (completed, total) => setShotBatchProgress({ stage: "render", completed: index,
                total: batchPlan.shots.length, label: `${shot.shotName} · 타일 ${completed}/${total}` }),
            });
            ownership.assertCurrent();
            captured = framed.captured; tiledArtifacts = framed.tiledArtifacts;
          } catch (cause) {
            if (
              cause instanceof Error &&
              cause.name === "TimeoutError" &&
              document.visibilityState === "hidden"
            ) {
              continue;
            }
            throw cause;
          }
        }
        if (controller.signal.aborted) throw Object.assign(new Error("취소됨"), { name: "AbortError" });
        const receiptAuthority = verifySharedCharacterCaptureAuthority(
          sharedCharacterAuthorityLease,
          "receipt",
        );
        if (!receiptAuthority?.ok) throw new Error(SHARED_CHARACTER_CAPTURE_AUTHORITY_ERROR_MESSAGE);
        const shotArtifacts = tiledArtifacts ?? await buildStudioBg3dShotArtifacts({
          shot,
          captured: captured!,
          settings: {
            line: applied.output.line,
            tone: applied.output.tone,
          },
          passes: batchPlan.passes,
          includeLayeredPsd: shotBatchIncludeLayeredPsd,
          committedArtifactBytes: accumulatedArtifactBytes,
          signal: controller.signal,
        });
        ownership.assertCurrent();
        if (!activeRunToken) throw new Error("컷 배치 실행 토큰을 읽지 못했어요.");
        assertStudioBg3dShotRequestedOutput({
          includeLayeredPsd: batchPlan.includeLayeredPsd,
          shots: [shot],
          layeredPsds: shotArtifacts.layeredPsds,
          psdFallbacks: shotArtifacts.psdFallbacks,
        });
        await assertRecoveryAccess();
        assertStudioBg3dCaptureEnvironmentCurrent(shotArtifacts, expectedEnvironmentFingerprint);
        await shotBatchRecoveryStore.completeShot(recoverySession, activeRunToken, {
          images: shotArtifacts.images,
          skippedArtifacts: shotArtifacts.skippedArtifacts,
          layeredPsds: shotArtifacts.layeredPsds,
          psdFallbacks: shotArtifacts.psdFallbacks,
        }, {
          signal: controller.signal,
          authorizeBeforeCommit: async () => {
            await assertRecoveryAccess();
            assertStudioBg3dCaptureEnvironmentCurrent(shotArtifacts, expectedEnvironmentFingerprint);
            const authorizedAt = Date.now();
            return {
              authorizedAt,
              expiresAt: authorizedAt +
                STUDIO_BG3D_SHOT_BATCH_RECOVERY_AUTHORIZATION_RECEIPT_MAX_TTL_MS,
              isLocallyCurrent: () => {
                assertStudioBg3dCaptureEnvironmentCurrent(shotArtifacts, expectedEnvironmentFingerprint);
                return ownership.isCurrent() && componentActiveRef.current && !controller.signal.aborted &&
                  shotBatchAbortRef.current === controller &&
                  shotBatchAuthorizationEpochRef.current === authorizationEpoch && isCastCurrent();
              },
            };
          },
        });
        ownership.assertCurrent();
        images.push(...shotArtifacts.images);
        skippedArtifacts.push(...shotArtifacts.skippedArtifacts);
        layeredPsds.push(...shotArtifacts.layeredPsds);
        psdFallbacks.push(...shotArtifacts.psdFallbacks);
        accumulatedArtifactBytes += shotArtifacts.artifactBytes;
        activeRunToken = null;
        const completedShots = studioBg3dShotBatchQueueCompletedCount(recoverySession.queue);
        setShotBatchRecoverySummary({
          completedShots,
          totalShots: batchPlan.shots.length,
          mode: recoverySession.mode,
        });
        setShotBatchProgress({
          stage: "render",
          completed: completedShots,
          total: batchPlan.shots.length,
          label: shot.shotName,
        });
      }
      await assertRecoveryAccess();
      if (images.length === 0) {
        throw new Error("모든 컷에서 선택한 패스가 꺼져 있어요. 출력할 패스를 확인해 주세요.");
      }
      const requestedOutput = {
        includeLayeredPsd: batchPlan.includeLayeredPsd,
        shots: batchPlan.shots,
        layeredPsds,
        psdFallbacks,
      };
      assertStudioBg3dShotRequestedOutput(requestedOutput);
      let contactSheets: StudioBg3dShotBatchContactSheet[] = [];
      let contactSheetFallback: StudioBg3dShotBatchContactSheetFallback | undefined;
      if (batchPlan.includeContactSheet) {
        const imageByKey = new Map(images.map((image) => [
          `${image.shotId}:${image.pass ?? image.output ?? "beauty"}`,
          image,
        ] as const));
        const contactSources: StudioBg3dShotContactSheetImage[] = [];
        for (const shot of batchPlan.shots) {
          for (const pass of STUDIO_BG3D_SHOT_CONTACT_SHEET_PASS_PRIORITY) {
            const image = imageByKey.get(`${shot.shotId}:${pass}`);
            if (!image) continue;
            const { shotId, shotName, width, height, png } = image;
            contactSources.push({ shotId, shotName, width, height, png });
            break;
          }
        }
        if (contactSources.length !== batchPlan.shots.length) {
          contactSheetFallback = "source-unavailable";
        } else if (typeof Worker !== "function") {
          contactSheetFallback = "unavailable";
        } else {
          setShotBatchProgress({
            stage: "contact",
            completed: 0,
            total: contactSources.length,
            label: "콘택트 시트 준비",
          });
          try {
            const result = await buildStudioBg3dShotContactSheetsInWorker(
              contactSources,
              {
                layout: ctx.markedFramingExport ? markedFramingOverviewLayout(contactSources) : undefined,
                signal: controller.signal,
                timeoutMs: 120_000,
                onProgress: (progress) => setShotBatchProgress({
                  stage: "contact",
                  completed: progress.completedShots,
                  total: progress.totalShots,
                  label: `콘택트 시트 ${progress.completedSheets}/${progress.totalSheets}장`,
                }),
              },
            );
            const contactBytes = result.sheets.reduce((total, sheet) => total + sheet.png.size, 0);
            if (accumulatedArtifactBytes + contactBytes > STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES) {
              contactSheetFallback = "budget";
            } else {
              contactSheets = [...result.sheets];
              accumulatedArtifactBytes += contactBytes;
            }
          } catch (cause) {
            if (cause instanceof Error && cause.name === "AbortError") throw cause;
            contactSheetFallback = cause instanceof Error && cause.name === "NotSupportedError"
              ? "unavailable"
              : "worker-failed";
          }
        }
      }

      await assertRecoveryAccess();
      let file: { blob: Blob; name: string; credit?: string };
      if (ctx.currentSceneFile) {
        file = await creditedStageShotFile(ctx.currentSceneFile, images, layeredPsds, currentDocument);
      } else {
        const creditedImages = await creditedStageShotArchivePngs(images, currentDocument, controller.signal);
        const creditedContactSheets = await creditedStageShotArchivePngs(contactSheets, currentDocument, controller.signal);
        const creditedLayeredPsds = await creditedStageShotArchivePsds(layeredPsds, currentDocument, controller.signal);
        const archiveProgress = (completed: number, total: number) => setShotBatchProgress({ stage: "archive", completed, total, label: "ZIP 패키지 생성" });
        archiveProgress(0, creditedImages.length + creditedLayeredPsds.length + creditedContactSheets.length + 1);
        const archiveOptions: StudioBg3dShotBatchBuildOptions = {
          signal: controller.signal,
          manifest: {
            publicRenderPlan: await projectStudioBg3dShotBatchPlanForPublicArchive(batchPlan, {
              appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1,
              sourceRevision: batchSourceRevision,
            }),
            skippedArtifacts, psdFallbacks, ...(contactSheetFallback ? { contactSheetFallback } : {}),
          },
          layeredPsds: creditedLayeredPsds, contactSheets: creditedContactSheets,
          onProgress: progress => archiveProgress(progress.completedFiles, progress.totalFiles),
        };
        const archive = await buildStudioBg3dShotBatchArchiveInWorker(creditedImages, archiveOptions);
        file = { blob: archive, name: ctx.markedFramingExport
          ? `toonstudio-framing-${batchPlan.shots.length}.zip` : "toonstudio-3d-shot-passes.zip" };
      }
      ownership.assertCurrent();
      if (controller.signal.aborted) throw Object.assign(new Error("취소됨"), { name: "AbortError" });
      const downloadUrl = URL.createObjectURL(file.blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = downloadUrl;
        anchor.download = file.name;
        anchor.rel = "noopener";
        document.body.append(anchor);
        try {
          await commitStudioBg3dShotBatchDownload({
            requestedOutput,
            signal: controller.signal,
            isActive: ownership.isCurrent,
            assertAccess: assertRecoveryAccess,
            assertCastCurrent,
            markDownloadRequested: () =>
              shotBatchRecoveryStore.markDownloadRequested(recoverySession),
            download: () => anchor.click(),
          });
        } finally {
          anchor.remove();
        }
        if (ownership.isCurrent()) {
          setShotBatchRecoverySummary({
            completedShots: studioBg3dShotBatchQueueCompletedCount(recoverySession.queue),
            totalShots: batchPlan.shots.length,
            mode: recoverySession.mode,
            downloadRequested: true,
            // 캡처 크기는 기기 한도와 컷 비율에 따라 달라진다. 실제로 전달한 파일의 크기만 알린다.
            ...(ctx.currentSceneFile && images[0] ? { sceneFile: stageShotFileReceipt(file, images[0]) } : {}),
            contactSheet: contactSheets.length ? "included" : contactSheetFallback,
            degradedReason: recoverySession.degradedReason,
          });
        }
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1_000);
      }
    } catch (cause) {
      const aborted = cause instanceof Error && cause.name === "AbortError";
      const budgetExceeded = cause instanceof RangeError ||
        cause instanceof StudioBg3dShotBatchRecoveryError && cause.code === "budget-exceeded";
      let recoveryTransitionFailed = false;
      // Once the server or active document revokes access, do not persist even a queue reset. The
      // next authorized acquire already normalizes an interrupted `running` item to `pending`.
      if (activeRunToken && !recoveryAccessRevoked) {
        try {
          if (aborted) {
            await shotBatchRecoveryStore.resetInterrupted(recoverySession);
          } else {
            let failureCode: StudioBg3dShotBatchFailureCode = "unknown";
            if (document.visibilityState === "hidden") failureCode = "visibility-interrupted";
            else if (cause instanceof Error && cause.name === "TimeoutError") failureCode = "view-timeout";
            else if (budgetExceeded) failureCode = "artifact-budget-exceeded";
            else if (cause instanceof Error && cause.message.includes("복원")) {
              failureCode = "scene-restore-failed";
            } else if (cause instanceof Error && (cause.message.includes("PNG") || (cause instanceof StudioBg3dShotBatchRecoveryError && cause.subcode.toLowerCase().includes("png")))) {
              failureCode = "encode-failed";
            }
            await shotBatchRecoveryStore.failShot(recoverySession, activeRunToken, failureCode);
          }
        } catch {
          recoveryTransitionFailed = true;
        }
      }
      const completedShots = studioBg3dShotBatchQueueCompletedCount(recoverySession.queue);
      if (ownership.isCurrent()) {
        setShotBatchRecoverySummary(completedShots > 0 ? {
          completedShots, totalShots: batchPlan.shots.length,
          mode: recoverySession.mode, degradedReason: recoverySession.degradedReason,
        } : null);
      }
      if (ownership.isCurrent() && !ctx.sceneFileCancelled?.()) {
        const failureMessage = resolveBg3dShotBatchPublicPlanErrorFromCause(cause)
          ?? resolveBg3dShotBatchArchiveErrorFromCause(cause)
          ?? resolveStudioBg3dShotBatchRecoveryErrorFromCause(cause)
          ?? (cause instanceof Error ? cause.message.trim() : "");
        setError(describeShotBatchRecovery({
          session: recoverySession, completedShots, aborted, budgetExceeded, failureMessage,
          accessRevoked: recoveryAccessRevoked, transitionFailed: recoveryTransitionFailed,
        }));
      }
    } finally {
      const restoreFailed = await ownership.restore({
        view: originalLiveView, waitForPaintFrame: waitForStudioBg3dPaintFrame,
        writeScene: () => {
          if (!ctx.currentSceneFile) {
            setPrimitives(originalPrimitives); setCustomModels(originalCustomModels);
            setSceneBaseDocument(originalSceneBaseDocument);
          }
          ownedBackground = null; setCaptureBackgroundSnapshot(null);
          setLineArtPreview(lineArtPreview);
        },
      });
      const recoveryRelease = shotBatchRecoveryStore.release(recoverySession);
      let releaseTimeoutId: number | null = null;
      await Promise.race([
        recoveryRelease,
        new Promise<void>((resolve) => {
          releaseTimeoutId = window.setTimeout(resolve, 2_000);
        }),
      ]);
      if (releaseTimeoutId !== null) window.clearTimeout(releaseTimeoutId);
      if (shotBatchRecoveryRef.current === recoverySession) shotBatchRecoveryRef.current = null;
      finishOwnedShotBatch(restoreFailed
        ? frozenStatus6Text("studio.frozenStatus6.shotBatch.cameraRestoreDeferred", "컷 배치 후 원래 카메라 구도를 즉시 복원하지 못했어요. viewport가 준비되면 자동으로 다시 적용해요.")
        : undefined, restoreFailed);
    }
  }

  return exportSavedShotsAsZip;
}
