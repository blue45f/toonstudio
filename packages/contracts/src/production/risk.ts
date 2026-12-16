import { stableProductionFingerprint } from "./procurement";
import { ACTIVE_RISK_STATUSES, HOUR_MS, automaticRiskId, collectProjectCandidates, collectTaskCandidates, confidenceRank, createDefaultProductionRiskPolicy, fingerprintFor, isOccurredSignal, productionRiskSeverity, severityRank, signalId, type ProductionRiskEvaluation, type ProductionRiskSummary, type SignalCandidate } from "./risk-signals";
import { forecastProductionSchedule } from "./schedule-forecast";

import type { ProductionProjectAggregate, ProductionRisk, ProductionRiskAssessment, ProductionRiskPolicy, ProductionRiskResponse, ProductionRiskResponseStatus, ProductionRiskSignal, ProductionRiskStatus } from "./types";

export { createDefaultProductionRiskPolicy, productionRiskPriorityScore, productionRiskSeverity } from "./risk-signals";
export type { ProductionRiskEvaluation, ProductionRiskSummary } from "./risk-signals";

function mergeSignals(
  aggregate: ProductionProjectAggregate,
  candidates: readonly SignalCandidate[],
  now: Date,
): readonly ProductionRiskSignal[] {
  const nowIso = now.toISOString();
  const previous = new Map((aggregate.riskSignals ?? []).map((signal) => [signal.fingerprint, signal]));
  const detected = new Set<string>();
  const signals = candidates.map((candidate): ProductionRiskSignal => {
    const fingerprint = fingerprintFor(aggregate, candidate);
    detected.add(fingerprint);
    const prior = previous.get(fingerprint);
    const severity = productionRiskSeverity(candidate.priorityScore);
    const suppression = severity === "critical"
      ? null
      : prior?.suppression
        && (!prior.suppression.expiresAt || Date.parse(prior.suppression.expiresAt) > now.getTime())
        ? prior.suppression
        : null;
    return Object.freeze({
      id: prior?.id ?? signalId(fingerprint),
      projectId: aggregate.projectId,
      fingerprint,
      ruleKey: candidate.ruleKey,
      scope: candidate.scope,
      sourceEntityType: candidate.sourceEntityType,
      sourceEntityId: candidate.sourceEntityId,
      category: candidate.category,
      severity,
      priorityScore: candidate.priorityScore,
      confidence: candidate.confidence,
      title: candidate.title,
      summary: candidate.summary,
      evidence: Object.freeze([...candidate.evidence]),
      affectedTaskIds: Object.freeze([...new Set(candidate.affectedTaskIds)]),
      affectedEpisodeIds: Object.freeze([...new Set(candidate.affectedEpisodeIds)]),
      affectedMilestoneIds: Object.freeze([...new Set(candidate.affectedMilestoneIds)]),
      linkedRiskId: prior?.linkedRiskId ?? null,
      state: suppression ? "suppressed" : "active",
      firstDetectedAt: prior?.firstDetectedAt ?? nowIso,
      lastDetectedAt: nowIso,
      clearedAt: null,
      suppression,
    });
  });

  for (const prior of previous.values()) {
    if (detected.has(prior.fingerprint)) continue;
    signals.push(Object.freeze({
      ...prior,
      state: "cleared",
      clearedAt: prior.clearedAt ?? nowIso,
    }));
  }
  return Object.freeze(signals.sort((left, right) =>
    severityRank(right.severity) - severityRank(left.severity)
    || right.priorityScore - left.priorityScore
    || right.lastDetectedAt.localeCompare(left.lastDetectedAt)));
}

function signalProbability(signal: ProductionRiskSignal): 1 | 2 | 3 | 4 | 5 {
  if (signal.ruleKey.endsWith("overdue") || signal.ruleKey === "preflight.blocker") return 5;
  if (signal.severity === "critical") return 5;
  if (signal.severity === "high") return 4;
  if (signal.severity === "warning") return 3;
  return 2;
}

