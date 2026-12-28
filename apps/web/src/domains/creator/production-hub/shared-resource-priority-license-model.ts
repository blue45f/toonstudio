import type {
  ProductionProjectAggregate,
  ProductionRoleType,
  ProductionTask,
} from "@toonstudio/contracts/production";
import { parseProductionTimeMs } from "./production-model-primitives";
import {
  SHARED_RESOURCE_HORIZON_DAYS,
  SHARED_RESOURCE_DEFAULT_WEEKLY_CAPACITY_HOURS,
  SHARED_RESOURCE_TIGHT_LOAD_RATIO,
  CLOSED_TASK_STATUSES,
  MOVABLE_TASK_STATUSES,
  type SharedPriorityBand,
  type SharedPriorityScore,
  HOUR_MS,
  scoreSharedTaskPriority,
  type AssetLicenseUse,
  type AssetLicenseMetadata,
  type AssetLicenseCheckResult,
  checkAssetLicense,
  licenseUseForRequirement,
  type SharedResourcePoolLoad,
  type SharedPersonLoad,
} from "./shared-resource-license-evaluation";

/**
 * 공유 자원 우선순위 규칙과 라이선스 자동 검사.
 *
 * 배경: 배경팀·채색팀 같은 공유 인력 풀과 공용 에셋은 여러 작품이 동시에
 * 끌어다 쓴다. 지금까지는 작품별로만 보여서 "어느 작품 작업부터 처리해야
 * 하는지"와 "이 에셋을 다른 작품에 나눠 써도 되는지"를 사람이 기억에
 * 의존해 판단했다. 이 모듈은 그 두 판단을 명문화된 규칙으로 고정한다.
 *
 * 근거(체크리스트 항목): Qvisten Animation의 Qube! 도입 사례
 * (https://www.4rfv.com/CWOO6KEMZDKT/qube-rewires-render-pipeline-at-scandinavias-biggest-animation-studio.htm)
 * — 렌더 잡의 우선순위를 자동 판별하고 라이선스를 인식해 배분하는 방식.
 * 여기서는 렌더 잡 대신 제작 작업·에셋 배분에 같은 원리를 적용한다:
 * 마감·공정 단계 기반 우선순위 점수와, 사용·배분 시점의 라이선스 자동 검사.
 * 라이선스 상업성 섹션(라이선스 감사)의 원칙 — 상업 이용 불가·불명확한
 * 자산은 배분하지 않는다 — 을 검사 규칙의 차단 조건으로 그대로 잇는다.
 *
 * 정직성 규칙:
 * - 견적이 없는 작업은 0시간으로 지어내지 않고 unknownEstimate로 따로 센다.
 * - 자원 달력이 없는 사람은 기본 용량(40h)을 쓰되 capacitySource로 구분한다.
 *   같은 사람이 여러 작품에 배정돼도 용량은 작품 수만큼 불리지 않는다
 *   (사람의 한 주는 하나다 — 달력 중 가장 큰 weeklyHours를 그 사람의 용량으로 본다).
 * - 라이선스 메타데이터가 없는 에셋은 "검사 통과"가 아니라 차단이다.
 *   모르는 것을 허용으로 지어내지 않는다.
 * - 모든 정렬은 결정적이다(점수 → 마감 → id 코드포인트). localeCompare를 쓰지 않는다.
 */

export {
  SHARED_RESOURCE_HORIZON_DAYS,
  SHARED_RESOURCE_DEFAULT_WEEKLY_CAPACITY_HOURS,
  SHARED_RESOURCE_TIGHT_LOAD_RATIO,
  LICENSE_EXPIRY_WARNING_DAYS,
  SHARED_RESOURCE_PRIORITY_POLICY,
  SHARED_PRIORITY_BAND_LABELS,
  SHARED_PRIORITY_REASON_LABELS,
  scoreSharedTaskPriority,
  ASSET_LICENSE_USE_LABELS,
  checkAssetLicense,
  evaluateAssetAllocations,
  licenseUseForRequirement,
} from "./shared-resource-license-evaluation";
export type {
  SharedPriorityBand,
  SharedPriorityReasonCode,
  SharedPriorityScore,
  AssetLicenseUse,
  AssetLicenseMetadata,
  AssetLicenseCheckContext,
  AssetLicenseIssueCode,
  AssetLicenseIssue,
  AssetLicenseCheckResult,
  AssetAllocationRequest,
  AssetAllocationDecision,
  SharedResourcePoolLoad,
  SharedPersonLoad,
} from "./shared-resource-license-evaluation";

