import { productionScheduleReadiness } from "./schedule-readiness";
import { scopeContains } from "./scope";

import type {
  EpisodeReleasePlan,
  ExternalReviewAccess,
  ProductionAutomationRule,
  ProductionNotification,
  ProductionNotificationPolicy,
  ProductionProjectAggregate,
  ProductionSavedView,
  ProductionTask,
  ResourceCalendar,
  ScheduleBaseline,
} from "./types";

const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const CLOSED_TASK_STATUSES = new Set<ProductionTask["status"]>([
  "approved",
  "done",
  "cancelled",
  "out-of-scope",
]);
export const REVIEW_TASK_STATUSES = new Set<ProductionTask["status"]>([
  "internal-review",
  "external-review",
  "changes-requested",
  "conditionally-approved",
]);

export type ProductionOperationsRecord =
  | { readonly kind: "resource-calendar"; readonly value: ResourceCalendar }
  | { readonly kind: "schedule-baseline"; readonly value: ScheduleBaseline }
  | { readonly kind: "release-plan"; readonly value: EpisodeReleasePlan }
  | { readonly kind: "external-review-access"; readonly value: ExternalReviewAccess }
  | { readonly kind: "automation-rule"; readonly value: ProductionAutomationRule }
  | { readonly kind: "notification-policy"; readonly value: ProductionNotificationPolicy }
  | { readonly kind: "notification"; readonly value: ProductionNotification }
  | { readonly kind: "saved-view"; readonly value: ProductionSavedView };

export interface ScheduleTaskNode {
  readonly task: ProductionTask;
  readonly expectedHours: number;
  readonly earliestStartHours: number;
  readonly earliestEndHours: number;
  readonly latestStartHours: number;
  readonly latestEndHours: number;
  readonly totalFloatHours: number;
  readonly critical: boolean;
  readonly forecastStartAt: string;
  readonly forecastEndAt: string;
}

export interface CriticalPathSchedule {
  readonly inputReadiness: ReturnType<typeof productionScheduleReadiness>;
  readonly generatedAt: string;
  readonly nodes: readonly ScheduleTaskNode[];
  readonly criticalTaskIds: readonly string[];
  readonly cycleTaskIds: readonly string[];
  readonly projectDurationHours: number;
  readonly projectFinishAt: string;
  readonly releaseAt: string | null;
  readonly marginHours: number | null;
  readonly confidencePercent: number | null;
}

export interface ScheduleRecoveryScenario {
  readonly id: "baseline" | "parallel-review" | "split-critical" | "add-capacity";
  readonly label: string;
  readonly description: string;
  readonly projectFinishAt: string;
  readonly projectDurationHours: number;
  readonly savedHours: number;
  readonly confidencePercent: number | null;
  readonly affectedTaskIds: readonly string[];
  readonly forecastByTaskId: Readonly<Record<string, string>>;
  readonly costImpact: string;
  readonly tradeoffs: readonly string[];
}

export interface PersonalProductionInbox {
  readonly assignmentId: string;
  readonly ready: readonly ProductionTask[];
  readonly inProgress: readonly ProductionTask[];
  readonly dueToday: readonly ProductionTask[];
  readonly review: readonly ProductionTask[];
  readonly waitingInput: readonly ProductionTask[];
  readonly blockingOthers: readonly ProductionTask[];
}

export interface ReleaseReadinessEvaluation {
  readonly planId: string;
  readonly score: number;
  readonly ready: boolean;
  readonly passedCheckKeys: readonly string[];
  readonly missingCheckKeys: readonly string[];
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
}

export interface AutomationRuleMatch {
  readonly ruleId: string;
  readonly sourceType: "task" | "release" | "project";
  readonly sourceId: string;
  readonly explanation: readonly string[];
}

export function unique<T>(values: readonly T[]): boolean {
  return new Set(values).size === values.length;
}

