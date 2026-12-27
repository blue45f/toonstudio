import { canonicalProductionProcessKey } from "@toonstudio/contracts/production-workflow";
import {
  scopeContains,
  type CutPlan,
  type ProductionProjectAggregate,
  type ProductionTask,
  type ProductionTaskStatus,
  type RoleAssignment,
} from "@toonstudio/contracts/production";

const CLOSED_STATUSES = new Set<ProductionTaskStatus>(["approved", "done", "cancelled", "out-of-scope"]);
const DEFAULT_DAY_MS = 86_400_000;

export interface CutProcessOption {
  readonly key: string;
  readonly label: string;
}

export function cutProcessOptionsForAggregate(
  aggregate: Pick<ProductionProjectAggregate, "workflowProfile">,
  defaultLabels: Readonly<Record<string, string>>,
): readonly CutProcessOption[] {
  const steps = aggregate.workflowProfile?.steps;
  if (steps?.length) {
    return steps.map((step) => ({ key: step.key, label: step.name }));
  }
  return [
    { key: "line-art", label: defaultLabels["line-art"] ?? "선화" },
    { key: "background", label: defaultLabels.background ?? "배경" },
    { key: "color", label: defaultLabels.color ?? "채색" },
    { key: "lettering", label: defaultLabels.lettering ?? "식자" },
    { key: "effect", label: defaultLabels.effect ?? "효과" },
  ];
}

export function eligibleCutAssignmentsForEpisode(
  aggregate: Pick<ProductionProjectAggregate, "projectId">,
  activeAssignmentsList: readonly RoleAssignment[],
  episodeId: string,
): readonly RoleAssignment[] {
  const targetScope = {
    kind: "episode" as const,
    id: episodeId,
    ancestors: [{ kind: "project" as const, id: aggregate.projectId }],
  };
  return activeAssignmentsList.filter(
    (entry) => entry.projectId === aggregate.projectId && scopeContains(entry.scope, targetScope),
  );
}

export function findDuplicateCutAssignmentIds(
  aggregate: Pick<ProductionProjectAggregate, "tasks">,
  selectedCuts: readonly CutPlan[],
  processKey: string,
): readonly string[] {
  const canonicalKey = canonicalProductionProcessKey(processKey);
  return selectedCuts
    .filter((cut) =>
      aggregate.tasks.some(
        (task) =>
          task.scope.kind === "cut" &&
          task.scope.id === cut.cutId &&
          canonicalProductionProcessKey(task.processKey) === canonicalKey &&
          !CLOSED_STATUSES.has(task.status),
      ),
    )
    .map((cut) => cut.cutId);
}

export function buildCutAssignmentTasks(input: {
  readonly aggregate: ProductionProjectAggregate;
  readonly activeAssignmentsList: readonly RoleAssignment[];
  readonly selectedCuts: readonly CutPlan[];
  readonly episodeId: string;
  readonly processKey: string;
  readonly assignmentId: string;
  readonly now: Date;
  readonly createId: (prefix: string) => string;
}): readonly ProductionTask[] {
  const { aggregate, activeAssignmentsList, selectedCuts, episodeId, processKey, assignmentId, now, createId } = input;
  const targetScope = {
    kind: "episode" as const,
    id: episodeId,
    ancestors: [{ kind: "project" as const, id: aggregate.projectId }],
  };
  const episode = aggregate.episodes.find((entry) => entry.episodeId === episodeId);
  const canonicalKey = canonicalProductionProcessKey(processKey);
  const reviewers = activeAssignmentsList
    .filter(
      (entry) =>
        (entry.roleType === "art-lead" || entry.roleType === "editor") &&
        entry.projectId === aggregate.projectId &&
        scopeContains(entry.scope, targetScope),
    )
    .map((entry) => entry.id)
    .slice(0, 2);
  const dueAt =
    aggregate.tasks
      .filter(
        (task) =>
          task.scope.kind === "episode" &&
          task.scope.id === episodeId &&
          canonicalProductionProcessKey(task.processKey) === canonicalKey,
      )
      .map((task) => task.dueAt)
      .filter((value): value is string => Boolean(value))
      .sort()[0] ?? new Date(now.getTime() + 7 * DEFAULT_DAY_MS).toISOString();

  return selectedCuts.map((cut) => ({
    id: createId(`task-${processKey}-${cut.cutId}`),
    projectId: aggregate.projectId,
    scope: {
      kind: "cut",
      id: cut.cutId,
      ancestors: [
        { kind: "project", id: aggregate.projectId },
        { kind: "episode", id: cut.episodeId },
        { kind: "scene", id: cut.sceneId },
      ],
    },
    processKey,
    title: `${episodeId} ${cut.order}컷 ${processKey}`,
    status: "draft",
    assignmentIds: [assignmentId],
    reviewerAssignmentIds: reviewers,
    inputRevisionRefs: [episode?.narrativeRevisionRef, episode?.visualRevisionRef].filter(
      (entry): entry is NonNullable<typeof entry> => entry !== null && entry !== undefined,
    ),
    outputDeliverableIds: [],
    dependencyTaskIds: [],
    dueAt,
    estimateHours: {
      optimistic: Math.max(0.25, cut.estimatedHours * 0.75),
      likely: Math.max(0.25, cut.estimatedHours),
      pessimistic: Math.max(0.5, cut.estimatedHours * 1.5),
    },
    completionCriteria: [
      `${cut.cutId} ${processKey} 산출물 제출`,
      "컷 계획의 구도, 카메라, 레이어 요구 충족",
    ],
    sourceAgreementMilestoneId: null,
  }));
}
