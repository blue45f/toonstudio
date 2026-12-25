import {
  inferProductionTaskDepartment,
  productionDepartment,
  type ProductionDepartmentKey,
  type ProductionProjectAggregate,
  type ProductionRisk,
  type ProductionTask,
} from "@toonstudio/contracts/production";
import "./production-hub-i18n";
import {
  deriveProductionOperationsOverview,
  type EpisodeDeadlineHealth,
} from "./production-episode-operations";
import {
  deriveProductionRiskIntelligence,
  type ProductionRiskIntelligence,
  type ProductionRiskSignal,
} from "./production-risk-intelligence";
import { productionScopeEpisodeId } from "./production-scope-episode";
import {
  LENS_DEPARTMENTS,
  MANAGEMENT_PHASES,
  REVIEW_STATUSES,
  assignmentName,
  clamp,
  defaultTranslate,
  deriveAssignmentRecommendations,
  deriveAssignmentWorkload,
  deriveManagementEpisodeRows,
  isClosed,
  type AssignmentRecommendation,
  type AssignmentWorkload,
  type EpisodePhaseCell,
  type ManagementAction,
  type ManagementActionKind,
  type ManagementEpisodeRow,
  type ManagementHealth,
  type ManagementPhaseStatus,
  type ManagementSeverity,
  type ProductionManagementLens,
  type ProductionManagementOverview,
  type ProductionManagementTranslate,
} from "./production-management-workload";

export {
  MANAGEMENT_PHASES,
  deriveAssignmentRecommendations,
  deriveAssignmentWorkload,
  deriveManagementEpisodeRows,
};
export type {
  AssignmentRecommendation,
  AssignmentWorkload,
  EpisodePhaseCell,
  ManagementAction,
  ManagementActionKind,
  ManagementEpisodeRow,
  ManagementHealth,
  ManagementPhaseStatus,
  ManagementSeverity,
  ProductionManagementLens,
  ProductionManagementOverview,
  ProductionManagementTranslate,
};

function severityOrder(severity: ManagementSeverity): number {
  return { critical: 0, warning: 1, info: 2 }[severity];
}

function lensPriority(
  lens: ProductionManagementLens,
  departmentKey: ProductionDepartmentKey | null,
  kind: ManagementActionKind,
): number {
  if (kind === "blocker" || kind === "deadline") return 0;
  if (kind === "review" && lens !== "producer") return 1;
  if (departmentKey && LENS_DEPARTMENTS[lens].includes(departmentKey)) return 1;
  if (lens === "producer" && ["capacity", "release", "risk", "change", "assignment"].includes(kind)) return 1;
  return 2;
}

function actionDepartment(
  aggregate: ProductionProjectAggregate,
  task: ProductionTask,
): ProductionDepartmentKey {
  return inferProductionTaskDepartment(task, aggregate.assignments) ?? "production";
}

function healthFromScore(score: number): { health: ManagementHealth; label: string } {
  if (score >= 82) return { health: "stable", label: "안정" };
  if (score >= 64) return { health: "attention", label: "주의" };
  if (score >= 40) return { health: "risk", label: "위험" };
  return { health: "critical", label: "즉시 조치" };
}

function activeProductionRisk(
  aggregate: ProductionProjectAggregate,
  risk: ProductionRisk,
): boolean {
  if (!["open", "monitoring", "mitigating", "occurred"].includes(risk.status)) return false;
  if (risk.source === "manual" || risk.signalIds.length === 0) return true;
  return risk.signalIds.some((signalId) =>
    aggregate.riskSignals.some((signal) => signal.id === signalId && signal.state === "active"));
}

function activeChangeRequest(status: string): boolean {
  return !["implemented", "closed", "rejected", "cancelled"].includes(status);
}

function predictiveActionKind(signal: ProductionRiskSignal): ManagementActionKind {
  if (signal.kind === "deadline-overrun" || signal.kind === "dependency-chain") return "deadline";
  if (signal.kind === "release-buffer") return "release";
  if (signal.kind === "review-bottleneck" || signal.kind === "revision-gap") return "review";
  if (signal.kind === "capacity") return "capacity";
  return "risk";
}