export function isIsoDate(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function taskExpectedHours(task: ProductionTask): number {
  if (CLOSED_TASK_STATUSES.has(task.status)) return 0;
  const estimate = task.estimateHours;
  if (!estimate) return 0;
  return (estimate.optimistic + 4 * estimate.likely + estimate.pessimistic) / 6;
}

export function taskVariance(task: ProductionTask): number {
  const estimate = task.estimateHours;
  if (!estimate || CLOSED_TASK_STATUSES.has(task.status)) return 0;
  return ((estimate.pessimistic - estimate.optimistic) / 6) ** 2;
}

function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function calendarAvailableHours(calendar: ResourceCalendar, day: Date): number {
  const start = new Date(`${dateKey(day)}T00:00:00.000Z`).getTime();
  const end = start + DAY_MS;
  const exceptions = calendar.exceptions.filter((entry) => {
    const from = Date.parse(entry.startsAt);
    const to = Date.parse(entry.endsAt);
    return Number.isFinite(from) && Number.isFinite(to) && from < end && to > start;
  });
  const override = exceptions.find((entry) => entry.type === "capacity-override");
  if (override) return Math.max(0, override.availableHours);
  if (exceptions.some((entry) => entry.type === "time-off" || entry.type === "holiday")) return 0;
  const overtime = exceptions
    .filter((entry) => entry.type === "overtime")
    .reduce((sum, entry) => sum + entry.availableHours, 0);
  return calendar.workingWeekdays.includes(day.getUTCDay())
    ? Math.max(0, calendar.dailyHours + overtime)
    : overtime;
}

function taskDailyCapacity(
  task: ProductionTask,
  aggregate: ProductionProjectAggregate,
  day: Date,
): number {
  const calendars = aggregate.resourceCalendars ?? [];
  const assigned = task.assignmentIds
    .map((assignmentId) => calendars.find((entry) => entry.assignmentId === assignmentId) ?? null)
    .filter((entry): entry is ResourceCalendar => entry !== null);
  if (assigned.length > 0) {
    return assigned.reduce((sum, calendar) => sum + calendarAvailableHours(calendar, day), 0);
  }
  if (day.getUTCDay() === 0 || day.getUTCDay() === 6) return 0;
  return Math.max(1, task.assignmentIds.length) * 8;
}

function addTaskWorkingHours(
  start: Date,
  hours: number,
  task: ProductionTask,
  aggregate: ProductionProjectAggregate,
): Date {
  if (hours <= 0) return new Date(start);
  let remaining = hours;
  let cursor = new Date(start);
  for (let guard = 0; guard < 3_660 && remaining > 0; guard += 1) {
    const capacity = taskDailyCapacity(task, aggregate, cursor);
    if (capacity > 0) remaining -= capacity;
    if (remaining > 0) cursor = new Date(cursor.getTime() + DAY_MS);
  }
  if (remaining > 0) return new Date(start.getTime() + hours * HOUR_MS);
  const capacity = Math.max(1, taskDailyCapacity(task, aggregate, cursor));
  const used = clamp(capacity + remaining, 0, capacity);
  return new Date(cursor.getTime() + used * HOUR_MS);
}

function releaseDeadline(aggregate: ProductionProjectAggregate): string | null {
  const candidates = (aggregate.releasePlans ?? [])
    .filter((plan) => plan.scheduledAt && !["published", "withdrawn"].includes(plan.status))
    .map((plan) => plan.scheduledAt!)
    .filter(isIsoDate)
    .sort();
  return candidates[0] ?? null;
}

function normalCdf(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function confidenceFor(
  marginHours: number | null,
  criticalTasks: readonly ProductionTask[],
): number | null {
  if (marginHours === null) return null;
  const standardDeviation = Math.sqrt(criticalTasks.reduce((sum, task) => sum + taskVariance(task), 0));
  if (standardDeviation <= 0) return marginHours >= 0 ? 100 : 0;
  return Math.round(clamp(normalCdf(marginHours / standardDeviation) * 100, 0, 100));
}

export function deriveCriticalPathSchedule(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
  durationOverrides: Readonly<Record<string, number>> = {},
): CriticalPathSchedule {
  const inputReadiness = productionScheduleReadiness(aggregate);
  const tasks = aggregate.tasks.filter((task) => !["cancelled", "out-of-scope"].includes(task.status));
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const successors = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const task of tasks) {
    indegree.set(task.id, 0);
    successors.set(task.id, []);
  }
  for (const task of tasks) {
    for (const dependencyId of task.dependencyTaskIds) {
      if (!taskById.has(dependencyId)) continue;
      indegree.set(task.id, (indegree.get(task.id) ?? 0) + 1);
      successors.get(dependencyId)!.push(task.id);
    }
  }
  const queue = tasks.filter((task) => (indegree.get(task.id) ?? 0) === 0).map((task) => task.id).sort();
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const successorId of successors.get(id) ?? []) {
      const next = (indegree.get(successorId) ?? 0) - 1;
      indegree.set(successorId, next);
      if (next === 0) queue.push(successorId);
    }
    queue.sort();
  }
  const cycleTaskIds = tasks.filter((task) => !order.includes(task.id)).map((task) => task.id);
  const earliestStart = new Map<string, number>();
  const earliestEnd = new Map<string, number>();
  for (const taskId of order) {
    const task = taskById.get(taskId)!;
    const start = task.dependencyTaskIds.reduce(
      (maximum, dependencyId) => Math.max(maximum, earliestEnd.get(dependencyId) ?? 0),
      0,
    );
    const duration = durationOverrides[task.id] ?? taskExpectedHours(task);
    earliestStart.set(task.id, start);
    earliestEnd.set(task.id, start + duration);
  }
  const projectDurationHours = Math.max(0, ...earliestEnd.values());
  const latestEnd = new Map<string, number>();
  const latestStart = new Map<string, number>();
  for (const taskId of [...order].reverse()) {
    const task = taskById.get(taskId)!;
    const nextTasks = successors.get(taskId) ?? [];
    const end = nextTasks.length > 0
      ? Math.min(...nextTasks.map((id) => latestStart.get(id) ?? projectDurationHours))
      : projectDurationHours;
    const duration = durationOverrides[task.id] ?? taskExpectedHours(task);
    latestEnd.set(task.id, end);
    latestStart.set(task.id, end - duration);
  }
  const nodes = order.map((taskId): ScheduleTaskNode => {
    const task = taskById.get(taskId)!;
    const startHours = earliestStart.get(taskId) ?? 0;
    const endHours = earliestEnd.get(taskId) ?? startHours;
    const float = Math.max(0, (latestStart.get(taskId) ?? startHours) - startHours);
    const forecastStart = addTaskWorkingHours(now, startHours, task, aggregate);
    const forecastEnd = addTaskWorkingHours(forecastStart, endHours - startHours, task, aggregate);
    return Object.freeze({
      task,
      expectedHours: durationOverrides[task.id] ?? taskExpectedHours(task),
      earliestStartHours: startHours,
      earliestEndHours: endHours,
      latestStartHours: latestStart.get(taskId) ?? startHours,
      latestEndHours: latestEnd.get(taskId) ?? endHours,
      totalFloatHours: float,
      critical: float <= 0.01,
      forecastStartAt: forecastStart.toISOString(),
      forecastEndAt: forecastEnd.toISOString(),
    });
  });
  const criticalTaskIds = nodes.filter((node) => node.critical).map((node) => node.task.id);
  const projectFinishAt = nodes.reduce(
    (latest, node) => Date.parse(node.forecastEndAt) > Date.parse(latest) ? node.forecastEndAt : latest,
    now.toISOString(),
  );
  const releaseAt = releaseDeadline(aggregate);
  const marginHours = releaseAt && inputReadiness.complete ? (Date.parse(releaseAt) - Date.parse(projectFinishAt)) / HOUR_MS : null;
  const confidencePercent = confidenceFor(
    marginHours,
    criticalTaskIds.map((id) => taskById.get(id)!).filter(Boolean),
  );
  return Object.freeze({
    generatedAt: now.toISOString(),
    inputReadiness,
    nodes: Object.freeze(nodes),
    criticalTaskIds: Object.freeze(criticalTaskIds),
    cycleTaskIds: Object.freeze(cycleTaskIds),
    projectDurationHours,
    projectFinishAt,
    releaseAt,
    marginHours,
    confidencePercent,
  });
}

