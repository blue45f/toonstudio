/**
 * 승인 무효화 — 순수 판정 모델.
 *
 * 컷 승인은 "그 시점의 내용"에 대한 승인이다. 승인 뒤 컷 내용이 바뀌면 그 승인은
 * 더 이상 지금 내용을 보증하지 않으므로 해제되고 재승인이 필요하다. 이 모델은
 * 승인 시점에 기록한 내용 해시/리비전과 현재 값을 비교해 판정만 한다 — 해시를
 * 계산하거나 컷 내용을 읽지 않는다(재료는 어댑터가 채운다).
 *
 * 비교 재료가 없으면 통과로 치지 않는다: 해시도 리비전도 비교할 수 없으면
 * "확인 필요"(unknown)로 남겨, 재료 없음이 승인 유지로 둔갑하지 않게 한다.
 */
import type { BilingualLabel } from "../production-labels";

/** 승인 기록. approvedHash·approvedRevision 중 최소 하나는 있어야 비교가 된다. */
export interface CutApproval {
  readonly cutId: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  /** 승인 시점 컷 내용 해시. 기록이 없으면 undefined. */
  readonly approvedHash?: string;
  /** 승인 시점 컷 리비전. 기록이 없으면 undefined. */
  readonly approvedRevision?: number;
}

/** 현재 컷 상태. 모르는 값은 undefined로 두면 그 재료로는 비교하지 않는다. */
export interface CurrentCutState {
  readonly cutId: string;
  readonly label?: string;
  readonly currentHash?: string;
  readonly currentRevision?: number;
}

/**
 * valid=승인 유지 · invalidated=내용이 바뀌어 승인 해제(재승인 필요) ·
 * unknown=비교 재료가 없어 판정 불가 · missing-cut=승인된 컷이 현재 목록에 없음
 */
export type ApprovalValidity = "valid" | "invalidated" | "unknown" | "missing-cut";

/** 컷 배지. not-approved=승인 기록 자체가 없음. */
export type ChangedCutBadgeKind =
  | "approved"
  | "changed-after-approval"
  | "needs-check"
  | "not-approved";

export const CHANGED_CUT_BADGE_LABELS: Readonly<Record<ChangedCutBadgeKind, BilingualLabel>> =
  Object.freeze({
    approved: { ko: "승인됨", en: "Approved" },
    "changed-after-approval": { ko: "승인 후 변경됨", en: "Changed after approval" },
    "needs-check": { ko: "승인 확인 필요", en: "Approval needs checking" },
    "not-approved": { ko: "미승인", en: "Not approved" },
  });

