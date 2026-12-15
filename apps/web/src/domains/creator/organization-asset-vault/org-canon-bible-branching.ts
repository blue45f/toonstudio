/**
 * 회사 단위 마스터 세계관(`main`) ↔ 멀티-타이틀(본편·스핀오프·프리퀄) 브랜치 분기,
 * 잠금형 `upsertCanonEntity`, HMAC-SHA256 바인딩 총괄 PD 예외 승인(Fail-Closed) 병합 엔진.
 */

import {
  computeCanonBranchContentHash,
  detectCrossTitleCanonConflicts,
  sortCanonEntitiesById,
  validateCanonEntity,
} from "./org-canon-conflict-detector";
import {
  CANON_BRANCH_KINDS,
  CANON_BRANCH_STATUSES,
  computeOrgLedgerHmacSha256,
  computeOrgLedgerSha256,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidChainDigest,
  isValidHmacSha256Digest,
  isValidOrgRole,
  isValidSha256Digest,
  isValidSigningSecret,
  normalizeNonEmptyText,
  verifyOrgLedgerHmacSha256,
  type CanonBranch,
  type CanonBranchKind,
  type CanonConflictItem,
  type CanonEntityState,
  type CanonMergeEvaluation,
  type CanonMergeOverrideDecision,
  type LedgerChainDigest,
  type OrgRole,
  type Sha256Digest,
} from "./org-universe-vault-types";

export {
  computeCanonBranchContentHash,
  detectCrossTitleCanonConflicts,
  validateCanonEntity,
} from "./org-canon-conflict-detector";

const OVERRIDE_MIN_REASON_LENGTH = 12;
const OVERRIDE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PD_OVERRIDE_HMAC_DOMAIN = "toonstudio.org.canon.pd-override.v2";
const CANON_MERGE_AUDIT_DOMAIN = "toonstudio.org.canon.merge.v2";

const CANON_BRANCH_PROPOSE_ROLES: ReadonlySet<OrgRole> = Object.freeze(
  new Set<OrgRole>(["studio-pd", "canon-steward", "lead-author", "script-writer"]),
);
const CANON_MERGE_APPROVER_ROLES: ReadonlySet<OrgRole> = Object.freeze(
  new Set<OrgRole>(["studio-pd", "canon-steward"]),
);

export interface CreateMainCanonBranchParams {
  readonly orgId: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly timelineStartYear: number;
  readonly timelineEndYear: number;
  readonly entities: readonly CanonEntityState[];
  readonly createdByAccountId: string;
  readonly createdByRole: OrgRole;
  readonly serverNowMs: number;
  readonly baseRevision?: number;
}

export interface ForkCanonBranchParams {
  readonly branchId: string;
  readonly titleId: string;
  readonly titleName: string;
  readonly kind: Exclude<CanonBranchKind, "main">;
  readonly timelineStartYear: number;
  readonly timelineEndYear: number;
  readonly createdByAccountId: string;
  readonly createdByRole: OrgRole;
  readonly serverNowMs: number;
  readonly initialEntityOverrides?: readonly CanonEntityState[];
}

export interface IssuePdOverrideParams {
  readonly mainBranch: CanonBranch;
  readonly sourceBranch: CanonBranch;
  readonly approvedByAccountId: string;
  readonly approvedByRole: OrgRole;
  readonly reason: string;
  readonly approvedConflictIds: readonly string[];
  readonly serverNowMs: number;
  readonly signingSecret: string;
}

export interface EvaluateCanonMergeParams {
  readonly mainBranch: CanonBranch;
  readonly sourceBranch: CanonBranch;
  readonly peerBranches?: readonly CanonBranch[];
  readonly actorAccountId: string;
  readonly actorRole: OrgRole;
  readonly serverNowMs: number;
  readonly signingSecret: string;
  readonly previousAuditHash: LedgerChainDigest;
  readonly overrideDecision?: CanonMergeOverrideDecision;
}

