/**
 * 회사(Org) 단위 세계관 원장(Org Canon Bible) · 프라이빗 에셋 금고(Org Asset Vault) ·
 * 역할 기반 최소 권한(RBAC) · 외주 원클릭 회수 · 마스터 프리팹 라이브 링크 · 에셋 계보 원장 타입 계약.
 */

import {
  deepFreeze,
  type HmacSha256Digest,
  type LedgerChainDigest,
  type Sha256Digest,
} from "./org-ledger-crypto";

export {
  ASSET_LINEAGE_CHANNELS,
  CANON_BRANCH_KINDS,
  CANON_BRANCH_STATUSES,
  CANON_ENTITY_KINDS,
  CANON_VISIBILITIES,
  CANON_VITAL_STATUSES,
  canonicalJsonSerialize,
  computeHmacSha256Hex,
  computeOrgLedgerHmacSha256,
  computeOrgLedgerSha256,
  constantTimeEqualString,
  deepFreeze,
  DEFAULT_ORG_SERVER_NOW_MS,
  DEMO_ORG_SIGNING_SECRET,
  GENESIS_LEDGER_HASH,
  isFiniteNumber,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidChainDigest,
  isValidHmacSha256Digest,
  isValidSha256Digest,
  isValidSigningSecret,
  normalizeNonEmptyText,
  ORG_ASSET_VISIBILITIES,
  PREFAB_CHANGE_SEVERITIES,
  PREFAB_EPISODE_STATUSES,
  PREFAB_POLICY_OVERRIDES,
  verifyOrgLedgerHmacSha256,
  type HmacSha256Digest,
  type LedgerChainDigest,
  type Sha256Digest,
} from "./org-ledger-crypto";

/** 회사 조직 역할(6종). 명시적 Allowlist 판정의 주체다. */
export type OrgRole =
  | "canon-steward"
  | "lead-author"
  | "script-writer"
  | "assistant"
  | "external-contractor"
  | "studio-pd";

export const ORG_ROLES: readonly OrgRole[] = deepFreeze([
  "studio-pd",
  "canon-steward",
  "lead-author",
  "script-writer",
  "assistant",
  "external-contractor",
] as const);

export const ORG_ROLE_LABELS_KO: Readonly<Record<OrgRole, string>> = deepFreeze({
  "studio-pd": "총괄 PD",
  "canon-steward": "세계관 관리자",
  "lead-author": "메인 작가",
  "script-writer": "각본 작가",
  assistant: "사내 어시스턴트",
  "external-contractor": "기간제 외주",
});

/** Fail-Closed RBAC Allowlist 대상 행동 집합. */
export type OrgPermissionAction =
  | "view-published-canon"
  | "view-unreleased-canon"
  | "propose-canon-branch"
  | "merge-canon-branch"
  | "override-canon-conflict"
  | "edit-assigned-cuts"
  | "stream-proxy-asset"
  | "use-vault-asset"
  | "download-master-source"
  | "manage-vault-licenses"
  | "execute-offboarding"
  | "append-lineage-record"
  | "view-lineage-settlement";

export const ORG_PERMISSION_ACTIONS: readonly OrgPermissionAction[] = deepFreeze([
  "view-published-canon",
  "view-unreleased-canon",
  "propose-canon-branch",
  "merge-canon-branch",
  "override-canon-conflict",
  "edit-assigned-cuts",
  "stream-proxy-asset",
  "use-vault-asset",
  "download-master-source",
  "manage-vault-licenses",
  "execute-offboarding",
  "append-lineage-record",
  "view-lineage-settlement",
] as const);

export const ORG_ACTION_LABELS_KO: Readonly<Record<OrgPermissionAction, string>> = deepFreeze({
  "view-published-canon": "공개 세계관 열람",
  "view-unreleased-canon": "미공개 세계관 열람",
  "propose-canon-branch": "작품 브랜치 제안",
  "merge-canon-branch": "마스터 세계관 병합",
  "override-canon-conflict": "충돌 예외 승인(PD)",
  "edit-assigned-cuts": "배정 컷 편집",
  "stream-proxy-asset": "프록시 스트리밍",
  "use-vault-asset": "금고 에셋 회차 삽입",
  "download-master-source": "마스터 3D 원본 내려받기",
  "manage-vault-licenses": "법인 라이선스 관리",
  "execute-offboarding": "외주 원클릭 회수",
  "append-lineage-record": "계보 원장 기록",
  "view-lineage-settlement": "계보·정산 원장 조회",
});

