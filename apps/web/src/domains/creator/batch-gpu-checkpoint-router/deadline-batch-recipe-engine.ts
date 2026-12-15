/**
 * 결정론적 5단계 DAG 마감 배치 레시피 실행기 & HMAC 서명 체크포인트 재개 엔진.
 *
 * - 체크포인트 HMAC-SHA256 서명 검증 + 최신 Rights BOM·다이제스트·워터마크 심층 재검증
 * - 교정본 서명 시 비예측 키(>=16B) 및 명시적 reviewerId 필수(fail-closed)
 * - 플랫폼 파일/회차 용량 제한 fail-closed, 타깃별 `try/catch` 격리, 스테이지별 AbortSignal 재검사
 * - `serverAssistedUpscaleCostKrw` 안전 정수 검증 및 선택적 `budgetLedger` 2단계 예약·확정·롤백 연동
 */

import {
  canonicalSerializeJson,
  computeHmacSha256Hex,
  computeSha256Hex,
} from "./crypto-digest-utils";
import {
  BATCH_PIPELINE_STAGES,
  buildCheckpointMacPayload,
  computeTargetDigest,
  verifyBatchCheckpointForResume,
  verifyRestoredTargetIntegrity,
  type BatchPipelineStage,
  type DeadlineBatchCheckpoint,
  type DeadlineBatchRecipeRequest,
  type EpisodeLocaleTextTrack,
  type TargetExecutionResult,
  type TargetStageTrace,
} from "./deadline-batch-checkpoint-crypto";
import {
  DEADLINE_RECIPE_PRESETS,
  EPISODE_ID_PATTERN,
  MIN_PROOF_SIGNING_KEY_BYTES,
  PLATFORM_DELIVERY_PROFILES,
  PLATFORM_DELIVERY_TARGET_IDS,
  assertStrongSigningKey,
  assertValidEpisodeId,
  auditEpisodeRightsBom,
  normalizeAssetForCanonicalDigest,
  parseStrictIsoTimestampMs,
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
  type RightsBomSummaryStatus,
  type WatermarkedProofSeal,
  type WatermarkedProofSignInput,
  type WritingMode,
} from "./deadline-batch-profiles-and-rights";
import {
  MAX_SLICE_CANVAS_HEIGHT_PX,
  MAX_VERTICAL_SLICE_COUNT,
  computeSafeVerticalSlices,
  type ComputedVerticalSlice,
  type ProtectedBandKind,
  type ProtectedVerticalBand,
  type SafeVerticalSlicePlan,
  type SafeVerticalSliceWarning,
} from "./deadline-safe-vertical-slicer";
import {
  assertSafeNonNegativeKrw,
  type ServerGpuBudgetLedger,
} from "./hybrid-gpu-compute-router";

export {
  BATCH_PIPELINE_STAGES,
  DEADLINE_RECIPE_PRESETS,
  EPISODE_ID_PATTERN,
  MAX_SLICE_CANVAS_HEIGHT_PX,
  MAX_VERTICAL_SLICE_COUNT,
  MIN_PROOF_SIGNING_KEY_BYTES,
  PLATFORM_DELIVERY_PROFILES,
  PLATFORM_DELIVERY_TARGET_IDS,
  assertStrongSigningKey,
  assertValidEpisodeId,
  auditEpisodeRightsBom,
  computeSafeVerticalSlices,
  parseStrictIsoTimestampMs,
  signWatermarkedProofDigest,
  verifyWatermarkedProofDigest,
  type AssetLicenseStatus,
  type BatchPipelineStage,
  type ComputedVerticalSlice,
  type DeadlineBatchCheckpoint,
  type DeadlineBatchRecipeRequest,
  type DeadlineRecipePreset,
  type EpisodeAssetCategory,
  type EpisodeLocaleTextTrack,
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
  type RightsBomSummaryStatus,
  type SafeVerticalSlicePlan,
  type SafeVerticalSliceWarning,
  type TargetExecutionResult,
  type TargetStageTrace,
  type WatermarkedProofSeal,
  type WatermarkedProofSignInput,
  type WritingMode,
};

export interface DeadlineBatchExecutionResult {
  readonly status: "completed" | "partial-failure" | "blocked" | "cancelled";
  readonly episodeId: string;
  readonly executedAtIso: string;
  readonly rightsAudit: RightsBomAuditResult;
  readonly targets: readonly TargetExecutionResult[];
  readonly totalSlices: number;
  readonly totalEstimatedBytes: number;
  readonly onDeviceTargetCount: number;
  readonly serverAssistedTargetCount: number;
  readonly estimatedServerCostKrw: number;
  readonly serverBudgetLedgerState: "not-used" | "committed" | "released" | "blocked-by-ledger";
  readonly recipeDigestHex: string;
  readonly checkpoint: DeadlineBatchCheckpoint;
}

