import type { StudioProjectSection } from "./StudioProjectShellPage";

export interface ProjectIntegrityExportSummary {
  readonly artifactId: string;
  readonly revisionCount: number;
  readonly issueCount: number;
  readonly blockerCount: number;
  readonly canRequestReview: boolean;
  readonly checkedAt: string;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const SENSITIVE_QUERY_KEYS = new Set(["token", "sharedReview", "invite"]);

export function escapeProjectIntegratedCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildProjectSectionSafeShareHref(
  origin: string,
  pathname: string,
  search: string,
): string {
  const params = new URLSearchParams(search);
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY_KEYS.has(key)) {
      params.delete(key);
    }
  }
  const query = params.toString();
  return `${origin}${pathname}${query ? `?${query}` : ""}`;
}

export function buildProjectIntegratedIntegrityCsv(options: {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
  readonly summary: ProjectIntegrityCheckSummaryLike | null;
}): string {
  const header = [
    "프로젝트ID",
    "단계섹션",
    "세부화면",
    "진단실행여부",
    "기본아티팩트",
    "리비전수",
    "감지항목수",
    "차단항목수",
    "검토요청가능",
    "점검시각",
  ];
  const s = options.summary;
  const row = [
    options.projectId,
    options.section,
    options.view,
    s ? "checked" : "pending",
    s?.artifactId ?? "-",
    s?.revisionCount ?? 0,
    s?.issueCount ?? 0,
    s?.blockerCount ?? 0,
    s ? (s.canRequestReview ? "ready" : "blocked") : "-",
    s?.checkedAt ?? "-",
  ];
  const lines = [header, row].map((cols) =>
    cols.map((cell) => escapeProjectIntegratedCsvCell(cell)).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export interface ProjectIntegrityCheckSummaryLike {
  readonly artifactId: string;
  readonly revisionCount: number;
  readonly issueCount: number;
  readonly blockerCount: number;
  readonly canRequestReview: boolean;
  readonly checkedAt: string;
}

export function downloadProjectIntegratedIntegrityCsv(options: {
  readonly projectId: string;
  readonly section: StudioProjectSection;
  readonly view: string;
  readonly summary: ProjectIntegrityCheckSummaryLike | null;
}): void {
  const csv = buildProjectIntegratedIntegrityCsv(options);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const safeId = options.projectId.replace(/[^a-zA-Z0-9_-]/g, "-") || "project";
  anchor.download = `toonstudio-project-integrity-${safeId}-${options.section}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
