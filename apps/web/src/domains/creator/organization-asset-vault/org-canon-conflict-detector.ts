/**
 * 크로스-타이틀 세계관 설정 충돌 감지기 및 엔티티 무결성 검증 모듈.
 *
 * - 열거형(`kind`·`vitalStatus`·`visibility`) 화이트리스트 검증
 * - 2단계 충돌 세탁 차단(사망 이탈·사망 연도 삭제·필드 삭제·미공개 공개화 전부 critical)
 * - 충돌 ID에 `sourceBranchId`와 `(refEntity, candEntity)` 정규 SHA-256 지문을 고정해 재전송 차단
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  CANON_ENTITY_KINDS,
  CANON_VISIBILITIES,
  CANON_VITAL_STATUSES,
  computeOrgLedgerSha256,
  isFiniteNumber,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidOrgRole,
  normalizeNonEmptyText,
  type CanonBranch,
  type CanonConflictItem,
  type CanonEntityState,
  type Sha256Digest,
} from "./org-universe-vault-types";

export function normalizeComparableCanonText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/gu, " ").toLowerCase();
}

export function validateCanonEntity(entity: unknown): string | null {
  if (entity === null || typeof entity !== "object") return "세계관 항목 객체가 올바르지 않다.";
  const item = entity as Partial<CanonEntityState>;
  const entityId = normalizeNonEmptyText(item.entityId);
  if (!entityId) return "항목 ID가 비어 있다.";
  if (!normalizeNonEmptyText(item.name)) return `${entityId}: 항목 이름이 비어 있다.`;
  if (typeof item.kind !== "string" || !CANON_ENTITY_KINDS.has(item.kind)) {
    return `${entityId}: 허용되지 않은 항목 종류(kind)다.`;
  }
  if (typeof item.vitalStatus !== "string" || !CANON_VITAL_STATUSES.has(item.vitalStatus)) {
    return `${entityId}: 허용되지 않은 생존 상태(vitalStatus)다.`;
  }
  if (typeof item.visibility !== "string" || !CANON_VISIBILITIES.has(item.visibility)) {
    return `${entityId}: 허용되지 않은 공개 범위(visibility)다.`;
  }
  if (!Number.isSafeInteger(item.timelineYear)) {
    return `${entityId}: 타임라인 연도가 안전한 정수가 아니다.`;
  }
  if (item.deathTimelineYear !== undefined && !Number.isSafeInteger(item.deathTimelineYear)) {
    return `${entityId}: 사망 시점 연도가 안전한 정수가 아니다.`;
  }
  if (item.age !== undefined && (!isFiniteNumber(item.age) || item.age < 0)) {
    return `${entityId}: 연령은 0 이상의 유한한 숫자여야 한다.`;
  }
  if (!isValidOrgRole(item.updatedByRole)) {
    return `${entityId}: 허용되지 않은 역할 값이다.`;
  }
  if (!isSafePositiveTimestampMs(item.updatedAtMs)) {
    return `${entityId}: 수정 시각이 유효한 서버 타임스탬프가 아니다.`;
  }
  return null;
}

export function sortCanonEntitiesById(
  entities: readonly CanonEntityState[],
): readonly CanonEntityState[] {
  return [...entities].sort((left, right) =>
    left.entityId < right.entityId ? -1 : left.entityId > right.entityId ? 1 : 0,
  );
}

/** 브랜치의 정규 콘텐츠 SHA-256 지문을 산출한다(PD 예외 승인 재전송·변조 방지 바인딩용). */
export function computeCanonBranchContentHash(branch: CanonBranch): Sha256Digest {
  return computeOrgLedgerSha256("toonstudio.org.canon.branch-content.v2", {
    branchId: branch.branchId,
    orgId: branch.orgId,
    titleId: branch.titleId,
    kind: branch.kind,
    parentBranchId: branch.parentBranchId,
    baseRevision: branch.baseRevision,
    timelineStartYear: branch.timelineStartYear,
    timelineEndYear: branch.timelineEndYear,
    entities: sortCanonEntitiesById(branch.entities),
  });
}

function makeConflictId(
  kind: CanonConflictItem["kind"],
  entityId: string,
  sourceBranchId: string,
  targetBranchId: string,
  digestPayload: unknown,
): string {
  const pairDigest = computeOrgLedgerSha256("toonstudio.org.canon.conflict-pair.v2", digestPayload);
  return `${kind}:${entityId}:${sourceBranchId}:${targetBranchId}:${pairDigest.slice(7, 23)}`;
}

