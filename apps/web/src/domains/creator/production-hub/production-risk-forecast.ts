/**
 * Risk signal types, task duration/capacity forecasting, and scoring helpers for production
 * risk intelligence.
 */

import type {
  ProductionProjectAggregate,
  ProductionRisk,
  ProductionTask,
  ProductionTaskStatus,
  ScopeRef,
} from "@toonstudio/contracts/production";
import type { ProductionOperationsOverview } from "./production-episode-operations";
import { roundProductionMetric } from "./production-model-primitives";

export const DAY_MS = 86_400_000;
export const CLOSED_STATUSES = new Set<ProductionTaskStatus>([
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
const STATUS_PROGRESS: Readonly<Record<ProductionTaskStatus, number>> = Object.freeze({
  draft: 0,
  "needs-input": 0.05,
  ready: 0.1,
  "in-progress": 0.5,
  "internal-review": 0.82,
  "external-review": 0.88,
  "changes-requested": 0.62,
  "conditionally-approved": 0.92,
  approved: 1,
  done: 1,
  blocked: 0.1,
  paused: 0.25,
  cancelled: 1,
  "out-of-scope": 1,
});

export type ProductionRiskSignalKind =
  | "blocker"
  | "deadline-overrun"
  | "dependency-chain"
  | "capacity"
  | "uncertainty"
  | "review-bottleneck"
  | "revision-gap"
  | "release-buffer"
  | "registered";

export type ProductionRiskSignalSeverity = "critical" | "high" | "medium" | "low";
export type ProductionRiskSignalConfidence = "high" | "medium" | "low";
export type ProductionRiskSignalSource = "derived" | "registered";

export interface ProductionRiskWorkloadEntry {
  readonly assignment: { readonly id: string };
  readonly name: string;
  readonly capacityHours: number;
  readonly remainingHours: number;
  readonly loadPercent: number;
}

export interface ProductionRiskSignal {
  readonly id: string;
  readonly source: ProductionRiskSignalSource;
  readonly kind: ProductionRiskSignalKind;
  readonly severity: ProductionRiskSignalSeverity;
  readonly score: number;
  readonly confidence: ProductionRiskSignalConfidence;
  readonly title: string;
  readonly summary: string;
  readonly causes: readonly string[];
  readonly impact: string;
  readonly mitigations: readonly string[];
  readonly href: string;
  readonly scope: ScopeRef;
  readonly taskId: string | null;
  readonly episodeId: string | null;
  readonly assignmentId: string | null;
  readonly ownerAssignmentId: string | null;
  readonly dueAt: string | null;
  readonly projectedDelayDays: number | null;
  readonly probability: 1 | 2 | 3 | 4 | 5;
  readonly impactLevel: 1 | 2 | 3 | 4 | 5;
  readonly category: ProductionRisk["category"];
  readonly registrationRiskId: string;
  readonly existingRiskId: string | null;
}

export interface ProductionRiskIntelligence {
  readonly signals: readonly ProductionRiskSignal[];
  readonly criticalCount: number;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly derivedCount: number;
  readonly registeredCount: number;
  readonly predictedOverrunTaskCount: number;
  readonly dependencyBottleneckCount: number;
  readonly capacityRiskCount: number;
  readonly revisionGapCount: number;
  readonly registrationReadyCount: number;
}

export interface TaskForecast {
  readonly task: ProductionTask;
  readonly ownDurationDays: number;
  readonly dependencyFinishDays: number;
  readonly finishDays: number;
  readonly dueDays: number | null;
  readonly slackDays: number | null;
  readonly projectedDelayDays: number | null;
  readonly unresolvedDependencies: readonly ProductionTask[];
  readonly dependencyCycle: boolean;
  readonly dailyCapacityHours: number;
  readonly remainingHours: number;
}

export interface RiskDerivationInput {
  readonly now?: Date;
  readonly workload?: readonly ProductionRiskWorkloadEntry[];
  readonly operations?: ProductionOperationsOverview;
  /** 신호 문구 번역자. 미지정 시 한국어 원문을 쓴다. */
  readonly translate?: ProductionRiskIntelligenceTranslate;
}

/**
 * 모델 문구 번역자. 컴포넌트/훅이 `useT()` 기반 번역자를 주입하면 사전 키로 해소하고,
 * 주입이 없으면 한국어 원문(폴백)을 그대로 돌려줘 기존 호출부·테스트와 동일하게 동작한다.
 */
export type ProductionRiskIntelligenceTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

export const defaultTranslate: ProductionRiskIntelligenceTranslate = (_key, fallback, values) =>
  !values
    ? fallback
    : fallback.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
        Object.hasOwn(values, token) ? String(values[token]) : placeholder,
      );

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function parseTimestamp(value: string | null): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function statusLabel(status: ProductionTaskStatus): string {
  return {
    draft: "초안",
    "needs-input": "입력 필요",
    ready: "시작 가능",
    "in-progress": "진행 중",
    "internal-review": "내부 검수",
    "external-review": "외부 검수",
    "changes-requested": "수정 요청",
    "conditionally-approved": "조건부 승인",
    approved: "승인",
    done: "완료",
    blocked: "막힘",
    paused: "일시 중지",
    cancelled: "취소",
    "out-of-scope": "범위 밖",
  }[status];
}

export function severityForScore(score: number): ProductionRiskSignalSeverity {
  if (score >= 85) return "critical";
  if (score >= 68) return "high";
  if (score >= 48) return "medium";
  return "low";
}

export function probabilityForScore(score: number): 1 | 2 | 3 | 4 | 5 {
  if (score >= 85) return 5;
  if (score >= 68) return 4;
  if (score >= 48) return 3;
  if (score >= 28) return 2;
  return 1;
}

export function impactForDelay(
  delayDays: number | null,
  severity: ProductionRiskSignalSeverity,
): 1 | 2 | 3 | 4 | 5 {
  if ((delayDays ?? 0) >= 4 || severity === "critical") return 5;
  if ((delayDays ?? 0) >= 2 || severity === "high") return 4;
  if ((delayDays ?? 0) >= 1 || severity === "medium") return 3;
  return 2;
}

function safeToken(value: string): string {
  const token = value
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 96);
  return token || "signal";
}

