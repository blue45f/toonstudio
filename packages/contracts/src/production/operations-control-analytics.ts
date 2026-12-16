import { CLOSED_TASK_STATUSES, DAY_MS, REVIEW_TASK_STATUSES, deriveCriticalPathSchedule, evaluateReleaseReadiness, isIsoDate, taskExpectedHours, unique, type AutomationRuleMatch, type ProductionOperationsRecord } from "./operations-control-schedule";

import type { ProductionAutomationCondition, ProductionAutomationRule, ProductionProjectAggregate, ProductionTask } from "./types";

export interface ProductionProcessFlowMetric {
  readonly processKey: string;
  readonly openTaskCount: number;
  readonly completedTaskCount: number;
  readonly remainingHours: number;
  readonly uncertaintyHours: number;
  readonly blockedCount: number;
  readonly overdueCount: number;
  readonly reviewCount: number;
  readonly bottleneckScore: number;
}

export interface ProductionFlowAnalytics {
  readonly generatedAt: string;
  readonly totalTaskCount: number;
  readonly completedTaskCount: number;
  readonly openTaskCount: number;
  readonly completionPercent: number;
  readonly remainingHours: number;
  readonly blockedCount: number;
  readonly overdueCount: number;
  readonly reviewCount: number;
  readonly unassignedCount: number;
  readonly activeRiskCount: number;
  readonly averageReleaseReadiness: number | null;
  readonly processes: readonly ProductionProcessFlowMetric[];
}

export interface ProductionCurrencyForecast {
  readonly currency: string;
  readonly contractedMinor: number;
  readonly approvedChangeMinor: number;
  readonly forecastMinor: number;
  readonly milestoneMinor: number;
  readonly invoicedMinor: number;
  readonly verifiedPaidMinor: number;
  readonly pendingPaymentMinor: number;
  readonly outstandingMinor: number;
  readonly overdueInvoiceCount: number;
}

export interface ProductionFinancialForecast {
  readonly generatedAt: string;
  readonly currencies: readonly ProductionCurrencyForecast[];
  readonly activeAgreementCount: number;
  readonly openDisputeCount: number;
  readonly warnings: readonly string[];
}

export function deriveProductionFlowAnalytics(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
): ProductionFlowAnalytics {
  const groups = new Map<string, {
    openTaskCount: number;
    completedTaskCount: number;
    remainingHours: number;
    uncertaintyHours: number;
    blockedCount: number;
    overdueCount: number;
    reviewCount: number;
  }>();
  let completedTaskCount = 0;
  let remainingHours = 0;
  let blockedCount = 0;
  let overdueCount = 0;
  let reviewCount = 0;
  let unassignedCount = 0;
  for (const task of aggregate.tasks) {
    const completed = task.status === "approved" || task.status === "done";
    const open = !CLOSED_TASK_STATUSES.has(task.status);
    const group = groups.get(task.processKey) ?? {
      openTaskCount: 0,
      completedTaskCount: 0,
      remainingHours: 0,
      uncertaintyHours: 0,
      blockedCount: 0,
      overdueCount: 0,
      reviewCount: 0,
    };
    if (completed) {
      completedTaskCount += 1;
      group.completedTaskCount += 1;
    }
    if (open) {
      const expected = taskExpectedHours(task);
      const uncertainty = task.estimateHours
        ? Math.max(0, task.estimateHours.pessimistic - task.estimateHours.optimistic)
        : 0;
      const blocked = task.status === "blocked" || task.status === "needs-input";
      const overdue = Boolean(task.dueAt && Date.parse(task.dueAt) < now.getTime());
      const review = REVIEW_TASK_STATUSES.has(task.status);
      group.openTaskCount += 1;
      group.remainingHours += expected;
      group.uncertaintyHours += uncertainty;
      group.blockedCount += Number(blocked);
      group.overdueCount += Number(overdue);
      group.reviewCount += Number(review);
      remainingHours += expected;
      blockedCount += Number(blocked);
      overdueCount += Number(overdue);
      reviewCount += Number(review);
      unassignedCount += Number(task.assignmentIds.length === 0);
    }
    groups.set(task.processKey, group);
  }
  const processes = [...groups.entries()].map(([processKey, metric]) => Object.freeze({
    processKey,
    openTaskCount: metric.openTaskCount,
    completedTaskCount: metric.completedTaskCount,
    remainingHours: Math.round(metric.remainingHours * 10) / 10,
    uncertaintyHours: Math.round(metric.uncertaintyHours * 10) / 10,
    blockedCount: metric.blockedCount,
    overdueCount: metric.overdueCount,
    reviewCount: metric.reviewCount,
    bottleneckScore: Math.round((
      metric.remainingHours
      + metric.uncertaintyHours * 0.25
      + metric.blockedCount * 16
      + metric.overdueCount * 12
      + metric.reviewCount * 4
    ) * 10) / 10,
  })).sort((left, right) => right.bottleneckScore - left.bottleneckScore || left.processKey.localeCompare(right.processKey));
  const releaseEvaluations = (aggregate.releasePlans ?? []).map((plan) => evaluateReleaseReadiness(aggregate, plan));
  const averageReleaseReadiness = releaseEvaluations.length > 0
    ? Math.round(releaseEvaluations.reduce((sum, entry) => sum + entry.score, 0) / releaseEvaluations.length)
    : null;
  const totalTaskCount = aggregate.tasks.length;
  return Object.freeze({
    generatedAt: now.toISOString(),
    totalTaskCount,
    completedTaskCount,
    openTaskCount: aggregate.tasks.filter((task) => !CLOSED_TASK_STATUSES.has(task.status)).length,
    completionPercent: totalTaskCount > 0 ? Math.round((completedTaskCount / totalTaskCount) * 100) : 100,
    remainingHours: Math.round(remainingHours * 10) / 10,
    blockedCount,
    overdueCount,
    reviewCount,
    unassignedCount,
    activeRiskCount: aggregate.risks.filter((risk) => risk.status === "open" || risk.status === "mitigating").length,
    averageReleaseReadiness,
    processes: Object.freeze(processes),
  });
}

