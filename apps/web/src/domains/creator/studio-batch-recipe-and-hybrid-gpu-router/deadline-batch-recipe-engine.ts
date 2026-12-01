/**
 * 결정론적 5단계 DAG 마감 배치 레시피 실행기 & 체크포인트 재개 엔진.
 *
 * 단계: `rights-bom-audit` → `locale-text-bake` → `smart-slice-pack` → `watermark-proof-sign` → `manifest-seal`
 * 각 타깃은 독립 실패 격리로 실행되며, AbortSignal 취소 및 `resumeFromCheckpoint` 재개를 지원한다.
 */

import { canonicalSerializeJson, computeSha256Hex } from "./crypto-digest-utils";
import {
  DEADLINE_RECIPE_PRESETS,
  PLATFORM_DELIVERY_PROFILES,
  PLATFORM_DELIVERY_TARGET_IDS,
  auditEpisodeRightsBom,
  signWatermarkedProofDigest,
  verifyWatermarkedProofDigest,
  type AssetLicenseStatus,
  type DeadlineRecipePreset,
  type EpisodeAssetCategory,
  type EpisodeUsedAsset,
  type ExportImageFormat,
  type PackagingMode,
  type PlatformDeliveryProfile,
  type PlatformDeliveryTargetId,
  type RightsBlockReasonCode,
  type RightsBomAuditOptions,
  type RightsBomAuditResult,
  type RightsBomFinding,
  type WatermarkedProofSeal,
  type WatermarkedProofSignInput,
  type WritingMode,
} from "./deadline-batch-profiles-and-rights";
import {
  computeSafeVerticalSlices,
  type ComputedVerticalSlice,
  type ProtectedBandKind,
  type ProtectedVerticalBand,
  type SafeVerticalSlicePlan,
  type SafeVerticalSliceWarning,
} from "./deadline-safe-vertical-slicer";

export {
  DEADLINE_RECIPE_PRESETS,
  PLATFORM_DELIVERY_PROFILES,
  PLATFORM_DELIVERY_TARGET_IDS,
  auditEpisodeRightsBom,
  computeSafeVerticalSlices,
  signWatermarkedProofDigest,
  verifyWatermarkedProofDigest,
  type AssetLicenseStatus,
  type ComputedVerticalSlice,
  type DeadlineRecipePreset,
  type EpisodeAssetCategory,
  type EpisodeUsedAsset,
  type ExportImageFormat,
  type PackagingMode,
  type PlatformDeliveryProfile,
  type PlatformDeliveryTargetId,
  type ProtectedBandKind,
  type ProtectedVerticalBand,
  type RightsBlockReasonCode,
  type RightsBomAuditOptions,
  type RightsBomAuditResult,
  type RightsBomFinding,
  type SafeVerticalSlicePlan,
  type SafeVerticalSliceWarning,
  type WatermarkedProofSeal,
  type WatermarkedProofSignInput,
  type WritingMode,
};

export const BATCH_PIPELINE_STAGES = [
  "rights-bom-audit",
  "locale-text-bake",
  "smart-slice-pack",
  "watermark-proof-sign",
  "manifest-seal",
] as const;

export type BatchPipelineStage = (typeof BATCH_PIPELINE_STAGES)[number];

export interface EpisodeLocaleTextTrack {
  readonly localeCode: "ko-KR" | "en-US" | "ja-JP" | "ar-SA";
  readonly bubbleCount: number;
  readonly verifiedSafeMarginPx: number;
  readonly rtlMirroredApplied: boolean;
}

export interface DeadlineBatchRecipeRequest {
  readonly episodeId: string;
  readonly episodeTitle: string;
  readonly totalHeightPx: number;
  readonly sourceWidthPx: number;
  readonly targetIds: readonly PlatformDeliveryTargetId[];
  readonly useHighResMaster?: boolean;
  readonly usedAssets: readonly EpisodeUsedAsset[];
  readonly protectedBands: readonly ProtectedVerticalBand[];
  readonly localeTracks: readonly EpisodeLocaleTextTrack[];
  readonly reviewerId?: string;
  readonly proofSigningKey?: string;
  readonly allowInternalProofWithRightsWarning?: boolean;
  readonly serverAssistedUpscaleCostKrw?: number;
  readonly executedAtIso?: string;
}

