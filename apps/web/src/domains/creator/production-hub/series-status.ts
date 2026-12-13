import type { ProductionProjectSummary } from "./production-dashboard-api";
import type { PortfolioHealthFilter } from "./production-landing-csv";

/** 종합 점수가 높아도 막힌 일, 지난 기한, 중요 경고가 있으면 작가가 확인할 수 있게 둔다. */
export function needsSeriesAttention(project: ProductionProjectSummary): boolean {
  return project.healthScore < 64 || project.blockedTaskCount > 0
    || project.overdueTaskCount > 0 || project.criticalRiskCount > 0;
}

export function selectSeries(projects: readonly ProductionProjectSummary[], filter: PortfolioHealthFilter) {
  const attentionCount = projects.filter(needsSeriesAttention).length;
  const visible = projects.filter((project) =>
    filter === "all" || (filter === "risk") === needsSeriesAttention(project));
  return {
    filter,
    attentionCount,
    visible,
    projectIds: new Set(visible.map((project) => project.projectId)),
    unassigned: visible.reduce((count, project) => count + project.unassignedTaskCount, 0),
  };
}
