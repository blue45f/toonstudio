import {
  PRODUCTION_ROLE_LABELS,
  eligibleAssignmentsForTask,
  inferProductionTaskDepartment,
  productionDepartment,
  type ProductionDepartmentKey,
  type ProductionProjectAggregate,
  type ProductionTask,
  type ProductionTaskStatus,
  type RoleAssignment,
} from "@toonstudio/contracts/production";
import "./production-hub-i18n";
import type {
  EpisodeOperationsRow,
  deriveProductionOperationsOverview,
} from "./production-episode-operations";
import type { ProductionRiskIntelligence } from "./production-risk-intelligence";
import { roundProductionMetric } from "./production-model-primitives";

const DAY_MS = 86_400_000;
const PLANNING_WINDOW_DAYS = 14;
const CLOSED_STATUSES = new Set<ProductionTaskStatus>([
  "approved",
  "done",
  "cancelled",
  "out-of-scope",
]);
export const REVIEW_STATUSES = new Set<ProductionTaskStatus>([
  "internal-review",
  "external-review",
  "changes-requested",
  "conditionally-approved",
]);
const ATTENTION_STATUSES = new Set<ProductionTaskStatus>([
  "blocked",
  "needs-input",
  "changes-requested",
  "paused",
]);

export type ProductionManagementLens = "story" | "art" | "producer";
export type ManagementSeverity = "critical" | "warning" | "info";
export type ManagementActionKind =
  | "blocker"
  | "deadline"
  | "review"
  | "assignment"
  | "capacity"
  | "release"
  | "risk"
  | "change";
export type ManagementHealth = "stable" | "attention" | "risk" | "critical";
export type ManagementPhaseStatus =
  | "complete"
  | "working"
  | "review"
  | "blocked"
  | "waiting"
  | "missing";

export interface ManagementAction {
  readonly id: string;
  readonly kind: ManagementActionKind;
  readonly severity: ManagementSeverity;
  readonly title: string;
  readonly detail: string;
  readonly actionLabel: string;
  readonly href: string;
  readonly dueAt: string | null;
  readonly sourceId: string;
  readonly episodeId: string | null;
  readonly departmentKey: ProductionDepartmentKey | null;
  readonly lensPriority: number;
}

export interface AssignmentWorkload {
  readonly assignment: RoleAssignment;
  readonly name: string;
  readonly roleLabel: string;
  readonly taskCount: number;
  readonly remainingHours: number;
  readonly capacityHours: number;
  readonly loadPercent: number;
  readonly blockedCount: number;
  readonly overdueCount: number;
  readonly reviewCount: number;
  readonly dueSoonCount: number;
  readonly health: "available" | "busy" | "overloaded";
}

export interface AssignmentRecommendation {
  readonly task: ProductionTask;
  readonly departmentKey: ProductionDepartmentKey;
  readonly departmentLabel: string;
  readonly candidate: RoleAssignment;
  readonly candidateName: string;
  readonly roleLabel: string;
  readonly currentLoadPercent: number;
  readonly projectedLoadPercent: number;
  readonly addedHours: number;
  readonly eligibleCandidateCount: number;
  readonly reasons: readonly string[];
}

export interface EpisodePhaseCell {
  readonly key: string;
  readonly label: string;
  readonly status: ManagementPhaseStatus;
  readonly progressPercent: number;
  readonly taskCount: number;
  readonly completedTaskCount: number;
}

export interface ManagementEpisodeRow {
  readonly operations: EpisodeOperationsRow;
  readonly phases: readonly EpisodePhaseCell[];
  readonly blockedTaskCount: number;
  readonly reviewTaskCount: number;
  readonly unassignedTaskCount: number;
}

export interface ProductionManagementOverview {
  readonly healthScore: number;
  readonly health: ManagementHealth;
  readonly healthLabel: string;
  readonly healthReasons: readonly string[];
  readonly operations: ReturnType<typeof deriveProductionOperationsOverview>;
  readonly riskIntelligence: ProductionRiskIntelligence;
  readonly actions: readonly ManagementAction[];
  readonly episodeRows: readonly ManagementEpisodeRow[];
  readonly workload: readonly AssignmentWorkload[];
  readonly assignmentRecommendations: readonly AssignmentRecommendation[];
  readonly uncoveredUnassignedTaskCount: number;
  readonly blockedTaskCount: number;
  readonly overdueTaskCount: number;
  readonly reviewTaskCount: number;
  readonly unassignedTaskCount: number;
  readonly blockingQuestionCount: number;
  readonly overloadedAssignmentCount: number;
  readonly activeRiskCount: number;
  readonly activeChangeRequestCount: number;
}

interface ManagementPhaseDefinition {
  readonly key: string;
  readonly label: string;
  readonly processKeys: readonly string[];
}

