import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  evaluateProductionRisks,
  stableProductionFingerprint,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

export function upsertById<T extends { readonly id: string }>(
  values: readonly T[],
  value: T,
): readonly T[] {
  const index = values.findIndex((entry) => entry.id === value.id);
  if (index < 0) return Object.freeze([...values, value]);
  return Object.freeze(values.map((entry, currentIndex) => currentIndex === index ? value : entry));
}

export function actorPartyId(
  aggregate: ProductionProjectAggregate,
  actorUserId: string,
): string | null {
  return aggregate.parties.find((party) => party.accountUserId === actorUserId)?.id ?? null;
}

export function activeActorAssignmentIds(
  aggregate: ProductionProjectAggregate,
  actorUserId: string,
): readonly string[] {
  const partyId = actorPartyId(aggregate, actorUserId);
  if (!partyId) return Object.freeze([]);
  return Object.freeze(aggregate.assignments
    .filter((assignment) => assignment.partyId === partyId && assignment.status === "active")
    .map((assignment) => assignment.id));
}

export function assertProjectIdentity(
  aggregate: ProductionProjectAggregate,
  value: { readonly projectId: string },
): void {
  if (value.projectId !== aggregate.projectId) {
    throw new BadRequestException("명령의 프로젝트 식별자가 현재 프로젝트와 일치하지 않아요.");
  }
}

export function duplicateIds(values: readonly { readonly id: string }[]): readonly string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value.id)) duplicates.add(value.id);
    seen.add(value.id);
  }
  return Object.freeze([...duplicates]);
}

export function assertTaskBatchPreconditions(
  aggregate: ProductionProjectAggregate,
  tasks: ProductionProjectAggregate["tasks"],
  expectedTasks: ProductionProjectAggregate["tasks"],
): void {
  const taskDuplicates = duplicateIds(tasks);
  const expectedDuplicates = duplicateIds(expectedTasks);
  if (taskDuplicates.length > 0 || expectedDuplicates.length > 0) {
    throw new BadRequestException({
      message: "작업 묶음에 중복 식별자가 있어요.",
      taskDuplicates,
      expectedDuplicates,
    });
  }
  if (expectedTasks.length === 0) return;
  const updateIds = new Set(tasks.map((task) => task.id));
  const unrelated = expectedTasks.filter((task) => !updateIds.has(task.id)).map((task) => task.id);
  if (unrelated.length > 0) {
    throw new BadRequestException({
      message: "비교할 작업은 같은 작업 묶음에 포함되어야 해요.",
      taskIds: unrelated,
    });
  }
  const conflicts: string[] = [];
  for (const expected of expectedTasks) {
    assertProjectIdentity(aggregate, expected);
    const current = aggregate.tasks.find((task) => task.id === expected.id);
    if (!current || stableProductionFingerprint(current) !== stableProductionFingerprint(expected)) {
      conflicts.push(expected.id);
    }
  }
  if (conflicts.length > 0) {
    throw new ConflictException({
      message: "다른 변경이 감지되어 작업 묶음을 안전하게 적용하지 않았어요.",
      taskIds: conflicts,
    });
  }
}

export function assertAssignmentCanAct(
  aggregate: ProductionProjectAggregate,
  actorUserId: string,
  assignmentId: string,
): void {
  const partyId = actorPartyId(aggregate, actorUserId);
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId);
  if (!partyId || !assignment || assignment.partyId !== partyId || assignment.status !== "active") {
    throw new ForbiddenException("현재 사용자의 활성 역할 배정으로만 이 결정을 기록할 수 있어요.");
  }
}

export function normalizeTaskTiming(
  aggregate: ProductionProjectAggregate,
  task: ProductionProjectAggregate["tasks"][number],
  at: string,
): ProductionProjectAggregate["tasks"][number] {
  const current = aggregate.tasks.find((entry) => entry.id === task.id) ?? null;
  const statusChanged = current?.status !== task.status;
  const completed = task.status === "approved" || task.status === "done";
  return Object.freeze({
    ...task,
    plannedStartAt: task.plannedStartAt ?? current?.plannedStartAt ?? null,
    baselineDueAt: task.baselineDueAt ?? current?.baselineDueAt ?? task.dueAt,
    statusChangedAt: statusChanged ? at : task.statusChangedAt ?? current?.statusChangedAt ?? at,
    startedAt: task.startedAt ?? current?.startedAt ?? (task.status === "in-progress" ? at : null),
    completedAt: task.completedAt ?? current?.completedAt ?? (completed ? at : null),
    progressPercent: task.progressPercent ?? current?.progressPercent ?? null,
    remainingEstimateHours: task.remainingEstimateHours ?? current?.remainingEstimateHours ?? null,
    linkedRiskIds: Object.freeze([...(task.linkedRiskIds ?? current?.linkedRiskIds ?? [])]),
  });
}

export function evaluateRiskAggregate(
  aggregate: ProductionProjectAggregate,
  at: string,
): { readonly aggregate: ProductionProjectAggregate; readonly derived: unknown } {
  const evaluation = evaluateProductionRisks(aggregate, new Date(at));
  const riskIdsByTask = new Map<string, string[]>();
  for (const risk of evaluation.risks) {
    if (["resolved", "dismissed", "closed"].includes(risk.status)) continue;
    for (const taskId of risk.affectedTaskIds) {
      const values = riskIdsByTask.get(taskId) ?? [];
      values.push(risk.id);
      riskIdsByTask.set(taskId, values);
    }
  }
  const tasks = aggregate.tasks.map((task) => Object.freeze({
    ...task,
    linkedRiskIds: Object.freeze([...(riskIdsByTask.get(task.id) ?? [])]),
  }));
  return {
    aggregate: {
      ...aggregate,
      tasks: Object.freeze(tasks),
      riskSignals: evaluation.signals,
      risks: evaluation.risks,
      riskAssessments: evaluation.assessments,
    },
    derived: {
      riskSummary: evaluation.summary,
      evaluatedAt: evaluation.evaluatedAt,
      scheduleConfidence: evaluation.schedule.confidence,
    },
  };
}

/**
 * 카드 순서 문서를 aggregate 기준으로 정제한다.
 * 클라이언트 pruneBoardOrder와 같은 불변식을 서버에서도 강제한다: 존재하지 않는
 * 작업 id는 버리고, 같은 카드는 처음 등장한 열에만 남기며, 빈 열은 제거한다.
 */
export function sanitizeBoardOrderColumns(
  aggregate: ProductionProjectAggregate,
  columns: Readonly<Record<string, readonly string[]>>,
): Readonly<Record<string, readonly string[]>> {
  const taskIds = new Set(aggregate.tasks.map((task) => task.id));
  const seen = new Set<string>();
  const next: Record<string, readonly string[]> = {};
  for (const [columnId, ids] of Object.entries(columns)) {
    const kept: string[] = [];
    for (const id of ids) {
      if (!taskIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      kept.push(id);
    }
    if (kept.length > 0) next[columnId] = Object.freeze(kept);
  }
  return Object.freeze(next);
}