export function deriveProductionFinancialForecast(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
): ProductionFinancialForecast {
  const currencies = new Map<string, {
    contractedMinor: number;
    approvedChangeMinor: number;
    milestoneMinor: number;
    invoicedMinor: number;
    verifiedPaidMinor: number;
    pendingPaymentMinor: number;
    overdueInvoiceCount: number;
  }>();
  const ensure = (currency: string) => {
    const key = currency.toUpperCase();
    const current = currencies.get(key) ?? {
      contractedMinor: 0,
      approvedChangeMinor: 0,
      milestoneMinor: 0,
      invoicedMinor: 0,
      verifiedPaidMinor: 0,
      pendingPaymentMinor: 0,
      overdueInvoiceCount: 0,
    };
    currencies.set(key, current);
    return current;
  };
  for (const agreement of aggregate.agreements ?? []) {
    if (["terminated", "superseded"].includes(agreement.status)) continue;
    ensure(agreement.currency).contractedMinor += agreement.totalAmountMinor;
  }
  for (const order of aggregate.changeOrders ?? []) {
    if (!["approved", "implemented"].includes(order.status)) continue;
    ensure(order.currency).approvedChangeMinor += order.amountDeltaMinor;
  }
  for (const milestone of aggregate.contractMilestones ?? []) {
    if (milestone.status === "cancelled") continue;
    ensure(milestone.currency).milestoneMinor += milestone.amountMinor;
  }
  for (const invoice of aggregate.invoices ?? []) {
    if (invoice.status === "void") continue;
    const current = ensure(invoice.currency);
    current.invoicedMinor += invoice.amountMinor;
    if (
      invoice.dueAt
      && Date.parse(invoice.dueAt) < now.getTime()
      && !["settled", "void"].includes(invoice.status)
    ) current.overdueInvoiceCount += 1;
  }
  for (const payment of aggregate.paymentRecords ?? []) {
    const current = ensure(payment.currency);
    if (payment.status === "verified-paid") current.verifiedPaidMinor += payment.amountMinor;
    if (payment.status === "recorded-pending-verification") current.pendingPaymentMinor += payment.amountMinor;
    if (payment.status === "refunded") current.verifiedPaidMinor -= payment.amountMinor;
  }
  const forecasts = [...currencies.entries()].map(([currency, value]) => Object.freeze({
    currency,
    contractedMinor: value.contractedMinor,
    approvedChangeMinor: value.approvedChangeMinor,
    forecastMinor: value.contractedMinor + value.approvedChangeMinor,
    milestoneMinor: value.milestoneMinor,
    invoicedMinor: value.invoicedMinor,
    verifiedPaidMinor: value.verifiedPaidMinor,
    pendingPaymentMinor: value.pendingPaymentMinor,
    outstandingMinor: Math.max(0, value.invoicedMinor - value.verifiedPaidMinor),
    overdueInvoiceCount: value.overdueInvoiceCount,
  })).sort((left, right) => left.currency.localeCompare(right.currency));
  const openDisputeCount = (aggregate.disputes ?? []).filter((dispute) => !["resolved", "closed"].includes(dispute.status)).length;
  const warnings: string[] = [];
  if (forecasts.length > 1) warnings.push("여러 통화가 사용 중이므로 환율 변환 없이 통화별로 분리해 표시해요.");
  if (forecasts.some((entry) => entry.overdueInvoiceCount > 0)) warnings.push("지급 기한을 넘긴 청구서가 있어요.");
  if (forecasts.some((entry) => entry.pendingPaymentMinor > 0)) warnings.push("외부 지급 증빙 검증이 필요한 기록이 있어요.");
  if (openDisputeCount > 0) warnings.push(`열린 분쟁 ${openDisputeCount}건이 비용 확정에 영향을 줄 수 있어요.`);
  return Object.freeze({
    generatedAt: now.toISOString(),
    currencies: Object.freeze(forecasts),
    activeAgreementCount: (aggregate.agreements ?? []).filter((agreement) => ["signed", "active"].includes(agreement.status)).length,
    openDisputeCount,
    warnings: Object.freeze(warnings),
  });
}