function signalImpact(signal: ProductionRiskSignal): 1 | 2 | 3 | 4 | 5 {
  if (signal.category === "contract" || signal.category === "platform") return 5;
  if (signal.affectedEpisodeIds.length > 0 || signal.affectedTaskIds.length > 2) return 4;
  if (signal.severity === "critical") return 5;
  return signal.severity === "high" ? 4 : 3;
}

function riskFromSignal(
  aggregate: ProductionProjectAggregate,
  signal: ProductionRiskSignal,
  existing: ProductionRisk | null,
  now: Date,
): ProductionRisk {
  const probability = signalProbability(signal);
  const impact = signalImpact(signal);
  const task = aggregate.tasks.find((entry) => entry.id === signal.sourceEntityId) ?? null;
  const forecastDueAt = signal.evidence.find((entry) => entry.key === "forecast-due-at")?.value;
  const variance = signal.evidence.find((entry) => entry.key === "slack-hours")?.value;
  const occurred = signal.ruleKey === "task.overdue" || signal.ruleKey === "milestone.overdue";
  const priorSignal = existing
    ? aggregate.riskSignals.find((entry) => existing.signalIds.includes(entry.id)) ?? null
    : null;
  const escalated = priorSignal
    ? severityRank(signal.severity) > severityRank(priorSignal.severity)
    : false;
  const reappeared = priorSignal?.state === "cleared";
  let nextStatus: ProductionRiskStatus;
  if (!existing) {
    nextStatus = occurred ? "occurred" : "open";
  } else if (occurred) {
    nextStatus = "occurred";
  } else if (
    ["resolved", "dismissed", "closed"].includes(existing.status)
    && (reappeared || escalated || signal.severity === "critical")
  ) {
    nextStatus = "open";
  } else {
    nextStatus = existing.status;
  }
  const nowIso = now.toISOString();
  const responseDueAt = existing?.responseDueAt
    ?? existing?.dueAt
    ?? new Date(now.getTime() + 24 * HOUR_MS).toISOString();
  return Object.freeze({
    id: existing?.id ?? automaticRiskId(signal),
    projectId: aggregate.projectId,
    revision: existing?.revision ?? 1,
    scope: signal.scope,
    category: signal.category,
    source: "automatic",
    signalIds: Object.freeze([...new Set([...(existing?.signalIds ?? []), signal.id])]),
    title: signal.title,
    description: signal.summary,
    probability,
    impact,
    exposureScore: probability * impact,
    severity: signal.severity,
    priorityScore: signal.priorityScore,
    ownerAssignmentId: existing?.ownerAssignmentId ?? task?.assignmentIds[0] ?? null,
    causeCodes: Object.freeze([signal.ruleKey]),
    earlySignals: Object.freeze(signal.evidence.map((entry) => `${entry.label}: ${String(entry.value ?? "미정")}`)),
    mitigation: existing?.mitigation ?? "원인을 확인하고 담당자·일정·범위 중 하나 이상을 조정해요.",
    contingency: existing?.contingency ?? "해결되지 않으면 작업 분할·외주 전환·게시 일정 변경을 검토해요.",
    trigger: signal.summary,
    affectedTaskIds: signal.affectedTaskIds,
    affectedEpisodeIds: signal.affectedEpisodeIds,
    affectedMilestoneIds: signal.affectedMilestoneIds,
    baselineDueAt: task?.baselineDueAt ?? task?.dueAt ?? existing?.baselineDueAt ?? null,
    forecastDueAt: typeof forecastDueAt === "string" ? forecastDueAt : existing?.forecastDueAt ?? null,
    varianceHours: typeof variance === "number" ? Math.max(0, -variance) : existing?.varianceHours ?? null,
    status: nextStatus,
    dueAt: responseDueAt,
    responseDueAt,
    nextReviewAt: existing?.nextReviewAt ?? new Date(now.getTime() + 24 * HOUR_MS).toISOString(),
    acceptedReason: existing?.acceptedReason ?? null,
    dismissedReason: existing?.dismissedReason ?? null,
    resolutionSummary: existing?.resolutionSummary ?? null,
    detectedAt: existing?.detectedAt ?? signal.firstDetectedAt,
    lastEvaluatedAt: nowIso,
    occurredAt: existing?.occurredAt ?? (occurred ? nowIso : null),
    resolvedAt: existing?.resolvedAt ?? null,
    closedAt: existing?.closedAt ?? null,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  });
}

