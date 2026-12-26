/**
 * Wave 144 — 검증된 상업 안전 카탈로그 기반 태그 자카드(Jaccard) 대체 어셋 매칭 및 재감사 솔버.
 *
 * - 동일 카테고리·요청 배포 범위 100% 충족·유효기간·좌석 여유·상업 등급을 모두 만족하는 후보만 채택한다.
 * - 대체 적용 후 원본 프로젝트를 변형하지 않은 불변 사본으로 재감사해 `exportCleared === true`를 입증한다.
 */

import {
  auditEpisodeRightsBomClearance,
  computeTagJaccardSimilarity,
  isAttributionMandatory,
  isEditorialOnlyLicenseTier,
  isNonCommercialLicenseTier,
  parseIsoDateToUtcDayNumber,
  resolveEffectiveAllowedScopes,
  resolveExpiringWindowDays,
} from "./rights-bom-clearance-engine";
import {
  RIGHTS_BOM_CATEGORY_LABELS_KO,
  type AppliedAssetReplacement,
  type AssetReplacementRecommendation,
  type AssetRightsAuditRecord,
  type CommercialDistributionScope,
  type RightsBomAssetEntry,
  type RightsBomAuditOptions,
  type RightsBomClearanceAuditResult,
  type RightsBomViolationCode,
  type SafeCatalogAssetEntry,
  type SafeReplacementCandidateScore,
  type SafeReplacementOptions,
  type SafeReplacementPlan,
  type SafeReplacementReauditResult,
  type StudioEpisodeRightsBomProject,
} from "./rights-bom-types";

export const DEFAULT_MAX_REPLACEMENT_ALTERNATIVES = 3;

interface SeatPool {
  limit: number;
  used: number;
  readonly reservedBySource: Map<string, number>;
}

/** 같은 어셋의 기존 사용량은 계약 전체 수치다. 중복 관측은 가장 보수적인 수치로 합친다. */
function collectSeatPools(audit: RightsBomClearanceAuditResult, catalog: readonly SafeCatalogAssetEntry[]): Map<string, SeatPool> {
  const pools = new Map<string, SeatPool>();
  const record = (id: string, limit: number, used: number) => {
    const prior = pools.get(id);
    const valid = Number.isFinite(limit) && Number.isFinite(used) && limit >= 0 && used >= 0;
    const reservedBySource = prior?.reservedBySource ?? new Map<string, number>();
    pools.set(id, valid
      ? { limit: Math.min(prior?.limit ?? limit, limit), used: Math.max(prior?.used ?? used, used), reservedBySource }
      : { limit: Number.NaN, used: Number.NaN, reservedBySource });
  };
  for (const item of audit.assetAudits) if (item) record(item.assetId, item.seatLimit, item.activeTeamSeatsUsed);
  for (const item of catalog) if (item) record(item.assetId, item.seatLimit, item.existingSeatsInUse ?? 0);
  return pools;
}

