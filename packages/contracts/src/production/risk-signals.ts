import { stableProductionFingerprint } from "./procurement";
import {
  hoursSince,
  hoursUntil,
  type ProductionScheduleForecast,
  type ProductionTaskForecast,
} from "./schedule-forecast";

import type {
  ProductionProjectAggregate,
  ProductionRisk,
  ProductionRiskAssessment,
  ProductionRiskCategory,
  ProductionRiskConfidence,
  ProductionRiskEvidence,
  ProductionRiskPolicy,
  ProductionRiskSeverity,
  ProductionRiskSignal,
  ProductionRiskStatus,
  ProductionTask,
  ScopeRef,
} from "./types";

export const HOUR_MS = 3_600_000;
export const ACTIVE_RISK_STATUSES = new Set<ProductionRiskStatus>([
  "open",
  "monitoring",
  "mitigating",
  "occurred",
]);
const CLOSED_TASK_STATUSES = new Set(["approved", "done", "cancelled", "out-of-scope"]);

export interface ProductionRiskSummary {
  readonly critical: number;
  readonly high: number;
  readonly warning: number;
  readonly actualOverdue: number;
  readonly forecastSlip: number;
  readonly blocked: number;
  readonly affectedEpisodeCount: number;
}

export interface ProductionRiskEvaluation {
  readonly schedule: ProductionScheduleForecast;
  readonly signals: readonly ProductionRiskSignal[];
  readonly risks: readonly ProductionRisk[];
  readonly assessments: readonly ProductionRiskAssessment[];
  readonly summary: ProductionRiskSummary;
  readonly evaluatedAt: string;
}

export function createDefaultProductionRiskPolicy(
  projectId: string,
  at: string,
): ProductionRiskPolicy {
  return Object.freeze({
    id: `risk-policy:${projectId}`,
    projectId,
    timezone: "Asia/Seoul",
    workdayEndLocal: "18:00",
    dueSoonHours: 72,
    blockedWarningHours: 24,
    blockedCriticalHours: 48,
    capacityWarningPercent: 85,
    capacityCriticalPercent: 100,
    defaultReviewSlaHours: 24,
    minimumReadyBufferEpisodes: 2,
    autoOpenSeverity: "high",
    notificationCooldownHours: 24,
    autoOpenStableHours: 2,
    thresholdHysteresisPercent: 10,
    autoResolveStableHours: 24,
    autoOpenMinimumConfidence: "medium",
    revision: 1,
    updatedAt: at,
  });
}

export function severityRank(severity: ProductionRiskSeverity): number {
  return { watch: 0, warning: 1, high: 2, critical: 3 }[severity];
}

export function productionRiskSeverity(priorityScore: number): ProductionRiskSeverity {
  if (priorityScore >= 85) return "critical";
  if (priorityScore >= 70) return "high";
  if (priorityScore >= 30) return "warning";
  return "watch";
}

export function productionRiskPriorityScore(
  probability: 1 | 2 | 3 | 4 | 5,
  impact: 1 | 2 | 3 | 4 | 5,
): number {
  return Math.min(100, probability * impact * 4);
}

function episodeIdForScope(scope: ScopeRef): string | null {
  if (scope.kind === "episode") return scope.id;
  return scope.ancestors.find((entry) => entry.kind === "episode")?.id ?? null;
}

function taskEpisodeId(task: ProductionTask): string | null {
  return episodeIdForScope(task.scope);
}

export function signalId(fingerprint: string): string {
  return `risk-signal:${fingerprint.replace("fnv1a64:", "")}`.slice(0, 160);
}

function riskId(fingerprint: string): string {
  return `risk:auto:${fingerprint.replace("fnv1a64:", "")}`.slice(0, 160);
}

export function automaticRiskId(signal: ProductionRiskSignal): string {
  const groupKey = ["task.forecast-slip", "task.overdue", "capacity.due-gap"].includes(signal.ruleKey)
    ? "task.delivery-risk"
    : signal.ruleKey;
  if (groupKey === signal.ruleKey) return riskId(signal.fingerprint);
  return riskId(stableProductionFingerprint({
    projectId: signal.projectId,
    groupKey,
    sourceEntityType: signal.sourceEntityType,
    sourceEntityId: signal.sourceEntityId,
  }));
}