export interface TargetStageTrace {
  readonly stage: BatchPipelineStage;
  readonly status: "completed" | "skipped" | "failed" | "blocked";
  readonly detailKo: string;
}

export interface TargetExecutionResult {
  readonly targetId: PlatformDeliveryTargetId;
  readonly status: "completed" | "blocked" | "failed";
  readonly outputDirectory: string;
  readonly outputWidthPx: number;
  readonly format: ExportImageFormat;
  readonly packaging: PackagingMode;
  readonly qualityUsed: number;
  readonly slicePlan: SafeVerticalSlicePlan | null;
  readonly estimatedBytes: number;
  readonly watermarkSeal: WatermarkedProofSeal | null;
  readonly stages: readonly TargetStageTrace[];
  readonly targetDigestHex: string;
  readonly errorKo?: string;
  readonly resumedFromCheckpoint: boolean;
}

export interface DeadlineBatchCheckpoint {
  readonly schemaVersion: 1;
  readonly episodeId: string;
  readonly recipeInputDigestHex: string;
  readonly completedTargets: Readonly<Partial<Record<PlatformDeliveryTargetId, TargetExecutionResult>>>;
  readonly pendingTargetIds: readonly PlatformDeliveryTargetId[];
  readonly updatedAtIso: string;
}

export interface DeadlineBatchExecutionResult {
  readonly status: "completed" | "partial-failure" | "blocked" | "cancelled";
  readonly episodeId: string;
  readonly rightsAudit: RightsBomAuditResult;
  readonly targets: readonly TargetExecutionResult[];
  readonly totalSlices: number;
  readonly totalEstimatedBytes: number;
  readonly onDeviceTargetCount: number;
  readonly serverAssistedTargetCount: number;
  readonly estimatedServerCostKrw: number;
  readonly recipeDigestHex: string;
  readonly checkpoint: DeadlineBatchCheckpoint;
}

export interface ExecuteDeadlineBatchOptions {
  readonly signal?: AbortSignal;
  readonly resumeFromCheckpoint?: DeadlineBatchCheckpoint | null;
  readonly onBeforeTarget?: (targetId: PlatformDeliveryTargetId) => void;
  readonly injectTargetFailure?: (targetId: PlatformDeliveryTargetId) => string | null;
}

function estimateSliceBytes(
  widthPx: number,
  heightPx: number,
  format: ExportImageFormat,
  quality: number,
): number {
  const baseBpp = format === "png" ? 1.15 : format === "webp" ? 0.24 : 0.34;
  return Math.max(1024, Math.round(widthPx * heightPx * baseBpp * quality));
}

function negotiateFormatAndBytes(
  profile: PlatformDeliveryProfile,
  outputWidthPx: number,
  slices: readonly ComputedVerticalSlice[],
): { readonly quality: number; readonly totalBytes: number } {
  for (const quality of [0.92, 0.86, 0.8, 0.72]) {
    let total = 0;
    let fileExceeded = false;
    for (const slice of slices) {
      const bytes = estimateSliceBytes(outputWidthPx, slice.heightPx, profile.defaultFormat, quality);
      if (bytes > profile.maxFileBytes) fileExceeded = true;
      total += bytes;
    }
    if (!fileExceeded && total <= profile.maxEpisodeBytes) {
      return { quality, totalBytes: total };
    }
  }
  const fallbackTotal = slices.reduce(
    (acc, slice) => acc + estimateSliceBytes(outputWidthPx, slice.heightPx, profile.defaultFormat, 0.72),
    0,
  );
  return { quality: 0.72, totalBytes: fallbackTotal };
}

