/**
 * 댓글 트리아지 — 순수 판정 모델.
 *
 * 검수 댓글이 쌓이면 "전부 고쳐야 하는 것"처럼 보이기 쉽다. 이 모델은 댓글마다
 * 심각도(차단/수정 필요/제안)와 제작자 트리아지 상태(미분류/수락/보류/반려)를
 * 분리해 들고, 해결 표시와 해결 검증을 다른 사람의 행위(자기 검증 금지)로 나눈다.
 * 해결을 표시한 사람이 스스로 검증까지 끝내면 검수가 한 사람 안에서 닫혀 버리므로,
 * 검증자는 해결 표시자와 달라야 한다.
 *
 * 재료가 없으면 지어내지 않는다: 심각도·상태를 모르는 댓글은 호출자가 정해 넣어야
 * 하며, 이 모델은 본문 내용을 읽어 심각도를 추정하지 않는다. 모든 전이는 입력을
 * 바꾸지 않고 새 객체를 돌려주며, 허용되지 않는 전이는 오류 결과로 돌려준다.
 */
import type { BilingualLabel } from "../production-labels";

/** blocker=차단(넘기면 안 됨) · fix-required=수정 필요 · suggestion=제안(선택) */
export type CommentSeverity = "blocker" | "fix-required" | "suggestion";

/** untriaged=미분류 · accepted=수락 · on-hold=보류 · rejected=반려 */
export type CommentTriageStatus = "untriaged" | "accepted" | "on-hold" | "rejected";

export const COMMENT_SEVERITIES: readonly CommentSeverity[] = Object.freeze([
  "blocker",
  "fix-required",
  "suggestion",
]);

export const COMMENT_TRIAGE_STATUSES: readonly CommentTriageStatus[] = Object.freeze([
  "untriaged",
  "accepted",
  "on-hold",
  "rejected",
]);

export const COMMENT_SEVERITY_LABELS: Readonly<Record<CommentSeverity, BilingualLabel>> = Object.freeze({
  blocker: { ko: "차단", en: "Blocker" },
  "fix-required": { ko: "수정 필요", en: "Fix required" },
  suggestion: { ko: "제안", en: "Suggestion" },
});

export const COMMENT_TRIAGE_STATUS_LABELS: Readonly<Record<CommentTriageStatus, BilingualLabel>> =
  Object.freeze({
    untriaged: { ko: "미분류", en: "Untriaged" },
    accepted: { ko: "수락", en: "Accepted" },
    "on-hold": { ko: "보류", en: "On hold" },
    rejected: { ko: "반려", en: "Rejected" },
  });

/** 해결 표시 — 고친 사람이 남긴다. 이것만으로는 댓글이 닫히지 않는다. */
export interface CommentResolution {
  readonly resolvedBy: string;
  readonly resolvedAt: string;
  readonly note?: string;
}

/** 해결 검증 — 해결 표시자와 다른 사람이 확인한다. */
export interface CommentVerification {
  readonly verifiedBy: string;
  readonly verifiedAt: string;
  readonly note?: string;
}

export interface CommentTriageItem {
  readonly id: string;
  /** 목록에서 댓글을 구분하는 제목. 옛 저장 데이터에는 없을 수 있다. */
  readonly title?: string;
  /** 댓글이 달린 컷. 컷 밖 댓글(회차 전체 등)이면 undefined. */
  readonly cutId?: string;
  readonly authorId: string;
  readonly severity: CommentSeverity;
  readonly status: CommentTriageStatus;
  readonly createdAt: string;
  readonly triagedBy?: string;
  readonly triagedAt?: string;
  readonly resolution?: CommentResolution;
  readonly verification?: CommentVerification;
}

export interface CreateCommentTriageItemInput {
  readonly id: string;
  readonly title?: string;
  readonly cutId?: string;
  readonly authorId: string;
  readonly severity: CommentSeverity;
  readonly createdAt: string;
}

/** 새 댓글은 미분류·미해결로 시작한다. 심각도는 호출자가 정한 값만 받는다. */
export function createCommentTriageItem(input: CreateCommentTriageItemInput): CommentTriageItem {
  const title = input.title?.trim();
  return {
    id: input.id,
    ...(title ? { title } : {}),
    ...(input.cutId !== undefined ? { cutId: input.cutId } : {}),
    authorId: input.authorId,
    severity: input.severity,
    status: "untriaged",
    createdAt: input.createdAt,
  };
}

export type CommentTriageErrorCode =
  | "already-verified"
  | "not-accepted"
  | "not-resolved"
  | "self-verification"
  | "same-status";

export type CommentTriageResult =
  | { readonly ok: true; readonly item: CommentTriageItem }
  | { readonly ok: false; readonly code: CommentTriageErrorCode; readonly message: BilingualLabel };

