/**
 * 4단계 조직 규모별 역량·제약·거버넌스 매트릭스 및 3D 워크플로 라우팅 정책 엔진.
 */

import {
  deepFreeze,
  isSafeNonNegativeInt,
  isSafePositiveInt,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import {
  IP_SCOPE_LICENSES,
  ORGANIZATION_SCALE_LABELS_KO,
  type IpScopeLicense,
  type OrganizationScaleTier,
  type Workflow3dRoutingLane,
} from "./org-ecosystem-types";

export interface OrganizationTierCapabilityProfile {
  readonly tier: OrganizationScaleTier;
  readonly labelKo: string;
  readonly minMembers: number;
  readonly maxMembers: number | null;
  readonly default3dRouting: Workflow3dRoutingLane;
  readonly allowed3dRoutingLanes: readonly Workflow3dRoutingLane[];
  readonly defaultMonthlyCreditCap: number;
  readonly creditSoftWarningPct: number;
  readonly singleImageToCutSheetMax: number;
  readonly crossEpisodeContinuityTracker: boolean;
  readonly offlineOpfsSqliteLorePack: boolean;
  readonly duoLiveStageHandshake: boolean;
  readonly duoWriteScopeIsolation: boolean;
  readonly duoCanonDriftAlerts: boolean;
  readonly duoRevenueSplitRightsBom: boolean;
  readonly sharedAssetPoolSemanticBranching: boolean;
  readonly maxDelitSkinsPerGeometry: number;
  readonly episodeCheckoutCutCapacity: number;
  readonly redlineTo3dCameraPatch: boolean;
  readonly multiTitleWorldviewInheritance: boolean;
  readonly maxSharedTitles: number | null;
  readonly teamMerchZeroCreditPrintabilityGate: boolean;
  readonly federatedMultiLabelGovernance: boolean;
  readonly fineGrainedRbacIpScopes: readonly IpScopeLicense[];
  readonly outsourceForensicWatermarkRequired: boolean;
  readonly failClosedC2paRightsBomGate: boolean;
  readonly byokOnPremGpuOffload: boolean;
  readonly departmentCostCenterChargeback: boolean;
  readonly global8LocaleLocalizationPreflight: boolean;
  readonly crossMediaMasterHub: boolean;
}

export const ORG_TIER_CAPABILITY_MATRIX: Readonly<
  Record<OrganizationScaleTier, OrganizationTierCapabilityProfile>
> = deepFreeze({
  solo: {
    tier: "solo",
    labelKo: ORGANIZATION_SCALE_LABELS_KO.solo,
    minMembers: 1,
    maxMembers: 1,
    default3dRouting: "local_blender_zero_cost",
    allowed3dRoutingLanes: [
      "local_blender_zero_cost",
      "procedural_wasm_zero_cost",
      "cloud_mcp_hero_escalation",
    ],
    defaultMonthlyCreditCap: 300,
    creditSoftWarningPct: 80,
    singleImageToCutSheetMax: 30,
    crossEpisodeContinuityTracker: true,
    offlineOpfsSqliteLorePack: true,
    duoLiveStageHandshake: false,
    duoWriteScopeIsolation: false,
    duoCanonDriftAlerts: false,
    duoRevenueSplitRightsBom: false,
    sharedAssetPoolSemanticBranching: false,
    maxDelitSkinsPerGeometry: 2,
    episodeCheckoutCutCapacity: 30,
    redlineTo3dCameraPatch: false,
    multiTitleWorldviewInheritance: false,
    maxSharedTitles: 1,
    teamMerchZeroCreditPrintabilityGate: false,
    federatedMultiLabelGovernance: false,
    fineGrainedRbacIpScopes: ["webtoon"],
    outsourceForensicWatermarkRequired: false,
    failClosedC2paRightsBomGate: false,
    byokOnPremGpuOffload: false,
    departmentCostCenterChargeback: false,
    global8LocaleLocalizationPreflight: false,
    crossMediaMasterHub: false,
  },
  duo: {
    tier: "duo",
    labelKo: ORGANIZATION_SCALE_LABELS_KO.duo,
    minMembers: 2,
    maxMembers: 2,
    default3dRouting: "local_blender_zero_cost",
    allowed3dRoutingLanes: [
      "local_blender_zero_cost",
      "procedural_wasm_zero_cost",
      "cloud_mcp_hero_escalation",
    ],
    defaultMonthlyCreditCap: 1_200,
    creditSoftWarningPct: 80,
    singleImageToCutSheetMax: 30,
    crossEpisodeContinuityTracker: true,
    offlineOpfsSqliteLorePack: true,
    duoLiveStageHandshake: true,
    duoWriteScopeIsolation: true,
    duoCanonDriftAlerts: true,
    duoRevenueSplitRightsBom: true,
    sharedAssetPoolSemanticBranching: false,
    maxDelitSkinsPerGeometry: 3,
    episodeCheckoutCutCapacity: 40,
    redlineTo3dCameraPatch: false,
    multiTitleWorldviewInheritance: false,
    maxSharedTitles: 2,
    teamMerchZeroCreditPrintabilityGate: false,
    federatedMultiLabelGovernance: false,
    fineGrainedRbacIpScopes: ["webtoon", "publishing"],
    outsourceForensicWatermarkRequired: false,
    failClosedC2paRightsBomGate: false,
    byokOnPremGpuOffload: false,
    departmentCostCenterChargeback: false,
    global8LocaleLocalizationPreflight: false,
    crossMediaMasterHub: false,
  },
  small_studio: {
    tier: "small_studio",
    labelKo: ORGANIZATION_SCALE_LABELS_KO.small_studio,
    minMembers: 3,
    maxMembers: 15,
    default3dRouting: "local_blender_zero_cost",
    allowed3dRoutingLanes: [
      "local_blender_zero_cost",
      "procedural_wasm_zero_cost",
      "cloud_mcp_hero_escalation",
    ],
    defaultMonthlyCreditCap: 8_000,
    creditSoftWarningPct: 85,
    singleImageToCutSheetMax: 30,
    crossEpisodeContinuityTracker: true,
    offlineOpfsSqliteLorePack: true,
    duoLiveStageHandshake: true,
    duoWriteScopeIsolation: true,
    duoCanonDriftAlerts: true,
    duoRevenueSplitRightsBom: true,
    sharedAssetPoolSemanticBranching: true,
    maxDelitSkinsPerGeometry: 5,
    episodeCheckoutCutCapacity: 60,
    redlineTo3dCameraPatch: true,
    multiTitleWorldviewInheritance: true,
    maxSharedTitles: 12,
    teamMerchZeroCreditPrintabilityGate: true,
    federatedMultiLabelGovernance: false,
    fineGrainedRbacIpScopes: ["webtoon", "merch", "publishing"],
    outsourceForensicWatermarkRequired: false,
    failClosedC2paRightsBomGate: false,
    byokOnPremGpuOffload: false,
    departmentCostCenterChargeback: false,
    global8LocaleLocalizationPreflight: false,
    crossMediaMasterHub: false,
  },
  enterprise: {
    tier: "enterprise",
    labelKo: ORGANIZATION_SCALE_LABELS_KO.enterprise,
    minMembers: 15,
    maxMembers: null,
    default3dRouting: "byok_onprem_gpu_farm",
    allowed3dRoutingLanes: [
      "byok_onprem_gpu_farm",
      "local_blender_zero_cost",
      "procedural_wasm_zero_cost",
      "cloud_mcp_hero_escalation",
    ],
    defaultMonthlyCreditCap: 50_000,
    creditSoftWarningPct: 85,
    singleImageToCutSheetMax: 30,
    crossEpisodeContinuityTracker: true,
    offlineOpfsSqliteLorePack: true,
    duoLiveStageHandshake: true,
    duoWriteScopeIsolation: true,
    duoCanonDriftAlerts: true,
    duoRevenueSplitRightsBom: true,
    sharedAssetPoolSemanticBranching: true,
    maxDelitSkinsPerGeometry: 12,
    episodeCheckoutCutCapacity: 120,
    redlineTo3dCameraPatch: true,
    multiTitleWorldviewInheritance: true,
    maxSharedTitles: null,
    teamMerchZeroCreditPrintabilityGate: true,
    federatedMultiLabelGovernance: true,
    fineGrainedRbacIpScopes: IP_SCOPE_LICENSES,
    outsourceForensicWatermarkRequired: true,
    failClosedC2paRightsBomGate: true,
    byokOnPremGpuOffload: true,
    departmentCostCenterChargeback: true,
    global8LocaleLocalizationPreflight: true,
    crossMediaMasterHub: true,
  },
});

/** 인원수와 멀티라벨 IP 거버넌스 요구 여부에 따라 조직 규모를 결정론적으로 분류한다. */
export function classifyOrganizationTier(input: {
  readonly memberCount: number;
  readonly requiresMultiLabelIpGovernance?: boolean;
}): OrganizationScaleTier {
  if (!isSafePositiveInt(input.memberCount)) {
    throw new RangeError("조직 인원수(memberCount)는 1 이상의 안전한 정수여야 합니다.");
  }
  if (input.memberCount === 1) return "solo";
  if (input.memberCount === 2) return "duo";
  if (input.memberCount >= 16 || (input.memberCount === 15 && input.requiresMultiLabelIpGovernance)) {
    return "enterprise";
  }
  return "small_studio";
}

export function getOrganizationTierProfile(
  tier: OrganizationScaleTier,
): OrganizationTierCapabilityProfile {
  const profile = ORG_TIER_CAPABILITY_MATRIX[tier];
  if (!profile) {
    throw new RangeError(`지원하지 않는 조직 규모 등급입니다: ${String(tier)}`);
  }
  return profile;
}

export interface Route3dWorkflowInput {
  readonly tier: OrganizationScaleTier;
  readonly assetImportance: "background_prop" | "supporting_set" | "hero_key_asset";
  readonly localBlenderBridgeReady: boolean;
  readonly byokGpuClusterReady?: boolean;
  readonly estimatedCloudCredits: number;
  readonly monthlyCreditsUsed: number;
  readonly monthlyCreditCapOverride?: number;
  readonly offlineMode?: boolean;
}

export interface Route3dWorkflowDecision {
  readonly lane: Workflow3dRoutingLane;
  readonly estimatedCreditCost: number;
  readonly capWarningTriggered: boolean;
  readonly fallbackApplied: boolean;
  readonly reasonKo: string;
}

/** 4단계 규모·월 크레딧 안전 상한·오프라인 여부에 따라 3D 생성 경로를 결정한다. */
export function route3dAssetGenerationWorkflow(
  input: Route3dWorkflowInput,
): Route3dWorkflowDecision {
  const profile = getOrganizationTierProfile(input.tier);
  if (
    !isSafeNonNegativeInt(input.estimatedCloudCredits) ||
    !isSafeNonNegativeInt(input.monthlyCreditsUsed)
  ) {
    throw new RangeError("크레딧 사용량과 예상 비용은 0 이상의 안전한 정수여야 합니다.");
  }
  const creditCap = input.monthlyCreditCapOverride ?? profile.defaultMonthlyCreditCap;
  if (!isSafeNonNegativeInt(creditCap)) {
    throw new RangeError("월 크레딧 안전 상한은 0 이상의 안전한 정수여야 합니다.");
  }

  const zeroCostLane: Workflow3dRoutingLane = input.localBlenderBridgeReady
    ? "local_blender_zero_cost"
    : "procedural_wasm_zero_cost";

  if (input.offlineMode) {
    return {
      lane: zeroCostLane,
      estimatedCreditCost: 0,
      capWarningTriggered: false,
      fallbackApplied: true,
      reasonKo: "오프라인 상태이므로 로컬 0원 경로와 OPFS/SQLite 설정 팩으로 전환했습니다.",
    };
  }

  if (input.tier === "enterprise" && input.byokGpuClusterReady) {
    return {
      lane: "byok_onprem_gpu_farm",
      estimatedCreditCost: 0,
      capWarningTriggered: false,
      fallbackApplied: false,
      reasonKo: "기업 BYOK/온프렘 GPU 오프로드 클러스터로 직접 배정했습니다.",
    };
  }

  if (input.assetImportance !== "hero_key_asset") {
    return {
      lane: zeroCostLane,
      estimatedCreditCost: 0,
      capWarningTriggered: false,
      fallbackApplied: false,
      reasonKo: "일반 배경·보조 소품은 로컬 0원 Blender/절차적 생성을 기본으로 사용합니다.",
    };
  }

  const projectedCredits = input.monthlyCreditsUsed + input.estimatedCloudCredits;
  if (projectedCredits > creditCap) {
    return {
      lane: zeroCostLane,
      estimatedCreditCost: 0,
      capWarningTriggered: true,
      fallbackApplied: true,
      reasonKo: `월 크레딧 안전 상한(${creditCap}cr)을 초과해 로컬 0원 경로로 자동 전환했습니다.`,
    };
  }

  const utilizationPct = creditCap === 0 ? 100 : Math.floor((projectedCredits * 100) / creditCap);
  return {
    lane: "cloud_mcp_hero_escalation",
    estimatedCreditCost: input.estimatedCloudCredits,
    capWarningTriggered: utilizationPct >= profile.creditSoftWarningPct,
    fallbackApplied: false,
    reasonKo: `히어로 핵심 에셋을 클라우드 MCP로 승격했습니다(예상 누적 ${projectedCredits}/${creditCap}cr).`,
  };
}