export const MANAGEMENT_PHASES: readonly ManagementPhaseDefinition[] = Object.freeze([
  { key: "story", label: "대본", processKeys: ["story", "script", "story-lock"] },
  { key: "thumbnail", label: "콘티", processKeys: ["thumbnail", "storyboard", "conte"] },
  { key: "art", label: "작화", processKeys: ["line-art", "background", "color"] },
  { key: "lettering", label: "식자", processKeys: ["lettering", "typesetting"] },
  { key: "review", label: "검수", processKeys: ["rights-preflight", "joint-proof", "proof", "review"] },
  { key: "publication", label: "게시", processKeys: ["publication", "publish", "release"] },
]);

export const LENS_DEPARTMENTS: Readonly<Record<ProductionManagementLens, readonly ProductionDepartmentKey[]>> = Object.freeze({
  story: ["story", "storyboard", "lettering", "editorial"],
  art: ["storyboard", "line-art", "background", "color", "lettering"],
  producer: ["production", "editorial", "rights", "localization"],
});

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function isClosed(task: ProductionTask): boolean {
  return CLOSED_STATUSES.has(task.status);
}

export function assignmentName(
  aggregate: ProductionProjectAggregate,
  assignment: RoleAssignment | undefined,
): string {
  if (!assignment) return "담당자 미정";
  return aggregate.parties.find((party) => party.id === assignment.partyId)?.publicDisplayName
    ?? assignment.id;
}

function workingDaysBetween(start: Date, end: Date): number {
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  const limit = new Date(end);
  limit.setHours(0, 0, 0, 0);
  let count = 0;
  while (cursor.getTime() <= limit.getTime()) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

function assignmentCapacityHours(
  assignment: RoleAssignment,
  now: Date,
  windowEnd: Date,
): number {
  const startsAt = new Date(assignment.startsAt);
  const effectiveStart = Number.isFinite(startsAt.getTime()) && startsAt > now ? startsAt : now;
  const endsAt = assignment.endsAt ? new Date(assignment.endsAt) : windowEnd;
  const effectiveEnd = Number.isFinite(endsAt.getTime()) && endsAt < windowEnd ? endsAt : windowEnd;
  if (effectiveEnd < effectiveStart) return 0;
  return Math.max(8, workingDaysBetween(effectiveStart, effectiveEnd) * 8);
}

function isInPlanningWindow(task: ProductionTask, nowMs: number, windowEndMs: number): boolean {
  if (isClosed(task)) return false;
  if (!task.dueAt) return task.status === "in-progress" || ATTENTION_STATUSES.has(task.status) || REVIEW_STATUSES.has(task.status);
  const dueAt = Date.parse(task.dueAt);
  if (!Number.isFinite(dueAt)) return true;
  return dueAt <= windowEndMs || dueAt < nowMs;
}

export function deriveAssignmentWorkload(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
): readonly AssignmentWorkload[] {
  const nowMs = now.getTime();
  const windowEnd = new Date(nowMs + PLANNING_WINDOW_DAYS * DAY_MS);
  const windowEndMs = windowEnd.getTime();
  const tasks = aggregate.tasks.filter((task) => isInPlanningWindow(task, nowMs, windowEndMs));

  return aggregate.assignments
    .filter((assignment) => assignment.status === "active")
    .map((assignment) => {
      const assignedTasks = tasks.filter((task) => task.assignmentIds.includes(assignment.id));
      const remainingHours = roundProductionMetric(assignedTasks.reduce((sum, task) => {
        const owners = Math.max(1, task.assignmentIds.length);
        return sum + (task.estimateHours?.likely ?? 0) / owners;
      }, 0));
      const capacityHours = assignmentCapacityHours(assignment, now, windowEnd);
      const loadPercent = capacityHours > 0 ? Math.round((remainingHours / capacityHours) * 100) : 0;
      const blockedCount = assignedTasks.filter((task) => task.status === "blocked" || task.status === "needs-input").length;
      const overdueCount = assignedTasks.filter((task) => Boolean(task.dueAt && Date.parse(task.dueAt) < nowMs)).length;
      const reviewCount = assignedTasks.filter((task) => REVIEW_STATUSES.has(task.status)).length;
      const dueSoonCount = assignedTasks.filter((task) => {
        if (!task.dueAt) return false;
        const dueAt = Date.parse(task.dueAt);
        return dueAt >= nowMs && dueAt <= nowMs + 3 * DAY_MS;
      }).length;
      const health = loadPercent > 100 || overdueCount > 0
        ? "overloaded"
        : loadPercent >= 80 || blockedCount > 0
          ? "busy"
          : "available";
      return {
        assignment,
        name: assignmentName(aggregate, assignment),
        roleLabel: assignment.publicCreditRole ?? PRODUCTION_ROLE_LABELS[assignment.roleType],
        taskCount: assignedTasks.length,
        remainingHours,
        capacityHours,
        loadPercent,
        blockedCount,
        overdueCount,
        reviewCount,
        dueSoonCount,
        health,
      } satisfies AssignmentWorkload;
    })
    .filter((entry) => entry.capacityHours > 0 || entry.taskCount > 0)
    .sort((left, right) => {
      if (left.health !== right.health) {
        const order = { overloaded: 0, busy: 1, available: 2 } as const;
        return order[left.health] - order[right.health];
      }
      if (left.loadPercent !== right.loadPercent) return right.loadPercent - left.loadPercent;
      return left.name.localeCompare(right.name, "ko-KR");
    });
}

function assignmentCapabilityMatches(
  assignment: RoleAssignment,
  task: ProductionTask,
  departmentKey: ProductionDepartmentKey,
): boolean {
  const processKey = normalizeProcessKey(task.processKey);
  const departmentToken = normalizeProcessKey(departmentKey);
  return assignment.capabilities.some((capability) => {
    const normalized = normalizeProcessKey(capability);
    return normalized.includes(processKey)
      || normalized.includes(departmentToken)
      || processKey.includes(normalized);
  });
}

function assignmentRecommendationUrgency(task: ProductionTask, nowMs: number): number {
  const dueAt = task.dueAt ? Date.parse(task.dueAt) : Number.NaN;
  if (Number.isFinite(dueAt) && dueAt < nowMs) return 0;
  if (ATTENTION_STATUSES.has(task.status)) return 1;
  if (Number.isFinite(dueAt) && dueAt <= nowMs + 3 * DAY_MS) return 2;
  return 3;
}

/**
 * 모델 문구 번역자. 컴포넌트/훅이 `useT()` 기반 번역자를 주입하면 사전 키로 해소하고,
 * 주입이 없으면 한국어 원문(폴백)을 그대로 돌려줘 기존 호출부·테스트와 동일하게 동작한다.
 */
export type ProductionManagementTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

export const defaultTranslate: ProductionManagementTranslate = (_key, fallback, values) =>
  !values
    ? fallback
    : fallback.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
        Object.hasOwn(values, token) ? String(values[token]) : placeholder,
      );

