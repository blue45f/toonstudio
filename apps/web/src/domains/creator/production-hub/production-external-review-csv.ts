import type { ProductionExternalReviewView } from "./production-api";

export type ExternalReviewDecisionFilter =
  | "all"
  | "comment"
  | "approve"
  | "request-changes";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeExternalReviewCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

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
  const lines = [header, ...submissionRows, ...responseRows].map((cols) =>
    cols.map(escapeExternalReviewCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadExternalReviewCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