function riskFromSignals(
  aggregate: ProductionProjectAggregate,
  signals: readonly ProductionRiskSignal[],
  existing: ProductionRisk | null,
  now: Date,
): ProductionRisk {
  const ordered = signals.slice().sort((left, right) =>
    Number(isOccurredSignal(right)) - Number(isOccurredSignal(left))
    || severityRank(right.severity) - severityRank(left.severity)
    || right.priorityScore - left.priorityScore
    || confidenceRank(right.confidence) - confidenceRank(left.confidence));
  const primary = ordered[0];
  if (!primary) throw new Error("Automatic risk requires at least one active signal.");
  const base = riskFromSignal(aggregate, primary, existing, now);
  const previousSignals = new Map(aggregate.riskSignals.map((signal) => [signal.id, signal]));
  const reappeared = ordered.some((signal) => previousSignals.get(signal.id)?.state === "cleared");
  const escalated = ordered.some((signal) => {
    const previous = previousSignals.get(signal.id);
    return previous ? severityRank(signal.severity) > severityRank(previous.severity) : false;
  });
  const occurred = ordered.some(isOccurredSignal);
  let status = base.status;
  if (occurred) status = "occurred";
  else if (existing?.status === "resolved") status = "open";
  else if (
    existing
    && ["dismissed", "closed"].includes(existing.status)
    && (reappeared || escalated || ordered.some((signal) => signal.severity === "critical"))
  ) status = "open";

  const probability = Math.max(...ordered.map(signalProbability)) as 1 | 2 | 3 | 4 | 5;
  const impact = Math.max(...ordered.map(signalImpact)) as 1 | 2 | 3 | 4 | 5;
  const forecastDueAt = ordered
    .map((signal) => signal.evidence.find((entry) => entry.key === "forecast-due-at")?.value)
    .find((value): value is string => typeof value === "string") ?? base.forecastDueAt;
  const delayHours = ordered.flatMap((signal) => signal.evidence
    .filter((entry) => entry.key === "slack-hours" && typeof entry.value === "number" && entry.value < 0)
    .map((entry) => Math.abs(entry.value as number)));
  const nowIso = now.toISOString();
  return Object.freeze({
    ...base,
    signalIds: Object.freeze([...new Set([...(existing?.signalIds ?? []), ...ordered.map((signal) => signal.id)])]),
    title: primary.title,
    description: [...new Set(ordered.map((signal) => signal.summary))].join(" · "),
    probability,
    impact,
    exposureScore: probability * impact,
    severity: primary.severity,
    priorityScore: Math.max(...ordered.map((signal) => signal.priorityScore)),
    causeCodes: Object.freeze([...new Set(ordered.map((signal) => signal.ruleKey))]),
    earlySignals: Object.freeze([...new Set(ordered.flatMap((signal) => signal.evidence
      .map((entry) => `${entry.label}: ${String(entry.value ?? "미정")}`)))]),
    trigger: [...new Set(ordered.map((signal) => signal.summary))].join(" · "),
    affectedTaskIds: Object.freeze([...new Set(ordered.flatMap((signal) => signal.affectedTaskIds))]),
    affectedEpisodeIds: Object.freeze([...new Set(ordered.flatMap((signal) => signal.affectedEpisodeIds))]),
    affectedMilestoneIds: Object.freeze([...new Set(ordered.flatMap((signal) => signal.affectedMilestoneIds))]),
    forecastDueAt,
    varianceHours: delayHours.length > 0 ? Math.max(...delayHours) : base.varianceHours,
    status,
    occurredAt: existing?.occurredAt ?? (occurred ? nowIso : null),
    resolvedAt: status === "open" && existing?.status === "resolved" ? null : base.resolvedAt,
    closedAt: status === "open" && existing?.status === "closed" ? null : base.closedAt,
  });
}