function scenarioFromOverrides(
  aggregate: ProductionProjectAggregate,
  baseline: CriticalPathSchedule,
  input: Omit<ScheduleRecoveryScenario, "projectFinishAt" | "projectDurationHours" | "savedHours" | "confidencePercent" | "forecastByTaskId"> & {
    readonly overrides: Readonly<Record<string, number>>;
  },
  now: Date,
): ScheduleRecoveryScenario {
  const schedule = deriveCriticalPathSchedule(aggregate, now, input.overrides);
  return Object.freeze({
    id: input.id,
    label: input.label,
    description: input.description,
    projectFinishAt: schedule.projectFinishAt,
    projectDurationHours: schedule.projectDurationHours,
    savedHours: Math.max(0, baseline.projectDurationHours - schedule.projectDurationHours),
    confidencePercent: schedule.confidencePercent,
    affectedTaskIds: input.affectedTaskIds,
    forecastByTaskId: Object.freeze(Object.fromEntries(
      schedule.nodes.map((node) => [node.task.id, node.forecastEndAt]),
    )),
    costImpact: input.costImpact,
    tradeoffs: input.tradeoffs,
  });
}

export function deriveScheduleRecoveryScenarios(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
): readonly ScheduleRecoveryScenario[] {
  const baseline = deriveCriticalPathSchedule(aggregate, now);
  const criticalNodes = baseline.nodes.filter((node) => node.critical && node.expectedHours > 0);
  const reviewNodes = criticalNodes.filter((node) => REVIEW_TASK_STATUSES.has(node.task.status)
    || /review|proof|검수|교정/iu.test(`${node.task.processKey} ${node.task.title}`));
  const artNodes = criticalNodes.filter((node) => /art|line|background|color|letter|작화|선화|배경|채색|식자/iu.test(
    `${node.task.processKey} ${node.task.title}`,
  ));
  const baselineScenario: ScheduleRecoveryScenario = Object.freeze({
    id: "baseline",
    label: "현재 계획 유지",
    description: "현재 공수·의존관계·가용량으로 계산한 기준안이에요.",
    projectFinishAt: baseline.projectFinishAt,
    projectDurationHours: baseline.projectDurationHours,
    savedHours: 0,
    confidencePercent: baseline.confidencePercent,
    affectedTaskIds: Object.freeze([]),
    forecastByTaskId: Object.freeze(Object.fromEntries(
      baseline.nodes.map((node) => [node.task.id, node.forecastEndAt]),
    )),
    costImpact: "변화 없음",
    tradeoffs: Object.freeze(["현재 병목과 마감 위험을 그대로 유지해요."]),
  });
  const parallelReviewOverrides = Object.fromEntries(reviewNodes.map((node) => [node.task.id, node.expectedHours * 0.7]));
  const largestArt = [...artNodes].sort((left, right) => right.expectedHours - left.expectedHours)[0] ?? null;
  const splitOverrides = largestArt ? { [largestArt.task.id]: largestArt.expectedHours * 0.62 } : {};
  const capacityOverrides = Object.fromEntries(criticalNodes.map((node) => [node.task.id, node.expectedHours * 0.8]));
  return Object.freeze([
    baselineScenario,
    scenarioFromOverrides(aggregate, baseline, {
      id: "parallel-review",
      label: "검수 병렬화",
      description: "임계경로의 검수·교정 작업을 부분 병렬 처리해요.",
      overrides: parallelReviewOverrides,
      affectedTaskIds: Object.keys(parallelReviewOverrides),
      costImpact: "비용 변화 없음",
      tradeoffs: Object.freeze(["동시 피드백 충돌을 정리할 검수 리드가 필요해요."]),
    }, now),
    scenarioFromOverrides(aggregate, baseline, {
      id: "split-critical",
      label: "핵심 작화 분할",
      description: largestArt ? `${largestArt.task.title} 범위를 둘 이상의 담당 구간으로 나눠요.` : "분할 가능한 임계 작화 작업이 없어요.",
      overrides: splitOverrides,
      affectedTaskIds: Object.keys(splitOverrides),
      costImpact: "추가 인력 또는 외주비 검토",
      tradeoffs: Object.freeze(["스타일 연결과 파일 병합 검수가 추가돼요."]),
    }, now),
    scenarioFromOverrides(aggregate, baseline, {
      id: "add-capacity",
      label: "임계 공정 용량 추가",
      description: "임계경로 공정에 보조 인력 또는 외주 용량을 추가한 경우예요.",
      overrides: capacityOverrides,
      affectedTaskIds: Object.keys(capacityOverrides),
      costImpact: "추가 공수 약 20%",
      tradeoffs: Object.freeze(["온보딩·인계 비용과 권리 범위를 확인해야 해요."]),
    }, now),
  ]);
}

