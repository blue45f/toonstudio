/**
 * 조직 규모별 실무 운영 게이트:
 * - 1인 작가: 1장→30컷 시트 상한 및 회차 간 소품·의상·흉터 연속성 검증
 * - 소규모 스튜디오: 회차 60컷 체크아웃·레드라인→3D 카메라 패치·팀 승인 0cr 굿즈 프린팅 게이트
 * - 대규모 기업: RBAC + 6대 IP 권리 범위 Allowlist 및 글로벌 8개 권역 간판·통화·연령 심의 프리플라이트
 */

import {
  isSafeNonNegativeInt,
  isSafePositiveInt,
  normalizeNonEmptyText,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import {
  AGE_RATING_ORDER,
  ENTERPRISE_RBAC_ACTIONS,
  ENTERPRISE_RBAC_ROLES,
  GLOBAL_8_LOCALES,
  GLOBAL_LOCALE_CURRENCY_CODES,
  IP_SCOPE_LICENSES,
  type AgeRatingTier,
  type ContinuityStateRecord,
  type EnterpriseRbacAction,
  type EnterpriseRbacRole,
  type GlobalLocalizationLocale,
  type IpScopeLicense,
  type OrganizationScaleTier,
} from "./org-ecosystem-types";
import { getOrganizationTierProfile } from "./org-tier-capability-matrix";

export interface SoloContinuityCheckInput {
  readonly tier: OrganizationScaleTier;
  readonly requestedSheetCutCount: number;
  readonly previousEpisode: ContinuityStateRecord;
  readonly nextEpisode: ContinuityStateRecord;
  readonly approvedCostumeChange?: boolean;
}

export interface SoloContinuityCheckResult {
  readonly ok: boolean;
  readonly cutSheetWithinQuota: boolean;
  readonly alertsKo: readonly string[];
}

/** 1장→30컷 시트 상한 및 회차 간 소품·의상·영구 흉터 연속성을 검증한다. */
export function evaluateSoloContinuityTracker(
  input: SoloContinuityCheckInput,
): SoloContinuityCheckResult {
  const profile = getOrganizationTierProfile(input.tier);
  if (
    !isSafePositiveInt(input.requestedSheetCutCount) ||
    !isSafePositiveInt(input.previousEpisode.episodeNumber) ||
    !isSafePositiveInt(input.nextEpisode.episodeNumber)
  ) {
    throw new RangeError("컷 시트 수량과 회차 번호는 1 이상의 안전한 정수여야 합니다.");
  }

  const alertsKo: string[] = [];
  const cutSheetWithinQuota = input.requestedSheetCutCount <= profile.singleImageToCutSheetMax;
  if (!cutSheetWithinQuota) {
    alertsKo.push(
      `1장 기준 컷 시트 상한(${profile.singleImageToCutSheetMax}컷)을 초과했습니다(요청 ${input.requestedSheetCutCount}컷).`,
    );
  }
  if (input.previousEpisode.characterId !== input.nextEpisode.characterId) {
    alertsKo.push("서로 다른 캐릭터 기록을 연속성 비교 대상으로 지정했습니다.");
  } else if (input.nextEpisode.episodeNumber <= input.previousEpisode.episodeNumber) {
    alertsKo.push("다음 회차 번호는 이전 회차보다 커야 연속성을 검사할 수 있습니다.");
  } else {
    const nextScarSet = new Set(input.nextEpisode.permanentScarIds);
    for (const scarId of input.previousEpisode.permanentScarIds) {
      if (!nextScarSet.has(scarId)) {
        alertsKo.push(`영구 흉터(${scarId})가 ${input.nextEpisode.episodeNumber}화에서 누락되었습니다.`);
      }
    }
    if (
      input.previousEpisode.costumeId !== input.nextEpisode.costumeId &&
      !input.approvedCostumeChange
    ) {
      alertsKo.push(
        `의상 변경 승인 없이 복장이 바뀌었습니다(${input.previousEpisode.costumeId} → ${input.nextEpisode.costumeId}).`,
      );
    }
    const nextPropSet = new Set(input.nextEpisode.activePropIds);
    for (const propId of input.previousEpisode.activePropIds) {
      if (!nextPropSet.has(propId)) {
        alertsKo.push(`핵심 소품(${propId})이 다음 회차 목록에서 빠졌습니다.`);
      }
    }
  }

  return { ok: alertsKo.length === 0, cutSheetWithinQuota, alertsKo };
}

export interface StudioCheckoutAndMerchGateInput {
  readonly tier: OrganizationScaleTier;
  readonly episodeCutCount: number;
  readonly activeRedlineCameraPatchCount: number;
  readonly merchPrintRequest?: {
    readonly teamLeadApproved: boolean;
    readonly nonManifoldEdgeCount: number;
    readonly minWallThicknessMm: number;
    readonly creditCost: number;
  };
}

export interface StudioCheckoutAndMerchGateResult {
  readonly allowed: boolean;
  readonly blockReasonsKo: readonly string[];
}

/** 소규모 스튜디오 60컷 체크아웃·레드라인 3D 카메라 패치·팀 승인 0cr 굿즈 프린팅 게이트를 검증한다. */
export function evaluateSmallStudioPrintabilityAndCheckoutGate(
  input: StudioCheckoutAndMerchGateInput,
): StudioCheckoutAndMerchGateResult {
  const profile = getOrganizationTierProfile(input.tier);
  const blockReasonsKo: string[] = [];

  if (
    !isSafePositiveInt(input.episodeCutCount) ||
    !isSafeNonNegativeInt(input.activeRedlineCameraPatchCount)
  ) {
    throw new RangeError("회차 컷 수와 레드라인 패치 수는 안전한 정수여야 합니다.");
  }
  if (input.episodeCutCount > profile.episodeCheckoutCutCapacity) {
    blockReasonsKo.push(
      `${profile.labelKo} 회차 체크아웃 한도(${profile.episodeCheckoutCutCapacity}컷)를 초과했습니다.`,
    );
  }
  if (input.activeRedlineCameraPatchCount > 0 && !profile.redlineTo3dCameraPatch) {
    blockReasonsKo.push("레드라인→3D 카메라 패치는 소규모 스튜디오 이상에서 사용할 수 있습니다.");
  }

  if (input.merchPrintRequest) {
    const merch = input.merchPrintRequest;
    if (!profile.teamMerchZeroCreditPrintabilityGate) {
      blockReasonsKo.push("팀 승인 0cr 굿즈 프린팅 게이트는 소규모 스튜디오 이상에서 활성화됩니다.");
    }
    if (!merch.teamLeadApproved) {
      blockReasonsKo.push("팀장 승인 없이 굿즈 프린팅 패키지(3MF/STL)를 출고할 수 없습니다.");
    }
    if (!isSafeNonNegativeInt(merch.nonManifoldEdgeCount) || merch.nonManifoldEdgeCount > 0) {
      blockReasonsKo.push(
        `비매니폴드 엣지(${merch.nonManifoldEdgeCount}개)가 남아 있어 3D 프린팅을 차단했습니다.`,
      );
    }
    if (!Number.isFinite(merch.minWallThicknessMm) || merch.minWallThicknessMm < 1.2) {
      blockReasonsKo.push("최소 벽 두께(1.2mm) 미달로 프린팅 파손 위험이 있어 차단했습니다.");
    }
    if (!isSafeNonNegativeInt(merch.creditCost) || merch.creditCost !== 0) {
      blockReasonsKo.push("스튜디오 자체 굿즈 프린팅 검수 게이트는 0cr 정책을 지켜야 합니다.");
    }
  }

  return { allowed: blockReasonsKo.length === 0, blockReasonsKo };
}

const ENTERPRISE_ROLE_ALLOWLIST: Readonly<
  Record<EnterpriseRbacRole, ReadonlySet<EnterpriseRbacAction>>
> = Object.freeze({
  ip_executive_pd: new Set<EnterpriseRbacAction>([
    "manage_federated_worldview",
    "publish_shared_3d_master",
    "export_cross_media_master",
    "configure_byok_gpu_budget",
    "run_locale_preflight",
    "edit_assigned_cut_proxy",
    "download_unwatermarked_master",
  ]),
  worldview_steward: new Set<EnterpriseRbacAction>([
    "manage_federated_worldview",
    "publish_shared_3d_master",
    "run_locale_preflight",
  ]),
  label_director: new Set<EnterpriseRbacAction>([
    "publish_shared_3d_master",
    "export_cross_media_master",
    "run_locale_preflight",
    "edit_assigned_cut_proxy",
  ]),
  internal_3d_artist: new Set<EnterpriseRbacAction>([
    "publish_shared_3d_master",
    "edit_assigned_cut_proxy",
  ]),
  localization_qa: new Set<EnterpriseRbacAction>(["run_locale_preflight"]),
  external_vendor: new Set<EnterpriseRbacAction>(["edit_assigned_cut_proxy"]),
});

const ROLE_SET = new Set<string>(ENTERPRISE_RBAC_ROLES);
const ACTION_SET = new Set<string>(ENTERPRISE_RBAC_ACTIONS);
const IP_SCOPE_SET = new Set<string>(IP_SCOPE_LICENSES);

/** 기업 RBAC 및 6대 IP 라이선스 범위를 Fail-Closed Allowlist로 검증한다. */
export function evaluateEnterpriseRbacAndIpScope(input: {
  readonly role: EnterpriseRbacRole;
  readonly action: EnterpriseRbacAction;
  readonly requestedIpScope: IpScopeLicense;
  readonly grantedIpScopes: readonly IpScopeLicense[];
}): { readonly allowed: boolean; readonly reasonCode: string; readonly messageKo: string } {
  if (!ROLE_SET.has(input.role) || !ACTION_SET.has(input.action)) {
    return {
      allowed: false,
      reasonCode: "UNKNOWN_ROLE_OR_ACTION",
      messageKo: "미등록 역할 또는 행동 요청이므로 Fail-Closed 정책으로 차단했습니다.",
    };
  }
  if (!IP_SCOPE_SET.has(input.requestedIpScope)) {
    return {
      allowed: false,
      reasonCode: "UNKNOWN_IP_SCOPE",
      messageKo: "알 수 없는 IP 권리 범위 요청을 차단했습니다.",
    };
  }
  const roleAllowed = ENTERPRISE_ROLE_ALLOWLIST[input.role].has(input.action);
  if (!roleAllowed) {
    return {
      allowed: false,
      reasonCode: "RBAC_ACTION_DENIED",
      messageKo: `역할(${input.role})에는 요청 작업(${input.action}) 권한이 없습니다.`,
    };
  }
  const granted = new Set<string>(input.grantedIpScopes);
  if (!granted.has(input.requestedIpScope)) {
    return {
      allowed: false,
      reasonCode: "IP_SCOPE_NOT_LICENSED",
      messageKo: `계약된 IP 권리 범위에 '${input.requestedIpScope}' 항목이 없어 차단했습니다.`,
    };
  }
  return {
    allowed: true,
    reasonCode: "ALLOW",
    messageKo: `기업 RBAC 및 IP 권리(${input.requestedIpScope}) 검증을 통과했습니다.`,
  };
}

export interface GlobalLocaleAssetEntry {
  readonly locale: GlobalLocalizationLocale;
  readonly signageTextureRef: string;
  readonly currencyCode: string;
  readonly contentAgeRating: AgeRatingTier;
  readonly targetPlatformMaxAgeRating: AgeRatingTier;
}

/** 글로벌 8개 권역 3D 간판·통화 텍스처 로컬라이징 및 연령 심의 프리플라이트를 검증한다. */
export function evaluateGlobal8LocalePreflight(
  entries: readonly GlobalLocaleAssetEntry[],
): {
  readonly readyForGlobalRelease: boolean;
  readonly coveredLocales: readonly GlobalLocalizationLocale[];
  readonly missingLocales: readonly GlobalLocalizationLocale[];
  readonly issuesKo: readonly string[];
} {
  const byLocale = new Map<GlobalLocalizationLocale, GlobalLocaleAssetEntry>();
  const issuesKo: string[] = [];

  for (const entry of entries) {
    if (byLocale.has(entry.locale)) {
      issuesKo.push(`권역(${entry.locale}) 로컬라이징 항목이 중복되었습니다.`);
      continue;
    }
    byLocale.set(entry.locale, entry);
    if (!normalizeNonEmptyText(entry.signageTextureRef)) {
      issuesKo.push(`${entry.locale} 3D 간판 텍스처 참조가 비어 있습니다.`);
    }
    const expectedCurrency = GLOBAL_LOCALE_CURRENCY_CODES[entry.locale];
    if (entry.currencyCode !== expectedCurrency) {
      issuesKo.push(
        `${entry.locale} 통화 표기가 일치하지 않습니다(기대 ${expectedCurrency}, 현재 ${entry.currencyCode}).`,
      );
    }
    if (AGE_RATING_ORDER[entry.contentAgeRating] > AGE_RATING_ORDER[entry.targetPlatformMaxAgeRating]) {
      issuesKo.push(
        `${entry.locale} 연령 등급(${entry.contentAgeRating})이 플랫폼 허용 상한(${entry.targetPlatformMaxAgeRating})을 초과했습니다.`,
      );
    }
  }

  const coveredLocales = GLOBAL_8_LOCALES.filter((loc) => byLocale.has(loc));
  const missingLocales = GLOBAL_8_LOCALES.filter((loc) => !byLocale.has(loc));
  if (missingLocales.length > 0) {
    issuesKo.push(`글로벌 8개 권역 중 누락된 지역이 있습니다: ${missingLocales.join(", ")}`);
  }

  return {
    readyForGlobalRelease: issuesKo.length === 0 && missingLocales.length === 0,
    coveredLocales,
    missingLocales,
    issuesKo,
  };
}