function predictiveActionSeverity(signal: ProductionRiskSignal): ManagementSeverity {
  if (signal.severity === "critical") return "critical";
  if (signal.severity === "high" || signal.severity === "medium") return "warning";
  return "info";
}

function buildActions(input: {
  readonly aggregate: ProductionProjectAggregate;
  readonly lens: ProductionManagementLens;
  readonly now: Date;
  readonly episodeRows: readonly ManagementEpisodeRow[];
  readonly workload: readonly AssignmentWorkload[];
  readonly assignmentRecommendations: readonly AssignmentRecommendation[];
  readonly riskIntelligence: ProductionRiskIntelligence;
  readonly translate?: ProductionManagementTranslate;
}): readonly ManagementAction[] {
  const { aggregate, lens, now, episodeRows, workload, assignmentRecommendations, riskIntelligence } = input;
  const translate = input.translate ?? defaultTranslate;
  const nowMs = now.getTime();
  const projectBase = `/production/projects/${encodeURIComponent(aggregate.projectId)}`;
  const actions: ManagementAction[] = [];
  const recommendationByTaskId = new Map(
    assignmentRecommendations.map((recommendation) => [recommendation.task.id, recommendation]),
  );

  for (const thread of aggregate.clarifications.filter((entry) => entry.blocking && (entry.status === "open" || entry.status === "answered"))) {
    const episodeId = thread.scope.kind === "episode"
      ? thread.scope.id
      : thread.scope.ancestors.find((entry) => entry.kind === "episode")?.id ?? null;
    actions.push({
      id: `clarification:${thread.id}`,
      kind: "blocker",
      severity: "critical",
      title: thread.question,
      detail: `차단 질문 · 답변 담당 ${assignmentName(aggregate, aggregate.assignments.find((entry) => entry.id === thread.answerOwnerAssignmentId))}`,
      actionLabel: "결정 기록",
      href: episodeId ? `${projectBase}/episodes/${encodeURIComponent(episodeId)}` : `${projectBase}/handoff`,
      dueAt: thread.dueAt,
      sourceId: thread.id,
      episodeId,
      departmentKey: "story",
      lensPriority: lensPriority(lens, "story", "blocker"),
    });
  }

  for (const task of aggregate.tasks.filter((entry) => !isClosed(entry))) {
    const departmentKey = actionDepartment(aggregate, task);
    const episodeId = productionScopeEpisodeId(task.scope);
    const dueAtMs = task.dueAt ? Date.parse(task.dueAt) : Number.NaN;
    const overdue = Number.isFinite(dueAtMs) && dueAtMs < nowMs;
    if (task.status === "blocked" || task.status === "needs-input") {
      actions.push({
        id: `blocked-task:${task.id}`,
        kind: "blocker",
        severity: "critical",
        title: task.title,
        detail: `${productionDepartment(departmentKey).label} · ${task.status === "blocked" ? "차단됨" : "입력 자료 필요"}`,
        actionLabel: "차단 해소",
        href: `${projectBase}/production`,
        dueAt: task.dueAt,
        sourceId: task.id,
        episodeId,
        departmentKey,
        lensPriority: lensPriority(lens, departmentKey, "blocker"),
      });
    } else if (overdue) {
      actions.push({
        id: `overdue-task:${task.id}`,
        kind: "deadline",
        severity: "critical",
        title: task.title,
        detail: `${productionDepartment(departmentKey).label} · 마감 경과`,
        actionLabel: "일정 조정",
        href: `${projectBase}/schedule`,
        dueAt: task.dueAt,
        sourceId: task.id,
        episodeId,
        departmentKey,
        lensPriority: lensPriority(lens, departmentKey, "deadline"),
      });
    } else if (REVIEW_STATUSES.has(task.status)) {
      actions.push({
        id: `review-task:${task.id}`,
        kind: "review",
        severity: task.status === "changes-requested" ? "warning" : "info",
        title: task.title,
        detail: `${productionDepartment(departmentKey).label} · ${task.status === "changes-requested" ? "수정 요청" : "검수 대기"}`,
        actionLabel: "검수 열기",
        href: `${projectBase}/review`,
        dueAt: task.dueAt,
        sourceId: task.id,
        episodeId,
        departmentKey,
        lensPriority: lensPriority(lens, departmentKey, "review"),
      });
    }

    if (task.assignmentIds.length === 0) {
      const recommendation = recommendationByTaskId.get(task.id);
      actions.push({
        id: `unassigned-task:${task.id}`,
        kind: "assignment",
        severity: "warning",
        title: task.title,
        detail: recommendation
          ? `${productionDepartment(departmentKey).label} · ${recommendation.candidateName} 추천 · 예상 ${recommendation.projectedLoadPercent}%`
          : translate("productionHub.management.unassignedNoCandidate", "{department} · 책임자 미배정 · 적합 후보 없음", { department: productionDepartment(departmentKey).label }),
        actionLabel: recommendation ? "담당자 추천 확인" : "담당 역할 보강",
        href: recommendation ? `${projectBase}/overview#assignment-recommendations` : `${projectBase}/settings`,
        dueAt: task.dueAt,
        sourceId: task.id,
        episodeId,
        departmentKey,
        lensPriority: lensPriority(lens, departmentKey, "assignment"),
      });
    }
  }

  for (const row of episodeRows) {
    if (row.operations.health === "critical" || row.operations.health === "risk" || row.operations.health === "unplanned") {
      const severity: ManagementSeverity = row.operations.health === "critical" ? "critical" : "warning";
      actions.push({
        id: `episode:${row.operations.episode.episodeId}`,
        kind: row.operations.health === "unplanned" ? "release" : "deadline",
        severity,
        title: `${row.operations.title} ${row.operations.health === "unplanned" ? "게시 마감 설정 필요" : "마감 위험"}`,
        detail: row.operations.healthReasons.join(" · "),
        actionLabel: row.operations.health === "unplanned" ? "게시일 설정" : "회차 일정 열기",
        href: `${projectBase}/episodes`,
        dueAt: row.operations.releaseAt,
        sourceId: row.operations.episode.episodeId,
        episodeId: row.operations.episode.episodeId,
        departmentKey: "production",
        lensPriority: lensPriority(lens, "production", row.operations.health === "unplanned" ? "release" : "deadline"),
      });
    }
  }

  for (const entry of workload.filter((item) => item.health === "overloaded")) {
    actions.push({
      id: `capacity:${entry.assignment.id}`,
      kind: "capacity",
      severity: "warning",
      title: `${entry.name} 작업량 ${entry.loadPercent}%`,
      detail: `${entry.remainingHours}h / 기본 가용 ${entry.capacityHours}h · 차단 ${entry.blockedCount}건`,
      actionLabel: "업무량 조정",
      href: `${projectBase}/schedule`,
      dueAt: null,
      sourceId: entry.assignment.id,
      episodeId: null,
      departmentKey: null,
      lensPriority: lensPriority(lens, null, "capacity"),
    });
  }

  for (const risk of aggregate.risks.filter((entry) => activeProductionRisk(aggregate, entry))) {
    const score = risk.probability * risk.impact;
    if (score < 9) continue;
    const episodeId = risk.scope.kind === "episode"
      ? risk.scope.id
      : risk.scope.ancestors.find((entry) => entry.kind === "episode")?.id ?? null;
    actions.push({
      id: `risk:${risk.id}`,
      kind: "risk",
      severity: score >= 15 ? "critical" : "warning",
      title: risk.title,
      detail: `위험 P${risk.probability} × I${risk.impact} · ${risk.mitigation}`,
      actionLabel: "대응 확인",
      href: `${projectBase}/risks?risk=${encodeURIComponent(risk.id)}`,
      dueAt: risk.responseDueAt ?? risk.dueAt,
      sourceId: risk.id,
      episodeId,
      departmentKey: null,
      lensPriority: lensPriority(lens, null, "risk"),
    });
  }

  for (const request of aggregate.changeRequests.filter((entry) => activeChangeRequest(entry.status))) {
    actions.push({
      id: `change:${request.id}`,
      kind: "change",
      severity: request.stage === "post-publish" ? "critical" : "warning",
      title: request.reason,
      detail: `${request.stage} · 영향 분석 또는 승인 필요`,
      actionLabel: "변경 영향 확인",
      href: `${projectBase}/review`,
      dueAt: null,
      sourceId: request.id,
      episodeId: request.episodeId,
      departmentKey: "editorial",
      lensPriority: lensPriority(lens, "editorial", "change"),
    });
  }

  for (const signal of riskIntelligence.signals.filter((entry) =>
    entry.source === "derived"
    && (entry.severity === "critical" || entry.severity === "high")
    && entry.kind !== "blocker"
    && entry.kind !== "capacity")) {
    const kind = predictiveActionKind(signal);
    if (signal.taskId && actions.some((action) =>
      action.sourceId === signal.taskId
      && (action.kind === kind || (kind === "deadline" && action.kind === "blocker")))) continue;
    const task = signal.taskId
      ? aggregate.tasks.find((entry) => entry.id === signal.taskId)
      : undefined;
    const departmentKey = task ? actionDepartment(aggregate, task) : null;
    actions.push({
      id: `predictive:${signal.id}`,
      kind,
      severity: predictiveActionSeverity(signal),
      title: signal.title,
      detail: `${signal.summary} · ${signal.impact}`,
      actionLabel: signal.existingRiskId ? "위험 목록 확인" : "예측 근거 확인",
      href: signal.existingRiskId ? `${projectBase}/planning` : `${projectBase}/overview#predictive-risk-intelligence`,
      dueAt: signal.dueAt,
      sourceId: signal.taskId ?? signal.id,
      episodeId: signal.episodeId,
      departmentKey,
      lensPriority: lensPriority(lens, departmentKey, kind),
    });
  }

  return actions
    .sort((left, right) => {
      const severity = severityOrder(left.severity) - severityOrder(right.severity);
      if (severity !== 0) return severity;
      if (left.lensPriority !== right.lensPriority) return left.lensPriority - right.lensPriority;
      const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.MAX_SAFE_INTEGER;
      const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.MAX_SAFE_INTEGER;
      if (leftDue !== rightDue) return leftDue - rightDue;
      return left.title.localeCompare(right.title, "ko-KR");
    })
    .slice(0, 20);
}

