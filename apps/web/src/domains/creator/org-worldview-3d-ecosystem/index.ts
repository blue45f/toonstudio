/**
 * 4단계 조직 규모별 3D 에셋 공유·세계관 계승·협업·거버넌스 생태계 배럴 엔트리.
 * 순수 TypeScript 도메인 타입과 결정론적 엔진 함수만 내보내며, 무거운 UI·Three.js 모듈을 끌어오지 않는다.
 */

export {
  AGE_RATING_ORDER,
  DUO_WRITE_SCOPES,
  ENTERPRISE_RBAC_ACTIONS,
  ENTERPRISE_RBAC_ROLES,
  GLOBAL_8_LOCALES,
  GLOBAL_LOCALE_CURRENCY_CODES,
  IP_SCOPE_LICENSES,
  MULTI_MEDIA_TARGET_TO_IP_SCOPE,
  ORGANIZATION_SCALE_LABELS_KO,
  ORGANIZATION_SCALE_TIERS,
  type AgeRatingTier,
  type AssetLicenseTier,
  type AssetVariantKind,
  type BaseWorldview,
  type C2paProvenanceStatus,
  type ContinuityStateRecord,
  type DestructionState,
  type DuoWriteScope,
  type EnterpriseRbacAction,
  type EnterpriseRbacRole,
  type ForensicWatermarkBinding,
  type GlobalLocalizationLocale,
  type IpScopeLicense,
  type MeshCompressionBudget,
  type MultiMediaExportTarget,
  type OrganizationScaleTier,
  type RightsBomComplianceRecord,
  type SeasonKind,
  type Shared3dAssetBase,
  type Shared3dAssetVariantBranch,
  type TimeOfDayKind,
  type TitleDeltaOverride,
  type WeatherKind,
  type Workflow3dRoutingLane,
  type WorldviewCanonRule,
} from "./org-ecosystem-types";

export {
  ORG_TIER_CAPABILITY_MATRIX,
  classifyOrganizationTier,
  getOrganizationTierProfile,
  route3dAssetGenerationWorkflow,
  type OrganizationTierCapabilityProfile,
  type Route3dWorkflowDecision,
  type Route3dWorkflowInput,
} from "./org-tier-capability-matrix";

export {
  evaluateEnterpriseRbacAndIpScope,
  evaluateGlobal8LocalePreflight,
  evaluateSmallStudioPrintabilityAndCheckoutGate,
  evaluateSoloContinuityTracker,
  type GlobalLocaleAssetEntry,
  type SoloContinuityCheckInput,
  type SoloContinuityCheckResult,
  type StudioCheckoutAndMerchGateInput,
  type StudioCheckoutAndMerchGateResult,
} from "./org-tier-operational-gates";

export {
  branchShared3dAssetVariant,
  compareSemanticVersions,
  createShared3dAssetBase,
  parseSemanticVersion,
  resolveTitleWorldviewSceneGraph,
  type BranchShared3dAssetVariantInput,
  type CreateShared3dAssetBaseInput,
  type ResolvedSceneAssetBinding,
  type ResolvedTitleSceneGraphResult,
} from "./shared-worldview-3d-registry";

export {
  computeSharedAssetBlastRadius,
  type BlastRadiusImpactReport,
  type BlastRadiusSeverity,
  type BlastRadiusTitleImpact,
  type SharedChangeKind,
} from "./worldview-blast-radius";

export {
  settleDuoRevenueAndCreditLedger,
  validateDuoSplitRoleHandshake,
  type DuoCanonDriftAlert,
  type DuoCreditAllocationLine,
  type DuoPartnerAssignment,
  type DuoRevenueAndCreditLedgerResult,
  type DuoScopeActiveLock,
  type DuoStageHandshakeInput,
  type DuoStageHandshakeResult,
} from "./duo-split-role-handshake";

export {
  bindForensicOutsourceWatermark,
  computeCostCenterChargebackLedger,
  evaluateMultiMediaExportGate,
  verifyForensicOutsourceWatermark,
  type CostCenterChargebackLedgerResult,
  type CostCenterChargebackSummary,
  type CostCenterUsageEntry,
  type MultiMediaExportGateDecision,
  type MultiMediaExportGateRequest,
} from "./enterprise-forensic-export-ledger";

export {
  StudioOrgWorldview3dPanel,
  type OrgWorldviewTabId,
  type StudioOrgWorldview3dPanelProps,
} from "./StudioOrgWorldview3dPanel";
