import type { StudioProjectSection } from "./StudioProjectShellPage";
import { downloadCsvFile, escapeCsvCell } from "@/shared/lib/csv";

export interface ProjectIntegrityExportSummary {
  readonly artifactId: string;
  readonly revisionCount: number;
  readonly issueCount: number;
  readonly blockerCount: number;
  readonly canRequestReview: boolean;
  readonly checkedAt: string;
}

const SENSITIVE_QUERY_KEYS = new Set(["token", "sharedReview", "invite"]);

export function escapeProjectIntegratedCsvCell(raw: string | number | boolean | null | undefined): string {
  return escapeCsvCell(raw);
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
    "진단범위",
    "예시아티팩트",
    "예시리비전수",
    "예시감지항목수",
    "예시차단항목수",
    "예시검토요청판정",
    "점검시각",
  ];
  const s = options.summary;
  const row = [
    options.projectId,
    options.section,
    options.view,
    s ? "checked" : "pending",
    "sample-only-not-current-manuscript",
    s?.artifactId ?? "-",
    s?.revisionCount ?? 0,
    s?.issueCount ?? 0,
    s?.blockerCount ?? 0,
    s ? (s.canRequestReview ? "sample-ready" : "sample-blocked") : "-",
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
  const safeId = options.projectId.replace(/[^a-zA-Z0-9_-]/g, "-") || "project";
  downloadCsvFile(`toonstudio-workflow-sample-check-${safeId}-${options.section}.csv`, csv, { revokeDelayMs: 1000 });
}