function sameDay(left: Date, right: Date): boolean {
  return left.toISOString().slice(0, 10) === right.toISOString().slice(0, 10);
}

export function derivePersonalProductionInbox(
  aggregate: ProductionProjectAggregate,
  assignmentId: string,
  now = new Date(),
): PersonalProductionInbox {
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId);
  const inScope = (task: ProductionTask) =>
    assignment != null &&
    assignment.projectId === task.projectId &&
    scopeContains(assignment.scope, task.scope);
  const tasks = aggregate.tasks.filter((task) =>
    inScope(task) &&
    (task.assignmentIds.includes(assignmentId) || task.reviewerAssignmentIds.includes(assignmentId)));
  const dependencyById = new Map(aggregate.tasks.map((task) => [task.id, task]));
  const incompleteDependency = (task: ProductionTask) => task.dependencyTaskIds.some((id) => {
    const dependency = dependencyById.get(id);
    return !dependency || !CLOSED_TASK_STATUSES.has(dependency.status);
  });
  const sort = (values: ProductionTask[]) => Object.freeze(values.sort((left, right) => {
    const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.MAX_SAFE_INTEGER;
    const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.MAX_SAFE_INTEGER;
    return leftDue - rightDue || left.title.localeCompare(right.title, "ko-KR");
  }));
  return Object.freeze({
    assignmentId,
    ready: sort(tasks.filter((task) => task.assignmentIds.includes(assignmentId)
      && ["ready", "draft"].includes(task.status) && !incompleteDependency(task))),
    inProgress: sort(tasks.filter((task) => task.assignmentIds.includes(assignmentId)
      && task.status === "in-progress")),
    dueToday: sort(tasks.filter((task) => task.assignmentIds.includes(assignmentId)
      && task.dueAt && !CLOSED_TASK_STATUSES.has(task.status) && sameDay(new Date(task.dueAt), now))),
    review: sort(tasks.filter((task) => task.reviewerAssignmentIds.includes(assignmentId)
      && REVIEW_TASK_STATUSES.has(task.status))),
    waitingInput: sort(tasks.filter((task) => task.assignmentIds.includes(assignmentId)
      && (task.status === "needs-input" || incompleteDependency(task)))),
    blockingOthers: sort(tasks.filter((task) => task.assignmentIds.includes(assignmentId)
      && !CLOSED_TASK_STATUSES.has(task.status)
      && aggregate.tasks.some((candidate) => candidate.dependencyTaskIds.includes(task.id)))),
  });
}