function synchronizeAutomaticRisks(
  aggregate: ProductionProjectAggregate,
  signals: readonly ProductionRiskSignal[],
  policy: ProductionRiskPolicy,
  now: Date,
): readonly ProductionRisk[] {
  const threshold = severityRank(policy.autoOpenSeverity);
  const automatic = new Map(aggregate.risks
    .filter((risk) => risk.source === "automatic")
    .map((risk) => [risk.id, risk]));
  const manual = aggregate.risks.filter((risk) => risk.source !== "automatic");
  const grouped = new Map<string, ProductionRiskSignal[]>();
  for (const signal of signals) {
    if (signal.state === "cleared") continue;
    const id = automaticRiskId(signal);
    const values = grouped.get(id) ?? [];
    values.push(signal);
    grouped.set(id, values);
  }

  const touchedRiskIds = new Set<string>();
  const generated: ProductionRisk[] = [];
  for (const [rootRiskId, groupSignals] of grouped) {
    const linkedCurrent = [...automatic.values()].find((risk) =>
      groupSignals.some((signal) => risk.signalIds.includes(signal.id))) ?? null;
    const current = automatic.get(rootRiskId) ?? linkedCurrent;
    const effectiveRiskId = current?.id ?? rootRiskId;
    const activeSignals = groupSignals.filter((signal) => signal.state === "active");
    if (activeSignals.length === 0) {
      if (current) {
        touchedRiskIds.add(effectiveRiskId);
        generated.push(current);
      }
      continue;
    }
    const crossesOpenThreshold = activeSignals.some((signal) =>
      severityRank(signal.severity) >= threshold);
    const crossesConfidenceThreshold = activeSignals.some((signal) =>
      confidenceRank(signal.confidence) >= confidenceRank(policy.autoOpenMinimumConfidence ?? "medium")
      || signal.severity === "critical"
      || isOccurredSignal(signal));
    if (!current && (!crossesOpenThreshold || !crossesConfidenceThreshold)) continue;

    const oldestDetectedAt = Math.min(...activeSignals.map((signal) => {
      const value = Date.parse(signal.firstDetectedAt);
      return Number.isFinite(value) ? value : now.getTime();
    }));
    const stableForHours = Math.max(0, (now.getTime() - oldestDetectedAt) / HOUR_MS);
    const canOpenImmediately = activeSignals.some((signal) =>
      signal.confidence === "high"
      || signal.severity === "critical"
      || isOccurredSignal(signal));
    if (!current && !canOpenImmediately && stableForHours < (policy.autoOpenStableHours ?? 2)) continue;

    touchedRiskIds.add(effectiveRiskId);
    generated.push(riskFromSignals(aggregate, activeSignals, current, now));
  }

  const resolved = [...automatic.values()]
    .filter((risk) => !touchedRiskIds.has(risk.id))
    .map((risk): ProductionRisk => {
      if (!ACTIVE_RISK_STATUSES.has(risk.status) || risk.status === "occurred") return risk;
      const relatedSignals = signals.filter((signal) => risk.signalIds.includes(signal.id));
      const stableSinceClear = relatedSignals.length > 0 && relatedSignals.every((signal) => {
        if (signal.state !== "cleared" || !signal.clearedAt) return false;
        const clearedAt = Date.parse(signal.clearedAt);
        return Number.isFinite(clearedAt)
          && now.getTime() - clearedAt >= policy.autoResolveStableHours * HOUR_MS;
      });
      if (!stableSinceClear) return risk;
      const nowIso = now.toISOString();
      return Object.freeze({
        ...risk,
        status: "resolved",
        resolutionSummary: risk.resolutionSummary ?? "자동 감지 조건이 안정화 기간 동안 다시 나타나지 않았어요.",
        resolvedAt: nowIso,
        lastEvaluatedAt: nowIso,
        updatedAt: nowIso,
      });
    });

  const byId = new Map<string, ProductionRisk>();
  for (const risk of [...manual, ...generated, ...resolved]) byId.set(risk.id, risk);
  return Object.freeze([...byId.values()].sort((left, right) =>
    severityRank(right.severity) - severityRank(left.severity)
    || right.priorityScore - left.priorityScore
    || right.updatedAt.localeCompare(left.updatedAt)));
}

