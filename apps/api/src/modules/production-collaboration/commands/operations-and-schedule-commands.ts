import { BadRequestException, ConflictException } from "@nestjs/common";
import { isDeepStrictEqual } from "node:util";
import {
  deriveCriticalPathSchedule,
  detectTaskDependencyCycles,
  evaluateAutomationRule,
  evaluateReleaseReadiness,
  productionScheduleReadiness,
  validateProductionOperationsRecord,
  type ProductionOperationsRecord,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import { verifyProductionAutomationCommand } from "../production-automation-verification";
import {
  assertProjectIdentity,
  assertTaskBatchPreconditions,
  duplicateIds,
  normalizeTaskTiming,
  sanitizeBoardOrderColumns,
  upsertById,
} from "./command-state-helpers";
import type { ProductionCommandResult, SingleProductionCommand } from "./command-types";
import { applyEpisodeCommand, applyPlanningRecord } from "./planning-and-handoff-commands";

export type OperationsAndScheduleCommand = Extract<
  SingleProductionCommand,
  {
    readonly type:
      | "upsert-task"
      | "upsert-task-batch"
      | "upsert-episode-operations"
      | "batch-upsert-episode-operations"
      | "upsert-operations-record"
      | "apply-automation-execution"
      | "apply-schedule-scenario"
      | "set-board-order"
      | "set-project-cover"
      | "rebaseline-task";
  }
>;

type EpisodeOperationsPayload = Omit<
  Extract<OperationsAndScheduleCommand, { readonly type: "upsert-episode-operations" }>,
  "type"
>;

function applySingleEpisodeOperations(
  aggregate: ProductionProjectAggregate,
  payload: EpisodeOperationsPayload,
  actorUserId: string,
  at: string,
  options: { readonly requireDraftForNewTasks?: boolean } = {},
): {
  readonly aggregate: ProductionProjectAggregate;
  readonly releaseAt: string | null;
} {
  if ((aggregate.workflowProfile || payload.expectedWorkflowRevision !== undefined)
    && (aggregate.workflowProfile?.revision ?? 0) !== payload.expectedWorkflowRevision) {
    throw new ConflictException("제작 공정이 변경됐어요. 최신 설정에서 일정을 다시 확인하세요.");
  }
  if (!payload.episode && !payload.episodePlan && payload.tasks.length === 0) {
    throw new BadRequestException("회차 운영 명령에 저장할 내용이 없어요.");
  }
  if (payload.episode && payload.episode.episodeId !== payload.episodeId) {
    throw new BadRequestException("회차 운영 명령의 회차 식별자가 일치하지 않아요.");
  }
  if (payload.episodePlan && payload.episodePlan.episodeId !== payload.episodeId) {
    throw new BadRequestException("회차 계획의 회차 식별자가 일치하지 않아요.");
  }
  let next = aggregate;
  if (payload.episode) next = applyEpisodeCommand(next, payload.episode);
  if (!next.episodes.some((episode) => episode.episodeId === payload.episodeId)) {
    throw new BadRequestException("운영 일정을 저장할 회차가 없어요.");
  }
  if (payload.episodePlan) {
    next = applyPlanningRecord(next, {
      kind: "episode-plan",
      value: payload.episodePlan,
    }, actorUserId);
  }
  let tasks = next.tasks;
  for (const task of payload.tasks) {
    assertProjectIdentity(next, task);
    if (task.scope.kind !== "episode" || task.scope.id !== payload.episodeId) {
      throw new BadRequestException("회차 운영 작업의 범위가 대상 회차와 일치하지 않아요.");
    }
    const existing = next.tasks.find((entry) => entry.id === task.id);
    if (options.requireDraftForNewTasks && !existing && task.status !== "draft") {
      throw new BadRequestException("일괄 생성의 새 작업은 초안(draft) 상태여야 해요.");
    }
    tasks = upsertById(tasks, normalizeTaskTiming({ ...next, tasks }, task, at));
  }
  return {
    aggregate: { ...next, tasks },
    releaseAt: payload.episode?.plannedReleaseAt
      ?? next.episodes.find((episode) => episode.episodeId === payload.episodeId)?.plannedReleaseAt
      ?? payload.tasks.find((task) => task.processKey === "publication")?.dueAt
      ?? null,
  };
}

function applyOperationsRecord(
  aggregate: ProductionProjectAggregate,
  command: Extract<OperationsAndScheduleCommand, { readonly type: "upsert-operations-record" }>,
): ProductionCommandResult {
  if (command.expectedNotificationPolicy !== undefined) {
    if (command.record.kind !== "notification-policy") throw new BadRequestException("notification_expectation_wrong_record");
    const assignmentId = command.record.value.assignmentId;
    const policies = (aggregate.notificationPolicies ?? []).filter((policy) => policy.assignmentId === assignmentId);
    if (policies.length > 1 || !isDeepStrictEqual(policies[0] ?? null, command.expectedNotificationPolicy)) {
      throw new ConflictException("notification_policy_changed");
    }
  }
  const record = command.record as ProductionOperationsRecord;
  const issues = validateProductionOperationsRecord(aggregate, record);
  if (issues.length > 0) {
    throw new BadRequestException({
      message: "제작 운영 기록을 저장할 수 없어요.",
      issues,
    });
  }
  switch (record.kind) {
    case "resource-calendar": {
      const resourceCalendars = upsertById(
        aggregate.resourceCalendars ?? [],
        record.value,
      );
      const next = { ...aggregate, resourceCalendars };
      return {
        aggregate: next,
        derived: { schedule: deriveCriticalPathSchedule(next) },
      };
    }
    case "schedule-baseline": {
      const current = aggregate.scheduleBaselines ?? [];
      const deactivated = record.value.active
        ? current.map((baseline) => ({ ...baseline, active: false }))
        : current;
      return {
        aggregate: {
          ...aggregate,
          scheduleBaselines: upsertById(deactivated, record.value),
        },
      };
    }
    case "release-plan": {
      const releasePlans = upsertById(aggregate.releasePlans ?? [], record.value);
      const next = { ...aggregate, releasePlans };
      return {
        aggregate: next,
        derived: { readiness: evaluateReleaseReadiness(next, record.value) },
      };
    }
    case "external-review-access":
      return {
        aggregate: {
          ...aggregate,
          externalReviewAccesses: upsertById(
            aggregate.externalReviewAccesses ?? [],
            record.value,
          ),
        },
      };
    case "automation-rule": {
      const automationRules = upsertById(aggregate.automationRules ?? [], record.value);
      const next = { ...aggregate, automationRules };
      return {
        aggregate: next,
        derived: { matches: evaluateAutomationRule(next, record.value) },
      };
    }
    case "notification-policy":
      return {
        aggregate: {
          ...aggregate,
          notificationPolicies: upsertById(
            aggregate.notificationPolicies ?? [],
            record.value,
          ),
        },
      };
    case "notification":
      return {
        aggregate: {
          ...aggregate,
          notifications: upsertById(
            aggregate.notifications ?? [],
            record.value,
          ),
        },
      };
    case "saved-view":
      return {
        aggregate: {
          ...aggregate,
          savedViews: upsertById(aggregate.savedViews ?? [], record.value),
        },
      };
  }
  return { aggregate };
}

export function applyOperationsAndScheduleCommand(
  aggregate: ProductionProjectAggregate,
  command: OperationsAndScheduleCommand,
  actorUserId: string,
  at: string,
): ProductionCommandResult {
  switch (command.type) {
    case "upsert-task": {
      assertProjectIdentity(aggregate, command.task);
      const task = normalizeTaskTiming(aggregate, command.task, at);
      const tasks = upsertById(aggregate.tasks, task);
      const cycles = detectTaskDependencyCycles(tasks);
      if (cycles.length > 0) {
        throw new BadRequestException({ message: "작업 의존성에 순환이 있어요.", cycles });
      }
      return { aggregate: { ...aggregate, tasks } };
    }
    case "upsert-task-batch": {
      assertTaskBatchPreconditions(aggregate, command.tasks, command.expectedTasks);
      const absentIds = command.expectedAbsentTaskIds ?? [];
      if (new Set(absentIds).size !== absentIds.length || absentIds.some((id) => !command.tasks.some((task) => task.id === id))) {
        throw new BadRequestException("새 작업 사전 조건이 올바르지 않아요.");
      }
      if (absentIds.some((id) => aggregate.tasks.some((task) => task.id === id))) {
        throw new ConflictException("같은 작업이 이미 저장됐어요. 최신 작업을 확인하세요.");
      }
      let tasks = aggregate.tasks;
      for (const task of command.tasks) {
        assertProjectIdentity(aggregate, task);
        tasks = upsertById(tasks, task);
      }
      const cycles = detectTaskDependencyCycles(tasks);
      if (cycles.length > 0) {
        throw new BadRequestException({ message: "작업 묶음의 의존성에 순환이 있어요.", cycles });
      }
      return {
        aggregate: { ...aggregate, tasks },
        derived: { taskCount: command.tasks.length },
      };
    }
    case "upsert-episode-operations": {
      const applied = applySingleEpisodeOperations(aggregate, command, actorUserId, at);
      const cycles = detectTaskDependencyCycles(applied.aggregate.tasks);
      if (cycles.length > 0) {
        throw new BadRequestException({ message: "회차 공정 의존성에 순환이 있어요.", cycles });
      }
      return {
        aggregate: applied.aggregate,
        derived: {
          episodeId: command.episodeId,
          taskCount: command.tasks.length,
          releaseAt: applied.releaseAt,
        },
      };
    }
    case "batch-upsert-episode-operations": {
      const seenEpisodes = new Set<string>();
      const seenTasks = new Set<string>();
      let next = aggregate;
      let taskCount = 0;
      const episodeIds: string[] = [];
      for (const item of command.items) {
        if (seenEpisodes.has(item.episodeId)) {
          throw new BadRequestException("일괄 회차 저장 목록에 중복 회차 식별자가 있어요.");
        }
        seenEpisodes.add(item.episodeId);
        for (const task of item.tasks) {
          if (seenTasks.has(task.id)) {
            throw new BadRequestException("일괄 회차 저장 목록에 중복 작업 식별자가 있어요.");
          }
          seenTasks.add(task.id);
        }
        const applied = applySingleEpisodeOperations(next, item, actorUserId, at, {
          requireDraftForNewTasks: true,
        });
        next = applied.aggregate;
        taskCount += item.tasks.length;
        episodeIds.push(item.episodeId);
      }
      const cycles = detectTaskDependencyCycles(next.tasks);
      if (cycles.length > 0) {
        throw new BadRequestException({ message: "회차 공정 의존성에 순환이 있어요.", cycles });
      }
      return {
        aggregate: next,
        derived: {
          episodeIds,
          episodeCount: episodeIds.length,
          taskCount,
        },
      };
    }
    case "upsert-operations-record":
      return applyOperationsRecord(aggregate, command);
    case "apply-automation-execution": {
      verifyProductionAutomationCommand(aggregate, command, at);
      if (
        command.tasks.length === 0
        && command.notifications.length === 0
        && command.evaluatedRules.length === 0
      ) {
        throw new BadRequestException("자동화 실행 결과가 비어 있어요.");
      }
      assertTaskBatchPreconditions(aggregate, command.tasks, []);
      const notificationDuplicates = duplicateIds(command.notifications);
      const ruleDuplicates = duplicateIds(command.evaluatedRules);
      if (notificationDuplicates.length > 0 || ruleDuplicates.length > 0) {
        throw new BadRequestException({
          message: "자동화 실행 결과에 중복 식별자가 있어요.",
          notificationDuplicates,
          ruleDuplicates,
        });
      }
      let tasks = aggregate.tasks;
      for (const task of command.tasks) {
        assertProjectIdentity(aggregate, task);
        tasks = upsertById(tasks, task);
      }
      const cycles = detectTaskDependencyCycles(tasks);
      if (cycles.length > 0) {
        throw new BadRequestException({ message: "자동화 업무 의존성에 순환이 있어요.", cycles });
      }
      let next: ProductionProjectAggregate = { ...aggregate, tasks };
      for (const notification of command.notifications) {
        const record: ProductionOperationsRecord = { kind: "notification", value: notification };
        const issues = validateProductionOperationsRecord(next, record);
        if (issues.length > 0) {
          throw new BadRequestException({
            message: "자동화 알림을 저장할 수 없어요.",
            issues,
          });
        }
        next = {
          ...next,
          notifications: upsertById(next.notifications ?? [], notification),
        };
      }
      for (const rule of command.evaluatedRules) {
        const record: ProductionOperationsRecord = { kind: "automation-rule", value: rule };
        const issues = validateProductionOperationsRecord(next, record);
        if (issues.length > 0) {
          throw new BadRequestException({
            message: "자동화 실행 상태를 저장할 수 없어요.",
            issues,
          });
        }
        next = {
          ...next,
          automationRules: upsertById(next.automationRules ?? [], rule),
        };
      }
      return {
        aggregate: next,
        derived: {
          taskCount: command.tasks.length,
          notificationCount: command.notifications.length,
          evaluatedRuleCount: command.evaluatedRules.length,
        },
      };
    }
    case "apply-schedule-scenario": {
      if (!productionScheduleReadiness(aggregate).complete) throw new BadRequestException("schedule_inputs_incomplete");
      const baselineRecord: ProductionOperationsRecord = {
        kind: "schedule-baseline",
        value: command.baseline,
      };
      const issues = [...validateProductionOperationsRecord(aggregate, baselineRecord)];
      let tasks = aggregate.tasks;
      for (const task of command.tasks) {
        assertProjectIdentity(aggregate, task);
        if (!aggregate.tasks.some((entry) => entry.id === task.id)) {
          issues.push(`schedule-task-missing:${task.id}`);
          continue;
        }
        tasks = upsertById(tasks, task);
      }
      const cycles = detectTaskDependencyCycles(tasks);
      if (cycles.length > 0) issues.push("schedule-task-cycle");
      if (issues.length > 0) {
        throw new BadRequestException({
          message: "일정 회복안을 적용할 수 없어요.",
          issues,
          cycles,
        });
      }
      const current = aggregate.scheduleBaselines ?? [];
      const deactivated = command.baseline.active
        ? current.map((baseline) => ({ ...baseline, active: false }))
        : current;
      const next = {
        ...aggregate,
        tasks,
        scheduleBaselines: upsertById(deactivated, command.baseline),
      };
      return {
        aggregate: next,
        derived: { schedule: deriveCriticalPathSchedule(next) },
      };
    }
    case "set-board-order": {
      // 순서는 표시 전용 메타데이터라 작업 상태·승인 규칙을 건드리지 않는다.
      return {
        aggregate: {
          ...aggregate,
          boardOrder: Object.freeze({
            columns: sanitizeBoardOrderColumns(aggregate, command.columns),
          }),
        },
      };
    }
    case "set-project-cover": {
      // 표지는 표시 전용 메타데이터라 작업 상태·승인 규칙을 건드리지 않는다.
      return { aggregate: { ...aggregate, coverImageUrl: command.coverImageUrl } };
    }
    case "rebaseline-task": {
      const task = aggregate.tasks.find((entry) => entry.id === command.taskId);
      if (!task) throw new BadRequestException("재기준화할 작업을 찾을 수 없어요.");
      if (task.sourceAgreementMilestoneId && !command.sourceChangeRequestId) {
        throw new BadRequestException("계약 마일스톤 작업의 재기준화에는 승인된 변경 요청이 필요해요.");
      }
      if (command.sourceChangeRequestId) {
        const request = aggregate.changeRequests.find((entry) => entry.id === command.sourceChangeRequestId);
        if (!request || !["approved", "implementing", "verification", "completed"].includes(request.status)) {
          throw new BadRequestException("승인된 변경 요청을 찾을 수 없어요.");
        }
      }
      const nextTask = Object.freeze({
        ...task,
        baselineDueAt: command.newDueAt,
        dueAt: command.newDueAt,
        statusChangedAt: at,
      });
      return {
        aggregate: {
          ...aggregate,
          tasks: upsertById(aggregate.tasks, nextTask),
        },
        derived: {
          previousBaselineDueAt: task.baselineDueAt ?? task.dueAt,
          nextBaselineDueAt: command.newDueAt,
          reason: command.reason,
        },
      };
    }
  }
}
