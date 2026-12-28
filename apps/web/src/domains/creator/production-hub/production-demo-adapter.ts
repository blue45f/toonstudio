/**
 * 샘플 프로젝트(`sample-project`)를 서버 없이 브라우저 안에서 운영하기 위한 어댑터.
 *
 * - 샘플 시나리오의 날짜를 실제 오늘 기준으로 옮겨, 마감·지연이 설계한 이야기대로 보이게 한다.
 * - 샘플 변경은 같은 탭 안에서 페이지를 옮겨 다녀도 유지되고, 새로고침하면 처음 상태로 돌아간다.
 *   서버·다른 사용자·다른 기기에는 저장되지 않는다.
 * - 명령 처리는 서버 계약과 같은 공정 검증(`validateProductionWorkflowMutation`)을 통과해야 한다.
 */
import "./production-hub-i18n";
import { buildProductionWorkflowTasks, transitionProductionTaskBatch, validateProductionWorkflowMutation, validateProductionWorkflowProfile } from "@toonstudio/contracts/production-workflow";
import {
  applyProductionStudioRevisionLink,
  activeAssignments,
  applyProductionSubmissionReviewToTasks,
  applySubmissionToDeliverable,
  detectTaskDependencyCycles,
  planProductionReviewResubmission,
  createImmutableScopePackage,
  createPlanningSnapshot,
  evaluateProductionRisks,
  transitionProductionRisk,
  transitionProductionRiskResponse,
  validateSubmission,
  validateReviewDecision,
  productionSubmissionBlockingClarifications,
  type PlanningSnapshot,
  type ProductionProjectAggregate,
  type ProductionTask,
  type ScopePackage,
} from "@toonstudio/contracts/production";

import type { ProductionClientCommand } from "./production-api";
import { createProductionDemoProject, PRODUCTION_DEMO_ANCHOR_AT } from "./production-demo";
import { decisionsForProductionSubmission, plainSubmissionApproval, policyForProductionSubmission } from "./production-review-submission";
import { registerI18nEnglishSourceEntries, registerI18nLocaleEntries } from "@/shared/lib/i18n";
import { isRecord } from "./production-model-primitives";

const TASK_OUTPUT_SERVER_KEY = "productionHub.demo.taskOutputRequiresServer";
const TASK_OUTPUT_SERVER_KO = "작업물 제출에는 서버의 저장 원고 검증이 필요해요. 실제 프로젝트에서 제출해 주세요.";
// 샘플 전용 안내는 해당 화면을 불러올 때 등록해 앱 셸 사전을 늘리지 않는다.
registerI18nLocaleEntries("ko", { [TASK_OUTPUT_SERVER_KEY]: TASK_OUTPUT_SERVER_KO });
registerI18nEnglishSourceEntries({ [TASK_OUTPUT_SERVER_KEY]: "Task output submission requires server verification of saved manuscripts. Submit it from a real project." });

/**
 * 모델 문구 번역자. 컴포넌트/훅이 `useT()` 기반 번역자를 주입하면 사전 키로 해소하고,
 * 주입이 없으면 한국어 원문(폴백)을 그대로 돌려줘 기존 호출부·테스트와 동일하게 동작한다.
 */
export type ProductionDemoTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

const defaultTranslate: ProductionDemoTranslate = (_key, fallback, values) =>
  !values
    ? fallback
    : fallback.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
        Object.hasOwn(values, token) ? String(values[token]) : placeholder,
      );


function replaceById<T extends { readonly id: string }>(values: readonly T[], value: T): readonly T[] {
  const found = values.some((entry) => entry.id === value.id);
  return found
    ? values.map((entry) => entry.id === value.id ? value : entry)
    : [...values, value];
}