export interface SharedPriorityQueueEntry {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly projectId: string;
  readonly projectTitle: string;
  readonly processKey: string;
  readonly requiredRole: ProductionRoleType | null;
  readonly status: ProductionTask["status"];
  readonly dueAt: string | null;
  readonly assigneePartyIds: readonly string[];
  readonly assigneeNames: readonly string[];
  readonly remainingHours: number | null;
  readonly score: SharedPriorityScore;
  /** 이 작업이 필요로 하는 에셋 요구 중 라이선스 차단이 있으면 true. */
  readonly licenseBlocked: boolean;
  readonly licenseBlockedAssetIds: readonly string[];
}

export interface SharedAllocationSuggestion {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly projectId: string;
  readonly projectTitle: string;
  readonly toPartyId: string;
  readonly toName: string;
  readonly roleType: ProductionRoleType;
  readonly hours: number | null;
  readonly reason: "unassigned" | "pool-overload";
  readonly priorityBand: SharedPriorityBand;
}

export interface SharedResourceBoard {
  readonly horizonStartAt: string;
  readonly horizonEndAt: string;
  readonly pools: readonly SharedResourcePoolLoad[];
  readonly people: readonly SharedPersonLoad[];
  readonly queue: readonly SharedPriorityQueueEntry[];
  /** 작품별 열린 에셋 요구에 대한 자동 검사 결과 (차단 → 경고 → 허용 순). */
  readonly assetChecks: readonly (AssetLicenseCheckResult & {
    readonly projectId: string;
    readonly use: AssetLicenseUse;
    readonly requirementId: string;
  })[];
  readonly blockedAssetCount: number;
  readonly suggestions: readonly SharedAllocationSuggestion[];
  readonly unknownEstimateCount: number;
}

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function remainingHoursOf(task: ProductionTask): number | null {
  if (typeof task.remainingEstimateHours === "number") return task.remainingEstimateHours;
  return task.estimateHours ? task.estimateHours.likely : null;
}

interface PersonAccumulator {
  partyId: string;
  displayName: string;
  roleTypes: Set<ProductionRoleType>;
  projectIds: Set<string>;
  openTaskCount: number;
  loadHours: number;
  capacityHours: number;
  hasCalendar: boolean;
  overdueCount: number;
}

interface PoolAccumulator {
  roleType: ProductionRoleType;
  memberPartyIds: Set<string>;
  openTaskCount: number;
  loadHours: number;
  overdueCount: number;
  unknownEstimateCount: number;
}

/**
 * 부하 통합 뷰를 만든다. 인력 부하는 "사람"과 "역할 풀" 두 축으로 집계하고,
 * 우선순위 큐는 전 작품의 열린 작업을 하나의 순서로 정렬한다.
 * 에셋 검사는 작품별 열린 AssetRequirement 전부에 대해 자동 실행한다:
 * 요구 작품·용도(재사용이면 공유) 기준으로 판정하고, 라이선스 차단된
 * 에셋이 필요한 작업은 큐에서 licenseBlocked로 표시해 배분 제안에서 뺀다.
 */
