import type { StudioAiJobStatus } from "../studio-ai-job";
import type { StudioCandidateComparison } from "./generation-detail-model";

import { resolveJosa } from "@/shared/lib/resolve-josa";

/**
 * 후보 채택을 검토·승인 흐름으로 잇는 순수 모델.
 *
 * 컷 상태 어휘(working·review-requested·changes-requested·approved)와
 * 결정 기록 모양(actorName·value·createdAt·revisionNumber)은 검토·승인
 * 표면과 같은 값을 쓴다. 두 표면이 합쳐질 때 변환 없이 읽을 수 있게
 * 하기 위해서다. 저장 형식은 여기서 정하지 않는다.
 */

export type AdoptedCutReviewStatus =
  | "working"
  | "review-requested"
  | "changes-requested"
  | "approved";

export const ADOPTED_CUT_REVIEW_LABELS_KO: Readonly<
  Record<AdoptedCutReviewStatus, string>
> = Object.freeze({
  working: "작업 중",
  "review-requested": "검토 요청",
  "changes-requested": "수정 요청",
  approved: "승인",
});

export interface AdoptedCutReviewState {
  readonly status: AdoptedCutReviewStatus;
  readonly labelKo: string;
  readonly tone: "neutral" | "warning" | "danger" | "success";
  /** 승인 기록을 남길 후보. 후보가 하나뿐이면 채택 없이도 그 후보로 본다. */
  readonly approvalCandidateId: string | null;
  readonly canApprove: boolean;
  readonly nextStepKo: string;
}

const TONES: Readonly<Record<AdoptedCutReviewStatus, AdoptedCutReviewState["tone"]>> =
  Object.freeze({
    working: "neutral",
    "review-requested": "warning",
    "changes-requested": "danger",
    approved: "success",
  });

function state(
  status: AdoptedCutReviewStatus,
  approvalCandidateId: string | null,
  canApprove: boolean,
  nextStepKo: string,
): AdoptedCutReviewState {
  return Object.freeze({
    status,
    labelKo: ADOPTED_CUT_REVIEW_LABELS_KO[status],
    tone: TONES[status],
    approvalCandidateId,
    canApprove,
    nextStepKo,
  });
}

/**
 * 작업 상태와 후보 결정으로 컷 배지를 정한다.
 * 채택안은 검토 요청 상태로 올라가고, 승인이 끝나면 승인으로 바뀐다.
 * 재생성만 남으면 수정 요청이다. 실패·취소는 승인으로 위장하지 않는다.
 */
export function deriveAdoptedCutReviewState(input: {
  readonly jobStatus: StudioAiJobStatus;
  readonly comparison: StudioCandidateComparison;
}): AdoptedCutReviewState {
  const { jobStatus, comparison } = input;
  const singleCandidateId =
    comparison.rows.length === 1 ? (comparison.rows[0]?.candidate.id ?? null) : null;
  const approvalCandidateId = comparison.adoptedId ?? singleCandidateId;

  if (jobStatus === "approved" || jobStatus === "applied") {
    return state(
      "approved",
      approvalCandidateId,
      false,
      jobStatus === "applied"
        ? "승인한 채택안이 원고에 반영됐어요."
        : "승인이 끝났어요. 원고에 반영할 수 있어요.",
    );
  }
  if (jobStatus === "failed" || jobStatus === "cancelled") {
    return state("working", null, false, "결과가 없어 검토로 넘길 수 없어요.");
  }
  if (comparison.adoptedId !== null && jobStatus === "preview-ready") {
    return state(
      "review-requested",
      approvalCandidateId,
      true,
      "채택안을 승인하면 결정 기록이 남아요.",
    );
  }
  if (
    comparison.adoptedId === null &&
    comparison.counts.regenerate > 0 &&
    comparison.counts.undecided === 0
  ) {
    return state("changes-requested", null, false, "재생성한 후보를 다시 비교하세요.");
  }
  if (jobStatus === "preview-ready" && singleCandidateId !== null) {
    return state(
      "review-requested",
      approvalCandidateId,
      true,
      "후보가 하나예요. 승인하면 결정 기록이 남아요.",
    );
  }
  return state("working", null, false, "후보를 채택하면 검토 요청으로 올라가요.");
}

/* 승인 기록 */

export interface AdoptionApprovalRecord {
  readonly id: string;
  readonly jobId: string;
  readonly candidateId: string;
  readonly actorName: string;
  readonly value: "approve";
  readonly createdAt: string;
  readonly revisionNumber: number | null;
  readonly currentRevisionNumber: number | null;
  readonly conditions: readonly string[];
}

function requireText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(resolveJosa(`${label}이(가) 비어 있어 승인 기록을 남길 수 없어요.`));
  return trimmed;
}

/** 채택안 승인 한 건을 결정 기록으로 만든다. 같은 입력이면 같은 id다. */
export function buildAdoptionApprovalRecord(input: {
  readonly jobId: string;
  readonly candidateId: string;
  readonly actorName: string;
  readonly at: string;
  readonly revisionNumber?: number | null;
}): AdoptionApprovalRecord {
  const jobId = requireText(input.jobId, "작업 id");
  const candidateId = requireText(input.candidateId, "후보 id");
  const actorName = requireText(input.actorName, "승인자 이름");
  if (!Number.isFinite(Date.parse(input.at))) {
    throw new Error("승인 시각이 올바르지 않아 기록을 남길 수 없어요.");
  }
  const revisionNumber =
    typeof input.revisionNumber === "number" &&
    Number.isSafeInteger(input.revisionNumber) &&
    input.revisionNumber > 0
      ? input.revisionNumber
      : null;
  return Object.freeze({
    id: `${jobId}:${candidateId}:${input.at}`,
    jobId,
    candidateId,
    actorName,
    value: "approve",
    createdAt: input.at,
    revisionNumber,
    currentRevisionNumber: revisionNumber,
    conditions: Object.freeze([]),
  });
}

/** 기록을 최신 순으로 쌓는다. 같은 id는 한 번만 남는다. */
export function appendAdoptionApprovalRecord(
  records: readonly AdoptionApprovalRecord[],
  record: AdoptionApprovalRecord,
): readonly AdoptionApprovalRecord[] {
  if (records.some((item) => item.id === record.id)) return records;
  return Object.freeze(
    [...records, record].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id),
    ),
  );
}

export interface AdoptionApprovalSummary {
  readonly total: number;
  /** 지금 채택안에 대한 최신 승인 기록. 다른 후보 기록은 세지 않는다. */
  readonly current: AdoptionApprovalRecord | null;
  readonly supersededCount: number;
  readonly summaryKo: string;
}

export function summarizeAdoptionApprovals(
  records: readonly AdoptionApprovalRecord[],
  currentCandidateId: string | null,
): AdoptionApprovalSummary {
  const sorted = [...records].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id),
  );
  const current =
    currentCandidateId === null
      ? null
      : (sorted.find((record) => record.candidateId === currentCandidateId) ?? null);
  const supersededCount = sorted.length - (current ? 1 : 0);
  return Object.freeze({
    total: sorted.length,
    current,
    supersededCount,
    summaryKo: current
      ? `${current.actorName} 승인 · 기록 ${sorted.length}건`
      : sorted.length > 0
        ? `이전 후보 승인 기록 ${sorted.length}건 · 지금 채택안은 미승인`
        : "승인 기록 없음",
  });
}