export function reduceProductionDemoCommand(
  aggregate: ProductionProjectAggregate,
  command: ProductionClientCommand,
  translate: ProductionDemoTranslate = defaultTranslate,
): ProductionProjectAggregate {
  const base = { ...aggregate, revision: aggregate.revision + 1, updatedAt: new Date().toISOString() };
  switch (command.type) {
    case "resubmit-for-review": {
      const { commands } = planProductionReviewResubmission(aggregate, command, base.updatedAt);
      let current = aggregate;
      for (const step of commands) {
        const next = reduceProductionDemoCommand(current, step, translate);
        const issues = validateProductionWorkflowMutation(current, next, base.updatedAt);
        if (issues.length) throw new Error(issues.join("\n"));
        current = next;
      }
      return { ...current, revision: base.revision, updatedAt: base.updatedAt };
    }
    case "submit-task-output":
      throw new Error(translate(TASK_OUTPUT_SERVER_KEY, TASK_OUTPUT_SERVER_KO));
    case "upsert-planning-record": {
      const record = command.record;
      switch (record.kind) {
        case "project-brief": return { ...base, projectBriefs: replaceById(aggregate.projectBriefs, record.value) };
        case "series-master": return { ...base, seriesMasters: replaceById(aggregate.seriesMasters, record.value) };
        case "season-plan": return { ...base, seasonPlans: replaceById(aggregate.seasonPlans, record.value) };
        case "episode-plan": return { ...base, episodePlans: replaceById(aggregate.episodePlans, record.value) };
        case "scene-plan": return { ...base, scenePlans: replaceById(aggregate.scenePlans, record.value) };
        case "cut-plan": return { ...base, cutPlans: replaceById(aggregate.cutPlans, record.value) };
        case "asset-requirement": return { ...base, assetRequirements: replaceById(aggregate.assetRequirements, record.value) };
        case "risk": return { ...base, risks: replaceById(aggregate.risks, record.value) };
        case "decision": return { ...base, decisions: replaceById(aggregate.decisions, record.value) };
      }
      return aggregate;
    }
    case "create-planning-snapshot": {
      const snapshot = createPlanningSnapshot(command.snapshot);
      return { ...base, planningSnapshots: [...aggregate.planningSnapshots, snapshot] };
    }
    case "upsert-commercial-record": {
      const record = command.record;
      switch (record.kind) {
        case "proposal": return { ...base, proposals: replaceById(aggregate.proposals, record.value) };
        case "agreement": return { ...base, agreements: replaceById(aggregate.agreements, record.value) };
        case "change-order": return { ...base, changeOrders: replaceById(aggregate.changeOrders, record.value) };
        case "milestone": return { ...base, contractMilestones: replaceById(aggregate.contractMilestones, record.value) };
        case "delivery-revision": return { ...base, deliveryRevisions: replaceById(aggregate.deliveryRevisions, record.value) };
        case "invoice": return { ...base, invoices: replaceById(aggregate.invoices, record.value) };
        case "payment": return { ...base, paymentRecords: replaceById(aggregate.paymentRecords, record.value) };
        case "dispute": return { ...base, disputes: replaceById(aggregate.disputes, record.value) };
      }
      return aggregate;
    }
    case "upsert-clarification":
      return { ...base, clarifications: replaceById(aggregate.clarifications, command.clarification) };
    case "upsert-handoff":
      return { ...base, handoffs: replaceById(aggregate.handoffs, command.handoff) };
    case "upsert-branch":
      return { ...base, branches: replaceById(aggregate.branches, command.branch) };
    case "upsert-merge-request":
      return { ...base, mergeRequests: replaceById(aggregate.mergeRequests, command.mergeRequest) };
    case "upsert-deliverable":
      return { ...base, deliverables: replaceById(aggregate.deliverables, command.deliverable) };
    case "upsert-submission": {
      const submission = command.submission;
      const deliverable = aggregate.deliverables.find((entry) => entry.id === submission.deliverableId) ?? null;
      const current = aggregate.submissions.find((entry) => entry.id === submission.id) ?? null;
      const issues = validateSubmission({ submission, current, deliverable,
        activeAssignmentIds: activeAssignments(aggregate.assignments, base.updatedAt).map((assignment) => assignment.id) });
      if (issues.length || !deliverable) throw new Error(issues.join("\n") || "제출본의 산출물이 없어요.");
      if (submission.status === "approved" && current?.status !== "approved") {
        const policy = policyForProductionSubmission(aggregate, submission);
        if (current?.status !== "in-review" || !policy || !policy.lanes.length
          || !plainSubmissionApproval(policy, decisionsForProductionSubmission(aggregate, submission, policy, base.updatedAt)).approved
          || productionSubmissionBlockingClarifications(aggregate, submission).length > 0) {
          throw new Error("현재 제출본의 필수 검수 승인을 완료하세요.");
        }
      }
      return applyProductionSubmissionReviewToTasks({ ...base, submissions: replaceById(aggregate.submissions, submission),
        deliverables: replaceById(aggregate.deliverables, applySubmissionToDeliverable(deliverable, submission)) }, submission, base.updatedAt);
    }
    case "upsert-studio-revision-link":
      return applyProductionStudioRevisionLink(base, command.link);
    case "record-review-decision": {
      if (aggregate.reviewDecisions.some((decision) => decision.id === command.decision.id)) throw new Error("이미 기록된 검수 결정은 바꿀 수 없어요. 새 결정을 기록하세요.");
      const policy = aggregate.reviewPolicies.find((entry) => entry.id === command.policyId);
      if (!policy) throw new Error("검수 정책을 찾을 수 없어요.");
      const issues = validateReviewDecision(policy, command.decision);
      if (issues.length) throw new Error(issues.join("\n"));
      return { ...base, reviewDecisions: [...aggregate.reviewDecisions, { ...command.decision, createdAt: base.updatedAt }] };
    }
    case "upsert-episode":
      return { ...base, episodes: replaceById(aggregate.episodes, command.episode) };
    case "configure-workflow": {
      if ((aggregate.workflowProfile?.revision ?? 0) !== command.expectedWorkflowRevision) throw new Error(translate("productionHub.demo.workflowChanged", "공정 설정이 변경되었어요."));
      const issues = validateProductionWorkflowProfile(aggregate, command.profile);
      if (issues.length) throw new Error(issues.join("\n"));
      return { ...base, workflowProfile: command.profile };
    }
    case "instantiate-workflow": {
      if (aggregate.workflowProfile?.revision !== command.workflowRevision) throw new Error(translate("productionHub.demo.workflowChanged", "공정 설정이 변경되었어요."));
      const tasks = buildProductionWorkflowTasks(aggregate, command.episodeId, command.instanceId, base.updatedAt);
      return { ...base, tasks: [...aggregate.tasks, ...tasks] };
    }
    case "transition-task-batch": {
      const tasks = transitionProductionTaskBatch(aggregate, command.transitions, base.updatedAt);
      return { ...base, tasks: tasks.reduce<readonly ProductionTask[]>((current, task) => replaceById(current, task), aggregate.tasks) };
    }
    case "upsert-task":
      return { ...base, tasks: replaceById(aggregate.tasks, command.task) };
    case "upsert-task-batch": {
      if ((command.expectedAbsentTaskIds ?? []).some((id) => aggregate.tasks.some((task) => task.id === id))) throw new Error(translate("productionHub.demo.taskAlreadySaved", "같은 작업이 이미 저장되었어요. 최신 작업을 확인하세요."));
      for (const expected of command.expectedTasks ?? []) {
        const current = aggregate.tasks.find((task) => task.id === expected.id);
        if (!current || JSON.stringify(current) !== JSON.stringify(expected)) {
          throw new Error(translate("productionHub.demo.batchConflict", "다른 변경이 감지되어 작업 묶음을 안전하게 적용하지 않았어요."));
        }
      }
      const tasks = command.tasks.reduce<readonly ProductionTask[]>(
        (current, task) => replaceById(current, task),
        aggregate.tasks,
      );
      return { ...base, tasks };
    }
    case "upsert-episode-operations": {
      if ((aggregate.workflowProfile || command.expectedWorkflowRevision !== undefined) && (aggregate.workflowProfile?.revision ?? 0) !== command.expectedWorkflowRevision) throw new Error(translate("productionHub.demo.workflowChangedSchedule", "제작 공정이 변경되었어요. 최신 설정에서 일정을 다시 확인하세요."));
      const episodes = command.episode
        ? replaceById(aggregate.episodes, command.episode)
        : aggregate.episodes;
      const episodePlans = command.episodePlan
        ? replaceById(aggregate.episodePlans, command.episodePlan)
        : aggregate.episodePlans;
      const tasks = command.tasks.reduce<readonly ProductionTask[]>(
        (current, task) => replaceById(current, task),
        aggregate.tasks,
      );
      return { ...base, episodes, episodePlans, tasks };
    }
    case "batch-upsert-episode-operations": {
      const seenEpisodes = new Set<string>();
      const seenTasks = new Set<string>();
      let episodes = aggregate.episodes;
      let episodePlans = aggregate.episodePlans;
      let tasks = aggregate.tasks;
      for (const item of command.items) {
        if ((aggregate.workflowProfile || item.expectedWorkflowRevision !== undefined) && (aggregate.workflowProfile?.revision ?? 0) !== item.expectedWorkflowRevision) {
          throw new Error(translate("productionHub.demo.workflowChangedSchedule", "제작 공정이 변경되었어요. 최신 설정에서 일정을 다시 확인하세요."));
        }
        if (seenEpisodes.has(item.episodeId)) throw new Error("일괄 회차 저장 목록에 중복 회차 식별자가 있어요.");
        seenEpisodes.add(item.episodeId);
        if (item.episode) episodes = replaceById(episodes, item.episode);
        if (item.episodePlan) episodePlans = replaceById(episodePlans, item.episodePlan);
        for (const task of item.tasks) {
          if (seenTasks.has(task.id)) throw new Error("일괄 회차 저장 목록에 중복 작업 식별자가 있어요.");
          seenTasks.add(task.id);
          if (!tasks.some((entry) => entry.id === task.id) && task.status !== "draft") {
            throw new Error("일괄 생성의 새 작업은 초안(draft) 상태여야 해요.");
          }
          tasks = replaceById(tasks, task);
        }
      }
      if (detectTaskDependencyCycles(tasks).length > 0) {
        throw new Error("회차 공정 의존성에 순환이 있어요.");
      }
      return { ...base, episodes, episodePlans, tasks };
    }
    case "apply-automation-execution": {
      const tasks = command.tasks.reduce<readonly ProductionTask[]>(
        (current, task) => replaceById(current, task),
        aggregate.tasks,
      );
      const notifications = command.notifications.reduce(
        (current, notification) => replaceById(current, notification),
        aggregate.notifications ?? [],
      );
      const automationRules = command.evaluatedRules.reduce(
        (current, rule) => replaceById(current, rule),
        aggregate.automationRules ?? [],
      );
      return { ...base, tasks, notifications, automationRules };
    }
    case "upsert-operations-record": {
      const record = command.record;
      switch (record.kind) {
        case "resource-calendar":
          return { ...base, resourceCalendars: replaceById(aggregate.resourceCalendars ?? [], record.value) };
        case "schedule-baseline":
          return { ...base, scheduleBaselines: replaceById(aggregate.scheduleBaselines ?? [], record.value) };
        case "release-plan":
          return { ...base, releasePlans: replaceById(aggregate.releasePlans ?? [], record.value) };
        case "external-review-access":
          return { ...base, externalReviewAccesses: replaceById(aggregate.externalReviewAccesses ?? [], record.value) };
        case "automation-rule":
          return { ...base, automationRules: replaceById(aggregate.automationRules ?? [], record.value) };
        case "notification-policy":
          return { ...base, notificationPolicies: replaceById(aggregate.notificationPolicies ?? [], record.value) };
        case "notification":
          return { ...base, notifications: replaceById(aggregate.notifications ?? [], record.value) };
        case "saved-view":
          return { ...base, savedViews: replaceById(aggregate.savedViews ?? [], record.value) };
      }
      return aggregate;
    }
    case "apply-schedule-scenario": {
      const tasks = command.tasks.reduce<readonly ProductionTask[]>(
        (current, task) => replaceById(current, task),
        aggregate.tasks,
      );
      const baselines = (aggregate.scheduleBaselines ?? []).map((baseline) => ({
        ...baseline,
        active: command.baseline.active ? false : baseline.active,
      }));
      return {
        ...base,
        tasks,
        scheduleBaselines: replaceById(baselines, command.baseline),
      };
    }
    case "upsert-change-request":
      return { ...base, changeRequests: replaceById(aggregate.changeRequests, command.request) };
    case "upsert-contribution":
      return { ...base, contributions: replaceById(aggregate.contributions, command.contribution) };
    case "upsert-credit-manifest":
      return { ...base, creditManifests: replaceById(aggregate.creditManifests, command.manifest) };
    case "upsert-rights-interest":
      return { ...base, rightsInterests: replaceById(aggregate.rightsInterests, command.interest) };
    case "upsert-compensation-plan":
      return { ...base, compensationPlans: replaceById(aggregate.compensationPlans, command.plan) };
    case "upsert-risk":
      return { ...base, risks: replaceById(aggregate.risks, command.risk) };
    case "transition-risk": {
      const risk = aggregate.risks.find((entry) => entry.id === command.riskId);
      if (!risk) return aggregate;
      const next = transitionProductionRisk(risk, command.toStatus, { reason: command.reason, at: new Date().toISOString() });
      return { ...base, risks: replaceById(aggregate.risks, next) };
    }
    case "upsert-risk-response":
      return { ...base, riskResponses: replaceById(aggregate.riskResponses, command.response) };
    case "transition-risk-response": {
      const response = aggregate.riskResponses.find((entry) => entry.id === command.responseId);
      if (!response) throw new Error(translate("productionHub.demo.riskResponseNotFound", "상태를 변경할 위험 대응을 찾을 수 없어요."));
      if (command.expectedResponseRevision !== undefined && command.expectedResponseRevision !== (response.revision ?? 0)) {
        throw new Error(translate("productionHub.demo.riskResponseRevisionMismatch", "위험 대응 revision이 현재 값과 일치하지 않아요."));
      }
      const next = transitionProductionRiskResponse(response, command.toStatus, {
        at: new Date().toISOString(),
        actualEffect: command.actualEffect,
        reason: command.reason,
      });
      return { ...base, riskResponses: replaceById(aggregate.riskResponses, next) };
    }
    case "suppress-risk-signal":
      return { ...base, riskSignals: aggregate.riskSignals.map((signal) => signal.id === command.signalId ? { ...signal, state: "suppressed" as const, suppression: { reason: command.reason, suppressedByAssignmentId: command.suppressedByAssignmentId, suppressedAt: new Date().toISOString(), expiresAt: command.expiresAt } } : signal) };
    case "update-risk-policy":
      return { ...base, riskPolicy: command.policy };
    case "evaluate-risks":
      return base;
    case "set-board-order":
      return { ...base, boardOrder: { columns: command.columns } };
    case "set-project-cover":
      return { ...base, coverImageUrl: command.coverImageUrl };
    case "rebaseline-task":
      return { ...base, tasks: aggregate.tasks.map((task) => task.id === command.taskId ? { ...task, baselineDueAt: command.newDueAt, dueAt: command.newDueAt, statusChangedAt: new Date().toISOString() } : task) };
    case "upsert-review-policy":
      return { ...base, reviewPolicies: replaceById(aggregate.reviewPolicies, command.policy) };
    case "configure-collaboration":
      return {
        ...base,
        parties: command.parties,
        assignments: command.assignments,
        authorityRules: command.authorityRules,
        charters: command.charter ? replaceById(aggregate.charters, command.charter) : aggregate.charters,
      };
    case "publish-scope-package":
    case "amend-scope-package":
      return aggregate;
  }
}