export function buildSharedResourceBoard(
  aggregates: readonly ProductionProjectAggregate[],
  options: {
    readonly now: Date;
    readonly licenses?: readonly AssetLicenseMetadata[];
    readonly commercialContext?: boolean;
    readonly horizonDays?: number;
  },
): SharedResourceBoard {
  const now = options.now;
  const nowMs = now.getTime();
  const horizonDays = options.horizonDays ?? SHARED_RESOURCE_HORIZON_DAYS;
  const horizonEndMs = nowMs + horizonDays * 24 * HOUR_MS;
  const licenses = options.licenses ?? [];
  const licenseById = new Map(licenses.map((license) => [license.assetId, license]));

  // --- 에셋 자동 검사 (작품별 열린 요구 전수) ---
  const assetChecks: (AssetLicenseCheckResult & {
    projectId: string;
    use: AssetLicenseUse;
    requirementId: string;
  })[] = [];
  /** projectId → 차단된 requirement id 집합. 큐의 licenseBlocked 표시에 쓴다. */
  const blockedRequirementIdsByProject = new Map<string, Set<string>>();
  for (const aggregate of aggregates) {
    for (const requirement of aggregate.assetRequirements) {
      if (requirement.status === "cancelled") continue;
      const use = licenseUseForRequirement(requirement);
      const result = checkAssetLicense(
        licenseById.get(requirement.id) ?? null,
        {
          projectId: aggregate.projectId,
          use,
          commercialContext: options.commercialContext ?? true,
          at: now,
        },
        { assetId: requirement.id, title: requirement.title },
      );
      assetChecks.push({ ...result, projectId: aggregate.projectId, use, requirementId: requirement.id });
      if (result.verdict === "block") {
        const set = blockedRequirementIdsByProject.get(aggregate.projectId) ?? new Set<string>();
        set.add(requirement.id);
        blockedRequirementIdsByProject.set(aggregate.projectId, set);
      }
    }
  }
  const verdictRank = { block: 0, warn: 1, allow: 2 } as const;
  assetChecks.sort(
    (a, b) =>
      verdictRank[a.verdict] - verdictRank[b.verdict] ||
      compareCodePoint(a.projectId, b.projectId) ||
      compareCodePoint(a.assetId, b.assetId),
  );

  // --- 사람·풀·큐 집계 ---
  const people = new Map<string, PersonAccumulator>();
  const pools = new Map<ProductionRoleType, PoolAccumulator>();
  const queue: SharedPriorityQueueEntry[] = [];
  let unknownEstimateCount = 0;

  const ensurePool = (roleType: ProductionRoleType): PoolAccumulator => {
    const existing = pools.get(roleType);
    if (existing) return existing;
    const created: PoolAccumulator = {
      roleType,
      memberPartyIds: new Set(),
      openTaskCount: 0,
      loadHours: 0,
      overdueCount: 0,
      unknownEstimateCount: 0,
    };
    pools.set(roleType, created);
    return created;
  };

  for (const aggregate of aggregates) {
    const partyNameById = new Map(aggregate.parties.map((party) => [party.id, party.publicDisplayName]));
    const assignmentById = new Map(aggregate.assignments.map((assignment) => [assignment.id, assignment]));
    const stepIndexByKey = new Map(
      (aggregate.workflowProfile?.steps ?? []).map((step, index) => [step.key, index] as const),
    );
    const stepCount = aggregate.workflowProfile?.steps.length ?? 0;
    const requiredRoleByProcess = new Map(
      (aggregate.workflowProfile?.steps ?? []).map((step) => [step.key, step.defaultRole] as const),
    );

    // 후행 대기 수: 닫히지 않은 작업의 dependencyTaskIds를 센다.
    const downstreamWaiting = new Map<string, number>();
    for (const task of aggregate.tasks) {
      if (CLOSED_TASK_STATUSES.has(task.status)) continue;
      for (const dependencyId of task.dependencyTaskIds) {
        downstreamWaiting.set(dependencyId, (downstreamWaiting.get(dependencyId) ?? 0) + 1);
      }
    }

    // 사람 용량: 배정별 달력 중 가장 큰 weeklyHours (작품 수로 불리지 않는다).
    const capacityByParty = new Map<string, { hours: number; hasCalendar: boolean }>();
    for (const calendar of aggregate.resourceCalendars ?? []) {
      const assignment = assignmentById.get(calendar.assignmentId);
      if (!assignment) continue;
      const current = capacityByParty.get(assignment.partyId) ?? { hours: 0, hasCalendar: false };
      capacityByParty.set(assignment.partyId, {
        hours: Math.max(current.hours, calendar.weeklyHours),
        hasCalendar: true,
      });
    }
    for (const assignment of aggregate.assignments) {
      if (assignment.status === "ended") continue;
      const capacity = capacityByParty.get(assignment.partyId);
      const existing = people.get(assignment.partyId);
      const base: PersonAccumulator = existing ?? {
        partyId: assignment.partyId,
        displayName: partyNameById.get(assignment.partyId) ?? assignment.partyId,
        roleTypes: new Set(),
        projectIds: new Set(),
        openTaskCount: 0,
        loadHours: 0,
        capacityHours: 0,
        hasCalendar: false,
        overdueCount: 0,
      };
      base.roleTypes.add(assignment.roleType);
      base.projectIds.add(aggregate.projectId);
      if (capacity?.hasCalendar) {
        base.capacityHours = Math.max(base.capacityHours, capacity.hours);
        base.hasCalendar = true;
      }
      people.set(assignment.partyId, base);
      ensurePool(assignment.roleType).memberPartyIds.add(assignment.partyId);
    }

    const blockedRequirements = blockedRequirementIdsByProject.get(aggregate.projectId);
    // 작업 ↔ 에셋 요구 연결: 같은 작품의 컷 계획이 요구를 참조하면 그 작업 범위와 잇는다.
    const requirementIdsByScopeId = new Map<string, Set<string>>();
    for (const cut of aggregate.cutPlans) {
      for (const requirementId of cut.assetRequirementIds) {
        const set = requirementIdsByScopeId.get(cut.cutId) ?? new Set<string>();
        set.add(requirementId);
        requirementIdsByScopeId.set(cut.cutId, set);
      }
    }

    for (const task of aggregate.tasks) {
      if (CLOSED_TASK_STATUSES.has(task.status)) continue;
      const dueMs = parseProductionTimeMs(task.dueAt);
      const overdue = dueMs !== null && dueMs < nowMs;
      const inHorizon = overdue || dueMs === null || dueMs <= horizonEndMs;
      const remaining = remainingHoursOf(task);
      const requiredRole = requiredRoleByProcess.get(task.processKey) ?? null;
      const assigneePartyIds: string[] = [];
      const assigneeNames: string[] = [];
      for (const assignmentId of task.assignmentIds) {
        const assignment = assignmentById.get(assignmentId);
        if (!assignment) continue;
        assigneePartyIds.push(assignment.partyId);
        assigneeNames.push(partyNameById.get(assignment.partyId) ?? assignment.partyId);
      }

      const linkedRequirementIds = requirementIdsByScopeId.get(task.scope.id) ?? new Set<string>();
      const licenseBlockedAssetIds = [...linkedRequirementIds].filter((id) =>
        blockedRequirements?.has(id),
      );

      queue.push({
        taskId: task.id,
        taskTitle: task.title,
        projectId: aggregate.projectId,
        projectTitle: aggregate.title,
        processKey: task.processKey,
        requiredRole,
        status: task.status,
        dueAt: task.dueAt,
        assigneePartyIds,
        assigneeNames,
        remainingHours: remaining,
        score: scoreSharedTaskPriority({
          task,
          workflowStepIndex: stepIndexByKey.get(task.processKey) ?? null,
          workflowStepCount: stepCount,
          downstreamWaitingCount: downstreamWaiting.get(task.id) ?? 0,
          now,
        }),
        licenseBlocked: licenseBlockedAssetIds.length > 0,
        licenseBlockedAssetIds,
      });

      if (!inHorizon) continue;
      if (remaining === null) unknownEstimateCount += 1;
      const shareCount = Math.max(1, assigneePartyIds.length);
      const sharedHours = remaining === null ? 0 : remaining / shareCount;

      if (requiredRole) {
        const pool = ensurePool(requiredRole);
        pool.openTaskCount += 1;
        pool.loadHours += remaining ?? 0;
        if (overdue) pool.overdueCount += 1;
        if (remaining === null) pool.unknownEstimateCount += 1;
      }
      for (const partyId of assigneePartyIds) {
        const person = people.get(partyId);
        if (!person) continue;
        person.openTaskCount += 1;
        person.loadHours += sharedHours;
        if (overdue) person.overdueCount += 1;
      }
    }
  }

  queue.sort((a, b) => {
    if (b.score.score !== a.score.score) return b.score.score - a.score.score;
    const dueA = parseProductionTimeMs(a.dueAt);
    const dueB = parseProductionTimeMs(b.dueAt);
    if (dueA !== dueB) {
      if (dueA === null) return 1;
      if (dueB === null) return -1;
      return dueA - dueB;
    }
    return compareCodePoint(a.taskId, b.taskId);
  });

  const personLoads: SharedPersonLoad[] = [...people.values()]
    .map((person) => {
      const capacityHours = person.hasCalendar
        ? person.capacityHours
        : SHARED_RESOURCE_DEFAULT_WEEKLY_CAPACITY_HOURS;
      // 부하는 horizon(기본 14일=2주) 창 기준이라 용량도 같은 창으로 환산한다.
      const windowCapacity = capacityHours * (horizonDays / 7);
      const loadRatio = windowCapacity > 0 ? person.loadHours / windowCapacity : 0;
      return {
        partyId: person.partyId,
        displayName: person.displayName,
        roleTypes: [...person.roleTypes].sort(compareCodePoint),
        projectIds: [...person.projectIds].sort(compareCodePoint),
        openTaskCount: person.openTaskCount,
        loadHours: Math.round(person.loadHours * 10) / 10,
        capacityHours: windowCapacity,
        capacitySource: person.hasCalendar ? ("calendar" as const) : ("default" as const),
        loadRatio: Math.round(loadRatio * 1000) / 1000,
        state: loadRatio > 1 ? ("over" as const) : loadRatio >= SHARED_RESOURCE_TIGHT_LOAD_RATIO ? ("tight" as const) : ("ok" as const),
        overdueCount: person.overdueCount,
      };
    })
    .sort((a, b) => b.loadRatio - a.loadRatio || compareCodePoint(a.partyId, b.partyId));

  const personById = new Map(personLoads.map((person) => [person.partyId, person]));
  const poolLoads: SharedResourcePoolLoad[] = [...pools.values()]
    .map((pool) => {
      let capacityHours = 0;
      let calendarMembers = 0;
      for (const partyId of pool.memberPartyIds) {
        const person = personById.get(partyId);
        if (!person) continue;
        capacityHours += person.capacityHours;
        if (person.capacitySource === "calendar") calendarMembers += 1;
      }
      const loadRatio = capacityHours > 0 ? pool.loadHours / capacityHours : 0;
      return {
        roleType: pool.roleType,
        memberPartyIds: [...pool.memberPartyIds].sort(compareCodePoint),
        memberCount: pool.memberPartyIds.size,
        openTaskCount: pool.openTaskCount,
        loadHours: Math.round(pool.loadHours * 10) / 10,
        capacityHours,
        capacitySource:
          pool.memberPartyIds.size === 0 || calendarMembers === 0
            ? ("default" as const)
            : calendarMembers === pool.memberPartyIds.size
              ? ("calendar" as const)
              : ("mixed" as const),
        loadRatio: Math.round(loadRatio * 1000) / 1000,
        state:
          pool.openTaskCount === 0
            ? ("idle" as const)
            : loadRatio > 1
              ? ("over" as const)
              : loadRatio >= SHARED_RESOURCE_TIGHT_LOAD_RATIO
                ? ("tight" as const)
                : ("ok" as const),
        overdueCount: pool.overdueCount,
        unknownEstimateCount: pool.unknownEstimateCount,
      };
    })
    .sort((a, b) => b.loadRatio - a.loadRatio || compareCodePoint(a.roleType, b.roleType));

  // --- 배분 제안: 우선순위 높은 순으로, 미배정·풀 과부하 작업을 여유 있는 사람에게 ---
  // 라이선스 차단 작업은 제안에서 제외한다(권리부터 풀어야 한다).
  // 진행 중·검수 중 작업은 옮기지 않는다(MOVABLE만).
  const suggestions: SharedAllocationSuggestion[] = [];
  const projectedLoad = new Map(personLoads.map((person) => [person.partyId, person.loadHours]));
  const projectedCapacity = new Map(personLoads.map((person) => [person.partyId, person.capacityHours]));
  const overloadedRoles = new Set(
    poolLoads.filter((pool) => pool.state === "over").map((pool) => pool.roleType),
  );
  for (const entry of queue) {
    if (entry.licenseBlocked) continue;
    if (!MOVABLE_TASK_STATUSES.has(entry.status)) continue;
    if (!entry.requiredRole) continue;
    const isUnassigned = entry.assigneePartyIds.length === 0;
    if (!isUnassigned && !overloadedRoles.has(entry.requiredRole)) continue;
    const candidates = personLoads
      .filter((person) => person.roleTypes.includes(entry.requiredRole as ProductionRoleType))
      .filter((person) => !entry.assigneePartyIds.includes(person.partyId))
      .map((person) => ({
        person,
        ratio:
          (projectedCapacity.get(person.partyId) ?? 0) > 0
            ? (projectedLoad.get(person.partyId) ?? 0) / (projectedCapacity.get(person.partyId) ?? 1)
            : 0,
      }))
      .filter((candidate) => candidate.ratio < 1)
      .sort((a, b) => a.ratio - b.ratio || compareCodePoint(a.person.partyId, b.person.partyId));
    const chosen = candidates[0];
    if (!chosen) continue;
    suggestions.push({
      taskId: entry.taskId,
      taskTitle: entry.taskTitle,
      projectId: entry.projectId,
      projectTitle: entry.projectTitle,
      toPartyId: chosen.person.partyId,
      toName: chosen.person.displayName,
      roleType: entry.requiredRole,
      hours: entry.remainingHours,
      reason: isUnassigned ? "unassigned" : "pool-overload",
      priorityBand: entry.score.band,
    });
    if (entry.remainingHours !== null) {
      projectedLoad.set(
        chosen.person.partyId,
        (projectedLoad.get(chosen.person.partyId) ?? 0) + entry.remainingHours,
      );
    }
  }

  return {
    horizonStartAt: now.toISOString(),
    horizonEndAt: new Date(horizonEndMs).toISOString(),
    pools: poolLoads,
    people: personLoads,
    queue,
    assetChecks,
    blockedAssetCount: assetChecks.filter((check) => check.verdict === "block").length,
    suggestions,
    unknownEstimateCount,
  };
}