export function evaluateReleaseReadiness(
  aggregate: ProductionProjectAggregate,
  plan: EpisodeReleasePlan,
): ReleaseReadinessEvaluation {
  const episode = aggregate.episodes.find((entry) => entry.episodeId === plan.episodeId) ?? null;
  const submissionIds = new Set(aggregate.submissions.map((entry) => entry.id));
  const passed = new Set(plan.passedCheckKeys);
  const blockers = [...plan.blockers];
  if (!episode) blockers.push("회차 협업 데이터를 찾을 수 없어요.");
  else {
    if (!episode.jointProofApproved) blockers.push("공동 교정 승인이 완료되지 않았어요.");
    if (!episode.creditPreflightPassed) blockers.push("크레딧 사전 검사가 통과되지 않았어요.");
    if (!episode.publicationPreflightPassed) blockers.push("게시 규격 사전 검사가 통과되지 않았어요.");
  }
  if (plan.sourceSubmissionIds.length === 0) blockers.push("게시 원본 제출본이 연결되지 않았어요.");
  else if (plan.sourceSubmissionIds.some((id) => !submissionIds.has(id))) blockers.push("연결된 제출본 중 찾을 수 없는 항목이 있어요.");
  if (!plan.title.trim()) blockers.push("플랫폼 회차 제목이 없어요.");
  if (!plan.description.trim()) blockers.push("플랫폼 회차 소개가 없어요.");
  if (!plan.thumbnailRevisionRef) blockers.push("썸네일 revision이 연결되지 않았어요.");
  const missingCheckKeys = plan.requiredCheckKeys.filter((key) => !passed.has(key));
  const total = plan.requiredCheckKeys.length + 6;
  const fixedPassed = [
    Boolean(episode?.jointProofApproved),
    Boolean(episode?.creditPreflightPassed),
    Boolean(episode?.publicationPreflightPassed),
    plan.sourceSubmissionIds.length > 0,
    Boolean(plan.title.trim() && plan.description.trim()),
    Boolean(plan.thumbnailRevisionRef),
  ].filter(Boolean).length;
  const score = total > 0
    ? Math.round(((fixedPassed + plan.requiredCheckKeys.length - missingCheckKeys.length) / total) * 100)
    : 100;
  return Object.freeze({
    planId: plan.id,
    score: clamp(score, 0, 100),
    ready: blockers.length === 0 && missingCheckKeys.length === 0,
    passedCheckKeys: Object.freeze([...passed]),
    missingCheckKeys: Object.freeze(missingCheckKeys),
    blockers: Object.freeze(blockers),
    warnings: Object.freeze([...plan.warnings]),
  });
}