export interface ExecuteDeadlineBatchOptions {
  readonly signal?: AbortSignal;
  readonly resumeFromCheckpoint?: DeadlineBatchCheckpoint | null;
  readonly checkpointSigningKey?: string;
  readonly budgetLedger?: ServerGpuBudgetLedger;
  readonly budgetJobId?: string;
  readonly onBeforeTarget?: (targetId: PlatformDeliveryTargetId) => void;
  readonly injectTargetFailure?: (targetId: PlatformDeliveryTargetId) => string | null;
}

class StageAbortedError extends Error {
  constructor() {
    super("배치 실행이 스테이지 경계에서 취소되었습니다.");
  }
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
):
  | { readonly ok: true; readonly quality: number; readonly totalBytes: number }
  | { readonly ok: false; readonly quality: number; readonly totalBytes: number; readonly reasonKo: string } {
  for (const quality of [0.92, 0.86, 0.8, 0.72]) {
    let total = 0;
    let fileExceeded = false;
    for (const slice of slices) {
      const bytes = estimateSliceBytes(outputWidthPx, slice.heightPx, profile.defaultFormat, quality);
      if (bytes > profile.maxFileBytes) fileExceeded = true;
      total += bytes;
    }
    if (!fileExceeded && total <= profile.maxEpisodeBytes) {
      return { ok: true, quality, totalBytes: total };
    }
  }
  const fallbackTotal = slices.reduce(
    (acc, slice) => acc + estimateSliceBytes(outputWidthPx, slice.heightPx, profile.defaultFormat, 0.72),
    0,
  );
  return {
    ok: false,
    quality: 0.72,
    totalBytes: fallbackTotal,
    reasonKo: `${profile.labelKo} 용량 규격 초과(최저 품질 72%에서도 파일당 ${(profile.maxFileBytes / (1024 * 1024)).toFixed(1)}MB 또는 회차 합계 ${(profile.maxEpisodeBytes / (1024 * 1024)).toFixed(1)}MB 상한 초과).`,
  };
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
  episodeId: string,
  request: DeadlineBatchRecipeRequest,
  rightsAudit: RightsBomAuditResult,
  executedAtIso: string,
  options: ExecuteDeadlineBatchOptions,
): TargetExecutionResult {
  const profile = PLATFORM_DELIVERY_PROFILES[targetId];
  const outputWidthPx = request.useHighResMaster ? profile.highResMasterWidthPx : profile.widthPx;
  const outputDirectory = `${profile.outputPathPrefix}/${episodeId}`;
  const stages: TargetStageTrace[] = [];

  const checkAbort = () => {
    if (options.signal?.aborted) throw new StageAbortedError();
  };

  // Stage 1: rights-bom-audit
  checkAbort();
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
        : `내부 검수 경로 통과(미해결 권리 ${rightsAudit.unresolvedAssetCount}건)`,
    }),
  );

  // Stage 2: locale-text-bake
  checkAbort();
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
  checkAbort();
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
  if (!packed.ok) {
    stages.push(Object.freeze({ stage: "smart-slice-pack", status: "failed", detailKo: packed.reasonKo }));
    return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, packed.reasonKo);
  }
  stages.push(
    Object.freeze({
      stage: "smart-slice-pack",
      status: "completed",
      detailKo: `${slicePlan.slices.length}장 분할(보호 회피 ${slicePlan.avoidedCutCount}건 · 품질 ${Math.round(packed.quality * 100)}%)`,
    }),
  );

  // Stage 4: watermark-proof-sign
  checkAbort();
  let watermarkSeal: WatermarkedProofSeal | null = null;
  if (profile.requiresWatermarkProof) {
    const reviewerId = request.reviewerId?.trim() ?? "";
    const signingKey = request.proofSigningKey ?? "";
    if (!reviewerId || !signingKey) {
      const missingAuthMsg =
        "교정본 워터마크 서명에는 명시적인 reviewerId와 비예측 proofSigningKey(>=16B)가 필수입니다.";
      stages.push(Object.freeze({ stage: "watermark-proof-sign", status: "failed", detailKo: missingAuthMsg }));
      return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, missingAuthMsg);
    }
    try {
      const contentDigestHex = computeSha256Hex(
        canonicalSerializeJson({
          episodeId,
          targetId,
          outputDirectory,
          outputWidthPx,
          slices: slicePlan.slices.map((s) => [s.startYPx, s.endYPx]),
          bomDigestHex: rightsAudit.bomDigestHex,
        }),
      );
      watermarkSeal = signWatermarkedProofDigest({
        episodeId,
        reviewerId,
        issuedAtIso: executedAtIso,
        contentDigestHex,
        warningFlags: rightsAudit.internalProofWarningFlags,
        signingKey,
      });
    } catch (error) {
      const signErrorKo = error instanceof Error ? error.message : "교정본 HMAC 서명에 실패했습니다.";
      stages.push(Object.freeze({ stage: "watermark-proof-sign", status: "failed", detailKo: signErrorKo }));
      return buildFailedTarget(profile, outputDirectory, outputWidthPx, "failed", stages, signErrorKo);
    }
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
  checkAbort();
  const targetDigestHex = computeTargetDigest({
    targetId,
    outputDirectory,
    outputWidthPx,
    format: profile.defaultFormat,
    slices: slicePlan.slices,
    estimatedBytes: packed.totalBytes,
    watermarkHmac: watermarkSeal?.hmacSha256Hex ?? null,
  });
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

