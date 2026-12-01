/**
 * 기업 외주 3D 메쉬·렌더 포렌식 비가시 워터마크 바인딩·검증,
 * Fail-Closed C2PA + Rights BOM 크로스미디어 출고 게이트,
 * 부서별 코스트센터 정수 KRW/크레딧 비용 배부 원장.
 */

import {
  computeOrgLedgerHmacSha256,
  computeOrgLedgerSha256,
  constantTimeEqualString,
  isSafeNonNegativeInt,
  isSafePositiveTimestampMs,
  isValidSha256Digest,
  isValidSigningSecret,
  normalizeNonEmptyText,
  verifyOrgLedgerHmacSha256,
  type Sha256Digest,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import {
  hasUnsafeIdentifierChars,
  isForbiddenObjectKey,
} from "../studio-ip-dealroom-story-and-fandom/hmac-sha256-primitives";
import {
  MULTI_MEDIA_TARGET_TO_IP_SCOPE,
  type ForensicWatermarkBinding,
  type MultiMediaExportTarget,
  type OrganizationScaleTier,
  type Shared3dAssetBase,
} from "./org-ecosystem-types";

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/** raw PII·비밀 토큰 혼입을 차단하기 위한 정규식 집합. */
const PII_AND_SECRET_PATTERNS: readonly RegExp[] = Object.freeze([
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu,
  /(?:\+82|01[016789])[-\s]?\d{3,4}[-\s]?\d{4}/u,
  /\b\d{6}-[1-4]\d{6}\b/u,
  /\b(?:bearer|password|passwd|secret|api[_-]?key|access[_-]?token)\b/iu,
]);

function containsRawPiiOrSecret(value: string, signingSecret: string): boolean {
  if (signingSecret.length > 0 && value.includes(signingSecret)) return true;
  return PII_AND_SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

/** 외주 3D 메쉬·렌더용 비가시 포렌식 워터마크를 결정론적으로 바인딩한다(원본 PII·비밀값 혼입 원천 차단). */
export function bindForensicOutsourceWatermark(input: {
  readonly vendorId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly assetId: string;
  readonly assetChecksum: Sha256Digest;
  readonly issuedAtMs: number;
  readonly signingSecret: string;
}): ForensicWatermarkBinding {
  if (!isValidSigningSecret(input.signingSecret)) {
    throw new Error("포렌식 워터마크 서명 키는 8자 이상이어야 합니다.");
  }
  if (!isValidSha256Digest(input.assetChecksum) || !isSafePositiveTimestampMs(input.issuedAtMs)) {
    throw new RangeError("에셋 SHA-256 체크섬과 발급 시각이 유효해야 합니다.");
  }

  const fields = [input.vendorId, input.titleId, input.episodeId, input.assetId];
  for (const raw of fields) {
    const clean = normalizeNonEmptyText(raw);
    if (
      !clean ||
      hasUnsafeIdentifierChars(clean) ||
      containsRawPiiOrSecret(clean, input.signingSecret)
    ) {
      throw new Error(
        "포렌식 워터마크 식별자에 빈 값, 비정상 문자, 개인정보(PII) 또는 비밀 키를 넣을 수 없습니다.",
      );
    }
  }

  const channels: readonly ("mesh_vertex_quantization" | "npr_render_frequency")[] = [
    "mesh_vertex_quantization",
    "npr_render_frequency",
  ];
  const publicPayload = {
    vendorId: input.vendorId.trim(),
    titleId: input.titleId.trim(),
    episodeId: input.episodeId.trim(),
    assetId: input.assetId.trim(),
    assetChecksum: input.assetChecksum,
    channels,
    issuedAtMs: input.issuedAtMs,
  };
  const payloadFingerprint = computeOrgLedgerSha256(
    "toonstudio.enterprise.forensic.payload.v1",
    publicPayload,
  );
  const signatureMac = computeOrgLedgerHmacSha256(
    input.signingSecret,
    "toonstudio.enterprise.forensic.mac.v1",
    { ...publicPayload, payloadFingerprint },
  );

  return {
    watermarkId: `fwm-${payloadFingerprint.slice(7, 23)}`,
    ...publicPayload,
    payloadFingerprint,
    signatureMac,
  };
}

const VALID_FORENSIC_WATERMARK_CHANNELS: ReadonlySet<string> = Object.freeze(
  new Set(["mesh_vertex_quantization", "npr_render_frequency"]),
);

/** 외주 포렌식 워터마크의 무결성·watermarkId 바인딩·서명을 상수 시간 비교로 Fail-Closed 검증한다. */
export function verifyForensicOutsourceWatermark(
  binding: ForensicWatermarkBinding,
  signingSecret: string,
): boolean {
  if (!binding || typeof binding !== "object") return false;
  if (!isValidSigningSecret(signingSecret)) return false;
  if (
    typeof binding.watermarkId !== "string" ||
    !isValidSha256Digest(binding.assetChecksum) ||
    !isValidSha256Digest(binding.payloadFingerprint) ||
    !isSafePositiveTimestampMs(binding.issuedAtMs)
  ) {
    return false;
  }
  for (const field of [binding.vendorId, binding.titleId, binding.episodeId, binding.assetId]) {
    const clean = normalizeNonEmptyText(field);
    if (!clean || clean !== field || hasUnsafeIdentifierChars(clean)) {
      return false;
    }
  }
  if (
    !Array.isArray(binding.channels) ||
    binding.channels.length === 0 ||
    binding.channels.some(
      (channel) => typeof channel !== "string" || !VALID_FORENSIC_WATERMARK_CHANNELS.has(channel),
    ) ||
    new Set(binding.channels).size !== binding.channels.length
  ) {
    return false;
  }
  let recomputedFingerprint: Sha256Digest;
  try {
    recomputedFingerprint = computeOrgLedgerSha256("toonstudio.enterprise.forensic.payload.v1", {
      vendorId: binding.vendorId,
      titleId: binding.titleId,
      episodeId: binding.episodeId,
      assetId: binding.assetId,
      assetChecksum: binding.assetChecksum,
      channels: binding.channels,
      issuedAtMs: binding.issuedAtMs,
    });
  } catch {
    return false;
  }
  if (!constantTimeEqualString(recomputedFingerprint, binding.payloadFingerprint)) return false;
  const expectedWatermarkId = `fwm-${recomputedFingerprint.slice(7, 23)}`;
  if (!constantTimeEqualString(binding.watermarkId, expectedWatermarkId)) return false;
  return verifyOrgLedgerHmacSha256(
    signingSecret,
    "toonstudio.enterprise.forensic.mac.v1",
    {
      vendorId: binding.vendorId,
      titleId: binding.titleId,
      episodeId: binding.episodeId,
      assetId: binding.assetId,
      assetChecksum: binding.assetChecksum,
      channels: binding.channels,
      issuedAtMs: binding.issuedAtMs,
      payloadFingerprint: binding.payloadFingerprint,
    },
    binding.signatureMac,
  );
}

export interface MultiMediaExportGateRequest {
  readonly tier: OrganizationScaleTier;
  readonly target: MultiMediaExportTarget;
  readonly asset: Shared3dAssetBase;
  readonly commercialExport: boolean;
  readonly recipientKind: "internal_team" | "external_vendor";
  readonly forensicWatermark?: ForensicWatermarkBinding | null;
  readonly watermarkVerificationSecret?: string;
  readonly serverNowMs: number;
}

export interface MultiMediaExportGateDecision {
  readonly allowed: boolean;
  readonly target: MultiMediaExportTarget;
  readonly requiredIpScope: string;
  readonly blockCodes: readonly string[];
  readonly blockReasonsKo: readonly string[];
}

/** Fail-Closed C2PA + Rights BOM + 외주 워터마크 + 포맷별 3D 품질 게이트를 일괄 검증한다. */
export function evaluateMultiMediaExportGate(
  request: MultiMediaExportGateRequest,
): MultiMediaExportGateDecision {
  const requiredIpScope = Object.prototype.hasOwnProperty.call(
    MULTI_MEDIA_TARGET_TO_IP_SCOPE,
    request.target,
  )
    ? MULTI_MEDIA_TARGET_TO_IP_SCOPE[request.target]
    : undefined;
  const blockCodes: string[] = [];
  const blockReasonsKo: string[] = [];
  const { rightsBom, compression } = request.asset;

  if (!requiredIpScope) {
    return {
      allowed: false,
      target: request.target,
      requiredIpScope: "unknown",
      blockCodes: ["UNKNOWN_EXPORT_TARGET"],
      blockReasonsKo: ["지원하지 않는 크로스미디어 출고 포맷이므로 Fail-Closed로 차단했습니다."],
    };
  }

  if (!isSafePositiveTimestampMs(request.serverNowMs)) {
    blockCodes.push("INVALID_SERVER_TIMESTAMP");
    blockReasonsKo.push("유효한 서버 권위 시각이 없어 출고를 중단했습니다.");
  }

  if (rightsBom.c2paStatus === "revoked" || rightsBom.c2paStatus === "signature_invalid") {
    blockCodes.push("C2PA_PROVENANCE_FAILED");
    blockReasonsKo.push(
      `C2PA 서명 상태(${rightsBom.c2paStatus})가 유효하지 않아 출고를 차단했습니다.`,
    );
  } else if (
    request.tier === "enterprise" &&
    (rightsBom.c2paStatus !== "verified_signed" || !isValidSha256Digest(rightsBom.c2paManifestHash))
  ) {
    blockCodes.push("C2PA_MANIFEST_REQUIRED");
    blockReasonsKo.push("기업 상업 출고에는 검증된 C2PA 매니페스트 서명이 필수입니다.");
  }

  if (request.commercialExport) {
    if (rightsBom.licenseTier === "personal_non_commercial" || !rightsBom.commercialCleared) {
      blockCodes.push("PERSONAL_OR_UNCLEARED_LICENSE");
      blockReasonsKo.push("비상업·개인용 또는 권리 미확정 에셋은 상업 출고할 수 없습니다.");
    }
    if (
      rightsBom.licenseExpiresAtMs !== null &&
      (!Number.isFinite(rightsBom.licenseExpiresAtMs) ||
        !isSafePositiveTimestampMs(rightsBom.licenseExpiresAtMs) ||
        request.serverNowMs > rightsBom.licenseExpiresAtMs)
    ) {
      blockCodes.push("LICENSE_EXPIRED");
      blockReasonsKo.push("에셋 상업 라이선스 유효기간이 만료되었거나 유효하지 않습니다.");
    }
    if (!rightsBom.allowedIpScopes.includes(requiredIpScope)) {
      blockCodes.push("IP_SCOPE_NOT_COVERED");
      blockReasonsKo.push(
        `Rights BOM 권리 범위에 '${requiredIpScope}' 항목이 포함되지 않았습니다.`,
      );
    }
    if (
      request.tier === "enterprise" &&
      request.target !== "webtoon_npr" &&
      rightsBom.licenseTier !== "enterprise_multi_media" &&
      rightsBom.licenseTier !== "in_house_owned"
    ) {
      blockCodes.push("ENTERPRISE_CROSS_MEDIA_LICENSE_REQUIRED");
      blockReasonsKo.push(
        "기업 크로스미디어 마스터 출고는 기업 통합 라이선스 또는 사내 자사 에셋만 허용합니다.",
      );
    }
  }

  if (
    !Number.isFinite(compression.nonManifoldEdgeCount) ||
    !Number.isInteger(compression.nonManifoldEdgeCount) ||
    compression.nonManifoldEdgeCount !== 0 ||
    !Number.isFinite(compression.looseVertexCount) ||
    !Number.isInteger(compression.looseVertexCount) ||
    compression.looseVertexCount !== 0
  ) {
    blockCodes.push("NON_MANIFOLD_TOPOLOGY");
    blockReasonsKo.push("비매니폴드 엣지 또는 고립 정점이 남아 있거나 검증값이 유효하지 않아 3D 마스터 출고를 차단했습니다.");
  }
  if (request.target === "game_glb_lod") {
    const lodSet = Array.isArray(request.asset.supportedLodLevels)
      ? new Set(request.asset.supportedLodLevels)
      : new Set<number>();
    if (!lodSet.has(0) || !lodSet.has(1) || !lodSet.has(2)) {
      blockCodes.push("MISSING_GAME_LOD0_TO_2");
      blockReasonsKo.push("게임용 GLB 출고에는 LOD0·LOD1·LOD2 단계가 모두 포함되어야 합니다.");
    }
    if (!compression.meshoptCompressed || !compression.ktx2TexturesEncoded) {
      blockCodes.push("GAME_COMPRESSION_REQUIRED");
      blockReasonsKo.push("게임용 GLB 출고에는 Meshopt·KTX2 압축이 필수입니다.");
    }
  }
  if (
    request.target === "merch_3mf" &&
    (request.asset.watertightWallThicknessMm === null ||
      typeof request.asset.watertightWallThicknessMm !== "number" ||
      !Number.isFinite(request.asset.watertightWallThicknessMm) ||
      request.asset.watertightWallThicknessMm < 1.2)
  ) {
    blockCodes.push("MERCH_WALL_THICKNESS_UNSAFE");
    blockReasonsKo.push("굿즈 3MF 출고는 수밀 솔리드 및 최소 벽 두께 1.2mm 이상이어야 합니다.");
  }

  if (request.recipientKind === "external_vendor") {
    const wm = request.forensicWatermark;
    const verified =
      Boolean(wm) &&
      Boolean(request.watermarkVerificationSecret) &&
      wm !== null &&
      wm !== undefined &&
      wm.assetId === request.asset.assetId &&
      wm.assetChecksum === request.asset.geometryChecksum &&
      verifyForensicOutsourceWatermark(wm, request.watermarkVerificationSecret ?? "");
    if (!verified) {
      blockCodes.push("OUTSOURCE_WATERMARK_REQUIRED");
      blockReasonsKo.push(
        "외주 반출 3D 마스터에는 검증된 비가시 포렌식 워터마크 바인딩이 필수입니다.",
      );
    }
  }

  return {
    allowed: blockCodes.length === 0,
    target: request.target,
    requiredIpScope,
    blockCodes,
    blockReasonsKo,
  };
}

export interface CostCenterUsageEntry {
  readonly costCenterId: string;
  readonly departmentNameKo: string;
  readonly monthlyBudgetKrw: number;
  readonly monthlyCreditCap: number;
  readonly byokGpuComputeKrw: number;
  readonly cloudMcpBurstKrw: number;
  readonly licenseSeatKrw: number;
  readonly creditsConsumed: number;
}

export interface CostCenterChargebackSummary {
  readonly costCenterId: string;
  readonly departmentNameKo: string;
  readonly totalChargeKrw: number;
  readonly remainingBudgetKrw: number;
  readonly creditsConsumed: number;
  readonly remainingCredits: number;
  readonly overBudgetKrw: boolean;
  readonly overCreditCap: boolean;
}

export interface CostCenterChargebackLedgerResult {
  readonly withinAllCaps: boolean;
  readonly orgTotalKrw: number;
  readonly orgTotalCredits: number;
  readonly orgOverBudgetKrw: boolean;
  readonly orgOverCreditCap: boolean;
  readonly overBudgetCostCenterIds: readonly string[];
  readonly overCreditCapCostCenterIds: readonly string[];
  readonly departments: readonly CostCenterChargebackSummary[];
  readonly ledgerHash: Sha256Digest;
}

/** 부서별 코스트센터 정수 KRW·크레딧 배부 원장과 월 상한 초과 여부를 계산한다(부동소수점 오차 0). */
export function computeCostCenterChargebackLedger(input: {
  readonly orgId: string;
  readonly billingMonth: string;
  readonly orgBudgetCapKrw: number;
  readonly orgCreditCap: number;
  readonly entries: readonly CostCenterUsageEntry[];
}): CostCenterChargebackLedgerResult {
  if (
    !normalizeNonEmptyText(input.orgId) ||
    !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.billingMonth) ||
    !isSafeNonNegativeInt(input.orgBudgetCapKrw) ||
    !isSafeNonNegativeInt(input.orgCreditCap)
  ) {
    throw new RangeError("정산 조직 ID, 청구 월(YYYY-MM), 정수 예산 상한이 유효해야 합니다.");
  }

  const seenIds = new Set<string>();
  const departments: CostCenterChargebackSummary[] = [];
  let orgTotalKrwBig = BigInt(0);
  let orgTotalCreditsBig = BigInt(0);

  for (const entry of input.entries) {
    const id = normalizeNonEmptyText(entry.costCenterId);
    if (!id || seenIds.has(id) || isForbiddenObjectKey(id)) {
      throw new RangeError(
        `중복되었거나 유효하지 않은 코스트센터 ID입니다: ${String(entry.costCenterId)}`,
      );
    }
    seenIds.add(id);
    const ints = [
      entry.monthlyBudgetKrw,
      entry.monthlyCreditCap,
      entry.byokGpuComputeKrw,
      entry.cloudMcpBurstKrw,
      entry.licenseSeatKrw,
      entry.creditsConsumed,
    ];
    if (ints.some((value) => !isSafeNonNegativeInt(value))) {
      throw new RangeError(
        `코스트센터(${id})의 모든 금액·크레딧 항목은 0 이상의 안전한 정수여야 합니다.`,
      );
    }

    const totalBig =
      BigInt(entry.byokGpuComputeKrw) +
      BigInt(entry.cloudMcpBurstKrw) +
      BigInt(entry.licenseSeatKrw);
    if (totalBig > MAX_SAFE_BIGINT) {
      throw new RangeError(`코스트센터(${id}) 합산 금액이 안전 정수 범위를 초과했습니다.`);
    }
    const totalChargeKrw = Number(totalBig);
    orgTotalKrwBig += totalBig;
    orgTotalCreditsBig += BigInt(entry.creditsConsumed);
    if (orgTotalKrwBig > MAX_SAFE_BIGINT || orgTotalCreditsBig > MAX_SAFE_BIGINT) {
      throw new RangeError("조직 전체 누적 금액 또는 크레딧이 안전 정수 범위를 초과했습니다.");
    }

    departments.push({
      costCenterId: id,
      departmentNameKo: entry.departmentNameKo,
      totalChargeKrw,
      remainingBudgetKrw: Math.max(0, entry.monthlyBudgetKrw - totalChargeKrw),
      creditsConsumed: entry.creditsConsumed,
      remainingCredits: Math.max(0, entry.monthlyCreditCap - entry.creditsConsumed),
      overBudgetKrw: totalChargeKrw > entry.monthlyBudgetKrw,
      overCreditCap: entry.creditsConsumed > entry.monthlyCreditCap,
    });
  }

  const orgTotalKrw = Number(orgTotalKrwBig);
  const orgTotalCredits = Number(orgTotalCreditsBig);
  const orgOverBudgetKrw = orgTotalKrw > input.orgBudgetCapKrw;
  const orgOverCreditCap = orgTotalCredits > input.orgCreditCap;
  const overBudgetCostCenterIds = departments
    .filter((d) => d.overBudgetKrw)
    .map((d) => d.costCenterId);
  const overCreditCapCostCenterIds = departments
    .filter((d) => d.overCreditCap)
    .map((d) => d.costCenterId);

  const ledgerHash = computeOrgLedgerSha256("toonstudio.enterprise.chargeback.ledger.v1", {
    orgId: input.orgId,
    billingMonth: input.billingMonth,
    orgTotalKrw,
    orgTotalCredits,
    departments,
  });

  return {
    withinAllCaps:
      !orgOverBudgetKrw &&
      !orgOverCreditCap &&
      overBudgetCostCenterIds.length === 0 &&
      overCreditCapCostCenterIds.length === 0,
    orgTotalKrw,
    orgTotalCredits,
    orgOverBudgetKrw,
    orgOverCreditCap,
    overBudgetCostCenterIds,
    overCreditCapCostCenterIds,
    departments,
    ledgerHash,
  };
}
