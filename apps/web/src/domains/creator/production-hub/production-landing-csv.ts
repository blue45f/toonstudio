import type {
  ProductionPersonalInboxItem,
  ProductionProjectSummary,
} from "./production-dashboard-api";

export type PortfolioHealthFilter = "all" | "risk" | "healthy";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeProductionLandingCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parsePortfolioHealthFilterParam(
  raw: string | null,
): PortfolioHealthFilter {
  if (raw === "risk" || raw === "healthy") {
    return raw;
  }
  return "all";
}

export function buildProductionPortfolioCsv(
  projects: readonly ProductionProjectSummary[],
  inboxItems: readonly ProductionPersonalInboxItem[],
): string {
  const header = [
    "구분",
    "프로젝트명",
    "항목또는회차수",
    "건강점수또는버킷",
    "막힘지연또는공정",
    "다음공개또는마감ISO",
  ];
  const projectRows = projects.map((project) => [
    "제작프로젝트",
    project.title,
    `진행회차 ${project.activeEpisodeCount}`,
    project.healthScore,
    project.blockedTaskCount + project.overdueTaskCount,
    project.nextReleaseAt ?? "",
  ]);
  const inboxRows = inboxItems.map((item) => [
    "개인작업함",
    item.projectTitle,
    item.taskTitle,
    item.bucket,
    item.processKey,
    item.dueAt ?? "",
  ]);
  const lines = [header, ...projectRows, ...inboxRows].map((cols) =>
    cols.map(escapeProductionLandingCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadProductionPortfolioCsv(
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