export function confidenceRank(confidence: ProductionRiskConfidence): number {
  return { low: 0, medium: 1, high: 2 }[confidence];
}

export function isOccurredSignal(signal: ProductionRiskSignal): boolean {
  return signal.ruleKey.endsWith("overdue") || signal.ruleKey === "preflight.blocker";
}

export interface SignalCandidate {
  readonly ruleKey: string;
  readonly scope: ScopeRef;
  readonly sourceEntityType: ProductionRiskSignal["sourceEntityType"];
  readonly sourceEntityId: string;
  readonly category: ProductionRiskCategory;
  readonly priorityScore: number;
  readonly confidence: ProductionRiskConfidence;
  readonly title: string;
  readonly summary: string;
  readonly evidence: readonly ProductionRiskEvidence[];
  readonly affectedTaskIds: readonly string[];
  readonly affectedEpisodeIds: readonly string[];
  readonly affectedMilestoneIds: readonly string[];
}

function evidence(input: {
  readonly key: string;
  readonly label: string;
  readonly value: string | number | boolean | null;
  readonly threshold?: string | number | null;
  readonly unit?: string | null;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly observedAt: string;
}): ProductionRiskEvidence {
  return Object.freeze({
    threshold: null,
    unit: null,
    ...input,
  });
}

export function fingerprintFor(
  aggregate: ProductionProjectAggregate,
  candidate: SignalCandidate,
): string {
  const baselineRevision = candidate.affectedTaskIds
    .map((taskId) => aggregate.tasks.find((task) => task.id === taskId)?.baselineDueAt ?? "none")
    .join("|");
  return stableProductionFingerprint({
    projectId: aggregate.projectId,
    ruleKey: candidate.ruleKey,
    sourceEntityType: candidate.sourceEntityType,
    sourceEntityId: candidate.sourceEntityId,
    affectedEpisodeIds: candidate.affectedEpisodeIds,
    baselineRevision,
  });
}