export function predictiveRiskRecordId(signalId: string): string {
  return `risk-predictive-${safeToken(signalId)}`;
}

export function taskLikelyHours(task: ProductionTask): number {
  return task.estimateHours?.likely
    ?? task.estimateHours?.optimistic
    ?? task.estimateHours?.pessimistic
    ?? 0;
}

function taskRemainingHours(task: ProductionTask): number {
  const likely = taskLikelyHours(task);
  if (likely <= 0) return 0;
  return roundProductionMetric(likely * (1 - STATUS_PROGRESS[task.status]));
}

function statusDelayDays(status: ProductionTaskStatus): number {
  if (status === "blocked") return 2;
  if (status === "needs-input") return 1.5;
  if (status === "changes-requested") return 1;
  if (status === "paused") return 1;
  return 0;
}

export function estimateDailyCapacity(
  task: ProductionTask,
  workloadByAssignment: ReadonlyMap<string, ProductionRiskWorkloadEntry>,
): number {
  if (task.assignmentIds.length === 0) return 0;
  const likelyShare = taskLikelyHours(task) / Math.max(1, task.assignmentIds.length);
  return roundProductionMetric(task.assignmentIds.reduce((sum, assignmentId) => {
    const workload = workloadByAssignment.get(assignmentId);
    if (!workload) return sum + 4;
    const workingDays = Math.max(1, workload.capacityHours / 8);
    const otherHours = Math.max(0, workload.remainingHours - likelyShare);
    const freeHours = Math.max(0, workload.capacityHours - otherHours);
    const daily = clamp(freeHours / workingDays, 0.5, 8);
    return sum + daily;
  }, 0));
}

