/**
 * 회사(Org) 단위 세계관 원장(Org Canon Bible) · 프라이빗 에셋 금고(Org Asset Vault) ·
 * 역할 기반 최소 권한(RBAC) · 외주 원클릭 회수 · 마스터 프리팹 라이브 링크 · 에셋 계보 원장 타입 계약.
 *
 * Fable 5.2 보안 기본선:
 * - 모든 시각·수량·연도·시트 수는 유한 안전 정수(`Number.isSafeInteger`) 또는 유한 양수로 검증한다.
 * - 모든 원장 서명과 해시 체인은 결정론적 정규 JSON 직렬화 기반 FIPS 180-4 SHA-256을 사용한다.
 */

import { sha256HexPortable } from "../studio-sha256";

export type Sha256Digest = `sha256:${string}`;

/** 원장 해시 체인 제네시스 해시(초기 이전 해시). */
export const GENESIS_LEDGER_HASH: Sha256Digest =
  "sha256:0000000000000000000000000000000000000000000000000000000000000000";

/** 데모·패널 기본 서버 권위 시각(2026-12-01T09:00:00Z, 렌더 순수성 보장). */
export const DEFAULT_ORG_SERVER_NOW_MS = Date.UTC(2026, 11, 1, 9, 0, 0);

/** 회사 조직 역할(6종). 명시적 Allowlist 판정의 주체다. */
export type OrgRole =
  | "canon-steward"
  | "lead-author"
  | "script-writer"
  | "assistant"
  | "external-contractor"
  | "studio-pd";

export const ORG_ROLES: readonly OrgRole[] = [
  "studio-pd",
  "canon-steward",
  "lead-author",
  "script-writer",
  "assistant",
  "external-contractor",
] as const;

export const ORG_ROLE_LABELS_KO: Readonly<Record<OrgRole, string>> = {
  "studio-pd": "총괄 PD",
  "canon-steward": "세계관 관리자",
  "lead-author": "메인 작가",
  "script-writer": "각본 작가",
  assistant: "사내 어시스턴트",
  "external-contractor": "기간제 외주",
};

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
  | "view-lineage-settlement";

export const ORG_PERMISSION_ACTIONS: readonly OrgPermissionAction[] = [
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
  "view-lineage-settlement",
] as const;

export const ORG_ACTION_LABELS_KO: Readonly<Record<OrgPermissionAction, string>> = {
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
  "view-lineage-settlement": "계보·정산 원장 조회",
};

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

/** 총괄 PD의 명시적 충돌 예외 승인 기록. */
export interface CanonMergeOverrideDecision {
  readonly approvedByAccountId: string;
  readonly approvedByRole: OrgRole;
  readonly reason: string;
  readonly approvedConflictIds: readonly string[];
  readonly approvedAtMs: number;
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
  readonly auditEntryHash?: Sha256Digest;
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

/** 에셋 계보 원장 레코드(SHA-256 해시 체인). */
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
  readonly previousHash: Sha256Digest;
  readonly recordHash: Sha256Digest;
}

/** 외주 종료 원클릭 회수 영수증(SHA-256 서명). */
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
  readonly previousReceiptHash: Sha256Digest;
  readonly signatureHash: Sha256Digest;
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

const TEXT_ENCODER = new TextEncoder();
const SHA256_REGEX = /^sha256:[0-9a-f]{64}$/u;

export function isValidOrgRole(value: unknown): value is OrgRole {
  return typeof value === "string" && (ORG_ROLES as readonly string[]).includes(value);
}

export function isValidOrgAction(value: unknown): value is OrgPermissionAction {
  return (
    typeof value === "string" &&
    (ORG_PERMISSION_ACTIONS as readonly string[]).includes(value)
  );
}

export function isValidSha256Digest(value: unknown): value is Sha256Digest {
  return typeof value === "string" && SHA256_REGEX.test(value);
}

export function isSafePositiveTimestampMs(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isSafePositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function normalizeNonEmptyText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 키 정렬을 강제해 객체 직렬화 순서를 결정론적으로 고정한다. */
export function canonicalJsonSerialize(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError("비유한 숫자는 원장 직렬화에 넣을 수 없다.");
    }
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonSerialize(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const pairs = entries.map(
      ([key, val]) => `${JSON.stringify(key)}:${canonicalJsonSerialize(val)}`,
    );
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

/** 도메인 분리 태그를 포함한 결정론적 SHA-256 해시를 산출한다. */
export function computeOrgLedgerSha256(domainTag: string, payload: unknown): Sha256Digest {
  const canonical = `${domainTag}|${canonicalJsonSerialize(payload)}`;
  return `sha256:${sha256HexPortable(TEXT_ENCODER.encode(canonical))}`;
}