function buildFailedTarget(
  profile: PlatformDeliveryProfile,
  outputDirectory: string,
  outputWidthPx: number,
  status: "blocked" | "failed",
  stages: readonly TargetStageTrace[],
  errorKo: string,
): TargetExecutionResult {
  return Object.freeze({
    targetId: profile.id,
    status,
    outputDirectory,
    outputWidthPx,
    format: profile.defaultFormat,
    packaging: profile.packaging,
    qualityUsed: 0,
    slicePlan: null,
    estimatedBytes: 0,
    watermarkSeal: null,
    stages: Object.freeze(stages),
    targetDigestHex: computeSha256Hex(canonicalSerializeJson({ targetId: profile.id, status, errorKo })),
    errorKo,
    resumedFromCheckpoint: false,
  });
}

function executeSingleTarget(
  targetId: PlatformDeliveryTargetId,
  request: DeadlineBatchRecipeRequest,
  rightsAudit: RightsBomAuditResult,
  executedAtIso: string,
  options: ExecuteDeadlineBatchOptions,
): TargetExecutionResult {
  const profile = PLATFORM_DELIVERY_PROFILES[targetId];
  const outputWidthPx = request.useHighResMaster ? profile.highResMasterWidthPx : profile.widthPx;
  const outputDirectory = `${profile.outputPathPrefix}/${request.episodeId}`;
  const stages: TargetStageTrace[] = [];

  // Stage 1: rights-bom-audit
  const targetFindings = rightsAudit.blockedByTarget[targetId];
  if (targetFindings.length > 0) {
    const reason = targetFindings[0]?.recommendedActionKo ?? "권리 검증에 실패했습니다.";
    stages.push(
      Object.freeze({
        stage: "rights-bom-audit",
        status: "blocked",
        detailKo: `상업 라이선스/지역 미허용 에셋 ${targetFindings.length}건으로 납품 차단`,
      }),
    );
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "blocked", stages, reason);
  }
  stages.push(
    Object.freeze({
      stage: "rights-bom-audit",
      status: "completed",
      detailKo: profile.commercial
        ? "상업 연재 권리 및 지역 라이선스 검증 통과"
        : `내부 검수 경로 통과(경고 플래그 ${rightsAudit.internalProofWarningFlags.length}건)`,
    }),
  );

  // Stage 2: locale-text-bake
  const injectedError = options.injectTargetFailure?.(targetId);
  if (injectedError) {
    stages.push(Object.freeze({ stage: "locale-text-bake", status: "failed", detailKo: injectedError }));
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, injectedError);
  }

  const localeTrack = request.localeTracks.find((track) => track.localeCode === profile.localeCode);
  if (!localeTrack) {
    const missingMsg = `${profile.labelKo}에 필요한 ${profile.localeCode} 대사 텍스트 트랙이 없습니다.`;
    stages.push(Object.freeze({ stage: "locale-text-bake", status: "failed", detailKo: missingMsg }));
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, missingMsg);
  }

  const requiredMargin = Math.min(profile.safeMarginPx.left, profile.safeMarginPx.right);
  if (localeTrack.verifiedSafeMarginPx < requiredMargin) {
    const marginMsg = `${profile.labelKo} 안전 여백 기준(${requiredMargin}px)보다 작습니다(현재 ${localeTrack.verifiedSafeMarginPx}px).`;
    stages.push(Object.freeze({ stage: "locale-text-bake", status: "failed", detailKo: marginMsg }));
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, marginMsg);
  }

  if (profile.rtlMirrored && !localeTrack.rtlMirroredApplied) {
    const rtlMsg = `${profile.labelKo} 타깃은 RTL 미러링 플래그가 필수입니다.`;
    stages.push(Object.freeze({ stage: "locale-text-bake", status: "failed", detailKo: rtlMsg }));
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, rtlMsg);
  }

  stages.push(
    Object.freeze({
      stage: "locale-text-bake",
      status: "completed",
      detailKo: `${profile.localeCode} 대사 ${localeTrack.bubbleCount}건 반영(${profile.writingMode}${profile.rtlMirrored ? " · RTL 미러" : ""})`,
    }),
  );

  // Stage 3: smart-slice-pack
  const scaleRatio = request.sourceWidthPx > 0 ? outputWidthPx / request.sourceWidthPx : 1;
  const slicePlan = computeSafeVerticalSlices({
    totalHeightPx: Math.max(1, Math.round(request.totalHeightPx * scaleRatio)),
    maxSliceHeightPx: profile.maxSliceHeightPx,
    protectedBands: request.protectedBands.map((band) => ({
      ...band,
      topPx: Math.round(band.topPx * scaleRatio),
      bottomPx: Math.round(band.bottomPx * scaleRatio),
    })),
  });
  const packed = negotiateFormatAndBytes(profile, outputWidthPx, slicePlan.slices);
  stages.push(
    Object.freeze({
      stage: "smart-slice-pack",
      status: "completed",
      detailKo: `${slicePlan.slices.length}장 분할(보호 회피 ${slicePlan.avoidedCutCount}건 · 품질 ${Math.round(packed.quality * 100)}%)`,
    }),
  );

  // Stage 4: watermark-proof-sign
  let watermarkSeal: WatermarkedProofSeal | null = null;
  if (profile.requiresWatermarkProof) {
    const reviewerId = request.reviewerId?.trim() || "cp-reviewer-default";
    const signingKey = request.proofSigningKey?.trim() || `proof-session-key:${request.episodeId}`;
    const contentDigestHex = computeSha256Hex(
      canonicalSerializeJson({
        episodeId: request.episodeId,
        outputDirectory,
        sliceCount: slicePlan.slices.length,
        bomDigestHex: rightsAudit.bomDigestHex,
      }),
    );
    watermarkSeal = signWatermarkedProofDigest({
      episodeId: request.episodeId,
      reviewerId,
      issuedAtIso: executedAtIso,
      contentDigestHex,
      warningFlags: rightsAudit.internalProofWarningFlags,
      signingKey,
    });
    stages.push(
      Object.freeze({
        stage: "watermark-proof-sign",
        status: "completed",
        detailKo: `가시·비가시 HMAC 워터마크 서명 완료(${reviewerId})`,
      }),
    );
  } else {
    stages.push(
      Object.freeze({
        stage: "watermark-proof-sign",
        status: "skipped",
        detailKo: "상업 납품 클린본은 워터마크를 삽입하지 않고 경로를 분리 유지",
      }),
    );
  }

  // Stage 5: manifest-seal
  const targetDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      targetId,
      outputDirectory,
      outputWidthPx,
      format: profile.defaultFormat,
      slices: slicePlan.slices.map((s) => [s.startYPx, s.endYPx]),
      estimatedBytes: packed.totalBytes,
      watermarkHmac: watermarkSeal?.hmacSha256Hex ?? null,
    }),
  );
  stages.push(
    Object.freeze({
      stage: "manifest-seal",
      status: "completed",
      detailKo: `매니페스트 SHA-256 봉인(${targetDigestHex.slice(0, 12)})`,
    }),
  );

  return Object.freeze({
    targetId,
    status: "completed",
    outputDirectory,
    outputWidthPx,
    format: profile.defaultFormat,
    packaging: profile.packaging,
    qualityUsed: packed.quality,
    slicePlan,
    estimatedBytes: packed.totalBytes,
    watermarkSeal,
    stages: Object.freeze(stages),
    targetDigestHex,
    resumedFromCheckpoint: false,
  });
}