function fail(code: CommentTriageErrorCode, ko: string, en: string): CommentTriageResult {
  return { ok: false, code, message: { ko, en } };
}

export interface CommentActorAction {
  readonly actorId: string;
  readonly at: string;
  readonly note?: string;
}

/**
 * 트리아지 상태를 바꾼다. 검증까지 끝난 댓글은 상태를 바꿀 수 없다(먼저 검증을
 * 되돌려야 한다). 수락이 아닌 상태로 옮기면 해결·검증 표시는 함께 지워진다 —
 * 보류·반려된 댓글에 "해결됨"이 남아 있으면 집계가 거짓말을 한다.
 */
export function triageComment(
  item: CommentTriageItem,
  status: CommentTriageStatus,
  action: CommentActorAction,
): CommentTriageResult {
  if (item.verification) {
    return fail("already-verified", "검증이 끝난 댓글은 상태를 바꿀 수 없어요.", "A verified comment cannot change triage status.");
  }
  if (item.status === status) {
    return fail("same-status", "이미 같은 상태예요.", "The comment is already in that status.");
  }
  const keepResolution = status === "accepted" && item.resolution !== undefined;
  return {
    ok: true,
    item: {
      id: item.id,
      ...(item.title !== undefined ? { title: item.title } : {}),
      ...(item.cutId !== undefined ? { cutId: item.cutId } : {}),
      authorId: item.authorId,
      severity: item.severity,
      status,
      createdAt: item.createdAt,
      triagedBy: action.actorId,
      triagedAt: action.at,
      ...(keepResolution ? { resolution: item.resolution } : {}),
    },
  };
}

/** 심각도를 다시 매긴다. 검증이 끝난 댓글은 심각도도 바꿀 수 없다. */
export function setCommentSeverity(
  item: CommentTriageItem,
  severity: CommentSeverity,
): CommentTriageResult {
  if (item.verification) {
    return fail("already-verified", "검증이 끝난 댓글은 심각도를 바꿀 수 없어요.", "A verified comment cannot change severity.");
  }
  return { ok: true, item: { ...item, severity } };
}

/**
 * 해결을 표시한다. 수락된 댓글만 해결 표시할 수 있다. 다시 표시하면 이전 검증은
 * 무효가 된다(고친 내용이 달라졌을 수 있으므로 검증을 새로 받아야 한다).
 */
export function markCommentResolved(
  item: CommentTriageItem,
  action: CommentActorAction,
): CommentTriageResult {
  if (item.status !== "accepted") {
    return fail("not-accepted", "수락된 댓글만 해결 표시할 수 있어요.", "Only accepted comments can be marked resolved.");
  }
  const { verification: _dropped, ...rest } = item;
  return {
    ok: true,
    item: {
      ...rest,
      resolution: {
        resolvedBy: action.actorId,
        resolvedAt: action.at,
        ...(action.note !== undefined ? { note: action.note } : {}),
      },
    },
  };
}

/**
 * 해결을 검증한다. 해결 표시가 먼저 있어야 하고, 검증자는 해결 표시자와 달라야
 * 한다(자기 검증 금지). 댓글 작성자 본인이 검증하는 것은 막지 않는다 — 지적한
 * 사람이 고쳐졌는지 확인하는 흐름이 자연스럽기 때문이다.
 */
export function verifyCommentResolution(
  item: CommentTriageItem,
  action: CommentActorAction,
): CommentTriageResult {
  if (!item.resolution) {
    return fail("not-resolved", "해결 표시가 먼저 있어야 검증할 수 있어요.", "A resolution must be marked before it can be verified.");
  }
  if (item.verification) {
    return fail("already-verified", "이미 검증이 끝난 댓글이에요.", "This comment is already verified.");
  }
  if (action.actorId === item.resolution.resolvedBy) {
    return fail(
      "self-verification",
      "해결을 표시한 사람은 스스로 검증할 수 없어요.",
      "The person who marked the resolution cannot verify it themselves.",
    );
  }
  return {
    ok: true,
    item: {
      ...item,
      verification: {
        verifiedBy: action.actorId,
        verifiedAt: action.at,
        ...(action.note !== undefined ? { note: action.note } : {}),
      },
    },
  };
}

/**
 * 검증을 되돌린다(검증자가 "아직 안 고쳐졌다"고 판단한 경우). 해결 표시와 검증을
 * 함께 지우고 트리아지 상태는 그대로 둔다(정상 흐름에서는 수락 상태의 열린
 * 댓글이 된다).
 */