function compareCondition(actual: string | number, condition: ProductionAutomationCondition): boolean {
  switch (condition.operator) {
    case "equals": return actual === condition.value;
    case "not-equals": return actual !== condition.value;
    case "contains": return String(actual).includes(String(condition.value));
    case "gte": return Number(actual) >= Number(condition.value);
    case "lte": return Number(actual) <= Number(condition.value);
  }
}

export function evaluateAutomationRule(
  aggregate: ProductionProjectAggregate,
  rule: ProductionAutomationRule,
  now = new Date(),
): readonly AutomationRuleMatch[] {
  if (!rule.enabled) return Object.freeze([]);
  const matches: AutomationRuleMatch[] = [];
  const evaluateTask = (task: ProductionTask): readonly string[] | null => {
    const daysToDue = task.dueAt ? Math.ceil((Date.parse(task.dueAt) - now.getTime()) / DAY_MS) : 9999;
    const values: Record<ProductionAutomationCondition["field"], string | number> = {
      "task-status": task.status,
      "process-key": task.processKey,
      "days-to-due": daysToDue,
      "episode-state": aggregate.episodes.find((episode) => episode.episodeId === task.scope.id)?.state ?? "",
      "load-percent": 0,
      "release-status": "",
    };
    const explanations: string[] = [];
    for (const condition of rule.conditions) {
      const actual = values[condition.field];
      if (!compareCondition(actual, condition)) return null;
      explanations.push(`${condition.field} ${condition.operator} ${condition.value}`);
    }
    return Object.freeze(explanations);
  };
  if (["task-status-changed", "due-soon", "due-passed", "review-opened", "manual"].includes(rule.trigger)) {
    for (const task of aggregate.tasks) {
      if (rule.trigger === "due-soon" && (!task.dueAt || Date.parse(task.dueAt) < now.getTime())) continue;
      if (rule.trigger === "due-passed" && (!task.dueAt || Date.parse(task.dueAt) >= now.getTime())) continue;
      if (rule.trigger === "review-opened" && !REVIEW_TASK_STATUSES.has(task.status)) continue;
      const explanation = evaluateTask(task);
      if (explanation) matches.push({ ruleId: rule.id, sourceType: "task", sourceId: task.id, explanation });
    }
  }
  if (rule.trigger === "release-preflight-failed") {
    for (const plan of aggregate.releasePlans ?? []) {
      const readiness = evaluateReleaseReadiness(aggregate, plan);
      if (!readiness.ready) {
        matches.push({
          ruleId: rule.id,
          sourceType: "release",
          sourceId: plan.id,
          explanation: Object.freeze([...readiness.blockers, ...readiness.missingCheckKeys]),
        });
      }
    }
  }
  if (rule.trigger === "capacity-exceeded") {
    const schedule = deriveCriticalPathSchedule(aggregate, now);
    if (schedule.marginHours !== null && schedule.marginHours < 0) {
      matches.push({
        ruleId: rule.id,
        sourceType: "project",
        sourceId: aggregate.projectId,
        explanation: Object.freeze([`예상 완료가 게시 목표보다 ${Math.ceil(Math.abs(schedule.marginHours) / 24)}일 늦어요.`]),
      });
    }
  }
  return Object.freeze(matches);
}

