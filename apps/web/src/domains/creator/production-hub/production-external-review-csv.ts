import {
  downloadProductionCsv,
  escapeProductionCsvCell,
  serializeProductionCsvRows,
} from "./production-csv-utils";
import type { ProductionExternalReviewView } from "./production-api";

export type ExternalReviewDecisionFilter =
  | "all"
  | "comment"
  | "approve"
  | "request-changes";

export const escapeExternalReviewCsvCell = escapeProductionCsvCell;

export function parseExternalReviewDecisionFilterParam(
  raw: string | null,
): ExternalReviewDecisionFilter {
  if (raw === "comment" || raw === "approve" || raw === "request-changes") {
    return raw;
  }
  return "all";
}

/**
 * 공유 토큰(비밀)은 절대 포함하지 않고 검수 제출본과 필터된 응답 기록만 CSV로 직렬화한다.
 */
export function buildExternalReviewSummaryCsv(
  view: ProductionExternalReviewView,
  responses: ProductionExternalReviewView["review"]["responses"],
): string {
  const header = [
    "구분",
    "프로젝트명",
    "검수라벨",
    "항목또는검수자",
    "상태또는결정",
    "내용또는포맷",
    "시각ISO",
  ];
  const submissionRows = view.submissions.map((sub) => [
    "제출본",
    view.projectTitle,
    view.review.label,
    sub.deliverable?.type ?? sub.id,
    sub.status,
    `${sub.revisionRef.lineage} r${sub.revisionRef.revision}`,
    sub.submittedAt,
  ]);
  const responseRows = responses.map((res) => [
    "검수의견",
    view.projectTitle,
    view.review.label,
    res.reviewerName,
    res.decision,
    res.note,
    res.createdAt,
  ]);
  return serializeProductionCsvRows([header, ...submissionRows, ...responseRows]);
}

export const downloadExternalReviewCsv = downloadProductionCsv;
