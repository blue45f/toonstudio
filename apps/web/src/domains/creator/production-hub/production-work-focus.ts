import type { EpisodeOperationsRow } from "./production-episode-operations";
import type { ProductionDashboardTodo } from "./production-project-dashboard-model";
import { productionSurfacePath } from "./production-project-surfaces";

export const TASK_VIEWS = ["all", "assigned", "review", "overdue"] as const;
export const EPISODE_VIEWS = ["active", "assigned", "attention", "all"] as const;
export type TaskView = typeof TASK_VIEWS[number];
export type EpisodeView = typeof EPISODE_VIEWS[number];

export function taskViews(todos: readonly ProductionDashboardTodo[], requested: string | null) {
  const view = TASK_VIEWS.find((key) => key === requested) ?? "all";
  const groups = {
    all: todos,
    assigned: todos.filter((item) => item.relation === "assignee"),
    review: todos.filter((item) => item.reviewRequested),
    overdue: todos.filter((item) => item.overdue),
  };
  return { view, groups, visible: groups[view] };
}

function isActive(row: EpisodeOperationsRow) {
  return row.episode.state !== "published" && row.episode.state !== "cancelled";
}

/** 목록과 같은 회차만 고른다. 사라진 선택이나 다른 필터의 회차로 이동하지 않는다. */
export function episodeViews(
  rows: readonly EpisodeOperationsRow[],
  todos: readonly ProductionDashboardTodo[],
  requested: string | null,
  focusId: string | null,
  nextRelease: EpisodeOperationsRow | null,
) {
  const view = EPISODE_VIEWS.find((key) => key === requested) ?? "active";
  const assigned = new Map<string, ProductionDashboardTodo[]>();
  for (const item of todos) {
    if (!item.episodeId) continue;
    const entries = assigned.get(item.episodeId) ?? [];
    entries.push(item);
    assigned.set(item.episodeId, entries);
  }
  const groups = {
    active: rows.filter(isActive),
    assigned: rows.filter((row) => assigned.has(row.episode.episodeId)),
    attention: rows.filter((row) => ["critical", "risk", "unplanned"].includes(row.health)),
    all: rows,
  };
  const visible = groups[view];
  const byId = new Map(visible.map((row) => [row.episode.episodeId, row]));
  const firstDue = todos.find((item) => item.episodeId && byId.has(item.episodeId));
  const selected = (focusId ? byId.get(focusId) : undefined)
    ?? (firstDue?.episodeId ? byId.get(firstDue.episodeId) : undefined)
    ?? (nextRelease ? byId.get(nextRelease.episode.episodeId) : undefined)
    ?? visible[0];
  const index = selected ? visible.indexOf(selected) : -1;
  const selectedTasks = selected ? assigned.get(selected.episode.episodeId) ?? [] : [];
  return { view, groups, visible, selected, index, selectedTasks };
}

export function episodeListPath(projectId: string, episodeId: string, state: unknown, inactive: boolean): string {
  const requested = state && typeof state === "object" && "productionEpisodeView" in state
    ? state.productionEpisodeView
    : null;
  const view = EPISODE_VIEWS.find((key) => key === requested) ?? (inactive ? "all" : "active");
  const query = new URLSearchParams({ episodeFocus: episodeId });
  if (view !== "active") query.set("episodeView", view);
  return productionSurfacePath(projectId, "episodes", query.toString());
}

export function episodeDetailsId(episodeId: string) {
  return `production-episode-details-${encodeURIComponent(episodeId)}`;
}

export function episodeManuscriptPath(projectId: string, episodeId: string): string {
  return productionSurfacePath(projectId, "manuscripts", `episode=${encodeURIComponent(episodeId)}`);
}

export function taskBoardPath(projectId: string, taskId: string): string {
  return productionSurfacePath(projectId, "production", `task=${encodeURIComponent(taskId)}`);
}