export interface CutApprovalEvaluation {
  readonly cutId: string;
  readonly validity: ApprovalValidity;
  readonly badge: ChangedCutBadgeKind;
  /**
   * 비교할 수 있는 재료가 있었는지. 해시가 있으면 해시가 판정을 정하고
   * 리비전은 참고로만 남는다. 둘 다 false면 unknown이다.
   */
  readonly comparedByHash: boolean;
  readonly comparedByRevision: boolean;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

function normalizeHash(hash: string | undefined): string | undefined {
  if (hash === undefined) return undefined;
  const trimmed = hash.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : undefined;
}

function badgeFor(validity: ApprovalValidity): ChangedCutBadgeKind {
  switch (validity) {
    case "valid":
      return "approved";
    case "invalidated":
      return "changed-after-approval";
    case "unknown":
    case "missing-cut":
      return "needs-check";
  }
}

/**
 * 승인 하나를 현재 컷 상태와 비교한다.
 * - 해시를 양쪽 다 알면 해시가 결정한다(내용이 같으면 리비전이 올라도 승인 유지).
 * - 해시를 모르면 리비전으로 비교한다.
 * - 둘 다 비교할 수 없으면 unknown — 승인 유지로 치지 않는다.
 * - 현재 목록에 컷이 없으면 missing-cut(삭제됐는지 재료가 빠졌는지 지어내지 않는다).
 */
export function evaluateCutApproval(
  approval: CutApproval,
  current: CurrentCutState | undefined,
): CutApprovalEvaluation {
  if (!current || current.cutId !== approval.cutId) {
    return {
      cutId: approval.cutId,
      validity: "missing-cut",
      badge: badgeFor("missing-cut"),
      comparedByHash: false,
      comparedByRevision: false,
      detail: {
        ko: "승인된 컷이 현재 목록에 없어요.",
        en: "The approved cut is not in the current list.",
      },
      detailValues: {},
    };
  }

  const approvedHash = normalizeHash(approval.approvedHash);
  const currentHash = normalizeHash(current.currentHash);
  const comparedByHash = approvedHash !== undefined && currentHash !== undefined;
  const comparedByRevision =
    approval.approvedRevision !== undefined && current.currentRevision !== undefined;

  if (comparedByHash) {
    const sameContent = approvedHash === currentHash;
    return {
      cutId: approval.cutId,
      validity: sameContent ? "valid" : "invalidated",
      badge: badgeFor(sameContent ? "valid" : "invalidated"),
      comparedByHash,
      comparedByRevision,
      detail: sameContent
        ? { ko: "승인 시점과 내용이 같아요.", en: "Content matches the approved version." }
        : {
            ko: "승인 후 컷 내용이 바뀌어 승인이 해제됐어요.",
            en: "The cut changed after approval, so the approval no longer stands.",
          },
      detailValues: {},
    };
  }

  if (comparedByRevision) {
    const sameRevision = approval.approvedRevision === current.currentRevision;
    return {
      cutId: approval.cutId,
      validity: sameRevision ? "valid" : "invalidated",
      badge: badgeFor(sameRevision ? "valid" : "invalidated"),
      comparedByHash,
      comparedByRevision,
      detail: sameRevision
        ? { ko: "승인 시점과 리비전이 같아요.", en: "Revision matches the approved version." }
        : {
            ko: "승인 후 리비전이 바뀌어 승인이 해제됐어요.",
            en: "The revision changed after approval, so the approval no longer stands.",
          },
      detailValues: {},
    };
  }

  return {
    cutId: approval.cutId,
    validity: "unknown",
    badge: badgeFor("unknown"),
    comparedByHash,
    comparedByRevision,
    detail: {
      ko: "승인 시점 해시·리비전이 없어 지금 내용과 비교할 수 없어요.",
      en: "No approved hash or revision is recorded, so the current content cannot be compared.",
    },
    detailValues: {},
  };
}

/** 컷 하나의 배지 판정. 승인 기록이 없으면 not-approved다. */
export function changedCutBadge(
  approval: CutApproval | undefined,
  current: CurrentCutState,
): ChangedCutBadgeKind {
  if (!approval) return "not-approved";
  return evaluateCutApproval(approval, current).badge;
}

/** 재승인이 필요한 판정인지. unknown·missing-cut은 재승인 전에 확인이 먼저다. */
export function needsReapproval(evaluation: CutApprovalEvaluation): boolean {
  return evaluation.validity === "invalidated";
}

export interface ApprovalInvalidationSummary {
  readonly evaluations: readonly CutApprovalEvaluation[];
  readonly totalApprovals: number;
  readonly validCount: number;
  readonly invalidatedCount: number;
  readonly unknownCount: number;
  readonly missingCutCount: number;
  /** 내용이 바뀌어 재승인이 필요한 컷 id(중복 제거, 입력 순서 유지). */
  readonly reapprovalRequiredCutIds: readonly string[];
  /** 재료가 없어 확인이 먼저 필요한 컷 id(중복 제거, 입력 순서 유지). */
  readonly verificationNeededCutIds: readonly string[];
  /** 승인 기록이 둘 이상인 컷 id. 어느 기록이 정본인지 이 모델이 정하지 않는다. */
  readonly duplicateApprovalCutIds: readonly string[];
  /**
   * 현재 컷 목록에 둘 이상 들어온 컷 id(중복 제거, 입력 순서).
   * 어느 현재 상태가 정본인지 정할 수 없어 해당 승인은 unknown으로 판정한다.
   */
  readonly duplicateCurrentCutIds: readonly string[];
}

function uniqueInOrder(ids: readonly string[]): readonly string[] {
  return [...new Set(ids)];
}

function duplicatedCutIds(cutIds: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  // 중복 목록을 배열 includes로 확인하면 중복이 많을 때 O(n²)가 된다.
  // Set 삽입 순서는 처음 중복이 발견된 순서와 같아 결과 순서는 그대로다.
  const duplicated = new Set<string>();
  for (const cutId of cutIds) {
    if (seen.has(cutId)) duplicated.add(cutId);
    else seen.add(cutId);
  }
  return [...duplicated];
}

/**
 * 현재 컷 목록을 대조용으로 준비한다. 중복 컷은 마지막 기록으로 조용히
 * 덮지 않고 duplicateCurrentCutIds에 명시해 unknown 판정으로 돌린다.
 */
function indexCurrentCuts(currents: readonly CurrentCutState[]): {
  readonly currentByCutId: ReadonlyMap<string, CurrentCutState>;
  readonly duplicateCurrentCutIds: readonly string[];
  readonly duplicateCurrentCutIdSet: ReadonlySet<string>;
} {
  const duplicateCurrentCutIds = duplicatedCutIds(currents.map((current) => current.cutId));
  return {
    currentByCutId: new Map(currents.map((current) => [current.cutId, current])),
    duplicateCurrentCutIds,
    duplicateCurrentCutIdSet: new Set(duplicateCurrentCutIds),
  };
}

function evaluateAgainstCurrents(
  approval: CutApproval,
  indexed: ReturnType<typeof indexCurrentCuts>,
): CutApprovalEvaluation {
  if (indexed.duplicateCurrentCutIdSet.has(approval.cutId)) {
    return {
      cutId: approval.cutId,
      validity: "unknown",
      badge: badgeFor("unknown"),
      comparedByHash: false,
      comparedByRevision: false,
      detail: {
        ko: "현재 컷 목록에 {cutId}가 두 번 들어 있어 어느 상태가 정본인지 알 수 없어요.",
        en: "Cut {cutId} appears twice in the current list, so it is unclear which state counts.",
      },
      detailValues: { cutId: approval.cutId },
    };
  }
  return evaluateCutApproval(approval, indexed.currentByCutId.get(approval.cutId));
}

/** 승인 목록 전체를 현재 컷 목록과 대조해 집계한다. 입력 순서를 유지한다. */
export function evaluateApprovalInvalidation(
  approvals: readonly CutApproval[],
  currents: readonly CurrentCutState[],
): ApprovalInvalidationSummary {
  const indexed = indexCurrentCuts(currents);
  const evaluations = approvals.map((approval) => evaluateAgainstCurrents(approval, indexed));

  const approvalCountByCutId = new Map<string, number>();
  for (const approval of approvals) {
    approvalCountByCutId.set(approval.cutId, (approvalCountByCutId.get(approval.cutId) ?? 0) + 1);
  }

  const count = (validity: ApprovalValidity) =>
    evaluations.filter((evaluation) => evaluation.validity === validity).length;

  return {
    evaluations,
    totalApprovals: approvals.length,
    validCount: count("valid"),
    invalidatedCount: count("invalidated"),
    unknownCount: count("unknown"),
    missingCutCount: count("missing-cut"),
    reapprovalRequiredCutIds: uniqueInOrder(
      evaluations.filter(needsReapproval).map((evaluation) => evaluation.cutId),
    ),
    verificationNeededCutIds: uniqueInOrder(
      evaluations
        .filter(
          (evaluation) =>
            evaluation.validity === "unknown" || evaluation.validity === "missing-cut",
        )
        .map((evaluation) => evaluation.cutId),
    ),
    duplicateApprovalCutIds: uniqueInOrder(
      approvals
        .filter((approval) => (approvalCountByCutId.get(approval.cutId) ?? 0) > 1)
        .map((approval) => approval.cutId),
    ),
    duplicateCurrentCutIds: indexed.duplicateCurrentCutIds,
  };
}

export interface ApprovalPartition {
  /** 그대로 유지되는 승인. */
  readonly kept: readonly CutApproval[];
  /** 내용이 바뀌어 해제된 승인(재승인 필요). */
  readonly invalidated: readonly CutApproval[];
  /** 비교 재료가 없거나 컷이 없어 판정을 보류한 승인. 해제하지도 유지로 치지도 않는다. */
  readonly heldForCheck: readonly CutApproval[];
}

/**
 * 승인을 유지/해제/확인 보류로 나눈다. 입력은 바꾸지 않는다. 해제된 승인을
 * 실제로 지우는 일은 호출자(저장 계층)의 몫이다.
 */
export function partitionApprovalsByValidity(
  approvals: readonly CutApproval[],
  currents: readonly CurrentCutState[],
): ApprovalPartition {
  const indexed = indexCurrentCuts(currents);
  const kept: CutApproval[] = [];
  const invalidated: CutApproval[] = [];
  const heldForCheck: CutApproval[] = [];
  for (const approval of approvals) {
    const evaluation = evaluateAgainstCurrents(approval, indexed);
    if (evaluation.validity === "valid") kept.push(approval);
    else if (evaluation.validity === "invalidated") invalidated.push(approval);
    else heldForCheck.push(approval);
  }
  return { kept, invalidated, heldForCheck };
}