function evaluateCandidateEligibility(
  blocked: AssetRightsAuditRecord,
  candidate: SafeCatalogAssetEntry,
  requestedScopes: readonly CommercialDistributionScope[],
  releaseDay: number | null,
  expiringSoonWindowDays: number,
  excludeExpiringSoonCandidates: boolean,
  pool: SeatPool | undefined,
): SafeReplacementCandidateScore | null {
  if (candidate.assetId === blocked.assetId) return null;
  if (candidate.category !== blocked.category) return null;
  if (candidate.commercialClearanceVerified === false) return null;
  if (
    isNonCommercialLicenseTier(candidate.licenseTier) ||
    isEditorialOnlyLicenseTier(candidate.licenseTier)
  ) {
    return null;
  }

  const effectiveScopes = resolveEffectiveAllowedScopes(
    candidate.licenseTier,
    candidate.allowedScopes,
  );
  const scopeSet = new Set<CommercialDistributionScope>(effectiveScopes);
  for (let i = 0; i < requestedScopes.length; i += 1) {
    const scope = requestedScopes[i];
    if (scope !== undefined && !scopeSet.has(scope)) return null;
  }

  let daysUntilExpiry: number | null = null;
  let isExpiringSoon = false;
  if (candidate.expiresOnIso !== undefined) {
    const expiryDay = parseIsoDateToUtcDayNumber(candidate.expiresOnIso);
    if (releaseDay === null || expiryDay === null) return null;
    daysUntilExpiry = expiryDay - releaseDay;
    if (daysUntilExpiry < 0) return null;
    isExpiringSoon = daysUntilExpiry <= expiringSoonWindowDays;
    if (excludeExpiringSoonCandidates && isExpiringSoon) return null;
  }

  const requiredSeats = blocked.activeTeamSeatsUsed;
  if (!pool || !Number.isFinite(pool.limit) || !Number.isFinite(pool.used)
    || !Number.isFinite(requiredSeats) || requiredSeats < 0) return null;
  // 동일 원본의 여러 컷 레코드는 계약 전체 사용량을 반복 관측한 것이다.
  const previousReservation = pool.reservedBySource.get(blocked.assetId) ?? 0;
  const projectedSeatsUsed = pool.used + Math.max(0, requiredSeats - previousReservation);
  if (!Number.isFinite(projectedSeatsUsed) || projectedSeatsUsed > pool.limit) return null;

  const { jaccardSimilarity, sharedTags, unionTagCount } =
    computeTagJaccardSimilarity(blocked.tags, candidate.tags);

  return {
    candidate,
    jaccardSimilarity,
    sharedTags,
    unionTagCount,
    projectedSeatsUsed,
    spareSeatsAfterSwap: pool.limit - projectedSeatsUsed,
    daysUntilExpiry,
    isExpiringSoon,
    effectiveAttributionRequired: isAttributionMandatory(
      candidate.licenseTier,
      candidate.attributionRequired,
    ),
  };
}

function compareReplacementScores(
  a: SafeReplacementCandidateScore,
  b: SafeReplacementCandidateScore,
): number {
  if (a.jaccardSimilarity !== b.jaccardSimilarity) {
    return b.jaccardSimilarity - a.jaccardSimilarity;
  }
  if (a.sharedTags.length !== b.sharedTags.length) {
    return b.sharedTags.length - a.sharedTags.length;
  }
  if (a.isExpiringSoon !== b.isExpiringSoon) {
    return a.isExpiringSoon ? 1 : -1;
  }
  if (a.effectiveAttributionRequired !== b.effectiveAttributionRequired) {
    return a.effectiveAttributionRequired ? 1 : -1;
  }
  if (a.spareSeatsAfterSwap !== b.spareSeatsAfterSwap) {
    return b.spareSeatsAfterSwap - a.spareSeatsAfterSwap;
  }
  return a.candidate.assetId.localeCompare(b.candidate.assetId);
}

/**
 * 차단된 어셋별로 검증된 상업 안전 카탈로그에서 태그 자카드 유사도 기반 최적 대체 어셋을 매칭한다.
 */