function compareEntityPair(
  refBranch: CanonBranch,
  refEntity: CanonEntityState,
  sourceBranch: CanonBranch,
  candEntity: CanonEntityState,
  out: Map<string, CanonConflictItem>,
): void {
  const push = (
    kind: CanonConflictItem["kind"],
    severity: CanonConflictItem["severity"],
    mainSummary: string,
    branchSummary: string,
    messageKo: string,
  ): void => {
    const conflictId = makeConflictId(
      kind,
      candEntity.entityId,
      sourceBranch.branchId,
      refBranch.branchId,
      { refEntity, candEntity },
    );
    if (!out.has(conflictId)) {
      out.set(conflictId, {
        conflictId,
        severity,
        kind,
        entityId: candEntity.entityId,
        entityName: refEntity.name,
        sourceBranchId: sourceBranch.branchId,
        targetBranchId: refBranch.branchId,
        mainSummary,
        branchSummary,
        messageKo,
      });
    }
  };

  if (refEntity.vitalStatus === "deceased") {
    const deathYear = refEntity.deathTimelineYear ?? refEntity.timelineYear;
    if (candEntity.vitalStatus !== "deceased") {
      push(
        "deceased-character-revived",
        "critical",
        `${refBranch.titleName} 기준 ${deathYear}년 사망 확정`,
        `${sourceBranch.titleName} ${candEntity.timelineYear}년 상태=${candEntity.vitalStatus}`,
        resolveJosa(`${refEntity.name}은(는) ${deathYear}년 사망 확정이므로 '${candEntity.vitalStatus}' 상태로 변경하거나 덮어쓸 수 없다.`),
      );
    } else if (
      refEntity.deathTimelineYear !== undefined &&
      candEntity.deathTimelineYear !== refEntity.deathTimelineYear
    ) {
      push(
        "deceased-character-revived",
        "critical",
        `확정 사망 연도: ${refEntity.deathTimelineYear}년`,
        `브랜치 사망 연도: ${candEntity.deathTimelineYear ?? "(삭제됨)"}`,
        `${refEntity.name}의 확정 사망 연도(${refEntity.deathTimelineYear}년)를 임의로 삭제하거나 변경할 수 없다.`,
      );
    }
  } else if (candEntity.vitalStatus === "deceased" && refEntity.vitalStatus === "alive") {
    const candDeathYear = candEntity.deathTimelineYear ?? candEntity.timelineYear;
    if (refEntity.timelineYear > candDeathYear) {
      push(
        "deceased-character-revived",
        "critical",
        `${refBranch.titleName} ${refEntity.timelineYear}년 생존 확정`,
        `${sourceBranch.titleName} 선행 시점(${candDeathYear}년) 사망 처리`,
        resolveJosa(`${refEntity.name}은(는) 후속 시점(${refEntity.timelineYear}년) 생존 확정인데 ${candDeathYear}년 사망으로 변경했다.`),
      );
    }
  }

  if (isFiniteNumber(refEntity.age)) {
    if (!isFiniteNumber(candEntity.age)) {
      push(
        "age-timeline-contradiction",
        "critical",
        `${refEntity.timelineYear}년 기준 ${refEntity.age}세`,
        `${candEntity.timelineYear}년 연령 필드 삭제됨`,
        `${refEntity.name}의 기존 연령 설정(${refEntity.age}세)을 제거해 검증을 우회할 수 없다.`,
      );
    } else {
      const expectedAge = refEntity.age + (candEntity.timelineYear - refEntity.timelineYear);
      if (candEntity.age < 0 || Math.abs(candEntity.age - expectedAge) > 1) {
        push(
          "age-timeline-contradiction",
          "critical",
          `${refEntity.timelineYear}년 기준 ${refEntity.age}세 (예상 ${expectedAge}세)`,
          `${candEntity.timelineYear}년 기준 ${candEntity.age}세로 기록`,
          `${refEntity.name}의 ${candEntity.timelineYear}년 예상 연령은 ${expectedAge}세이나 ${candEntity.age}세로 어긋났다.`,
        );
      }
    }
  }

  const refAff = normalizeComparableCanonText(refEntity.affiliation);
  const candAff = normalizeComparableCanonText(candEntity.affiliation);
  if (refAff.length > 0 && candAff !== refAff) {
    if (candAff.length === 0) {
      push(
        "affiliation-mismatch",
        "critical",
        `${refEntity.timelineYear}년 소속: ${refEntity.affiliation ?? ""}`,
        "소속 필드 삭제됨",
        `${refEntity.name}의 기존 소속('${refEntity.affiliation ?? ""}')을 임의로 제거할 수 없다.`,
      );
    } else {
      const hasNarrativeTransition =
        candEntity.timelineYear > refEntity.timelineYear &&
        normalizeNonEmptyText(candEntity.canonicalTransitionNote) !== null;
      push(
        "affiliation-mismatch",
        hasNarrativeTransition ? "warning" : "critical",
        `${refEntity.timelineYear}년 소속: ${refEntity.affiliation ?? ""}`,
        `${candEntity.timelineYear}년 소속: ${candEntity.affiliation ?? ""}`,
        hasNarrativeTransition
          ? resolveJosa(`${refEntity.name}의 소속이 '${refEntity.affiliation ?? ""}'에서 '${candEntity.affiliation ?? ""}'(으)로 변경되었다(사유 기록 있음).`)
          : resolveJosa(`${refEntity.name}의 소속이 기준 설정('${refEntity.affiliation ?? ""}')과 모순되게 '${candEntity.affiliation ?? ""}'(으)로 변경되었다.`),
      );
    }
  }

  const refLoc = normalizeComparableCanonText(refEntity.locationName);
  const candLoc = normalizeComparableCanonText(candEntity.locationName);
  if (refEntity.kind === "location" || candEntity.kind === "location" || refLoc.length > 0) {
    const nameDrift =
      (refEntity.kind === "location" || candEntity.kind === "location") &&
      normalizeComparableCanonText(refEntity.name) !== normalizeComparableCanonText(candEntity.name);
    const locDrift = refLoc.length > 0 && candLoc !== refLoc;
    if (nameDrift || locDrift) {
      push(
        "location-name-drift",
        "critical",
        `공식 지명: ${refEntity.name}${refEntity.locationName ? ` (${refEntity.locationName})` : ""}`,
        `브랜치 지명: ${candEntity.name}${candEntity.locationName ? ` (${candEntity.locationName})` : " (위치 삭제됨)"}`,
        `공식 지명 '${refEntity.name}' 또는 위치 정보가 합의 없이 변경·삭제되었다.`,
      );
    }
  }

  const refRule = normalizeComparableCanonText(refEntity.coreRuleInvariant);
  if (refRule.length > 0 && normalizeComparableCanonText(candEntity.coreRuleInvariant) !== refRule) {
    push(
      "core-rule-violation",
      "critical",
      `핵심 규칙: ${refEntity.coreRuleInvariant ?? ""}`,
      `변경 규칙: ${candEntity.coreRuleInvariant ?? "(삭제됨)"}`,
      resolveJosa(`세계관 핵심 규칙 '${refEntity.name}'이(가) 기존 불변 조항과 모순되게 수정·삭제되었다.`),
    );
  }

  if (refEntity.visibility === "unreleased" && candEntity.visibility === "published") {
    push(
      "unreleased-visibility-leak",
      "critical",
      "공개 범위: 미공개(unreleased)",
      "공개 범위: 공개(published)로 전환 시도",
      resolveJosa(`미공개 세계관 항목 '${refEntity.name}'을(를) 승인 없이 공개 상태로 전환할 수 없다.`),
    );
  }
}