export function validateProductionOperationsRecord(
  aggregate: ProductionProjectAggregate,
  record: ProductionOperationsRecord,
): readonly string[] {
  const issues: string[] = [];
  if (record.value.projectId !== aggregate.projectId) issues.push("operations-project-mismatch");
  switch (record.kind) {
    case "resource-calendar": {
      const value = record.value;
      if (!aggregate.assignments.some((entry) => entry.id === value.assignmentId)) issues.push("calendar-assignment-missing");
      if (value.weeklyHours <= 0 || value.weeklyHours > 168) issues.push("calendar-weekly-hours-invalid");
      if (value.dailyHours <= 0 || value.dailyHours > 24) issues.push("calendar-daily-hours-invalid");
      if (!unique(value.workingWeekdays) || value.workingWeekdays.some((day) => day < 0 || day > 6)) issues.push("calendar-weekdays-invalid");
      for (const exception of value.exceptions) {
        if (!isIsoDate(exception.startsAt) || !isIsoDate(exception.endsAt) || Date.parse(exception.endsAt) <= Date.parse(exception.startsAt)) {
          issues.push(`calendar-exception-invalid:${exception.id}`);
        }
      }
      break;
    }
    case "schedule-baseline": {
      const value = record.value;
      if (!aggregate.assignments.some((entry) => entry.id === value.createdByAssignmentId)) issues.push("baseline-creator-missing");
      if (value.items.some((item) => !aggregate.tasks.some((task) => task.id === item.taskId))) issues.push("baseline-task-missing");
      break;
    }
    case "release-plan": {
      const value = record.value;
      if (!aggregate.episodes.some((entry) => entry.episodeId === value.episodeId)) issues.push("release-episode-missing");
      if (!unique(value.requiredCheckKeys) || !unique(value.passedCheckKeys)) issues.push("release-checks-duplicate");
      if (value.status === "scheduled" && (!value.scheduledAt || !evaluateReleaseReadiness(aggregate, value).ready)) {
        issues.push("release-not-ready-for-schedule");
      }
      break;
    }
    case "external-review-access": {
      const value = record.value;
      if (!value.permissions.includes("view")) issues.push("external-review-view-required");
      if (!value.tokenDigest.startsWith("sha256:")) issues.push("external-review-token-digest-invalid");
      if (!isIsoDate(value.expiresAt) || Date.parse(value.expiresAt) <= Date.now()) issues.push("external-review-expiry-invalid");
      if (!aggregate.assignments.some((entry) => entry.id === value.createdByAssignmentId)) issues.push("external-review-creator-missing");
      if (value.submissionIds.some((id) => !aggregate.submissions.some((submission) => submission.id === id))) issues.push("external-review-submission-missing");
      break;
    }
    case "automation-rule": {
      const value = record.value;
      if (!value.name.trim()) issues.push("automation-name-missing");
      if (value.actions.length === 0) issues.push("automation-actions-missing");
      if (!aggregate.assignments.some((entry) => entry.id === value.createdByAssignmentId)) issues.push("automation-creator-missing");
      break;
    }
    case "notification-policy": {
      const value = record.value;
      if (!aggregate.assignments.some((entry) => entry.id === value.assignmentId && entry.status === "active")) issues.push("notification-policy-assignment-missing");
      if ((aggregate.notificationPolicies ?? []).some((entry) => entry.assignmentId === value.assignmentId && entry.id !== value.id)) issues.push("notification-policy-assignment-duplicate");
      if (value.channels.length === 0 || !unique(value.channels)) issues.push("notification-policy-channels-invalid");
      if ((value.quietHoursStart === null) !== (value.quietHoursEnd === null)) issues.push("notification-policy-quiet-hours-incomplete");
      if (value.timezone !== undefined) {
        try { if (!value.timezone.trim()) throw new Error("empty-zone"); new Intl.DateTimeFormat("en", { timeZone: value.timezone }); }
        catch { issues.push("notification-policy-timezone-invalid"); }
      }
      break;
    }
    case "notification": {
      const value = record.value;
      if (value.assignmentId && !aggregate.assignments.some((entry) => entry.id === value.assignmentId)) issues.push("notification-assignment-missing");
      break;
    }
    case "saved-view": {
      const value = record.value;
      if (!value.name.trim()) issues.push("saved-view-name-missing");
      if (value.ownerAssignmentId && !aggregate.assignments.some((entry) => entry.id === value.ownerAssignmentId)) issues.push("saved-view-owner-missing");
      if (!unique(value.columns) || !unique(value.dashboardWidgets)) issues.push("saved-view-duplicate-layout-item");
      break;
    }
  }
  return Object.freeze(issues);
}