export function recommendSafeAssetReplacements(
  auditResult: RightsBomClearanceAuditResult,
  safeCatalog: readonly SafeCatalogAssetEntry[],
  options?: SafeReplacementOptions,
): SafeReplacementPlan {
  const expiringSoonWindowDays = resolveExpiringWindowDays(
    options?.expiringSoonWindowDays ?? auditResult.expiringSoonWindowDays,
  );
  const maxAlternatives = Math.max(
    1,
    Math.floor(
      options?.maxAlternativesPerAsset ?? DEFAULT_MAX_REPLACEMENT_ALTERNATIVES,
    ),
  );
  const excludeExpiringSoon = options?.excludeExpiringSoonCandidates === true;
  const allowCreditFix = options?.autoIncludeAttributionCredits !== false;
  const releaseDay = parseIsoDateToUtcDayNumber(auditResult.releaseDateIso);
  const pools = collectSeatPools(auditResult, safeCatalog);
  const preferCreditFix = options?.preferCreditFixForAttributionOnly !== false;

  const recommendations: AssetReplacementRecommendation[] = [];
  let matchedCount = 0;
  let unmatchedCount = 0;
  let allBlockersResolvable = true;

  for (let i = 0; i < auditResult.assetAudits.length; i += 1) {
    const record = auditResult.assetAudits[i];
    if (!record || record.status !== "blocked") continue;

    const blockerCodes: RightsBomViolationCode[] = [];
    for (let v = 0; v < record.violations.length; v += 1) {
      const violation = record.violations[v];
      if (violation && violation.severity === "blocker") {
        blockerCodes.push(violation.code);
      }
    }
    const creditOnlyFixAvailable =
      blockerCodes.length === 1 &&
      blockerCodes[0] === "missing-attribution-credit";

    const scored: SafeReplacementCandidateScore[] = [];
    for (let c = 0; c < safeCatalog.length; c += 1) {
      const candidate = safeCatalog[c];
      if (!candidate) continue;
      const evaluated = evaluateCandidateEligibility(
        record,
        candidate,
        auditResult.requestedScopes,
        releaseDay,
        expiringSoonWindowDays,
        excludeExpiringSoon,
        pools.get(candidate.assetId),
      );
      if (evaluated !== null) scored.push(evaluated);
    }

    scored.sort(compareReplacementScores);
    const alternatives = scored.slice(0, maxAlternatives);
    const bestMatch = alternatives[0] ?? null;

    if (bestMatch !== null) {
      matchedCount += 1;
      // 적용 단계에서 저작자 표기로 해결할 항목은 좌석을 소비하지 않는다.
      if (!(creditOnlyFixAvailable && allowCreditFix && preferCreditFix)) {
        const pool = pools.get(bestMatch.candidate.assetId);
        if (pool) {
          pool.used = bestMatch.projectedSeatsUsed;
          pool.reservedBySource.set(record.assetId, Math.max(
            pool.reservedBySource.get(record.assetId) ?? 0, record.activeTeamSeatsUsed,
          ));
        }
      }
    } else unmatchedCount += 1;

    if (!(bestMatch !== null || (allowCreditFix && creditOnlyFixAvailable))) {
      allBlockersResolvable = false;
    }

    const unmatchedReasonKo =
      bestMatch === null
        ? creditOnlyFixAvailable
          ? `대체 카탈로그 후보는 없으나 ${record.nameKo}의 저작자 표기를 엔딩 크레딧에 반영하면 출고가 가능해요.`
          : `동일 카테고리(${RIGHTS_BOM_CATEGORY_LABELS_KO[record.category]}) 중 요청 배포 범위·유효기간·좌석 여유를 모두 충족하는 상업 안전 대체 소재가 없어요.`
        : null;

    recommendations.push({
      blockedAssetId: record.assetId,
      blockedAssetNameKo: record.nameKo,
      category: record.category,
      blockerCodes,
      creditOnlyFixAvailable,
      bestMatch,
      alternatives,
      unmatchedReasonKo,
    });
  }

  return {
    episodeId: auditResult.episodeId,
    releaseDateIso: auditResult.releaseDateIso,
    requestedScopes: auditResult.requestedScopes,
    recommendations,
    matchedCount,
    unmatchedCount,
    allBlockersResolvable,
  };
}

/**
 * 차단 어셋에 안전 대체 어셋(및 필수 크레딧 자동 반영)을 적용하고 재감사해 출고 승인 여부를 입증한다.
 */