/** 마스터 세계관(`main`) 및 동료 작품 브랜치 대비 크로스-타이틀 설정 충돌을 감지한다. */
export function detectCrossTitleCanonConflicts(
  mainBranch: CanonBranch,
  sourceBranch: CanonBranch,
  peerBranches: readonly CanonBranch[] = [],
): readonly CanonConflictItem[] {
  const conflicts = new Map<string, CanonConflictItem>();

  if (
    !isSafePositiveInt(sourceBranch.baseRevision) ||
    !isSafePositiveInt(mainBranch.baseRevision) ||
    sourceBranch.baseRevision !== mainBranch.baseRevision
  ) {
    const staleId = makeConflictId(
      "stale-base-revision",
      sourceBranch.branchId,
      sourceBranch.branchId,
      mainBranch.branchId,
      {
        sourceBase: String(sourceBranch.baseRevision),
        mainBase: String(mainBranch.baseRevision),
      },
    );
    conflicts.set(staleId, {
      conflictId: staleId,
      severity: "critical",
      kind: "stale-base-revision",
      entityId: sourceBranch.branchId,
      entityName: sourceBranch.titleName,
      sourceBranchId: sourceBranch.branchId,
      targetBranchId: mainBranch.branchId,
      mainSummary: `마스터 최신 리비전 r${String(mainBranch.baseRevision)}`,
      branchSummary: `브랜치 기준 리비전 r${String(sourceBranch.baseRevision)}`,
      messageKo: `브랜치 기준 리비전(r${String(sourceBranch.baseRevision)})이 마스터 최신 리비전(r${String(mainBranch.baseRevision)})과 불일치하여 덮어쓰기를 차단한다.`,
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