/** 공유 풀(역할) 표시 이름. 배경팀·채색팀처럼 현장에서 부르는 이름 우선. */
export const SHARED_POOL_ROLE_LABELS: Readonly<Record<ProductionRoleType, { readonly ko: string; readonly en: string }>> = Object.freeze({
  "story-lead": { ko: "스토리 리드", en: "Story lead" }, writer: { ko: "글작가", en: "Writer" }, "adaptation-writer": { ko: "각색 작가", en: "Adaptation writer" },
  "associate-writer": { ko: "보조 글작가", en: "Associate writer" }, "storyboard-artist": { ko: "콘티팀", en: "Storyboard team" }, "associate-artist": { ko: "보조 그림작가", en: "Associate artist" },
  "art-lead": { ko: "작화 리드", en: "Art lead" }, "line-artist": { ko: "선화팀", en: "Line art team" }, colorist: { ko: "채색팀", en: "Color team" },
  "background-artist": { ko: "배경팀", en: "Background team" }, letterer: { ko: "식자팀", en: "Lettering team" }, localizer: { ko: "번역·현지화", en: "Localization" },
  editor: { ko: "편집", en: "Editor" }, producer: { ko: "프로듀서", en: "Producer" }, "rights-reviewer": { ko: "권리 검수", en: "Rights review" },
  assistant: { ko: "어시스턴트", en: "Assistant" }, "line-assistant": { ko: "선화 어시", en: "Line assistant" }, "flat-color-assistant": { ko: "밑색 어시", en: "Flat-color assistant" },
  "shading-assistant": { ko: "명암 어시", en: "Shading assistant" }, "background-assistant": { ko: "배경 어시", en: "Background assistant" }, "effect-assistant": { ko: "이펙트 어시", en: "FX assistant" },
  "lettering-assistant": { ko: "식자 어시", en: "Lettering assistant" }, "layout-artist": { ko: "레이아웃팀", en: "Layout team" },
  "key-animator": { ko: "원화팀", en: "Key animation team" }, "inbetween-animator": { ko: "동화팀", en: "In-between team" },
  compositor: { ko: "촬영·합성팀", en: "Compositing team" }, vendor: { ko: "외주", en: "Vendor" },
});
