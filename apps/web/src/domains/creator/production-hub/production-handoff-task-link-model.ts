import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";

import { episodeHandoffHref, readHandoffEpisodeScope } from "./handoff-next-process-model";
import { productionSurfacePath } from "./production-project-surfaces";
import { productionScopeEpisodeId } from "./production-scope-episode";

export function handoffTaskDetailHref(projectId: string, task: ProductionTask, originEpisodeId: string | null): string {
  const params = new URLSearchParams({ openTask: task.id, productionView: "board", from: "handoff" });
  const taskEpisodeId = productionScopeEpisodeId(task.scope);
  if (taskEpisodeId) params.set("boardEpisode", taskEpisodeId);
  if (originEpisodeId) params.set("handoffEpisode", originEpisodeId);
  return productionSurfacePath(projectId, "production", params.toString());
}

export function isProductionHandoffTaskLink(params: URLSearchParams): boolean {
  return params.getAll("from").includes("handoff") || params.has("handoffEpisode");
}

export function readProductionBoardTaskLink(aggregate: ProductionProjectAggregate, params: URLSearchParams) {
  const ids = params.getAll("openTask");
  const task = ids.length === 1 && ids[0]
    ? aggregate.tasks.find((entry) => entry.id === ids[0] && entry.projectId === aggregate.projectId) ?? null
    : null;
  const handoffSource = params.getAll("from");
  if (!isProductionHandoffTaskLink(params)) return { requested: ids.length > 0, task, returnHref: null };
  if (handoffSource.length !== 1 || handoffSource[0] !== "handoff") {
    return { requested: ids.length > 0, task: null, returnHref: productionSurfacePath(aggregate.projectId, "handoff") };
  }

  const sourceEpisode = readHandoffEpisodeScope(aggregate, new URLSearchParams(params.getAll("handoffEpisode").map((id) => ["episode", id])));
  const returnHref = sourceEpisode.episode ? episodeHandoffHref(aggregate.projectId, sourceEpisode.episode.episodeId)
    : productionSurfacePath(aggregate.projectId, "handoff");
  const targetEpisodes = params.getAll("boardEpisode");
  const taskEpisodeId = task ? productionScopeEpisodeId(task.scope) : null;
  const coherentTarget = taskEpisodeId === null ? targetEpisodes.length === 0 : targetEpisodes.length === 1 && targetEpisodes[0] === taskEpisodeId
    && aggregate.episodes.some((episode) => episode.episodeId === taskEpisodeId && episode.state !== "cancelled" && episode.projectId === aggregate.projectId);
  return { requested: ids.length > 0, task: coherentTarget ? task : null, returnHref };
}

export function clearProductionBoardTaskLink(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  next.delete("openTask");
  if (isProductionHandoffTaskLink(next)) {
    next.delete("from");
    next.delete("handoffEpisode");
  }
  return next;
}
