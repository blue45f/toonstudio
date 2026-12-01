/**
 * 회사 단위 마스터 세계관(`main`) ↔ 멀티-타이틀(본편·스핀오프·프리퀄) 브랜치 분기,
 * 크로스-타이틀 설정 충돌 감지기, 총괄 PD 명시적 예외 승인(Fail-Closed) 병합 엔진.
 */

import {
  computeOrgLedgerSha256,
  GENESIS_LEDGER_HASH,
  isFiniteNumber,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidOrgRole,
  normalizeNonEmptyText,
  type CanonBranch,
  type CanonBranchKind,
  type CanonConflictItem,
  type CanonEntityState,
  type CanonMergeEvaluation,
  type CanonMergeOverrideDecision,
  type OrgRole,
  type Sha256Digest,
} from "./org-universe-vault-types";

const OVERRIDE_MIN_REASON_LENGTH = 12;
const OVERRIDE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const CANON_BRANCH_PROPOSE_ROLES: ReadonlySet<OrgRole> = new Set<OrgRole>([
  "studio-pd",
  "canon-steward",
  "lead-author",
  "script-writer",
]);

const CANON_MERGE_APPROVER_ROLES: ReadonlySet<OrgRole> = new Set<OrgRole>([
  "studio-pd",
  "canon-steward",
]);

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

export interface EvaluateCanonMergeParams {
  readonly mainBranch: CanonBranch;
  readonly sourceBranch: CanonBranch;
  readonly peerBranches?: readonly CanonBranch[];
  readonly actorAccountId: string;
  readonly actorRole: OrgRole;
  readonly serverNowMs: number;
  readonly overrideDecision?: CanonMergeOverrideDecision;
  readonly previousAuditHash?: Sha256Digest;
}

function normalizeComparableText(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/gu, " ").toLowerCase();
}

function validateCanonEntity(entity: CanonEntityState): string | null {
  if (!normalizeNonEmptyText(entity.entityId)) return "항목 ID가 비어 있다.";
  if (!normalizeNonEmptyText(entity.name)) return `${entity.entityId}: 항목 이름이 비어 있다.`;
  if (!Number.isSafeInteger(entity.timelineYear)) {
    return `${entity.entityId}: 타임라인 연도가 안전한 정수가 아니다.`;
  }
  if (entity.deathTimelineYear !== undefined && !Number.isSafeInteger(entity.deathTimelineYear)) {
    return `${entity.entityId}: 사망 시점 연도가 안전한 정수가 아니다.`;
  }
  if (entity.age !== undefined && (!isFiniteNumber(entity.age) || entity.age < 0)) {
    return `${entity.entityId}: 연령은 0 이상의 유한한 숫자여야 한다.`;
  }
  if (!isValidOrgRole(entity.updatedByRole)) {
    return `${entity.entityId}: 허용되지 않은 역할 값이다.`;
  }
  if (!isSafePositiveTimestampMs(entity.updatedAtMs)) {
    return `${entity.entityId}: 수정 시각이 유효한 서버 타임스탬프가 아니다.`;
  }
  return null;
}

function makeConflictId(
  kind: CanonConflictItem["kind"],
  entityId: string,
  targetBranchId: string,
): string {
  return `${kind}:${entityId}:${targetBranchId}`;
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
  if (!isSafePositiveInt(baseRevision)) {
    throw new RangeError("마스터 세계관 리비전은 1 이상의 안전한 정수여야 한다.");
  }
  if (!isValidOrgRole(params.createdByRole) || !CANON_MERGE_APPROVER_ROLES.has(params.createdByRole)) {
    throw new Error("마스터 세계관 생성은 총괄 PD 또는 세계관 관리자만 수행할 수 있다.");
  }
  for (const entity of params.entities) {
    const entityError = validateCanonEntity(entity);
    if (entityError) throw new Error(entityError);
  }
  return {
    branchId: "main",
    orgId: params.orgId.trim(),
    titleId: params.titleId.trim(),
    titleName: params.titleName.trim(),
    kind: "main",
    parentBranchId: null,
    baseRevision,
    timelineStartYear: params.timelineStartYear,
    timelineEndYear: params.timelineEndYear,
    entities: params.entities.map((entity) => ({ ...entity })),
    createdByAccountId: params.createdByAccountId.trim(),
    createdByRole: params.createdByRole,
    createdAtMs: params.serverNowMs,
    status: "active",
  };
}