/** 마스터 세계관(`main`) 브랜치를 생성한다. */
export function createMainCanonBranch(params: CreateMainCanonBranchParams): CanonBranch {
  if (!isSafePositiveTimestampMs(params.serverNowMs)) {
    throw new RangeError("마스터 세계관 생성에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (!Number.isSafeInteger(params.timelineStartYear) || !Number.isSafeInteger(params.timelineEndYear)) {
    throw new RangeError("세계관 타임라인 연도는 안전한 정수여야 한다.");
  }
  if (params.timelineStartYear > params.timelineEndYear) {
    throw new RangeError("세계관 시작 연도는 종료 연도보다 늦을 수 없다.");
  }
  const baseRevision = params.baseRevision ?? 1;
  if (!isSafePositiveInt(baseRevision) || !Number.isSafeInteger(baseRevision + 1)) {
    throw new RangeError("마스터 세계관 리비전은 증가 가능한 1 이상의 안전한 정수여야 한다.");
  }
  if (!isValidOrgRole(params.createdByRole) || !CANON_MERGE_APPROVER_ROLES.has(params.createdByRole)) {
    throw new Error("마스터 세계관 생성은 총괄 PD 또는 세계관 관리자만 수행할 수 있다.");
  }
  const orgId = normalizeNonEmptyText(params.orgId);
  const titleId = normalizeNonEmptyText(params.titleId);
  const titleName = normalizeNonEmptyText(params.titleName);
  const createdByAccountId = normalizeNonEmptyText(params.createdByAccountId);
  if (!orgId || !titleId || !titleName || !createdByAccountId) {
    throw new Error("마스터 세계관 조직·작품·생성자 식별자가 비어 있다.");
  }
  for (const entity of params.entities) {
    const entityError = validateCanonEntity(entity);
    if (entityError) throw new Error(entityError);
  }
  return {
    branchId: "main",
    orgId,
    titleId,
    titleName,
    kind: "main",
    parentBranchId: null,
    baseRevision,
    timelineStartYear: params.timelineStartYear,
    timelineEndYear: params.timelineEndYear,
    entities: params.entities.map((entity) => ({ ...entity })),
    createdByAccountId,
    createdByRole: params.createdByRole,
    createdAtMs: params.serverNowMs,
    status: "active",
  };
}

/** 마스터 세계관(`main`)에서 본편·스핀오프·프리퀄 작품 브랜치를 분기한다. */
export function forkCanonBranch(mainBranch: CanonBranch, params: ForkCanonBranchParams): CanonBranch {
  if (!isSafePositiveTimestampMs(params.serverNowMs)) {
    throw new RangeError("브랜치 분기에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (mainBranch.kind !== "main" || mainBranch.status !== "active") {
    throw new Error("활성 상태인 마스터 세계관(main)에서만 작품 브랜치를 분기할 수 있다.");
  }
  if (!isValidOrgRole(params.createdByRole) || !CANON_BRANCH_PROPOSE_ROLES.has(params.createdByRole)) {
    throw new Error("현재 역할로는 세계관 브랜치를 분기할 수 없다(Fail-Closed 차단).");
  }
  if (!CANON_BRANCH_KINDS.has(params.kind) || (params.kind as string) === "main") {
    throw new Error("작품 브랜치 유형(kind)이 올바르지 않다.");
  }
  if (!Number.isSafeInteger(params.timelineStartYear) || !Number.isSafeInteger(params.timelineEndYear)) {
    throw new RangeError("브랜치 타임라인 연도는 안전한 정수여야 한다.");
  }
  if (params.timelineStartYear > params.timelineEndYear) {
    throw new RangeError("브랜치 시작 연도는 종료 연도보다 늦을 수 없다.");
  }
  const branchId = normalizeNonEmptyText(params.branchId);
  const titleId = normalizeNonEmptyText(params.titleId);
  const titleName = normalizeNonEmptyText(params.titleName);
  const createdByAccountId = normalizeNonEmptyText(params.createdByAccountId);
  if (!branchId || branchId === "main" || !titleId || !titleName || !createdByAccountId) {
    throw new Error("작품 브랜치 식별자 또는 생성자 정보가 비어 있거나 잘못되었다.");
  }

  const entityMap = new Map<string, CanonEntityState>();
  for (const entity of mainBranch.entities) entityMap.set(entity.entityId, { ...entity });
  for (const override of params.initialEntityOverrides ?? []) {
    const err = validateCanonEntity(override);
    if (err) throw new Error(err);
    entityMap.set(override.entityId, { ...override });
  }

  return {
    branchId,
    orgId: mainBranch.orgId,
    titleId,
    titleName,
    kind: params.kind,
    parentBranchId: mainBranch.branchId,
    baseRevision: mainBranch.baseRevision,
    timelineStartYear: params.timelineStartYear,
    timelineEndYear: params.timelineEndYear,
    entities: Array.from(entityMap.values()),
    createdByAccountId,
    createdByRole: params.createdByRole,
    createdAtMs: params.serverNowMs,
    status: "active",
  };
}

/**
 * 활성 작업 브랜치에만 세계관 설정 항목을 불변 추가·갱신한다.
 * `main` 브랜치·비활성 브랜치 직접 변조 및 비인가 역할의 편집을 Fail-Closed 차단한다.
 */
export function upsertCanonEntity(
  branch: CanonBranch,
  entity: CanonEntityState,
  serverNowMs: number,
  actorRole: OrgRole,
): CanonBranch {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("설정 갱신에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (!isValidOrgRole(actorRole) || !CANON_BRANCH_PROPOSE_ROLES.has(actorRole)) {
    throw new Error("현재 역할로는 세계관 설정을 편집할 수 없다(Fail-Closed 차단).");
  }
  if (branch.kind === "main" || branch.status !== "active") {
    throw new Error("마스터 세계관(main)이나 비활성 브랜치는 직접 수정할 수 없으며 병합 게이트를 거쳐야 한다.");
  }
  const normalizedEntity: CanonEntityState = {
    ...entity,
    updatedByRole: actorRole,
    updatedAtMs: serverNowMs,
  };
  const err = validateCanonEntity(normalizedEntity);
  if (err) throw new Error(err);

  const exists = branch.entities.some((item) => item.entityId === normalizedEntity.entityId);
  const nextEntities = exists
    ? branch.entities.map((item) =>
        item.entityId === normalizedEntity.entityId ? normalizedEntity : item,
      )
    : [...branch.entities, normalizedEntity];
  return { ...branch, entities: nextEntities };
}

function buildPdOverrideMacPayload(
  decision: Omit<CanonMergeOverrideDecision, "mac">,
): Record<string, unknown> {
  return {
    sourceBranchId: decision.sourceBranchId,
    mainBaseRevision: decision.mainBaseRevision,
    sourceContentHash: decision.sourceContentHash,
    approvedByAccountId: decision.approvedByAccountId,
    approvedByRole: decision.approvedByRole,
    reason: decision.reason.trim(),
    approvedConflictIds: [...decision.approvedConflictIds].sort(),
    approvedAtMs: decision.approvedAtMs,
  };
}

/** 총괄 PD 전용 HMAC-SHA256 바인딩 충돌 예외 승인서를 발급한다. */
export function issuePdCanonOverrideDecision(
  params: IssuePdOverrideParams,
): CanonMergeOverrideDecision {
  if (!isValidSigningSecret(params.signingSecret)) {
    throw new Error("예외 승인서 서명에 유효한 HMAC 비밀 키가 필요하다.");
  }
  if (!isSafePositiveTimestampMs(params.serverNowMs)) {
    throw new RangeError("예외 승인서 발급에는 유효한 서버 권위 시각이 필요하다.");
  }
  if (params.approvedByRole !== "studio-pd") {
    throw new Error("치명 충돌 예외 승인서는 총괄 PD(studio-pd)만 발급할 수 있다.");
  }
  const approvedByAccountId = normalizeNonEmptyText(params.approvedByAccountId);
  const reason = normalizeNonEmptyText(params.reason);
  if (!approvedByAccountId || !reason || reason.length < OVERRIDE_MIN_REASON_LENGTH) {
    throw new Error(`예외 승인자 ID와 ${OVERRIDE_MIN_REASON_LENGTH}자 이상의 구체적 사유가 필요하다.`);
  }
  const sourceContentHash = computeCanonBranchContentHash(params.sourceBranch);
  const unsigned: Omit<CanonMergeOverrideDecision, "mac"> = {
    sourceBranchId: params.sourceBranch.branchId,
    mainBaseRevision: params.mainBranch.baseRevision,
    sourceContentHash,
    approvedByAccountId,
    approvedByRole: params.approvedByRole,
    reason,
    approvedConflictIds: Array.from(new Set(params.approvedConflictIds)).sort(),
    approvedAtMs: params.serverNowMs,
  };
  const mac = computeOrgLedgerHmacSha256(
    params.signingSecret,
    PD_OVERRIDE_HMAC_DOMAIN,
    buildPdOverrideMacPayload(unsigned),
  );
  return { ...unsigned, mac };
}

function validatePdOverride(
  override: unknown,
  mainBranch: CanonBranch,
  sourceBranch: CanonBranch,
  sourceContentHash: Sha256Digest,
  criticalConflicts: readonly CanonConflictItem[],
  serverNowMs: number,
  signingSecret: string,
): readonly string[] {
  if (override === null || override === undefined || typeof override !== "object") {
    return [
      `치명(critical) 설정 충돌 ${criticalConflicts.length}건이 감지되어 병합을 차단했다. 총괄 PD의 HMAC 서명 예외 승인서가 필요하다.`,
    ];
  }
  const cand = override as Partial<CanonMergeOverrideDecision>;
  const reasons: string[] = [];
  if (cand.approvedByRole !== "studio-pd") {
    reasons.push("치명 설정 충돌 예외 승인은 총괄 PD(studio-pd) 권한만 수행할 수 있다.");
  }
  if (!normalizeNonEmptyText(cand.approvedByAccountId)) {
    reasons.push("예외 승인자 계정 ID가 비어 있다.");
  }
  if (typeof cand.reason !== "string" || cand.reason.trim().length < OVERRIDE_MIN_REASON_LENGTH) {
    reasons.push(`예외 승인 사유는 공백 제외 ${OVERRIDE_MIN_REASON_LENGTH}자 이상의 문자열이어야 한다.`);
  }
  if (!isSafePositiveTimestampMs(cand.approvedAtMs)) {
    reasons.push("예외 승인 시각이 유효한 타임스탬프가 아니다.");
  } else if (cand.approvedAtMs > serverNowMs) {
    reasons.push("예외 승인 시각이 서버 권위 시각보다 미래로 설정되어 차단했다.");
  } else if (serverNowMs - cand.approvedAtMs > OVERRIDE_MAX_AGE_MS) {
    reasons.push("예외 승인 유효 시간(24시간)이 만료되어 재승인이 필요하다.");
  }
  if (cand.sourceBranchId !== sourceBranch.branchId) {
    reasons.push("예외 승인서의 대상 브랜치 ID가 일치하지 않아 재사용을 차단했다.");
  }
  if (cand.mainBaseRevision !== mainBranch.baseRevision) {
    reasons.push("예외 승인서의 마스터 리비전이 현재 리비전과 일치하지 않아 차단했다.");
  }
  if (!isValidSha256Digest(cand.sourceContentHash) || cand.sourceContentHash !== sourceContentHash) {
    reasons.push("예외 승인 이후 브랜치 내용이 변경되어 승인서가 무효화되었다.");
  }
  if (!Array.isArray(cand.approvedConflictIds) || cand.approvedConflictIds.some((id) => typeof id !== "string")) {
    reasons.push("예외 승인 충돌 ID 목록 형식이 올바르지 않다.");
  } else {
    const approvedSet = new Set(cand.approvedConflictIds);
    const missingIds = criticalConflicts.map((item) => item.conflictId).filter((id) => !approvedSet.has(id));
    if (missingIds.length > 0) {
      reasons.push(`승인 대상에 누락된 치명 충돌 ID가 있다(${missingIds.join(", ")}).`);
    }
  }
  if (
    reasons.length === 0 &&
    (!isValidHmacSha256Digest(cand.mac) ||
      !verifyOrgLedgerHmacSha256(
        signingSecret,
        PD_OVERRIDE_HMAC_DOMAIN,
        buildPdOverrideMacPayload(cand as Omit<CanonMergeOverrideDecision, "mac">),
        cand.mac,
      ))
  ) {
    reasons.push("총괄 PD 예외 승인서의 HMAC-SHA256 서명 검증에 실패해 위조·변조를 차단했다.");
  }
  return reasons;
}

/** 작품 브랜치를 마스터 세계관(`main`)으로 병합할 수 있는지 Fail-Closed 검사하고 HMAC 감사 해시를 발급한다. */
export function evaluateAndMergeCanonBranch(
  params: EvaluateCanonMergeParams,
): CanonMergeEvaluation {
  const { mainBranch, sourceBranch, peerBranches = [], actorAccountId, actorRole, serverNowMs } = params;

  if (!isSafePositiveTimestampMs(serverNowMs)) {
    return {
      allowed: false,
      gate: "block",
      blockReasons: ["유효하지 않은 서버 권위 시각(serverNowMs)으로 병합을 차단했다."],
      conflicts: [],
      criticalCount: 0,
      warningCount: 0,
      evaluatedAtMs: 0,
    };
  }

  const blockReasons: string[] = [];
  if (!isValidSigningSecret(params.signingSecret)) {
    blockReasons.push("유효한 감사 서명 키(signingSecret)가 없어 병합을 차단했다.");
  }
  if (!isValidChainDigest(params.previousAuditHash)) {
    blockReasons.push("유효한 직전 감사 해시(previousAuditHash)가 없어 체인 분기를 차단했다.");
  }
  if (!normalizeNonEmptyText(actorAccountId)) blockReasons.push("병합 요청자 계정 ID가 비어 있다.");
  if (!isValidOrgRole(actorRole) || !CANON_MERGE_APPROVER_ROLES.has(actorRole)) {
    blockReasons.push("마스터 세계관 병합은 총괄 PD(studio-pd) 또는 세계관 관리자(canon-steward)만 승인할 수 있다.");
  }
  if (mainBranch.kind !== "main" || mainBranch.status !== "active") {
    blockReasons.push("병합 대상은 활성 상태의 마스터 세계관(main)이어야 한다.");
  }
  if (!isSafePositiveInt(mainBranch.baseRevision) || !Number.isSafeInteger(mainBranch.baseRevision + 1)) {
    blockReasons.push("마스터 세계관 리비전이 안전 정수 상한에 도달했거나 손상되었다.");
  }
  if (!isSafePositiveInt(sourceBranch.baseRevision) || sourceBranch.baseRevision !== mainBranch.baseRevision) {
    blockReasons.push("브랜치 기준 리비전이 마스터 최신 리비전과 일치하지 않아 스테일 덮어쓰기를 차단했다.");
  }
  if (!CANON_BRANCH_STATUSES.has(sourceBranch.status) || sourceBranch.status !== "active") {
    blockReasons.push("이미 병합되었거나 보관된 비활성 브랜치는 재병합할 수 없다.");
  }
  if (sourceBranch.parentBranchId !== mainBranch.branchId || mainBranch.orgId !== sourceBranch.orgId) {
    blockReasons.push("동일 조직의 현재 마스터 브랜치에서 분기된 브랜치만 병합할 수 있다.");
  }
  if (sourceBranch.branchId === mainBranch.branchId) {
    blockReasons.push("동일 브랜치로 자기 병합을 수행할 수 없다.");
  }
  if (
    !Number.isSafeInteger(mainBranch.timelineStartYear) ||
    !Number.isSafeInteger(mainBranch.timelineEndYear) ||
    !Number.isSafeInteger(sourceBranch.timelineStartYear) ||
    !Number.isSafeInteger(sourceBranch.timelineEndYear) ||
    mainBranch.timelineStartYear > mainBranch.timelineEndYear ||
    sourceBranch.timelineStartYear > sourceBranch.timelineEndYear
  ) {
    blockReasons.push("마스터 또는 작업 브랜치의 타임라인 연도가 손상되었다.");
  }
  for (const entity of mainBranch.entities) {
    const err = validateCanonEntity(entity);
    if (err) blockReasons.push(`마스터 설정 무결성 오류: ${err}`);
  }
  for (const entity of sourceBranch.entities) {
    const err = validateCanonEntity(entity);
    if (err) blockReasons.push(`브랜치 설정 무결성 오류: ${err}`);
  }
  for (const peer of peerBranches) {
    for (const entity of peer.entities) {
      const err = validateCanonEntity(entity);
      if (err) blockReasons.push(`동료 브랜치 설정 무결성 오류: ${err}`);
    }
  }

  const conflicts =
    blockReasons.length === 0
      ? detectCrossTitleCanonConflicts(mainBranch, sourceBranch, peerBranches)
      : [];
  const criticalConflicts = conflicts.filter((item) => item.severity === "critical");
  const warningCount = conflicts.length - criticalConflicts.length;

  if (blockReasons.length > 0) {
    return {
      allowed: false,
      gate: "block",
      blockReasons,
      conflicts,
      criticalCount: criticalConflicts.length,
      warningCount,
      evaluatedAtMs: serverNowMs,
    };
  }

  const sourceContentHash = computeCanonBranchContentHash(sourceBranch);
  let gate: "allow" | "allow-with-override" = "allow";
  let verifiedOverride: CanonMergeOverrideDecision | null = null;

  if (criticalConflicts.length > 0) {
    if (actorRole !== "studio-pd") {
      return {
        allowed: false,
        gate: "block",
        blockReasons: ["치명 충돌이 포함된 브랜치의 예외 병합 실행은 총괄 PD(studio-pd) 권한만 수행할 수 있다."],
        conflicts,
        criticalCount: criticalConflicts.length,
        warningCount,
        evaluatedAtMs: serverNowMs,
      };
    }
    const overrideErrors = validatePdOverride(
      params.overrideDecision,
      mainBranch,
      sourceBranch,
      sourceContentHash,
      criticalConflicts,
      serverNowMs,
      params.signingSecret,
    );
    if (overrideErrors.length > 0) {
      return {
        allowed: false,
        gate: "block",
        blockReasons: overrideErrors,
        conflicts,
        criticalCount: criticalConflicts.length,
        warningCount,
        evaluatedAtMs: serverNowMs,
      };
    }
    gate = "allow-with-override";
    verifiedOverride = params.overrideDecision ?? null;
  }

  const mergedMap = new Map<string, CanonEntityState>();
  for (const entity of mainBranch.entities) mergedMap.set(entity.entityId, { ...entity });
  for (const entity of sourceBranch.entities) {
    const prevMain = mergedMap.get(entity.entityId);
    const preservedDeathYear = entity.deathTimelineYear ?? prevMain?.deathTimelineYear;
    mergedMap.set(entity.entityId, {
      ...entity,
      ...(preservedDeathYear !== undefined ? { deathTimelineYear: preservedDeathYear } : {}),
      updatedAtMs: serverNowMs,
    });
  }

  const mergedBranch: CanonBranch = {
    ...mainBranch,
    baseRevision: mainBranch.baseRevision + 1,
    timelineStartYear: Math.min(mainBranch.timelineStartYear, sourceBranch.timelineStartYear),
    timelineEndYear: Math.max(mainBranch.timelineEndYear, sourceBranch.timelineEndYear),
    entities: Array.from(mergedMap.values()),
  };
  const mergedEntitiesHash = computeOrgLedgerSha256(
    "toonstudio.org.canon.entities.v2",
    sortCanonEntitiesById(mergedBranch.entities),
  );
  const auditEntryHash = computeOrgLedgerHmacSha256(params.signingSecret, CANON_MERGE_AUDIT_DOMAIN, {
    previousAuditHash: params.previousAuditHash,
    orgId: mainBranch.orgId,
    sourceBranchId: sourceBranch.branchId,
    targetBranchId: mainBranch.branchId,
    nextRevision: mergedBranch.baseRevision,
    actorAccountId: actorAccountId.trim(),
    actorRole,
    gate,
    sourceContentHash,
    mergedEntitiesHash,
    criticalConflictIds: criticalConflicts.map((item) => item.conflictId),
    overrideApprovedBy: verifiedOverride?.approvedByAccountId ?? null,
    overrideReason: verifiedOverride?.reason.trim() ?? null,
    overrideApprovedConflictIds: verifiedOverride ? [...verifiedOverride.approvedConflictIds].sort() : [],
    overrideApprovedAtMs: verifiedOverride?.approvedAtMs ?? null,
    overrideMac: verifiedOverride?.mac ?? null,
    evaluatedAtMs: serverNowMs,
  });

  return {
    allowed: true,
    gate,
    blockReasons: [],
    conflicts,
    criticalCount: criticalConflicts.length,
    warningCount,
    evaluatedAtMs: serverNowMs,
    mergedBranch,
    auditEntryHash,
  };
}