function buildAssessments(
  projectId: string,
  risks: readonly ProductionRisk[],
  signals: readonly ProductionRiskSignal[],
  now: Date,
): readonly ProductionRiskAssessment[] {
  const signalsById = new Map(signals.map((signal) => [signal.id, signal]));
  return Object.freeze(risks
    .filter((risk) => ACTIVE_RISK_STATUSES.has(risk.status))
    .map((risk): ProductionRiskAssessment => {
      const digest = stableProductionFingerprint({
        riskId: risk.id,
        revision: risk.revision,
        evaluatedAt: now.toISOString(),
      }).replace("fnv1a64:", "");
      return Object.freeze({
        id: `risk-assessment:${digest}`,
        projectId,
        riskId: risk.id,
        signalIds: risk.signalIds,
        probability: risk.probability,
        impact: risk.impact,
        exposureScore: risk.exposureScore,
        priorityScore: risk.priorityScore,
        confidence: risk.source === "manual"
          ? "medium"
          : risk.signalIds
            .map((signalIdValue) => signalsById.get(signalIdValue))
            .filter((signal): signal is ProductionRiskSignal => Boolean(signal))
            .sort((left, right) => right.priorityScore - left.priorityScore)[0]?.confidence ?? "medium",
        rationale: Object.freeze([
          `가능성 ${risk.probability} × 영향도 ${risk.impact}`,
          `운영 우선순위 ${risk.priorityScore}`,
          ...risk.causeCodes.map((code) => `원인 ${code}`),
        ]),
        assessedAt: now.toISOString(),
      });
    }));
}

export function evaluateProductionRisks(
  aggregate: ProductionProjectAggregate,
  now = new Date(),
): ProductionRiskEvaluation {
  const policy = aggregate.riskPolicy ?? createDefaultProductionRiskPolicy(aggregate.projectId, aggregate.createdAt);
  const schedule = forecastProductionSchedule(aggregate, now);
  const candidates = [
    ...collectTaskCandidates(aggregate, schedule, policy, now),
    ...collectProjectCandidates(aggregate, schedule, policy, now),
  ];
  const mergedSignals = mergeSignals(aggregate, candidates, now);
  const risks = synchronizeAutomaticRisks(aggregate, mergedSignals, policy, now);
  const linkedRiskBySignalId = new Map<string, string>();
  for (const risk of risks) {
    for (const signalIdValue of risk.signalIds) linkedRiskBySignalId.set(signalIdValue, risk.id);
  }
  const signals = Object.freeze(mergedSignals.map((signal) => Object.freeze({
    ...signal,
    linkedRiskId: linkedRiskBySignalId.get(signal.id) ?? signal.linkedRiskId,
  })));
  const assessments = buildAssessments(aggregate.projectId, risks, signals, now);
  const activeSignalIds = new Set(
    signals.filter((signal) => signal.state === "active").map((signal) => signal.id),
  );
  const activeRisks = risks.filter((risk) =>
    ACTIVE_RISK_STATUSES.has(risk.status)
    && (risk.source === "manual" || risk.signalIds.some((signalIdValue) => activeSignalIds.has(signalIdValue))));
  const affectedEpisodes = new Set(activeRisks.flatMap((risk) => risk.affectedEpisodeIds));
  const summary: ProductionRiskSummary = Object.freeze({
    critical: activeRisks.filter((risk) => risk.severity === "critical").length,
    high: activeRisks.filter((risk) => risk.severity === "high").length,
    warning: activeRisks.filter((risk) => risk.severity === "warning").length,
    actualOverdue: signals.filter((signal) => signal.state === "active" && signal.ruleKey.endsWith("overdue")).length,
    forecastSlip: signals.filter((signal) => signal.state === "active" && signal.ruleKey === "task.forecast-slip").length,
    blocked: signals.filter((signal) => signal.state === "active" && signal.ruleKey === "task.blocked-age").length,
    affectedEpisodeCount: affectedEpisodes.size,
  });
  return Object.freeze({
    schedule,
    signals,
    risks,
    assessments,
    summary,
    evaluatedAt: now.toISOString(),
  });
}