const ORG_ROLE_SET: ReadonlySet<string> = Object.freeze(new Set<string>(ORG_ROLES));
const ORG_ACTION_SET: ReadonlySet<string> = Object.freeze(new Set<string>(ORG_PERMISSION_ACTIONS));

export function isValidOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && ORG_ROLE_SET.has(value);
}

export function isValidOrgAction(value: unknown): value is OrgPermissionAction {
  return typeof value === "string" && ORG_ACTION_SET.has(value);
}

/** 세계관 항목 종류. */
export type CanonEntityKind =
  | "character"
  | "location"
  | "faction"
  | "world-rule"
  | "artifact";

/** 인물·개체 생존/활성 상태. */
export type CanonVitalStatus = "alive" | "deceased" | "missing" | "sealed";

/** 세계관 단일 항목 상태 스냅샷. */
export interface CanonEntityState {
  readonly entityId: string;
  readonly kind: CanonEntityKind;
  readonly name: string;
  readonly vitalStatus: CanonVitalStatus;
  readonly timelineYear: number;
  readonly deathTimelineYear?: number;
  readonly age?: number;
  readonly affiliation?: string;
  readonly canonicalTransitionNote?: string;
  readonly locationName?: string;
  readonly coreRuleInvariant?: string;
  readonly visibility: "published" | "unreleased";
  readonly updatedByRole: OrgRole;
  readonly updatedAtMs: number;
}

/** 세계관 브랜치 성격. */
export type CanonBranchKind =
  | "main"
  | "mainline"
  | "spinoff"
  | "prequel"
  | "side-story";

/** 마스터 세계관(`main`) 및 작품별 브랜치 문서. */
export interface CanonBranch {
  readonly branchId: string;
  readonly orgId: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly kind: CanonBranchKind;
  readonly parentBranchId: string | null;
  readonly baseRevision: number;
  readonly timelineStartYear: number;
  readonly timelineEndYear: number;
  readonly entities: readonly CanonEntityState[];
  readonly createdByAccountId: string;
  readonly createdByRole: OrgRole;
  readonly createdAtMs: number;
  readonly status: "active" | "merged" | "archived";
}

export type CanonConflictSeverity = "critical" | "warning";

export type CanonConflictKind =
  | "deceased-character-revived"
  | "age-timeline-contradiction"
  | "affiliation-mismatch"
  | "location-name-drift"
  | "core-rule-violation"
  | "unreleased-visibility-leak"
  | "stale-base-revision";

/** 크로스-타이틀 설정 충돌 항목. */
export interface CanonConflictItem {
  readonly conflictId: string;
  readonly severity: CanonConflictSeverity;
  readonly kind: CanonConflictKind;
  readonly entityId: string;
  readonly entityName: string;
  readonly sourceBranchId: string;
  readonly targetBranchId: string;
  readonly mainSummary: string;
  readonly branchSummary: string;
  readonly messageKo: string;
}

/** 총괄 PD의 HMAC-SHA256 바인딩 명시적 충돌 예외 승인 기록(재전송·위조 불가). */
export interface CanonMergeOverrideDecision {
  readonly sourceBranchId: string;
  readonly mainBaseRevision: number;
  readonly sourceContentHash: Sha256Digest;
  readonly approvedByAccountId: string;
  readonly approvedByRole: OrgRole;
  readonly reason: string;
  readonly approvedConflictIds: readonly string[];
  readonly approvedAtMs: number;
  readonly mac: HmacSha256Digest;
}

/** 세계관 브랜치 병합 게이트 평가 결과. */
export interface CanonMergeEvaluation {
  readonly allowed: boolean;
  readonly gate: "allow" | "allow-with-override" | "block";
  readonly blockReasons: readonly string[];
  readonly conflicts: readonly CanonConflictItem[];
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly evaluatedAtMs: number;
  readonly mergedBranch?: CanonBranch;
  readonly auditEntryHash?: HmacSha256Digest;
}

/** 법인 에셋 금고 분류 및 상업 권리 범위. */
export type OrgAssetCategory =
  | "3d-prefab"
  | "brush-pack"
  | "font-license"
  | "texture-set"
  | "audio-sfx"
  | "character-rig";

export type CommercialUsageChannel =
  | "webtoon-serialization"
  | "print-book"
  | "merchandise"
  | "video-adaptation";

export type AssetLineageChannel =
  | "episode"
  | "print-volume"
  | "merchandise"
  | "video-adaptation";