function forecastEvidence(
  task: ProductionTask,
  forecast: ProductionTaskForecast,
  observedAt: string,
): readonly ProductionRiskEvidence[] {
  return Object.freeze([
    evidence({ key: "remaining-hours", label: "남은 예상 공수", value: forecast.remainingHours, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
    evidence({ key: "forecast-due-at", label: "예상 완료", value: forecast.forecastDueAt, sourceType: "task", sourceId: task.id, observedAt }),
    evidence({ key: "committed-due-at", label: "현재 약속일", value: forecast.committedDueAt, sourceType: "task", sourceId: task.id, observedAt }),
    evidence({ key: "slack-hours", label: "일정 여유", value: forecast.slackHours, threshold: 0, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
  ]);
}

export function collectTaskCandidates(
  aggregate: ProductionProjectAggregate,
  schedule: ProductionScheduleForecast,
  policy: ProductionRiskPolicy,
  now: Date,
): SignalCandidate[] {
  const candidates: SignalCandidate[] = [];
  const nowMs = now.getTime();
  const observedAt = now.toISOString();
  for (const task of aggregate.tasks) {
    if (CLOSED_TASK_STATUSES.has(task.status)) continue;
    const forecast = schedule.byTaskId[task.id];
    if (!forecast) continue;
    const dueAtMs = task.dueAt ? Date.parse(task.dueAt) : Number.NaN;
    const episodeId = taskEpisodeId(task);
    const affectedEpisodeIds = episodeId ? [episodeId] : [];
    const downstreamBoost = Math.min(12, forecast.downstreamTaskIds.length * 3);
    const releaseBoost = task.processKey === "publication" ? 10 : 0;
    const dueInHours = hoursUntil(task.dueAt, now);

    const dataGaps = [
      !task.dueAt ? "마감일" : null,
      !task.estimateHours ? "3점 공수" : null,
      typeof task.progressPercent !== "number" ? "진행률" : null,
      typeof task.remainingEstimateHours !== "number" ? "잔여 공수" : null,
    ].filter((value): value is string => Boolean(value));
    if (
      dataGaps.length > 0
      && ["ready", "in-progress", "blocked", "needs-input", "internal-review", "external-review", "changes-requested"].includes(task.status)
      && (dueInHours === null || dueInHours <= 7 * 24)
    ) {
      candidates.push({
        ruleKey: "data.low-confidence",
        scope: task.scope,
        sourceEntityType: "task",
        sourceEntityId: task.id,
        category: "schedule",
        priorityScore: dueInHours !== null && dueInHours <= policy.dueSoonHours ? 28 : 18,
        confidence: "high",
        title: `${task.title} 예측 정보 보완 필요`,
        summary: `${dataGaps.join(" · ")} 정보가 없어 자동 예측 신뢰도가 낮아요.`,
        evidence: [
          evidence({ key: "missing-forecast-inputs", label: "누락 예측 정보", value: dataGaps.join(", "), threshold: 0, unit: "field", sourceType: "task", sourceId: task.id, observedAt }),
          evidence({ key: "forecast-confidence", label: "일정 예측 신뢰도", value: forecast.confidence, sourceType: "task", sourceId: task.id, observedAt }),
        ],
        affectedTaskIds: [task.id],
        affectedEpisodeIds,
        affectedMilestoneIds: [],
      });
    }

    if (Number.isFinite(dueAtMs) && dueAtMs < nowMs) {
      const overdueHours = Math.round((nowMs - dueAtMs) / HOUR_MS);
      const priorityScore = Math.max(85, Math.min(100, 80 + Math.min(10, Math.floor(overdueHours / 8)) + downstreamBoost + releaseBoost));
      candidates.push({
        ruleKey: "task.overdue",
        scope: task.scope,
        sourceEntityType: "task",
        sourceEntityId: task.id,
        category: "schedule",
        priorityScore,
        confidence: "high",
        title: `${task.title} 마감 초과`,
        summary: `${overdueHours}시간 초과 · 후행 작업 ${forecast.downstreamTaskIds.length}개`,
        evidence: [
          ...forecastEvidence(task, forecast, observedAt),
          evidence({ key: "overdue-hours", label: "실제 초과", value: overdueHours, threshold: 0, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
        ],
        affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
        affectedEpisodeIds,
        affectedMilestoneIds: task.sourceAgreementMilestoneId ? [task.sourceAgreementMilestoneId] : [],
      });
    } else if (forecast.slackHours !== null && forecast.slackHours < 0) {
      const delayHours = Math.abs(forecast.slackHours);
      const priorityScore = Math.min(100, 62 + Math.min(18, Math.ceil(delayHours / 4)) + downstreamBoost + releaseBoost);
      candidates.push({
        ruleKey: "task.forecast-slip",
        scope: task.scope,
        sourceEntityType: "task",
        sourceEntityId: task.id,
        category: "schedule",
        priorityScore,
        confidence: forecast.confidence,
        title: `${task.title} 예상 초과`,
        summary: `현재 속도 기준 ${Math.round(delayHours)}시간 초과 예상`,
        evidence: forecastEvidence(task, forecast, observedAt),
        affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
        affectedEpisodeIds,
        affectedMilestoneIds: task.sourceAgreementMilestoneId ? [task.sourceAgreementMilestoneId] : [],
      });
    }

    if (task.status === "blocked" || task.status === "needs-input") {
      const blockedHours = hoursSince(task.statusChangedAt ?? aggregate.updatedAt, now) ?? 0;
      if (blockedHours >= policy.blockedWarningHours) {
        const critical = blockedHours >= policy.blockedCriticalHours;
        candidates.push({
          ruleKey: "task.blocked-age",
          scope: task.scope,
          sourceEntityType: "task",
          sourceEntityId: task.id,
          category: "communication",
          priorityScore: Math.min(100, (critical ? 72 : 48) + downstreamBoost + releaseBoost),
          confidence: task.statusChangedAt ? "high" : "medium",
          title: `${task.title} 차단 장기화`,
          summary: `${Math.round(blockedHours)}시간 동안 ${task.status === "blocked" ? "차단" : "입력 대기"}`,
          evidence: [
            evidence({ key: "blocked-hours", label: "차단 지속", value: blockedHours, threshold: critical ? policy.blockedCriticalHours : policy.blockedWarningHours, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
            ...forecastEvidence(task, forecast, observedAt),
          ],
          affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
          affectedEpisodeIds,
          affectedMilestoneIds: [],
        });
      }
    }

    if (
      task.assignmentIds.length > 0
      && forecast.remainingHours > 0
      && forecast.availableHoursBeforeDue !== null
    ) {
      const gap = forecast.capacityGapHours ?? 0;
      const loadPercent = forecast.availableHoursBeforeDue > 0
        ? Math.round((forecast.remainingHours / forecast.availableHoursBeforeDue) * 100)
        : 999;
      const previousCapacitySignal = aggregate.riskSignals.find((signal) =>
        signal.ruleKey === "capacity.due-gap"
        && signal.sourceEntityId === task.id
        && signal.state !== "cleared");
      const recoveryFactor = previousCapacitySignal
        ? Math.max(0.5, 1 - (policy.thresholdHysteresisPercent ?? 10) / 100)
        : 1;
      const warningThreshold = policy.capacityWarningPercent * recoveryFactor;
      const criticalThreshold = policy.capacityCriticalPercent * recoveryFactor;
      if (loadPercent >= warningThreshold) {
        const critical = loadPercent >= criticalThreshold;
        candidates.push({
          ruleKey: "capacity.due-gap",
          scope: task.scope,
          sourceEntityType: "task",
          sourceEntityId: task.id,
          category: "capacity",
          priorityScore: Math.min(100, (critical ? 70 : 50) + Math.min(12, Math.ceil(gap / 4)) + downstreamBoost),
          confidence: forecast.confidence,
          title: `${task.title} 마감 전 작업량 위험`,
          summary: gap > 0
            ? `가용시간 대비 ${loadPercent}% · ${Math.round(gap)}시간 부족`
            : `가용시간 대비 ${loadPercent}% · 여유가 빠르게 줄고 있어요.`,
          evidence: [
            evidence({ key: "remaining-hours", label: "남은 예상 공수", value: forecast.remainingHours, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
            evidence({ key: "available-hours", label: "마감 전 가용시간", value: forecast.availableHoursBeforeDue, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
            evidence({ key: "capacity-load-percent", label: "마감 전 작업량", value: loadPercent, threshold: critical ? policy.capacityCriticalPercent : policy.capacityWarningPercent, unit: "percent", sourceType: "task", sourceId: task.id, observedAt }),
            evidence({ key: "capacity-gap-hours", label: "부족 가용시간", value: gap, threshold: 0, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
          ],
          affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
          affectedEpisodeIds,
          affectedMilestoneIds: [],
        });
      }
    }

    if (task.assignmentIds.length === 0 && dueInHours !== null && dueInHours <= 7 * 24 && dueInHours >= 0) {
      candidates.push({
        ruleKey: "assignment.unowned-due-soon",
        scope: task.scope,
        sourceEntityType: "task",
        sourceEntityId: task.id,
        category: "capacity",
        priorityScore: dueInHours <= policy.dueSoonHours ? 72 : 48,
        confidence: "high",
        title: `${task.title} 담당자 미배정`,
        summary: `마감까지 ${Math.max(0, Math.round(dueInHours))}시간 · 책임자 없음`,
        evidence: [
          evidence({ key: "due-in-hours", label: "마감까지", value: dueInHours, threshold: policy.dueSoonHours, unit: "hour", sourceType: "task", sourceId: task.id, observedAt }),
          evidence({ key: "owner-count", label: "배정 담당자", value: 0, threshold: 1, unit: "person", sourceType: "task", sourceId: task.id, observedAt }),
        ],
        affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
        affectedEpisodeIds,
        affectedMilestoneIds: [],
      });
    }

    if (["internal-review", "external-review"].includes(task.status)) {
      const reviewHours = hoursSince(task.statusChangedAt ?? aggregate.updatedAt, now) ?? 0;
      if (reviewHours > policy.defaultReviewSlaHours) {
        candidates.push({
          ruleKey: "review.sla-breach",
          scope: task.scope,
          sourceEntityType: "review",
          sourceEntityId: task.id,
          category: "review",
          priorityScore: Math.min(100, 48 + Math.ceil((reviewHours - policy.defaultReviewSlaHours) / 4) + downstreamBoost),
          confidence: task.statusChangedAt ? "high" : "medium",
          title: `${task.title} 검수 응답 지연`,
          summary: `검수 대기 ${Math.round(reviewHours)}시간 · 기준 ${policy.defaultReviewSlaHours}시간`,
          evidence: [evidence({ key: "review-wait-hours", label: "검수 대기", value: reviewHours, threshold: policy.defaultReviewSlaHours, unit: "hour", sourceType: "task", sourceId: task.id, observedAt })],
          affectedTaskIds: [task.id, ...forecast.downstreamTaskIds],
          affectedEpisodeIds,
          affectedMilestoneIds: [],
        });
      }
    }
  }
  return candidates;
}

export function collectProjectCandidates(
  aggregate: ProductionProjectAggregate,
  schedule: ProductionScheduleForecast,
  policy: ProductionRiskPolicy,
  now: Date,
): SignalCandidate[] {
  const candidates: SignalCandidate[] = [];
  const observedAt = now.toISOString();
  const nowMs = now.getTime();

  for (const asset of aggregate.assetRequirements) {
    if (["ready", "cancelled"].includes(asset.status)) continue;
    const dueInHours = hoursUntil(asset.requiredByAt, now);
    if (dueInHours === null || dueInHours > policy.dueSoonHours) continue;
    const episodeId = episodeIdForScope(asset.scope);
    candidates.push({
      ruleKey: "asset.not-ready",
      scope: asset.scope,
      sourceEntityType: "asset",
      sourceEntityId: asset.id,
      category: "asset",
      priorityScore: dueInHours < 0 || asset.status === "blocked" ? 78 : 58,
      confidence: "high",
      title: `${asset.title} 준비 지연`,
      summary: dueInHours < 0 ? `${Math.abs(Math.round(dueInHours))}시간 초과` : `${Math.round(dueInHours)}시간 안에 필요`,
      evidence: [evidence({ key: "asset-required-in-hours", label: "필요 시점까지", value: dueInHours, threshold: policy.dueSoonHours, unit: "hour", sourceType: "asset", sourceId: asset.id, observedAt })],
      affectedTaskIds: [],
      affectedEpisodeIds: episodeId ? [episodeId] : [],
      affectedMilestoneIds: [],
    });
  }

  for (const milestone of aggregate.contractMilestones) {
    if (["accepted", "invoiced", "paid", "cancelled"].includes(milestone.status)) continue;
    const dueAtMs = milestone.dueAt ? Date.parse(milestone.dueAt) : Number.NaN;
    if (!Number.isFinite(dueAtMs) || dueAtMs >= nowMs) continue;
    const overdueHours = Math.round((nowMs - dueAtMs) / HOUR_MS);
    const scope = milestone.scopeRefs[0] ?? { kind: "project" as const, id: aggregate.projectId, ancestors: [] };
    const episodeIds = milestone.scopeRefs
      .map(episodeIdForScope)
      .filter((value): value is string => Boolean(value));
    candidates.push({
      ruleKey: "milestone.overdue",
      scope,
      sourceEntityType: "milestone",
      sourceEntityId: milestone.id,
      category: "contract",
      priorityScore: Math.min(100, 85 + Math.floor(overdueHours / 24)),
      confidence: "high",
      title: `${milestone.title} 계약 마일스톤 초과`,
      summary: `${overdueHours}시간 초과 · 상태 ${milestone.status}`,
      evidence: [evidence({ key: "milestone-overdue-hours", label: "납기 초과", value: overdueHours, threshold: 0, unit: "hour", sourceType: "milestone", sourceId: milestone.id, observedAt })],
      affectedTaskIds: aggregate.tasks.filter((task) => task.sourceAgreementMilestoneId === milestone.id).map((task) => task.id),
      affectedEpisodeIds: episodeIds,
      affectedMilestoneIds: [milestone.id],
    });
  }

  for (const episode of aggregate.episodes) {
    if (["published", "cancelled"].includes(episode.state)) continue;
    const tasks = aggregate.tasks.filter((task) => taskEpisodeId(task) === episode.episodeId);
    const publication = tasks.find((task) => task.processKey === "publication" && task.status !== "cancelled");
    const releaseInHours = hoursUntil(publication?.dueAt, now);
    if (releaseInHours === null || releaseInHours > policy.dueSoonHours) continue;
    const blockers = [
      !episode.jointProofApproved ? "공동 교정 미승인" : null,
      !episode.creditPreflightPassed ? "크레딧 검사 미통과" : null,
      !episode.publicationPreflightPassed ? "게시 사전 검사 미통과" : null,
    ].filter((value): value is string => Boolean(value));
    if (blockers.length === 0) continue;
    candidates.push({
      ruleKey: "preflight.blocker",
      scope: publication?.scope ?? { kind: "episode", id: episode.episodeId, ancestors: [{ kind: "project", id: aggregate.projectId }] },
      sourceEntityType: "episode",
      sourceEntityId: episode.episodeId,
      category: "platform",
      priorityScore: releaseInHours < 0 ? 95 : 85,
      confidence: "high",
      title: `${episode.episodeId} 게시 차단 항목`,
      summary: blockers.join(" · "),
      evidence: [
        evidence({ key: "release-in-hours", label: "게시까지", value: releaseInHours, threshold: policy.dueSoonHours, unit: "hour", sourceType: "episode", sourceId: episode.episodeId, observedAt }),
        evidence({ key: "preflight-blocker-count", label: "미통과 항목", value: blockers.length, threshold: 0, unit: "item", sourceType: "episode", sourceId: episode.episodeId, observedAt }),
      ],
      affectedTaskIds: publication ? [publication.id] : [],
      affectedEpisodeIds: [episode.episodeId],
      affectedMilestoneIds: [],
    });
  }

  if (schedule.cyclePaths.length > 0) {
    const taskIds = [...new Set(schedule.cyclePaths.flat())];
    candidates.push({
      ruleKey: "dependency.cycle",
      scope: { kind: "project", id: aggregate.projectId, ancestors: [] },
      sourceEntityType: "project",
      sourceEntityId: aggregate.projectId,
      category: "technical",
      priorityScore: 90,
      confidence: "high",
      title: "작업 의존성 순환",
      summary: `순환 경로 ${schedule.cyclePaths.length}개로 예상 일정 계산이 제한돼요.`,
      evidence: [evidence({ key: "dependency-cycle-count", label: "순환 경로", value: schedule.cyclePaths.length, threshold: 0, unit: "path", sourceType: "project", sourceId: aggregate.projectId, observedAt })],
      affectedTaskIds: taskIds,
      affectedEpisodeIds: taskIds.map((taskId) => aggregate.tasks.find((task) => task.id === taskId)).filter((task): task is ProductionTask => Boolean(task)).map(taskEpisodeId).filter((value): value is string => Boolean(value)),
      affectedMilestoneIds: [],
    });
  }

  const activeEpisodes = aggregate.episodes.filter((episode) => !["published", "cancelled"].includes(episode.state));
  const readyBufferCount = activeEpisodes.filter((episode) =>
    episode.state === "publish-ready" || (episode.jointProofApproved && episode.publicationPreflightPassed)).length;
  const nextPublication = aggregate.tasks
    .filter((task) => task.processKey === "publication" && !CLOSED_TASK_STATUSES.has(task.status) && task.dueAt)
    .sort((left, right) => Date.parse(left.dueAt!) - Date.parse(right.dueAt!))[0];
  const nextReleaseHours = hoursUntil(nextPublication?.dueAt, now);
  if (
    activeEpisodes.length > 0
    && readyBufferCount < policy.minimumReadyBufferEpisodes
    && nextReleaseHours !== null
  ) {
    candidates.push({
      ruleKey: "episode.buffer-low",
      scope: { kind: "project", id: aggregate.projectId, ancestors: [] },
      sourceEntityType: "project",
      sourceEntityId: aggregate.projectId,
      category: "schedule",
      priorityScore: nextReleaseHours <= 7 * 24 ? 64 : 42,
      confidence: "high",
      title: "연재 준비 버퍼 부족",
      summary: `준비 ${readyBufferCount}회 · 정책 기준 ${policy.minimumReadyBufferEpisodes}회`,
      evidence: [
        evidence({ key: "ready-buffer-count", label: "준비 회차", value: readyBufferCount, threshold: policy.minimumReadyBufferEpisodes, unit: "episode", sourceType: "project", sourceId: aggregate.projectId, observedAt }),
        evidence({ key: "next-release-hours", label: "다음 게시까지", value: nextReleaseHours, unit: "hour", sourceType: "task", sourceId: nextPublication?.id ?? aggregate.projectId, observedAt }),
      ],
      affectedTaskIds: nextPublication ? [nextPublication.id] : [],
      affectedEpisodeIds: nextPublication ? [taskEpisodeId(nextPublication)].filter((value): value is string => Boolean(value)) : [],
      affectedMilestoneIds: [],
    });
  }

  return candidates;
}