export function evaluateProductionDemoRiskState(aggregate: ProductionProjectAggregate): ProductionProjectAggregate {
  const evaluation = evaluateProductionRisks(aggregate);
  const riskIdsByTask = new Map<string, string[]>();
  for (const risk of evaluation.risks) {
    if (["resolved", "dismissed", "closed"].includes(risk.status)) continue;
    for (const taskId of risk.affectedTaskIds) {
      const values = riskIdsByTask.get(taskId) ?? [];
      values.push(risk.id);
      riskIdsByTask.set(taskId, values);
    }
  }
  return {
    ...aggregate,
    tasks: aggregate.tasks.map((task) => ({ ...task, linkedRiskIds: riskIdsByTask.get(task.id) ?? [] })),
    riskSignals: evaluation.signals,
    risks: evaluation.risks,
    riskAssessments: evaluation.assessments,
  };
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u;
const DAY_MS = 86_400_000;

function utcDayStart(time: number): number {
  return Math.floor(time / DAY_MS) * DAY_MS;
}

/** 샘플 기준일에서 오늘까지 옮길 날짜 수(UTC 달력일). */
export function productionDemoDayOffset(now: Date): number {
  const anchor = Date.parse(PRODUCTION_DEMO_ANCHOR_AT);
  const today = now.getTime();
  if (!Number.isFinite(anchor) || !Number.isFinite(today)) return 0;
  return Math.round((utcDayStart(today) - utcDayStart(anchor)) / DAY_MS);
}

function shiftTimestamps(value: unknown, offsetMs: number): unknown {
  if (typeof value === "string") {
    if (!ISO_TIMESTAMP.test(value)) return value;
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time + offsetMs).toISOString() : value;
  }
  if (Array.isArray(value)) return value.map((entry: unknown) => shiftTimestamps(entry, offsetMs));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, shiftTimestamps(entry, offsetMs)]),
    );
  }
  return value;
}