export function deriveAssignmentRecommendations(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
  workload: readonly AssignmentWorkload[] = deriveAssignmentWorkload(aggregate, now),
  translate: ProductionManagementTranslate = defaultTranslate,
): readonly AssignmentRecommendation[] {
  const workloadByAssignmentId = new Map(workload.map((entry) => [entry.assignment.id, entry]));
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  return aggregate.tasks
    .filter((task) => !isClosed(task) && task.assignmentIds.length === 0)
    .flatMap((task): AssignmentRecommendation[] => {
      const departmentKey = inferProductionTaskDepartment(task, aggregate.assignments);
      if (!departmentKey) return [];
      const department = productionDepartment(departmentKey);
      const eligible = eligibleAssignmentsForTask({
        task,
        assignments: aggregate.assignments,
        departmentKey,
        kind: "owner",
        at: nowIso,
      });
      if (eligible.length === 0) return [];
      const addedHours = roundProductionMetric(task.estimateHours?.likely ?? task.estimateHours?.optimistic ?? 0);
      const candidates = eligible.map((candidate) => {
        const current = workloadByAssignmentId.get(candidate.id);
        const capacityHours = current?.capacityHours ?? assignmentCapacityHours(
          candidate,
          now,
          new Date(nowMs + PLANNING_WINDOW_DAYS * DAY_MS),
        );
        const remainingHours = current?.remainingHours ?? 0;
        const currentLoadPercent = capacityHours > 0
          ? Math.round((remainingHours / capacityHours) * 100)
          : 999;
        const projectedLoadPercent = capacityHours > 0
          ? Math.round(((remainingHours + addedHours) / capacityHours) * 100)
          : 999;
        return {
          candidate,
          candidateName: assignmentName(aggregate, candidate),
          currentLoadPercent,
          projectedLoadPercent,
          capabilityMatch: assignmentCapabilityMatches(candidate, task, departmentKey),
        };
      }).sort((left, right) => {
        const overload = Number(left.projectedLoadPercent > 100) - Number(right.projectedLoadPercent > 100);
        if (overload !== 0) return overload;
        const capability = Number(right.capabilityMatch) - Number(left.capabilityMatch);
        if (capability !== 0) return capability;
        if (left.projectedLoadPercent !== right.projectedLoadPercent) {
          return left.projectedLoadPercent - right.projectedLoadPercent;
        }
        const lead = Number(right.candidate.lead) - Number(left.candidate.lead);
        if (lead !== 0) return lead;
        return left.candidateName.localeCompare(right.candidateName, "ko-KR");
      });
      const selected = candidates[0];
      if (!selected) return [];
      const reasons = [
        `${department.label} 담당 역할과 작업 범위가 일치해요.`,
        selected.capabilityMatch
          ? `${task.processKey} 공정 역량 태그가 연결되어 있어요.`
          : "담당 역할 규칙을 충족하는 후보예요.",
        `예상 ${addedHours}h 반영 시 작업량 ${selected.currentLoadPercent}% → ${selected.projectedLoadPercent}%예요.`,
      ];
      if (eligible.length > 1) reasons.push(`후보 ${eligible.length}명 중 예상 부하가 가장 낮아요.`);
      if (selected.projectedLoadPercent > 100) {
        reasons.push(translate("productionHub.management.overloadReason", "배정하면 예상 부하가 100%를 넘어요. 일정을 조정하거나 작업을 나눠 주세요."));
      }
      return [{
        task,
        departmentKey,
        departmentLabel: department.label,
        candidate: selected.candidate,
        candidateName: selected.candidateName,
        roleLabel: selected.candidate.publicCreditRole ?? PRODUCTION_ROLE_LABELS[selected.candidate.roleType],
        currentLoadPercent: selected.currentLoadPercent,
        projectedLoadPercent: selected.projectedLoadPercent,
        addedHours,
        eligibleCandidateCount: eligible.length,
        reasons,
      }];
    })
    .sort((left, right) => {
      const urgency = assignmentRecommendationUrgency(left.task, nowMs)
        - assignmentRecommendationUrgency(right.task, nowMs);
      if (urgency !== 0) return urgency;
      const leftDue = left.task.dueAt ? Date.parse(left.task.dueAt) : Number.MAX_SAFE_INTEGER;
      const rightDue = right.task.dueAt ? Date.parse(right.task.dueAt) : Number.MAX_SAFE_INTEGER;
      if (leftDue !== rightDue) return leftDue - rightDue;
      return left.task.title.localeCompare(right.task.title, "ko-KR");
    });
}