export function forecastTasks(
  aggregate: ProductionProjectAggregate,
  now: Date,
  workload: readonly ProductionRiskWorkloadEntry[],
): ReadonlyMap<string, TaskForecast> {
  const taskById = new Map(aggregate.tasks.map((task) => [task.id, task] as const));
  const workloadByAssignment = new Map(workload.map((entry) => [entry.assignment.id, entry] as const));
  const cache = new Map<string, TaskForecast>();
  const nowMs = now.getTime();

  const visit = (task: ProductionTask, visiting: ReadonlySet<string>): TaskForecast => {
    const cached = cache.get(task.id);
    if (cached) return cached;
    const dependencyCycle = visiting.has(task.id);
    const nextVisiting = new Set(visiting);
    nextVisiting.add(task.id);
    const unresolvedDependencies = task.dependencyTaskIds
      .map((dependencyId) => taskById.get(dependencyId))
      .filter((dependency): dependency is ProductionTask => Boolean(dependency && !CLOSED_STATUSES.has(dependency.status)));
    const dependencyForecasts = dependencyCycle
      ? []
      : unresolvedDependencies.map((dependency) => visit(dependency, nextVisiting));
    const dependencyFinishDays = dependencyCycle
      ? 3
      : dependencyForecasts.reduce((maximum, dependency) => Math.max(maximum, dependency.finishDays), 0);
    const remainingHours = taskRemainingHours(task);
    const dailyCapacityHours = estimateDailyCapacity(task, workloadByAssignment);
    const baseDuration = remainingHours > 0
      ? remainingHours / Math.max(0.5, dailyCapacityHours)
      : REVIEW_STATUSES.has(task.status) ? 0.5 : 0.25;
    const ownershipPenalty = task.assignmentIds.length === 0 ? 4 : 0;
    const ownDurationDays = CLOSED_STATUSES.has(task.status)
      ? 0
      : roundProductionMetric(Math.max(0.25, baseDuration) + statusDelayDays(task.status) + ownershipPenalty);
    const finishDays = roundProductionMetric(dependencyFinishDays + ownDurationDays);
    const dueTimestamp = parseTimestamp(task.dueAt);
    const dueDays = dueTimestamp === null ? null : roundProductionMetric((dueTimestamp - nowMs) / DAY_MS, 2);
    const slackDays = dueDays === null ? null : roundProductionMetric(dueDays - finishDays);
    const projectedDelayDays = slackDays === null || slackDays >= 0 ? 0 : Math.ceil(Math.abs(slackDays));
    const forecast: TaskForecast = {
      task,
      ownDurationDays,
      dependencyFinishDays,
      finishDays,
      dueDays,
      slackDays,
      projectedDelayDays,
      unresolvedDependencies,
      dependencyCycle,
      dailyCapacityHours,
      remainingHours,
    };
    cache.set(task.id, forecast);
    return forecast;
  };

  for (const task of aggregate.tasks) visit(task, new Set());
  return cache;
}

export function signalHref(
  projectId: string,
  kind: ProductionRiskSignalKind,
  episodeId: string | null,
): string {
  const base = `/production/projects/${encodeURIComponent(projectId)}`;
  if (kind === "review-bottleneck" || kind === "revision-gap") return `${base}/review`;
  if (kind === "registered") return `${base}/planning`;
  if (kind === "release-buffer") return `${base}/episodes`;
  if (episodeId) return `${base}/schedule?episode=${encodeURIComponent(episodeId)}`;
  return `${base}/schedule`;
}

export function confidenceForTask(task: ProductionTask): ProductionRiskSignalConfidence {
  if (task.estimateHours && task.dueAt && task.assignmentIds.length > 0) return "high";
  if (task.dueAt || task.estimateHours) return "medium";
  return "low";
}

export function signal(input: Omit<ProductionRiskSignal,
  "severity" | "probability" | "impactLevel" | "registrationRiskId" | "existingRiskId"
> & {
  readonly aggregate: ProductionProjectAggregate;
  readonly existingRiskId?: string | null;
}): ProductionRiskSignal {
  const score = clamp(Math.round(input.score), 0, 100);
  const severity = severityForScore(score);
  const { aggregate, existingRiskId: suppliedExistingRiskId, ...base } = input;
  const registrationRiskId = predictiveRiskRecordId(input.id);
  const existingRiskId = suppliedExistingRiskId
    ?? aggregate.risks.find((risk) => risk.id === registrationRiskId)?.id
    ?? null;
  return {
    ...base,
    score,
    severity,
    probability: probabilityForScore(score),
    impactLevel: impactForDelay(input.projectedDelayDays, severity),
    registrationRiskId,
    existingRiskId,
  };
}

export function ownerForTask(task: ProductionTask): string | null {
  return task.assignmentIds[0] ?? null;
}

export function dueUrgency(dueDays: number | null): number {
  if (dueDays === null) return 0;
  if (dueDays < 0) return 22;
  if (dueDays <= 1) return 16;
  if (dueDays <= 3) return 10;
  if (dueDays <= 7) return 4;
  return 0;
}

export function signalSort(left: ProductionRiskSignal, right: ProductionRiskSignal): number {
  const severityOrder: Readonly<Record<ProductionRiskSignalSeverity, number>> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  const severity = severityOrder[left.severity] - severityOrder[right.severity];
  if (severity !== 0) return severity;
  if (left.score !== right.score) return right.score - left.score;
  const leftDue = parseTimestamp(left.dueAt) ?? Number.MAX_SAFE_INTEGER;
  const rightDue = parseTimestamp(right.dueAt) ?? Number.MAX_SAFE_INTEGER;
  if (leftDue !== rightDue) return leftDue - rightDue;
  return left.title.localeCompare(right.title, "ko-KR");
}