export function applySafeReplacementsAndReaudit(
  project: StudioEpisodeRightsBomProject,
  safeCatalog: readonly SafeCatalogAssetEntry[],
  options?: SafeReplacementOptions,
): SafeReplacementReauditResult {
  const auditOptions: RightsBomAuditOptions = {
    expiringSoonWindowDays: options?.expiringSoonWindowDays,
  };
  const initialAudit = auditEpisodeRightsBomClearance(project, auditOptions);
  const replacementPlan = recommendSafeAssetReplacements(
    initialAudit,
    safeCatalog,
    options,
  );

  const autoIncludeAttributionCredits =
    options?.autoIncludeAttributionCredits !== false;
  const preferCreditFixForAttributionOnly =
    options?.preferCreditFixForAttributionOnly !== false;

  let auditIndex = 0;
  let recommendationIndex = 0;
  const finalSeatsByAssetId = new Map<string, number>();

  const appliedSwaps: AppliedAssetReplacement[] = [];
  const autoCreditedAssetIds: string[] = [];
  const unresolvedBlockedAssetIds: string[] = [];
  const updatedAssets: RightsBomAssetEntry[] = [];

  for (let i = 0; i < project.assets.length; i += 1) {
    const original = project.assets[i];
    if (!original) continue;
    const audited = initialAudit.assetAudits[auditIndex++];
    const recommendation = audited?.status === "blocked" ? replacementPlan.recommendations[recommendationIndex++] : undefined;
    if (!recommendation) {
      updatedAssets.push(original);
      continue;
    }

    if (
      recommendation.creditOnlyFixAvailable &&
      autoIncludeAttributionCredits &&
      (preferCreditFixForAttributionOnly || recommendation.bestMatch === null)
    ) {
      autoCreditedAssetIds.push(original.assetId);
      updatedAssets.push({ ...original, attributionIncludedInCredits: true });
      continue;
    }

    if (recommendation.bestMatch !== null) {
      const match = recommendation.bestMatch;
      const candidate = match.candidate;
      finalSeatsByAssetId.set(candidate.assetId, match.projectedSeatsUsed);
      const includeCredit = match.effectiveAttributionRequired
        ? autoIncludeAttributionCredits
        : false;
      updatedAssets.push({
        assetId: candidate.assetId,
        nameKo: candidate.nameKo,
        category: candidate.category,
        vendor: candidate.vendor,
        licenseTier: candidate.licenseTier,
        allowedScopes: candidate.allowedScopes,
        seatLimit: candidate.seatLimit,
        activeTeamSeatsUsed: match.projectedSeatsUsed,
        expiresOnIso: candidate.expiresOnIso,
        attributionRequired: candidate.attributionRequired,
        attributionIncludedInCredits: includeCredit,
        attributionTemplateKo: candidate.attributionTemplateKo,
        licenseReferenceCode: candidate.licenseReferenceCode,
        tags: candidate.tags,
        usedInCutIds: original.usedInCutIds,
      });
      appliedSwaps.push({
        fromAssetId: original.assetId,
        fromAssetNameKo: original.nameKo,
        toAssetId: candidate.assetId,
        toAssetNameKo: candidate.nameKo,
        toVendor: candidate.vendor,
        category: candidate.category,
        jaccardSimilarity: match.jaccardSimilarity,
        sharedTags: match.sharedTags,
        usedInCutIds: Array.from(new Set(original.usedInCutIds)).sort(),
      });
      if (match.effectiveAttributionRequired && includeCredit) {
        autoCreditedAssetIds.push(candidate.assetId);
      }
      continue;
    }

    unresolvedBlockedAssetIds.push(original.assetId);
    updatedAssets.push(original);
  }

  const updatedProject: StudioEpisodeRightsBomProject = {
    ...project,
    // 어셋 ID가 같은 레코드 모두 계약의 최종 누적 좌석 수를 기록한다.
    // 원본 컷/크레딧/권리 메타데이터는 유지한다.
    assets: updatedAssets.map(asset => {
      const used = finalSeatsByAssetId.get(asset.assetId);
      return used === undefined ? asset : { ...asset, activeTeamSeatsUsed: used };
    }),
  };
  const reAudit = auditEpisodeRightsBomClearance(updatedProject, auditOptions);

  return {
    initialAudit,
    replacementPlan,
    updatedProject,
    appliedSwaps,
    autoCreditedAssetIds,
    unresolvedBlockedAssetIds,
    reAudit,
    clearedAfterReaudit: reAudit.exportCleared && reAudit.blockerCount === 0,
  };
}
