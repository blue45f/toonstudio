import type { ProductionTask } from "@toonstudio/contracts/production";

export type ProductionFlowStageFilter = "all" | "request" | "progress" | "feedback" | "done";

const REQUEST_STATUSES = new Set(["draft", "needs-input", "ready"]);
const PROGRESS_STATUSES = new Set(["in-progress", "blocked", "paused"]);
const FEEDBACK_STATUSES = new Set(["internal-review", "external-review", "changes-requested", "conditionally-approved"]);
const DONE_STATUSES = new Set(["approved", "done"]);

export function countProductionFlowStages(tasks: readonly ProductionTask[]) {
  let request = 0;
  let progress = 0;
  let feedback = 0;
  let done = 0;
  for (const task of tasks) {
    if (task.status === "cancelled" || task.status === "out-of-scope") continue;
    if (REQUEST_STATUSES.has(task.status)) request += 1;
    else if (PROGRESS_STATUSES.has(task.status)) progress += 1;
    else if (FEEDBACK_STATUSES.has(task.status)) feedback += 1;
    else if (DONE_STATUSES.has(task.status)) done += 1;
  }
  return { request, progress, feedback, done };
}

export function matchesProductionFlowStageFilter(
  task: ProductionTask,
  stageFilter: ProductionFlowStageFilter,
): boolean {
  if (stageFilter === "all") return true;
  if (stageFilter === "request") return REQUEST_STATUSES.has(task.status);
  if (stageFilter === "progress") return PROGRESS_STATUSES.has(task.status);
  if (stageFilter === "feedback") return FEEDBACK_STATUSES.has(task.status);
  return DONE_STATUSES.has(task.status);
}