function reissueScopePackage(scopePackage: ScopePackage): ScopePackage {
  const { digest: _digest, ...input } = scopePackage;
  return createImmutableScopePackage(input);
}

function reissuePlanningSnapshot(snapshot: PlanningSnapshot): PlanningSnapshot {
  const { digest: _digest, ...input } = snapshot;
  return createPlanningSnapshot(input);
}

/**
 * 샘플의 모든 ISO 시각을 같은 날짜 수만큼 옮긴다. 시각 사이의 간격·순서는 그대로다.
 * 날짜가 들어간 불변 기록(외주 범위·기획 스냅숏)은 같은 규칙으로 digest를 다시 계산한다.
 */
export function rebaseProductionDemoTimeline(
  aggregate: ProductionProjectAggregate,
  now: Date,
): ProductionProjectAggregate {
  const days = productionDemoDayOffset(now);
  if (days === 0) return aggregate;
  const shifted: unknown = shiftTimestamps(aggregate, days * DAY_MS);
  if (!isRecord(shifted)) return aggregate;
  // 구조는 그대로이고 문자열 시각만 바뀌었으므로 원래 타입을 유지한다.
  const rebased = { ...aggregate, ...shifted } satisfies ProductionProjectAggregate;
  return {
    ...rebased,
    scopePackages: rebased.scopePackages.map(reissueScopePackage),
    planningSnapshots: rebased.planningSnapshots.map(reissuePlanningSnapshot),
  };
}