function normalizeProcessKey(value: string): string {
  return value.trim().toLocaleLowerCase("en-US").replace(/[\s_]+/gu, "-");
}

function processMatches(task: ProductionTask, processKeys: readonly string[]): boolean {
  const normalized = normalizeProcessKey(task.processKey);
  return processKeys.some((key) => normalized === key || normalized.includes(key));
}

function milestoneCompletesPhase(row: EpisodeOperationsRow, phaseKey: string): boolean {
  if (row.episode.state === "published") return true;
  switch (phaseKey) {
    case "story": return row.episode.storyLockApproved;
    case "thumbnail": return row.episode.thumbnailLockApproved;
    case "review": return row.episode.jointProofApproved && row.episode.creditPreflightPassed;
    case "publication": return row.episode.publicationPreflightPassed && row.episode.state === "publish-ready";
    default: return false;
  }
}

function derivePhaseCell(
  row: EpisodeOperationsRow,
  definition: ManagementPhaseDefinition,
): EpisodePhaseCell {
  const tasks = row.tasks.filter((task) => processMatches(task, definition.processKeys));
  const completedTasks = tasks.filter(isClosed).length;
  const progressPercent = tasks.length > 0
    ? Math.round((completedTasks / tasks.length) * 100)
    : milestoneCompletesPhase(row, definition.key) ? 100 : 0;

  let status: ManagementPhaseStatus;
  if (row.episode.state === "published" || (tasks.length > 0 && completedTasks === tasks.length) || milestoneCompletesPhase(row, definition.key)) {
    status = "complete";
  } else if (tasks.some((task) => ATTENTION_STATUSES.has(task.status))) {
    status = "blocked";
  } else if (tasks.some((task) => REVIEW_STATUSES.has(task.status))) {
    status = "review";
  } else if (tasks.some((task) => task.status === "in-progress")) {
    status = "working";
  } else if (tasks.length > 0) {
    status = "waiting";
  } else {
    status = "missing";
  }

  return {
    key: definition.key,
    label: definition.label,
    status,
    progressPercent,
    taskCount: tasks.length,
    completedTaskCount: completedTasks,
  };
}

export function deriveManagementEpisodeRows(
  rows: readonly EpisodeOperationsRow[],
): readonly ManagementEpisodeRow[] {
  return rows.map((operations) => ({
    operations,
    phases: MANAGEMENT_PHASES.map((definition) => derivePhaseCell(operations, definition)),
    blockedTaskCount: operations.tasks.filter((task) => ATTENTION_STATUSES.has(task.status)).length,
    reviewTaskCount: operations.tasks.filter((task) => REVIEW_STATUSES.has(task.status)).length,
    unassignedTaskCount: operations.tasks.filter((task) => !isClosed(task) && task.assignmentIds.length === 0).length,
  }));
}