/** 회사 프라이빗 에셋 금고 항목. */
export interface OrgAssetVaultEntry {
  readonly assetId: string;
  readonly orgId: string;
  readonly name: string;
  readonly category: OrgAssetCategory;
  readonly licenseModel: "corporate-seat-pool" | "in-house-owned" | "title-bound";
  readonly licenseHolder: string;
  readonly rightsBomId: string;
  readonly totalSeats: number;
  readonly activeSeatCount: number;
  readonly expiresAtMs: number | null;
  readonly commercialRights: readonly CommercialUsageChannel[];
  readonly replacementAssetIds: readonly string[];
  readonly visibility: "org-shared" | "title-restricted" | "unreleased-vault";
  readonly masterSourceChecksum: Sha256Digest;
  readonly proxyAvailable: boolean;
  readonly inHouseOwned: boolean;
  readonly currentPrefabVersion?: string;
}

/** 시트 기반 라이선스 리스 및 오프라인 캐시 바인딩. */
export interface OrgSeatLease {
  readonly leaseId: string;
  readonly orgId: string;
  readonly assetId: string;
  readonly accountId: string;
  readonly role: OrgRole;
  readonly assignedTitleIds: readonly string[];
  readonly assignedCutIds: readonly string[];
  readonly sessionTokenIds: readonly string[];
  readonly offlineOpfsCacheKeys: readonly string[];
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly status: "active" | "revoked" | "expired";
  readonly revokedAtMs?: number;
  readonly revocationReceiptId?: string;
}

/** 마스터 3D 프리팹 버전 메타데이터. */
export interface OrgPrefabVersion {
  readonly prefabId: string;
  readonly orgId: string;
  readonly name: string;
  readonly previousVersion: string;
  readonly latestVersion: string;
  readonly changeSeverity: "patch-material" | "minor-geometry" | "breaking-rig-topology";
  readonly changeSummaryKo: string;
  readonly publishedAtMs: number;
  readonly checksum: Sha256Digest;
}

/** 프리팹을 참조 중인 회차 상태. */
export interface PrefabEpisodeReference {
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeId: string;
  readonly episodeNumber: number;
  readonly episodeStatus: "draft" | "in-production" | "locked-for-publish" | "published";
  readonly pinnedVersion: string;
  readonly policyOverride?: "auto" | "force-pin" | "force-upgrade";
  readonly referencedCutCount: number;
}

export interface PrefabLiveLinkDecision {
  readonly episodeId: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly action: "upgrade-to-latest" | "pin-current-version";
  readonly reasonKo: string;
}

export interface PrefabLiveLinkPlan {
  readonly prefabId: string;
  readonly prefabName: string;
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly upgradeCount: number;
  readonly pinnedCount: number;
  readonly decisions: readonly PrefabLiveLinkDecision[];
  readonly evaluatedAtMs: number;
  readonly planHash: Sha256Digest;
}

/** 에셋 계보 원장 레코드(HMAC-SHA256 해시 체인). */
export interface AssetLineageRecord {
  readonly recordId: string;
  readonly orgId: string;
  readonly assetId: string;
  readonly assetName: string;
  readonly creatorAccountId: string;
  readonly creatorName: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeId?: string;
  readonly channel: AssetLineageChannel;
  readonly usageCount: number;
  readonly contributionWeight: number;
  readonly revenuePoolKrw: number;
  readonly recordedAtMs: number;
  readonly recordedByAccountId: string;
  readonly recordedByRole: OrgRole;
  readonly previousHash: LedgerChainDigest;
  readonly recordHash: HmacSha256Digest;
}

/** 외주 종료 원클릭 회수 영수증(HMAC-SHA256 서명). */
export interface OffboardingRevocationReceipt {
  readonly receiptId: string;
  readonly orgId: string;
  readonly targetAccountId: string;
  readonly targetRole: OrgRole;
  readonly executedByAccountId: string;
  readonly executedByRole: OrgRole;
  readonly reasonKo: string;
  readonly revokedAtMs: number;
  readonly revokedLeaseIds: readonly string[];
  readonly invalidatedSessionTokenIds: readonly string[];
  readonly purgedOfflineOpfsCacheKeys: readonly string[];
  readonly offlineLeaseExpiryFloorMs: number;
  readonly residualActiveLeases: number;
  readonly previousReceiptHash: LedgerChainDigest;
  readonly signatureHash: HmacSha256Digest;
}

/** 자체 진단 보고서 항목. */
export interface OrgUniverseSelfCheckItem {
  readonly id: string;
  readonly labelKo: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface OrgUniverseSelfCheckReport {
  readonly ok: boolean;
  readonly serverNowMs: number;
  readonly passedCount: number;
  readonly totalCount: number;
  readonly checks: readonly OrgUniverseSelfCheckItem[];
  readonly reportHash: Sha256Digest;
}