/** 결정론적 5단계 DAG 배치 레시피를 실행한다. */
export function executeDeadlineBatchRecipe(
  request: DeadlineBatchRecipeRequest,
  options: ExecuteDeadlineBatchOptions = {},
): DeadlineBatchExecutionResult {
  const episodeId = assertValidEpisodeId(request.episodeId);
  const executedAtIso = request.executedAtIso ?? new Date().toISOString();
  parseStrictIsoTimestampMs(executedAtIso, "executedAtIso");
  const serverCost =
    request.serverAssistedUpscaleCostKrw === undefined
      ? 0
      : assertSafeNonNegativeKrw(request.serverAssistedUpscaleCostKrw, "serverAssistedUpscaleCostKrw");

  const uniqueTargets = Array.from(new Set(request.targetIds));
  const rightsAudit = auditEpisodeRightsBom(request.usedAssets, uniqueTargets, {
    evaluatedAtIso: executedAtIso,
    allowInternalProofWithRightsWarning: request.allowInternalProofWithRightsWarning,
  });

  const recipeInputDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      schemaVersion: 2,
      episodeId,
      episodeTitle: request.episodeTitle,
      totalHeightPx: request.totalHeightPx,
      sourceWidthPx: request.sourceWidthPx,
      targetIds: uniqueTargets,
      useHighResMaster: Boolean(request.useHighResMaster),
      usedAssets: request.usedAssets.map(normalizeAssetForCanonicalDigest),
      protectedBands: request.protectedBands,
      localeTracks: request.localeTracks,
      bomDigestHex: rightsAudit.bomDigestHex,
      executedAtIso,
      allowInternalProofWithRightsWarning: request.allowInternalProofWithRightsWarning ?? true,
      reviewerId: request.reviewerId?.trim() ?? null,
    }),
  );

  const rawCheckpointKey = options.checkpointSigningKey ?? request.checkpointSigningKey ?? request.proofSigningKey;
  const validatedCheckpointKey = rawCheckpointKey
    ? assertStrongSigningKey(rawCheckpointKey, episodeId, "checkpointSigningKey")
    : null;

  const validCheckpoint = options.resumeFromCheckpoint
    ? verifyBatchCheckpointForResume({
        checkpoint: options.resumeFromCheckpoint,
        checkpointSigningKey: validatedCheckpointKey,
        episodeId,
        recipeInputDigestHex,
        bomDigestHex: rightsAudit.bomDigestHex,
      })
    : null;

  const budgetJobId = options.budgetJobId?.trim() || `batch-${episodeId}-${recipeInputDigestHex.slice(0, 12)}`;
  let ledgerReserved = false;
  let serverBudgetLedgerState: DeadlineBatchExecutionResult["serverBudgetLedgerState"] = "not-used";
  if (serverCost > 0 && options.budgetLedger) {
    const reserveRes = options.budgetLedger.reserve(budgetJobId, serverCost);
    if (!reserveRes.ok) {
      serverBudgetLedgerState = "blocked-by-ledger";
    } else {
      ledgerReserved = true;
    }
  }

  // 취소 시 기존 완료된 후속 타깃도 유실하지 않도록 검증된 체크포인트 항목을 먼저 시드
  const completedMap: Partial<Record<PlatformDeliveryTargetId, TargetExecutionResult>> = {};
  if (validCheckpoint) {
    for (const targetId of uniqueTargets) {
      const candidate = validCheckpoint.completedTargets[targetId];
      if (candidate && verifyRestoredTargetIntegrity(targetId, candidate, episodeId, rightsAudit, request)) {
        completedMap[targetId] = candidate;
      }
    }
  }

  const results: TargetExecutionResult[] = [];
  const pendingTargetIds: PlatformDeliveryTargetId[] = [];
  let cancelled = false;

  for (let index = 0; index < uniqueTargets.length; index += 1) {
    const targetId = uniqueTargets[index];
    const restored = completedMap[targetId];
    if (restored) {
      const reused: TargetExecutionResult = Object.freeze({ ...restored, resumedFromCheckpoint: true });
      results.push(reused);
      completedMap[targetId] = reused;
      continue;
    }

    if (options.signal?.aborted) {
      cancelled = true;
      pendingTargetIds.push(...uniqueTargets.slice(index).filter((id) => !completedMap[id]));
      break;
    }

    try {
      options.onBeforeTarget?.(targetId);
      if (options.signal?.aborted) {
        cancelled = true;
        pendingTargetIds.push(...uniqueTargets.slice(index).filter((id) => !completedMap[id]));
        break;
      }
      const targetResult = executeSingleTarget(
        targetId,
        episodeId,
        request,
        rightsAudit,
        executedAtIso,
        options,
      );
      results.push(targetResult);
      if (targetResult.status === "completed") {
        completedMap[targetId] = targetResult;
      }
    } catch (error) {
      if (error instanceof StageAbortedError || options.signal?.aborted) {
        cancelled = true;
        pendingTargetIds.push(...uniqueTargets.slice(index).filter((id) => !completedMap[id]));
        break;
      }
      const profile = PLATFORM_DELIVERY_PROFILES[targetId];
      const outputWidthPx = request.useHighResMaster ? profile.highResMasterWidthPx : profile.widthPx;
      const errMessage = error instanceof Error ? error.message : "타깃 실행 중 예기치 않은 오류가 발생했습니다.";
      results.push(
        buildFailedTarget(
          profile,
          `${profile.outputPathPrefix}/${episodeId}`,
          outputWidthPx,
          "failed",
          [Object.freeze({ stage: "locale-text-bake", status: "failed", detailKo: errMessage })],
          errMessage,
        ),
      );
    }
  }

  const completedCount = results.filter((item) => item.status === "completed").length;
  const blockedCount = results.filter((item) => item.status === "blocked").length;
  const failedCount = results.filter((item) => item.status === "failed").length;

  let effectiveServerCostKrw = 0;
  if (ledgerReserved && options.budgetLedger) {
    if (completedCount > 0 && !cancelled) {
      options.budgetLedger.commit(budgetJobId, serverCost);
      serverBudgetLedgerState = "committed";
      effectiveServerCostKrw = serverCost;
    } else {
      options.budgetLedger.release(budgetJobId);
      serverBudgetLedgerState = "released";
    }
  } else if (serverBudgetLedgerState === "not-used" && serverCost > 0 && completedCount > 0) {
    effectiveServerCostKrw = serverCost;
  }

  const status: DeadlineBatchExecutionResult["status"] = cancelled
    ? "cancelled"
    : failedCount > 0 || (blockedCount > 0 && completedCount > 0)
      ? "partial-failure"
      : blockedCount > 0 && completedCount === 0
        ? "blocked"
        : "completed";

  const totalSlices = results.reduce((sum, item) => sum + (item.slicePlan?.slices.length ?? 0), 0);
  const totalEstimatedBytes = results.reduce((sum, item) => sum + item.estimatedBytes, 0);
  const serverAssistedTargetCount = effectiveServerCostKrw > 0 && completedCount > 0 ? 1 : 0;
  const onDeviceTargetCount = Math.max(0, completedCount - serverAssistedTargetCount);

  const recipeDigestHex = computeSha256Hex(
    canonicalSerializeJson({
      episodeId,
      recipeInputDigestHex,
      bomDigestHex: rightsAudit.bomDigestHex,
      targets: results.map((item) => ({
        targetId: item.targetId,
        status: item.status,
        targetDigestHex: item.targetDigestHex,
      })),
    }),
  );

  const unsignedCheckpoint = {
    schemaVersion: 2 as const,
    episodeId,
    recipeInputDigestHex,
    bomDigestHex: rightsAudit.bomDigestHex,
    completedTargets: Object.freeze({ ...completedMap }),
    pendingTargetIds: Object.freeze(pendingTargetIds),
    updatedAtIso: executedAtIso,
  };
  const checkpointMacHex = validatedCheckpointKey
    ? computeHmacSha256Hex(validatedCheckpointKey, buildCheckpointMacPayload(unsignedCheckpoint))
    : "";

  return Object.freeze({
    status,
    episodeId,
    executedAtIso,
    rightsAudit,
    targets: Object.freeze(results),
    totalSlices,
    totalEstimatedBytes,
    onDeviceTargetCount,
    serverAssistedTargetCount,
    estimatedServerCostKrw: effectiveServerCostKrw,
    serverBudgetLedgerState,
    recipeDigestHex,
    checkpoint: Object.freeze({
      ...unsignedCheckpoint,
      checkpointSigned: Boolean(validatedCheckpointKey),
      checkpointMacHex,
    }),
  });
}