/** 마스터 세계관(`main`)에서 본편·스핀오프·프리퀄 작품 브랜치를 분기한다. */
export function forkCanonBranch(
  mainBranch: CanonBranch,
  params: ForkCanonBranchParams,
): CanonBranch {
  if (!isSafePositiveTimestampMs(params.serverNowMs)) {
    throw new RangeError("브랜치 분기에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  if (!isValidOrgRole(params.createdByRole) || !CANON_BRANCH_PROPOSE_ROLES.has(params.createdByRole)) {
    throw new Error("현재 역할로는 세계관 브랜치를 분기할 수 없다(Fail-Closed 차단).");
  }
  if (!Number.isSafeInteger(params.timelineStartYear) || !Number.isSafeInteger(params.timelineEndYear)) {
    throw new RangeError("브랜치 타임라인 연도는 안전한 정수여야 한다.");
  }
  if (params.timelineStartYear > params.timelineEndYear) {
    throw new RangeError("브랜치 시작 연도는 종료 연도보다 늦을 수 없다.");
  }
  const branchId = normalizeNonEmptyText(params.branchId);
  if (!branchId || branchId === "main") {
    throw new Error("작품 브랜치 ID는 비어 있거나 main일 수 없다.");
  }

  const entityMap = new Map<string, CanonEntityState>();
  for (const entity of mainBranch.entities) {
    entityMap.set(entity.entityId, { ...entity });
  }
  for (const override of params.initialEntityOverrides ?? []) {
    const err = validateCanonEntity(override);
    if (err) throw new Error(err);
    entityMap.set(override.entityId, { ...override });
  }

  return {
    branchId,
    orgId: mainBranch.orgId,
    titleId: params.titleId.trim(),
    titleName: params.titleName.trim(),
    kind: params.kind,
    parentBranchId: mainBranch.branchId,
    baseRevision: mainBranch.baseRevision,
    timelineStartYear: params.timelineStartYear,
    timelineEndYear: params.timelineEndYear,
    entities: Array.from(entityMap.values()),
    createdByAccountId: params.createdByAccountId.trim(),
    createdByRole: params.createdByRole,
    createdAtMs: params.serverNowMs,
    status: "active",
  };
}

/** 브랜치에 세계관 설정 항목을 불변 방식으로 추가·갱신한다. */
export function upsertCanonEntity(
  branch: CanonBranch,
  entity: CanonEntityState,
  serverNowMs: number,
): CanonBranch {
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("설정 갱신에는 유효한 서버 권위 시각(serverNowMs)이 필요하다.");
  }
  const normalizedEntity: CanonEntityState = { ...entity, updatedAtMs: serverNowMs };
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

function compareEntityPair(
  refBranch: CanonBranch,
  refEntity: CanonEntityState,
  sourceBranch: CanonBranch,
  candEntity: CanonEntityState,
  out: Map<string, CanonConflictItem>,
): void {
  const push = (item: CanonConflictItem): void => {
    if (!out.has(item.conflictId)) out.set(item.conflictId, item);
  };

  if (refEntity.vitalStatus === "deceased") {
    const deathYear = refEntity.deathTimelineYear ?? refEntity.timelineYear;
    if (candEntity.vitalStatus === "alive" && candEntity.timelineYear >= deathYear) {
      push({
        conflictId: makeConflictId("deceased-character-revived", candEntity.entityId, refBranch.branchId),
        severity: "critical",
        kind: "deceased-character-revived",
        entityId: candEntity.entityId,
        entityName: refEntity.name,
        sourceBranchId: sourceBranch.branchId,
        targetBranchId: refBranch.branchId,
        mainSummary: `${refBranch.titleName} 기준 ${deathYear}년 사망 확정`,
        branchSummary: `${sourceBranch.titleName} ${candEntity.timelineYear}년 시점에 생존(alive) 등장`,
        messageKo: `${refEntity.name}은(는) ${deathYear}년 사망한 인물인데 ${sourceBranch.titleName}(${candEntity.timelineYear}년)에 생존 상태로 등장한다.`,
      });
    }
  } else if (candEntity.vitalStatus === "deceased" && refEntity.vitalStatus === "alive") {
    const candDeathYear = candEntity.deathTimelineYear ?? candEntity.timelineYear;
    if (refEntity.timelineYear > candDeathYear) {
      push({
        conflictId: makeConflictId("deceased-character-revived", candEntity.entityId, refBranch.branchId),
        severity: "critical",
        kind: "deceased-character-revived",
        entityId: candEntity.entityId,
        entityName: refEntity.name,
        sourceBranchId: sourceBranch.branchId,
        targetBranchId: refBranch.branchId,
        mainSummary: `${refBranch.titleName} ${refEntity.timelineYear}년 시점에 생존(alive) 확정`,
        branchSummary: `${sourceBranch.titleName}에서 선행 시점(${candDeathYear}년) 사망 처리`,
        messageKo: `${refEntity.name}은(는) 후속 시점(${refEntity.timelineYear}년)에 생존 확정인데 ${candDeathYear}년 사망으로 변경했다.`,
      });
    }
  }

  if (isFiniteNumber(refEntity.age) && isFiniteNumber(candEntity.age)) {
    const expectedAge = refEntity.age + (candEntity.timelineYear - refEntity.timelineYear);
    if (candEntity.age < 0 || Math.abs(candEntity.age - expectedAge) > 1) {
      push({
        conflictId: makeConflictId("age-timeline-contradiction", candEntity.entityId, refBranch.branchId),
        severity: "critical",
        kind: "age-timeline-contradiction",
        entityId: candEntity.entityId,
        entityName: refEntity.name,
        sourceBranchId: sourceBranch.branchId,
        targetBranchId: refBranch.branchId,
        mainSummary: `${refEntity.timelineYear}년 기준 ${refEntity.age}세 (예상 ${expectedAge}세)`,
        branchSummary: `${candEntity.timelineYear}년 기준 ${candEntity.age}세로 기록`,
        messageKo: `${refEntity.name}의 ${candEntity.timelineYear}년 예상 연령은 ${expectedAge}세이나 ${candEntity.age}세로 설정이 어긋났다.`,
      });
    }
  }

  const refAff = normalizeComparableText(refEntity.affiliation);
  const candAff = normalizeComparableText(candEntity.affiliation);
  if (refAff.length > 0 && candAff.length > 0 && refAff !== candAff) {
    const hasNarrativeTransition =
      candEntity.timelineYear > refEntity.timelineYear &&
      normalizeNonEmptyText(candEntity.canonicalTransitionNote) !== null;
    push({
      conflictId: makeConflictId("affiliation-mismatch", candEntity.entityId, refBranch.branchId),
      severity: hasNarrativeTransition ? "warning" : "critical",
      kind: "affiliation-mismatch",
      entityId: candEntity.entityId,
      entityName: refEntity.name,
      sourceBranchId: sourceBranch.branchId,
      targetBranchId: refBranch.branchId,
      mainSummary: `${refEntity.timelineYear}년 소속: ${refEntity.affiliation ?? ""}`,
      branchSummary: `${candEntity.timelineYear}년 소속: ${candEntity.affiliation ?? ""}`,
      messageKo: hasNarrativeTransition
        ? `${refEntity.name}의 소속이 '${refEntity.affiliation ?? ""}'에서 '${candEntity.affiliation ?? ""}'로 변경되었다(사유 기록 있음).`
        : `${refEntity.name}의 소속이 기준 설정('${refEntity.affiliation ?? ""}')과 모순되게 '${candEntity.affiliation ?? ""}'로 변경되었다.`,
    });
  }

  if (refEntity.kind === "location" || candEntity.kind === "location") {
    const nameDrift = normalizeComparableText(refEntity.name) !== normalizeComparableText(candEntity.name);
    const locDrift =
      normalizeComparableText(refEntity.locationName).length > 0 &&
      normalizeComparableText(candEntity.locationName).length > 0 &&
      normalizeComparableText(refEntity.locationName) !== normalizeComparableText(candEntity.locationName);
    if (nameDrift || locDrift) {
      push({
        conflictId: makeConflictId("location-name-drift", candEntity.entityId, refBranch.branchId),
        severity: "critical",
        kind: "location-name-drift",
        entityId: candEntity.entityId,
        entityName: refEntity.name,
        sourceBranchId: sourceBranch.branchId,
        targetBranchId: refBranch.branchId,
        mainSummary: `공식 지명: ${refEntity.name}${refEntity.locationName ? ` (${refEntity.locationName})` : ""}`,
        branchSummary: `브랜치 지명: ${candEntity.name}${candEntity.locationName ? ` (${candEntity.locationName})` : ""}`,
        messageKo: `공식 지명 '${refEntity.name}'이(가) 사전 합의 없이 '${candEntity.name}'(으)로 변경되었다.`,
      });
    }
  }

  const refRule = normalizeComparableText(refEntity.coreRuleInvariant);
  if (refRule.length > 0 && normalizeComparableText(candEntity.coreRuleInvariant) !== refRule) {
    push({
      conflictId: makeConflictId("core-rule-violation", candEntity.entityId, refBranch.branchId),
      severity: "critical",
      kind: "core-rule-violation",
      entityId: candEntity.entityId,
      entityName: refEntity.name,
      sourceBranchId: sourceBranch.branchId,
      targetBranchId: refBranch.branchId,
      mainSummary: `핵심 규칙: ${refEntity.coreRuleInvariant ?? ""}`,
      branchSummary: `변경 규칙: ${candEntity.coreRuleInvariant ?? "(삭제됨)"}`,
      messageKo: `세계관 핵심 규칙 '${refEntity.name}'이(가) 기존 불변 조항과 모순되게 수정되었다.`,
    });
  }
}

/** 마스터 세계관(`main`) 및 동료 작품 브랜치 대비 크로스-타이틀 설정 충돌을 감지한다. */
export function detectCrossTitleCanonConflicts(
  mainBranch: CanonBranch,
  sourceBranch: CanonBranch,
  peerBranches: readonly CanonBranch[] = [],
): readonly CanonConflictItem[] {
  const conflicts = new Map<string, CanonConflictItem>();

  if (sourceBranch.baseRevision < mainBranch.baseRevision) {
    const staleId = makeConflictId("stale-base-revision", sourceBranch.branchId, mainBranch.branchId);
    conflicts.set(staleId, {
      conflictId: staleId,
      severity: "warning",
      kind: "stale-base-revision",
      entityId: sourceBranch.branchId,
      entityName: sourceBranch.titleName,
      sourceBranchId: sourceBranch.branchId,
      targetBranchId: mainBranch.branchId,
      mainSummary: `마스터 최신 리비전 r${mainBranch.baseRevision}`,
      branchSummary: `브랜치 기준 리비전 r${sourceBranch.baseRevision}`,
      messageKo: `마스터 세계관이 r${mainBranch.baseRevision}로 먼저 갱신되어 기준 리비전(r${sourceBranch.baseRevision})과 차이가 있다.`,
    });
  }

  const referenceBranches: readonly CanonBranch[] = [
    mainBranch,
    ...peerBranches.filter((peer) => peer.branchId !== sourceBranch.branchId && peer.orgId === mainBranch.orgId),
  ];

  for (const refBranch of referenceBranches) {
    const refMap = new Map<string, CanonEntityState>();
    for (const entity of refBranch.entities) refMap.set(entity.entityId, entity);
    for (const candEntity of sourceBranch.entities) {
      const refEntity = refMap.get(candEntity.entityId);
      if (refEntity) compareEntityPair(refBranch, refEntity, sourceBranch, candEntity, conflicts);
    }
  }

  return Array.from(conflicts.values()).sort((left, right) => {
    if (left.severity !== right.severity) return left.severity === "critical" ? -1 : 1;
    return left.conflictId < right.conflictId ? -1 : left.conflictId > right.conflictId ? 1 : 0;
  });
}

function validatePdOverride(
  override: CanonMergeOverrideDecision | undefined,
  criticalConflicts: readonly CanonConflictItem[],
  serverNowMs: number,
): readonly string[] {
  if (!override) {
    return [
      `치명(critical) 설정 충돌 ${criticalConflicts.length}건이 감지되어 병합을 차단했다. 총괄 PD의 명시적 예외 승인 사유가 필요하다.`,
    ];
  }
  const reasons: string[] = [];
  if (override.approvedByRole !== "studio-pd") {
    reasons.push("치명 설정 충돌 예외 승인은 총괄 PD(studio-pd) 권한만 수행할 수 있다.");
  }
  if (!normalizeNonEmptyText(override.approvedByAccountId)) {
    reasons.push("예외 승인자 계정 ID가 비어 있다.");
  }
  if (override.reason.trim().length < OVERRIDE_MIN_REASON_LENGTH) {
    reasons.push(`예외 승인 사유는 공백 제외 ${OVERRIDE_MIN_REASON_LENGTH}자 이상 구체적으로 기록해야 한다.`);
  }
  if (!isSafePositiveTimestampMs(override.approvedAtMs)) {
    reasons.push("예외 승인 시각이 유효한 타임스탬프가 아니다.");
  } else if (override.approvedAtMs > serverNowMs) {
    reasons.push("예외 승인 시각이 서버 권위 시각보다 미래로 설정되어 차단했다.");
  } else if (serverNowMs - override.approvedAtMs > OVERRIDE_MAX_AGE_MS) {
    reasons.push("예외 승인 유효 시간(24시간)이 만료되어 재승인이 필요하다.");
  }

  const approvedSet = new Set(override.approvedConflictIds);
  const missingIds = criticalConflicts.map((item) => item.conflictId).filter((id) => !approvedSet.has(id));
  if (missingIds.length > 0) {
    reasons.push(`승인 대상에 누락된 치명 충돌 ID가 있다(${missingIds.join(", ")}). 모든 치명 충돌을 명시 승인해야 한다.`);
  }
  return reasons;
}

/**
 * 작품 브랜치를 마스터 세계관(`main`)으로 병합할 수 있는지 Fail-Closed 검사하고,
 * 통과 시 새 리비전 스냅샷과 SHA-256 감사 해시를 발급한다.
 */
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
  if (!normalizeNonEmptyText(actorAccountId)) blockReasons.push("병합 요청자 계정 ID가 비어 있다.");
  if (!isValidOrgRole(actorRole) || !CANON_MERGE_APPROVER_ROLES.has(actorRole)) {
    blockReasons.push("마스터 세계관 병합은 총괄 PD(studio-pd) 또는 세계관 관리자(canon-steward)만 승인할 수 있다.");
  }
  if (mainBranch.orgId !== sourceBranch.orgId) {
    blockReasons.push("서로 다른 회사(Org) 소속의 세계관 브랜치는 병합할 수 없다.");
  }
  if (sourceBranch.branchId === mainBranch.branchId) {
    blockReasons.push("동일 브랜치로 자기 병합을 수행할 수 없다.");
  }
  for (const entity of sourceBranch.entities) {
    const validationErr = validateCanonEntity(entity);
    if (validationErr) blockReasons.push(`브랜치 설정 무결성 오류: ${validationErr}`);
  }

  const conflicts = detectCrossTitleCanonConflicts(mainBranch, sourceBranch, peerBranches);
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

  let gate: "allow" | "allow-with-override" = "allow";
  if (criticalConflicts.length > 0) {
    const overrideErrors = validatePdOverride(params.overrideDecision, criticalConflicts, serverNowMs);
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
  }

  const mergedMap = new Map<string, CanonEntityState>();
  for (const entity of mainBranch.entities) mergedMap.set(entity.entityId, { ...entity });
  for (const entity of sourceBranch.entities) mergedMap.set(entity.entityId, { ...entity, updatedAtMs: serverNowMs });

  const mergedBranch: CanonBranch = {
    ...mainBranch,
    baseRevision: mainBranch.baseRevision + 1,
    timelineStartYear: Math.min(mainBranch.timelineStartYear, sourceBranch.timelineStartYear),
    timelineEndYear: Math.max(mainBranch.timelineEndYear, sourceBranch.timelineEndYear),
    entities: Array.from(mergedMap.values()),
  };

  const auditEntryHash = computeOrgLedgerSha256("toonstudio.org.canon.merge.v1", {
    previousAuditHash: params.previousAuditHash ?? GENESIS_LEDGER_HASH,
    orgId: mainBranch.orgId,
    sourceBranchId: sourceBranch.branchId,
    targetBranchId: mainBranch.branchId,
    nextRevision: mergedBranch.baseRevision,
    actorAccountId: actorAccountId.trim(),
    actorRole,
    gate,
    criticalConflictIds: criticalConflicts.map((item) => item.conflictId),
    overrideReason: params.overrideDecision?.reason.trim() ?? null,
    overrideApprovedBy: params.overrideDecision?.approvedByAccountId.trim() ?? null,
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