let demoSession: ProductionProjectAggregate | null = null;
const DEMO_SYNC_CHANNEL = "toonstudio-production-demo-sync-v1";
const localDemoListeners = new Set<(aggregate: ProductionProjectAggregate) => void>();

function notifyDemoSessionUpdated(next: ProductionProjectAggregate): void {
  for (const listener of localDemoListeners) listener(next);
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(DEMO_SYNC_CHANNEL);
      channel.postMessage({ type: "demo-sync", aggregate: next });
      channel.close();
    }
  } catch {
    // 교차 탭 채널 미지원 환경에서도 현재 탭 세션은 그대로 유지된다.
  }
}

export function peekProductionDemoSession(): ProductionProjectAggregate | null {
  return demoSession;
}

export function subscribeProductionDemoSession(
  onUpdate: (aggregate: ProductionProjectAggregate) => void,
): () => void {
  localDemoListeners.add(onUpdate);
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(DEMO_SYNC_CHANNEL);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const payload = event.data;
        if (!payload || typeof payload !== "object" || !("type" in payload)) return;
        if (payload.type === "demo-request" && demoSession) {
          channel?.postMessage({ type: "demo-sync", aggregate: demoSession });
          return;
        }
        if (payload.type === "demo-sync" && "aggregate" in payload && payload.aggregate && typeof payload.aggregate === "object") {
          const incoming = payload.aggregate as ProductionProjectAggregate;
          if (!demoSession || (incoming.projectId === demoSession.projectId && incoming.revision > demoSession.revision)) {
            demoSession = incoming;
            for (const listener of localDemoListeners) listener(incoming);
          }
        }
      };
      channel.postMessage({ type: "demo-request" });
    }
  } catch {
    channel = null;
  }
  return () => {
    localDemoListeners.delete(onUpdate);
    channel?.close();
  };
}