export function deriveProductionManagementOverview(
  aggregate: ProductionProjectAggregate,
  input: {
    readonly now?: Date;
    readonly roleLens?: ProductionManagementLens;
    /** 개요 문구 번역자. 미지정 시 한국어 원문을 쓴다. */
    readonly translate?: ProductionManagementTranslate;
  } = {},
): ProductionManagementOverview {
  const now = input.now ?? new Date();
  const roleLens = input.roleLens ?? "producer";
  const translate = input.translate ?? defaultTranslate;
  const operations = deriveProductionOperationsOverview(aggregate, now);
  const episodeRows = deriveManagementEpisodeRows(operations.rows);
  const workload = deriveAssignmentWorkload(aggregate, now);
  const assignmentRecommendations = deriveAssignmentRecommendations(aggregate, now, workload, translate);
  const riskIntelligence = deriveProductionRiskIntelligence(aggregate, {
    now,
    workload,
    operations,
    translate,
  });
  const nowMs = now.getTime();
  const openTasks = aggregate.tasks.filter((task) => !isClosed(task));
  const recommendedTaskIds = new Set(assignmentRecommendations.map((entry) => entry.task.id));
  const uncoveredUnassignedTaskCount = openTasks.filter((task) =>
    task.assignmentIds.length === 0 && !recommendedTaskIds.has(task.id)).length;
  const blockedTaskCount = openTasks.filter((task) => task.status === "blocked" || task.status === "needs-input").length;
  const overdueTaskCount = openTasks.filter((task) => Boolean(task.dueAt && Date.parse(task.dueAt) < nowMs)).length;
  const reviewTaskCount = openTasks.filter((task) => REVIEW_STATUSES.has(task.status)).length;
  const unassignedTaskCount = openTasks.filter((task) => task.assignmentIds.length === 0).length;
  const blockingQuestionCount = aggregate.clarifications.filter((entry) => entry.blocking && (entry.status === "open" || entry.status === "answered")).length;
  const overloadedAssignmentCount = workload.filter((entry) => entry.health === "overloaded").length;
  const activeRiskCount = aggregate.risks.filter((entry) => activeProductionRisk(aggregate, entry)).length;
  const activeChangeRequestCount = aggregate.changeRequests.filter((entry) => activeChangeRequest(entry.status)).length;

  const penalties = [
    Math.min(42, operations.criticalCount * 14),
    Math.min(21, operations.riskCount * 7),
    Math.min(15, operations.unplannedCount * 5),
    Math.min(20, overdueTaskCount * 5),
    Math.min(24, blockedTaskCount * 6),
    Math.min(24, blockingQuestionCount * 8),
    Math.min(12, unassignedTaskCount * 4),
    Math.min(12, reviewTaskCount * 2),
    Math.min(18, overloadedAssignmentCount * 6),
    Math.min(12, activeChangeRequestCount * 4),
    Math.min(18, riskIntelligence.predictedOverrunTaskCount * 4),
    Math.min(10, riskIntelligence.revisionGapCount * 2),
  ];
  const healthScore = clamp(100 - penalties.reduce((sum, value) => sum + value, 0), 0, 100);
  const health = healthFromScore(healthScore);
  const healthReasons: string[] = [];
  if (operations.criticalCount > 0) healthReasons.push(`즉시 조치 회차 ${operations.criticalCount}개`);
  if (overdueTaskCount > 0) healthReasons.push(`기한 초과 업무 ${overdueTaskCount}개`);
  if (blockedTaskCount > 0) healthReasons.push(`차단·입력 대기 업무 ${blockedTaskCount}개`);
  if (blockingQuestionCount > 0) healthReasons.push(`제작 차단 질문 ${blockingQuestionCount}개`);
  if (overloadedAssignmentCount > 0) healthReasons.push(`기본 가용량 초과 ${overloadedAssignmentCount}명`);
  if (uncoveredUnassignedTaskCount > 0) healthReasons.push(translate("productionHub.management.noAssignableMember", "배정 가능 인력 없음 {count}개", { count: uncoveredUnassignedTaskCount }));
  if (reviewTaskCount > 0) healthReasons.push(`검수·수정 대기 ${reviewTaskCount}개`);
  if (operations.unplannedCount > 0) healthReasons.push(`게시 마감 미설정 ${operations.unplannedCount}개`);
  if (riskIntelligence.predictedOverrunTaskCount > 0) healthReasons.push(`예측 마감 초과 ${riskIntelligence.predictedOverrunTaskCount}개`);
  if (riskIntelligence.dependencyBottleneckCount > 0) healthReasons.push(`의존성 병목 ${riskIntelligence.dependencyBottleneckCount}개`);
  if (riskIntelligence.revisionGapCount > 0) healthReasons.push(`Revision 연결 누락 ${riskIntelligence.revisionGapCount}개`);
  if (healthReasons.length === 0) healthReasons.push(translate("productionHub.management.healthy", "지금은 차단, 지연, 과부하가 없어요."));

  return {
    healthScore,
    health: health.health,
    healthLabel: health.label,
    healthReasons,
    operations,
    riskIntelligence,
    actions: buildActions({
      aggregate,
      lens: roleLens,
      now,
      episodeRows,
      workload,
      assignmentRecommendations,
      riskIntelligence,
      translate,
    }),
    episodeRows,
    workload,
    assignmentRecommendations,
    uncoveredUnassignedTaskCount,
    blockedTaskCount,
    overdueTaskCount,
    reviewTaskCount,
    unassignedTaskCount,
    blockingQuestionCount,
    overloadedAssignmentCount,
    activeRiskCount,
    activeChangeRequestCount,
  };
}

export function episodeHealthLabel(health: EpisodeDeadlineHealth): string {
  return {
    published: "게시 완료",
    critical: "즉시 조치",
    risk: "일정 주의",
    healthy: "정상",
    unplanned: "마감 미정",
  }[health];
}