/**
 * 결정론적 5단계 DAG 배치 레시피를 실행한다.
 * 타깃 간 실패를 격리하며 AbortSignal 취소 및 체크포인트 재개를 지원한다.
 */
export function executeDeadlineBatchRecipe(
  request: DeadlineBatchRecipeRequest,
  options: ExecuteDeadlineBatchOptions = {},
): DeadlineBatchExecutionResult {
  const executedAtIso = request.executedAtIso ?? "2026-12-01T09:00:00.000Z";
  const uniqueTargets = Array.from(new Set(request.targetIds));
  const recipeInputDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      episodeId: request.episodeId,
      episodeTitle: request.episodeTitle,
      totalHeightPx: request.totalHeightPx,
      sourceWidthPx: request.sourceWidthPx,
      targetIds: uniqueTargets,
      useHighResMaster: Boolean(request.useHighResMaster),
      usedAssets: request.usedAssets,
      protectedBands: request.protectedBands,
      localeTracks: request.localeTracks,
    }),
  );

  const rightsAudit = auditEpisodeRightsBom(request.usedAssets, uniqueTargets, {
    evaluatedAtIso: executedAtIso,
    allowInternalProofWithRightsWarning: request.allowInternalProofWithRightsWarning,
  });

  const validCheckpoint =
    options.resumeFromCheckpoint &&
    options.resumeFromCheckpoint.recipeInputDigestHex === recipeInputDigestHex
      ? options.resumeFromCheckpoint
      : null;

  const results: TargetExecutionResult[] = [];
  const completedMap: Partial<Record<PlatformDeliveryTargetId, TargetExecutionResult>> = {};
  const pendingTargetIds: PlatformDeliveryTargetId[] = [];
  let cancelled = false;

  for (let index = 0; index < uniqueTargets.length; index += 1) {
    const targetId = uniqueTargets[index];
    const restored = validCheckpoint?.completedTargets[targetId];
    if (restored && restored.status === "completed") {
      const reused: TargetExecutionResult = Object.freeze({
        ...restored,
        resumedFromCheckpoint: true,
      });
      results.push(reused);
      completedMap[targetId] = reused;
      continue;
    }

    if (options.signal?.aborted) {
      cancelled = true;
      pendingTargetIds.push(...uniqueTargets.slice(index));
      break;
    }
    options.onBeforeTarget?.(targetId);
    if (options.signal?.aborted) {
      cancelled = true;
      pendingTargetIds.push(...uniqueTargets.slice(index));
      break;
    }

    const targetResult = executeSingleTarget(targetId, request, rightsAudit, executedAtIso, options);
    results.push(targetResult);
    if (targetResult.status === "completed") {
      completedMap[targetId] = targetResult;
    }
  }

  const completedCount = results.filter((item) => item.status === "completed").length;
  const blockedCount = results.filter((item) => item.status === "blocked").length;
  const failedCount = results.filter((item) => item.status === "failed").length;

  const status: DeadlineBatchExecutionResult["status"] = cancelled
    ? "cancelled"
    : failedCount > 0 || (blockedCount > 0 && completedCount > 0)
      ? "partial-failure"
      : blockedCount > 0 && completedCount === 0
        ? "blocked"
        : "completed";

  const totalSlices = results.reduce((sum, item) => sum + (item.slicePlan?.slices.length ?? 0), 0);
  const totalEstimatedBytes = results.reduce((sum, item) => sum + item.estimatedBytes, 0);
  const serverCost = Math.max(0, Math.trunc(request.serverAssistedUpscaleCostKrw ?? 0));
  const serverAssistedTargetCount = serverCost > 0 && completedCount > 0 ? 1 : 0;
  const onDeviceTargetCount = Math.max(0, completedCount - serverAssistedTargetCount);

  const recipeDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      episodeId: request.episodeId,
      recipeInputDigestHex,
      bomDigestHex: rightsAudit.bomDigestHex,
      targets: results.map((item) => ({
        targetId: item.targetId,
        status: item.status,
        targetDigestHex: item.targetDigestHex,
      })),
    }),
  );

  const checkpoint: DeadlineBatchCheckpoint = Object.freeze({
    schemaVersion: 1,
    episodeId: request.episodeId,
    recipeInputDigestHex,
    completedTargets: Object.freeze({ ...completedMap }),
    pendingTargetIds: Object.freeze(pendingTargetIds),
    updatedAtIso: executedAtIso,
  });

  return Object.freeze({
    status,
    episodeId: request.episodeId,
    rightsAudit,
    targets: Object.freeze(results),
    totalSlices,
    totalEstimatedBytes,
    onDeviceTargetCount,
    serverAssistedTargetCount,
    estimatedServerCostKrw: completedCount > 0 ? serverCost : 0,
    recipeDigestHex,
    checkpoint,
  });
}