const RISK_TRANSITIONS: Readonly<Record<ProductionRiskStatus, readonly ProductionRiskStatus[]>> = Object.freeze({
  open: ["monitoring", "mitigating", "occurred", "accepted", "dismissed", "resolved"],
  monitoring: ["mitigating", "occurred", "accepted", "dismissed", "resolved"],
  mitigating: ["monitoring", "occurred", "accepted", "resolved"],
  occurred: ["mitigating", "accepted", "resolved"],
  accepted: ["occurred", "resolved", "closed"],
  resolved: ["open", "monitoring", "closed"],
  dismissed: ["open", "closed"],
  closed: ["open"],
});

export function transitionProductionRisk(
  risk: ProductionRisk,
  target: ProductionRiskStatus,
  input: { readonly reason: string; readonly at: string },
): ProductionRisk {
  if (risk.status !== target && !RISK_TRANSITIONS[risk.status].includes(target)) {
    throw new Error(`Illegal production risk transition: ${risk.status} -> ${target}`);
  }
  if (["accepted", "dismissed", "resolved", "closed"].includes(target) && !input.reason.trim()) {
    throw new Error(`Production risk transition to ${target} requires a reason.`);
  }
  return Object.freeze({
    ...risk,
    revision: risk.revision + 1,
    status: target,
    acceptedReason: target === "accepted" ? input.reason.trim() : risk.acceptedReason,
    dismissedReason: target === "dismissed" ? input.reason.trim() : risk.dismissedReason,
    resolutionSummary: target === "resolved" || target === "closed" ? input.reason.trim() : risk.resolutionSummary,
    occurredAt: target === "occurred" ? risk.occurredAt ?? input.at : risk.occurredAt,
    resolvedAt: target === "resolved" ? input.at : target === "open" ? null : risk.resolvedAt,
    closedAt: target === "closed" ? input.at : target === "open" ? null : risk.closedAt,
    updatedAt: input.at,
    lastEvaluatedAt: input.at,
  });
}

const RISK_RESPONSE_TRANSITIONS: Readonly<Record<ProductionRiskResponseStatus, readonly ProductionRiskResponseStatus[]>> = Object.freeze({
  proposed: ["approved", "cancelled"],
  approved: ["in-progress", "cancelled"],
  "in-progress": ["completed", "cancelled"],
  completed: [],
  cancelled: ["proposed"],
});

export function transitionProductionRiskResponse(
  response: ProductionRiskResponse,
  target: ProductionRiskResponseStatus,
  input: {
    readonly at: string;
    readonly actualEffect?: string | null;
    readonly reason?: string | null;
  },
): ProductionRiskResponse {
  if (response.status === target) return response;
  if (!RISK_RESPONSE_TRANSITIONS[response.status].includes(target)) {
    throw new Error(`Illegal production risk response transition: ${response.status} -> ${target}`);
  }
  const actualEffect = input.actualEffect?.trim() || null;
  const reason = input.reason?.trim() || null;
  if (target === "completed" && !actualEffect) {
    throw new Error("Completed production risk response requires an actual effect.");
  }
  if (target === "cancelled" && !reason) {
    throw new Error("Cancelled production risk response requires a reason.");
  }
  return Object.freeze({
    ...response,
    revision: (response.revision ?? 0) + 1,
    status: target,
    actualEffect: target === "completed"
      ? actualEffect
      : target === "proposed" ? null : response.actualEffect,
    cancellationReason: target === "cancelled"
      ? reason
      : target === "proposed" ? null : response.cancellationReason ?? null,
    approvedAt: target === "approved"
      ? response.approvedAt ?? input.at
      : target === "proposed" ? null : response.approvedAt ?? null,
    startedAt: target === "in-progress"
      ? response.startedAt ?? input.at
      : target === "proposed" ? null : response.startedAt ?? null,
    completedAt: target === "completed"
      ? input.at
      : target === "proposed" ? null : response.completedAt,
    cancelledAt: target === "cancelled"
      ? input.at
      : target === "proposed" ? null : response.cancelledAt ?? null,
    updatedAt: input.at,
  });
}
