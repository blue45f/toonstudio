import type { EducationAssignment } from "@/platform/education-client";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeLtiDeepLinkingCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseLtiAssignmentQueryParam(raw: string | null): string {
  return (raw ?? "").slice(0, 100);
}

/**
 * LMS 런치 토큰이나 서명 JWT는 절대 포함하지 않고 플랫폼명·반·과제 목록만 직렬화한다.
 */
export function buildLtiAssignmentsCsv(
  platformName: string,
  className: string,
  assignments: readonly EducationAssignment[],
): string {
  const header = [
    "플랫폼명",
    "반이름",
    "과제ID",
    "과제제목",
    "주차",
    "상태",
    "마감일",
  ];
  const rows = assignments.map((item) => [
    platformName,
    className,
    item.id,
    item.title,
    item.week,
    item.status,
    item.dueDate || "",
  ]);
  const lines = [header, ...rows].map((cols) =>
    cols.map(escapeLtiDeepLinkingCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadLtiAssignmentsCsv(
  filename: string,
  csvContent: string,
): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
