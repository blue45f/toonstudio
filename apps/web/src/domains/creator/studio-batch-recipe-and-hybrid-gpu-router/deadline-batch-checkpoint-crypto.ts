/**
 * 마감 배치 레시피 체크포인트 HMAC-SHA256 서명·상수 시간 검증·복원 무결성 검증 모듈.
 */

import {
  canonicalSerializeJson,
  computeHmacSha256Hex,
  computeSha256Hex,
  constantTimeEqualHex,
} from "./crypto-digest-utils";
import {
  PLATFORM_DELIVERY_PROFILES,
  verifyWatermarkedProofDigest,
  type EpisodeUsedAsset,
  type ExportImageFormat,
  type PackagingMode,
  type PlatformDeliveryTargetId,
  type RightsBomAuditResult,
  type WatermarkedProofSeal,
} from "./deadline-batch-profiles-and-rights";
import type {
  ComputedVerticalSlice,
  ProtectedVerticalBand,
  SafeVerticalSlicePlan,
} from "./deadline-safe-vertical-slicer";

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
  readonly checkpointSigningKey?: string;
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
  readonly schemaVersion: 2;
  readonly episodeId: string;
  readonly recipeInputDigestHex: string;
  readonly bomDigestHex: string;
  readonly completedTargets: Readonly<Partial<Record<PlatformDeliveryTargetId, TargetExecutionResult>>>;
  readonly pendingTargetIds: readonly PlatformDeliveryTargetId[];
  readonly updatedAtIso: string;
  readonly checkpointSigned: boolean;
  readonly checkpointMacHex: string;
}

export function computeTargetDigest(input: {
  readonly targetId: PlatformDeliveryTargetId;
  readonly outputDirectory: string;
  readonly outputWidthPx: number;
  readonly format: ExportImageFormat;
  readonly slices: readonly ComputedVerticalSlice[];
  readonly estimatedBytes: number;
  readonly watermarkHmac: string | null;
}): string {
  return computeSha256Hex(
    canonicalSerializeJson({
      targetId: input.targetId,
      outputDirectory: input.outputDirectory,
      outputWidthPx: input.outputWidthPx,
      format: input.format,
      slices: input.slices.map((s) => [s.startYPx, s.endYPx]),
      estimatedBytes: input.estimatedBytes,
      watermarkHmac: input.watermarkHmac,
    }),
  );
}

export function buildCheckpointMacPayload(
  cp: Omit<DeadlineBatchCheckpoint, "checkpointMacHex" | "checkpointSigned">,
): string {
  const normalizedCompleted = Object.keys(cp.completedTargets)
    .sort()
    .map((key) => {
      const item = cp.completedTargets[key as PlatformDeliveryTargetId];
      if (!item) return null;
      return {
        targetId: item.targetId,
        status: item.status,
        outputDirectory: item.outputDirectory,
        outputWidthPx: item.outputWidthPx,
        format: item.format,
        estimatedBytes: item.estimatedBytes,
        targetDigestHex: item.targetDigestHex,
        watermarkHmac: item.watermarkSeal?.hmacSha256Hex ?? null,
      };
    })
    .filter((entry) => entry !== null);

  return canonicalSerializeJson({
    schemaVersion: cp.schemaVersion,
    episodeId: cp.episodeId,
    recipeInputDigestHex: cp.recipeInputDigestHex,
    bomDigestHex: cp.bomDigestHex,
    completedTargets: normalizedCompleted,
    pendingTargetIds: [...cp.pendingTargetIds],
    updatedAtIso: cp.updatedAtIso,
  });
}

/** 체크포인트 서명을 검증하고 현재 입력·BOM과 일치할 때만 복원 허용한다(fail-closed). */
export function verifyBatchCheckpointForResume(input: {
  readonly checkpoint: DeadlineBatchCheckpoint;
  readonly checkpointSigningKey: string | null;
  readonly episodeId: string;
  readonly recipeInputDigestHex: string;
  readonly bomDigestHex: string;
}): DeadlineBatchCheckpoint | null {
  const { checkpoint: cp, checkpointSigningKey, episodeId, recipeInputDigestHex, bomDigestHex } =
    input;
  if (!checkpointSigningKey || !cp.checkpointSigned || !cp.checkpointMacHex) {
    throw new Error("체크포인트 재개에는 유효한 서명 키와 HMAC 서명이 필수입니다(fail-closed 거부).");
  }
  const expectedMac = computeHmacSha256Hex(
    checkpointSigningKey,
    buildCheckpointMacPayload({
      schemaVersion: cp.schemaVersion,
      episodeId: cp.episodeId,
      recipeInputDigestHex: cp.recipeInputDigestHex,
      bomDigestHex: cp.bomDigestHex,
      completedTargets: cp.completedTargets,
      pendingTargetIds: cp.pendingTargetIds,
      updatedAtIso: cp.updatedAtIso,
    }),
  );
  if (!constantTimeEqualHex(expectedMac, cp.checkpointMacHex)) {
    throw new Error("체크포인트 HMAC 서명 검증에 실패했습니다(위조 가능성으로 fail-closed 거부).");
  }
  if (
    cp.schemaVersion === 2 &&
    cp.episodeId === episodeId &&
    cp.recipeInputDigestHex === recipeInputDigestHex &&
    cp.bomDigestHex === bomDigestHex
  ) {
    return cp;
  }
  return null;
}

/** 복원 대상 타깃의 ID·최신 Rights BOM·경로 분리·다이제스트·교정본 HMAC을 전수 재검증한다. */
export function verifyRestoredTargetIntegrity(
  targetId: PlatformDeliveryTargetId,
  restored: TargetExecutionResult,
  episodeId: string,
  rightsAudit: RightsBomAuditResult,
  request: DeadlineBatchRecipeRequest,
): boolean {
  const profile = PLATFORM_DELIVERY_PROFILES[targetId];
  if (restored.targetId !== targetId || restored.status !== "completed") return false;
  if (rightsAudit.blockedByTarget[targetId].length > 0) return false;
  if (restored.outputDirectory !== `${profile.outputPathPrefix}/${episodeId}`) return false;
  if (!restored.slicePlan) return false;

  const expectedDigest = computeTargetDigest({
    targetId,
    outputDirectory: restored.outputDirectory,
    outputWidthPx: restored.outputWidthPx,
    format: restored.format,
    slices: restored.slicePlan.slices,
    estimatedBytes: restored.estimatedBytes,
    watermarkHmac: restored.watermarkSeal?.hmacSha256Hex ?? null,
  });
  if (!constantTimeEqualHex(expectedDigest, restored.targetDigestHex)) return false;

  if (profile.requiresWatermarkProof) {
    if (!restored.watermarkSeal || !request.proofSigningKey) return false;
    if (restored.watermarkSeal.reviewerId !== (request.reviewerId?.trim() ?? "")) return false;
    return verifyWatermarkedProofDigest(restored.watermarkSeal, request.proofSigningKey);
  }
  return restored.watermarkSeal === null;
}
