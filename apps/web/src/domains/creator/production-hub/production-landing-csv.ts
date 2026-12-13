import {
  downloadProductionCsv,
  escapeProductionCsvCell,
  serializeProductionCsvRows,
} from "./production-csv-utils";
import type {
  ProductionPersonalInboxItem,
  ProductionProjectSummary,
} from "./production-dashboard-api";

export type PortfolioHealthFilter = "all" | "risk" | "healthy";

export const escapeProductionLandingCsvCell = escapeProductionCsvCell;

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
  const projectIds = new Set(projects.map((project) => project.projectId));
  const inboxRows = inboxItems.filter((item) => projectIds.has(item.projectId)).map((item) => [
    "개인작업함",
    item.projectTitle,
    item.taskTitle,
    item.bucket,
    item.processKey,
    item.dueAt ?? "",
  ]);
  return serializeProductionCsvRows([header, ...projectRows, ...inboxRows]);
}

export const downloadProductionPortfolioCsv = downloadProductionCsv;