/** 샘플 프로젝트의 현재 상태. 처음 열면 오늘 날짜에 맞춘 새 샘플을 만든다. */
export function openProductionDemoSession(now: Date = new Date()): ProductionProjectAggregate {
  demoSession ??= evaluateProductionDemoRiskState(rebaseProductionDemoTimeline(createProductionDemoProject(), now));
  return demoSession;
}

/** 샘플을 처음 상태로 되돌린다. 테스트와 "샘플 초기화" 동작에서 사용한다. */
export function resetProductionDemoSession(): void {
  demoSession = null;
}

export const productionDemoAdapter = {
  create: () => openProductionDemoSession(),
  reduce: (current: ProductionProjectAggregate, command: ProductionClientCommand, translate?: ProductionDemoTranslate): ProductionProjectAggregate => {
    const authoritative =
      demoSession && demoSession.projectId === current.projectId && demoSession.revision > current.revision
        ? demoSession
        : current;
    const next = evaluateProductionDemoRiskState(reduceProductionDemoCommand(authoritative, command, translate));
    // 재제출은 중간 작업 전환마다 검사하므로 시작과 끝만 비교하면 합법적인 두 단계 전환을 거부한다.
    const issues = command.type === "resubmit-for-review" ? [] : validateProductionWorkflowMutation(authoritative, next);
    if (issues.length) throw new Error(issues.join("\n"));
    if (demoSession && demoSession.projectId === next.projectId) {
      demoSession = next;
      notifyDemoSessionUpdated(next);
    } else if (demoSession === null && current.projectId === "sample-project") {
      demoSession = next;
      notifyDemoSessionUpdated(next);
    }
    return next;
  },
};