export function rejectCommentVerification(item: CommentTriageItem): CommentTriageResult {
  if (!item.resolution && !item.verification) {
    return fail("not-resolved", "되돌릴 해결·검증 표시가 없어요.", "There is no resolution or verification to send back.");
  }
  const { resolution: _resolution, verification: _verification, ...rest } = item;
  return { ok: true, item: rest };
}

/** 검증까지 끝나 닫힌 댓글인지. */
export function isCommentClosed(item: CommentTriageItem): boolean {
  return item.verification !== undefined || item.status === "rejected";
}

/** 해결 표시는 됐지만 검증이 아직인 댓글인지. */
export function isAwaitingVerification(item: CommentTriageItem): boolean {
  return item.resolution !== undefined && item.verification === undefined;
}

/**
 * 출고를 막는 댓글인지. 차단 심각도이면서 반려되지 않았고 검증이 끝나지 않은
 * 댓글은 보류 상태여도 막는다 — 보류는 "나중에 본다"이지 "넘겨도 된다"가 아니다.
 */
export function isCommentBlocking(item: CommentTriageItem): boolean {
  return item.severity === "blocker" && !isCommentClosed(item);
}

const SEVERITY_ORDER: Readonly<Record<CommentSeverity, number>> = {
  blocker: 0,
  "fix-required": 1,
  suggestion: 2,
};

const STATUS_ORDER: Readonly<Record<CommentTriageStatus, number>> = {
  untriaged: 0,
  accepted: 1,
  "on-hold": 2,
  rejected: 3,
};

/**
 * 트리아지 목록 정렬 — 차단 먼저, 그다음 미분류·수락·보류·반려 순, 검증이 끝난
 * 댓글은 같은 묶음 뒤로, 마지막은 오래된 댓글 먼저. 입력 배열은 바꾸지 않는다.
 */
export function sortCommentTriageItems(
  items: readonly CommentTriageItem[],
): readonly CommentTriageItem[] {
  // 심각도·상태·닫힘 순위를 항목마다 한 번씩 하나의 숫자로 접어 둔다.
  // 비교할 때마다 세 순위를 다시 조회하면 댓글이 많을 때 그 비용이 쌓인다.
  // 자리 배치는 심각도(0~2) > 상태(0~3) > 닫힘(0~1) 순서를 그대로 지킨다.
  return items
    .map((item) => ({
      item,
      rank:
        SEVERITY_ORDER[item.severity] * 8 +
        STATUS_ORDER[item.status] * 2 +
        (isCommentClosed(item) ? 1 : 0),
    }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.item.createdAt !== b.item.createdAt) return a.item.createdAt < b.item.createdAt ? -1 : 1;
      return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
    })
    .map((entry) => entry.item);
}

export interface CommentTriageSummary {
  readonly total: number;
  readonly bySeverity: Readonly<Record<CommentSeverity, number>>;
  readonly byStatus: Readonly<Record<CommentTriageStatus, number>>;
  /** 심각도 × 상태 교차 집계. */
  readonly bySeverityAndStatus: Readonly<
    Record<CommentSeverity, Readonly<Record<CommentTriageStatus, number>>>
  >;
  /** 닫히지 않은 댓글 수(반려·검증 완료 제외). */
  readonly openCount: number;
  /** 출고를 막는 차단 댓글 수. */
  readonly blockingCount: number;
  readonly awaitingVerificationCount: number;
  readonly verifiedCount: number;
}

function zeroRecord<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

/** 심각도·상태별 집계. 빈 목록은 전부 0으로 돌려준다(없는 댓글을 지어내지 않는다). */
export function summarizeCommentTriage(
  items: readonly CommentTriageItem[],
): CommentTriageSummary {
  const bySeverity = zeroRecord(COMMENT_SEVERITIES);
  const byStatus = zeroRecord(COMMENT_TRIAGE_STATUSES);
  const bySeverityAndStatus = Object.fromEntries(
    COMMENT_SEVERITIES.map((severity) => [severity, zeroRecord(COMMENT_TRIAGE_STATUSES)]),
  ) as Record<CommentSeverity, Record<CommentTriageStatus, number>>;
  let openCount = 0;
  let blockingCount = 0;
  let awaitingVerificationCount = 0;
  let verifiedCount = 0;
  for (const item of items) {
    bySeverity[item.severity] += 1;
    byStatus[item.status] += 1;
    bySeverityAndStatus[item.severity][item.status] += 1;
    if (!isCommentClosed(item)) openCount += 1;
    if (isCommentBlocking(item)) blockingCount += 1;
    if (isAwaitingVerification(item)) awaitingVerificationCount += 1;
    if (item.verification) verifiedCount += 1;
  }
  return {
    total: items.length,
    bySeverity,
    byStatus,
    bySeverityAndStatus,
    openCount,
    blockingCount,
    awaitingVerificationCount,
    verifiedCount,
  };
}
