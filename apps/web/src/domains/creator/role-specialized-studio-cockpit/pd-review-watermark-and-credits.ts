/**
 * PD/편집자 멀티-타이틀 통합 검수 콕핏(번다운·설정 충돌·플랫폼 규격·병목 재할당) 및
 * 동적 워터마크 스트리밍 · WAL 기여도 정산 통합 진입점(F2·F4·F8·F12 하드닝 적용).
 */

import {
  MANUSCRIPT_COLOR_SPACES,
  PLATFORM_DELIVERY_SPECS,
  RoleCockpitError,
  STUDIO_SPECIALIZED_ROLE_IDS,
  assertAllowedLiteral,
  assertFiniteInRange,
  assertIntegerInRange,
  assertOwnEnum,
  assertRoleCapabilityAuthorized,
  assertSafeIdentifier,
  assertSafeMachineId,
  resolveAuthoritativeActorGrant,
  roundTo,
  type ManuscriptColorSpace,
  type ResolveActorGrantFn,
  type StudioSpecializedRoleId,
  type TargetWebtoonPlatformId,
} from "./role-cockpit-types";

export {
  compileProductionCreditsAndPayout,
  type CompileProductionCreditsInput,
  type ContributorPayoutRow,
  type ProductionCreditsAndPayoutResult,
  type ProductionCreditsServerPolicy,
  type RoleCreditSummaryRow,
  type WalContributionLogEntry,
} from "./production-credits-engine";
export {
  MAX_WATERMARK_SESSION_TTL_SECONDS,
  MIN_WATERMARK_SESSION_TTL_SECONDS,
  createWatermarkNonceReplayGuard,
  issueWatermarkedReviewSession,
  verifyWatermarkedReviewSession,
  type IssueWatermarkedReviewSessionInput,
  type VerifyWatermarkedReviewSessionInput,
  type VerifyWatermarkedReviewSessionResult,
  type WatermarkNonceConsumeFn,
  type WatermarkOverlaySpec,
  type WatermarkRevocationCheckFn,
  type WatermarkVerificationReasonCode,
  type WatermarkedReviewSessionToken,
} from "./watermark-review-session-engine";

export interface TitleWorkerAssignmentInput {
  readonly memberId: string;
  readonly memberName: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly assignedPanels: number;
  readonly completedPanels: number;
  readonly estimatedHoursRemaining: number;
}

export interface StudioCollaboratorCapacityInput {
  readonly memberId: string;
  readonly memberName: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly maxCapacityHours: number;
  readonly currentAssignedHours: number;
  readonly availableForReassignment: boolean;
}

export interface MultiTitleEpisodeStatusInput {
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly targetPlatform: TargetWebtoonPlatformId;
  readonly deadlineMs: number;
  readonly totalPanels: number;
  readonly completedPanels: number;
  readonly idealRemainingPanelsByDay: readonly number[];
  readonly actualRemainingPanelsByDay: readonly number[];
  readonly canvasWidthPx: number;
  readonly panelCount: number;
  readonly colorSpace: ManuscriptColorSpace;
  readonly unresolvedLoreConflicts: readonly string[];
  readonly assignments: readonly TitleWorkerAssignmentInput[];
}

export interface MultiTitlePdDashboardInput {
  readonly actorId: string;
  readonly actorRole: StudioSpecializedRoleId | string;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly authoritativeNowMs: number;
  readonly titles: readonly MultiTitleEpisodeStatusInput[];
  readonly collaboratorPool: readonly StudioCollaboratorCapacityInput[];
}

export interface TitlePlatformComplianceReport {
  readonly platformId: TargetWebtoonPlatformId;
  readonly platformLabelKo: string;
  readonly passed: boolean;
  readonly violationsKo: readonly string[];
}

export interface BottleneckWorkerAlert {
  readonly titleId: string;
  readonly titleName: string;
  readonly memberId: string;
  readonly memberName: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly remainingPanels: number;
  readonly estimatedHoursRemaining: number;
  readonly utilizationRatio: number;
  readonly reasonKo: string;
}

export interface WorkloadReassignmentSuggestion {
  readonly titleId: string;
  readonly titleName: string;
  readonly roleId: StudioSpecializedRoleId;
  readonly fromMemberId: string;
  readonly fromMemberName: string;
  readonly toMemberId: string;
  readonly toMemberName: string;
  readonly suggestedTransferPanels: number;
  readonly suggestedTransferHours: number;
  readonly targetUtilizationAfterRatio: number;
  readonly rationaleKo: string;
}

export interface MultiTitleHealthCard {
  readonly titleId: string;
  readonly titleName: string;
  readonly episodeNumber: number;
  readonly targetPlatform: TargetWebtoonPlatformId;
  readonly completionRatePct: number;
  readonly remainingPanels: number;
  readonly hoursUntilDeadline: number;
  readonly burndownLagPanels: number;
  readonly riskLevel: "on-track" | "watch" | "critical";
  readonly loreConflictCount: number;
  readonly unresolvedLoreConflicts: readonly string[];
  readonly platformCompliance: TitlePlatformComplianceReport;
}

export interface MultiTitlePdDashboardResult {
  readonly authoritativeNowMs: number;
  readonly totalTitles: number;
  readonly criticalTitleCount: number;
  readonly totalLoreConflicts: number;
  readonly totalPlatformViolations: number;
  readonly titleCards: readonly MultiTitleHealthCard[];
  readonly bottleneckAlerts: readonly BottleneckWorkerAlert[];
  readonly reassignmentSuggestions: readonly WorkloadReassignmentSuggestion[];
  readonly aggregateIdealRemainingByDay: readonly number[];
  readonly aggregateActualRemainingByDay: readonly number[];
}

/** PD/편집자 멀티-타이틀 마감 번다운·설정 충돌·플랫폼 규격·병목 재할당 제안을 통합 산출한다. */
export function evaluateMultiTitlePdDashboard(
  input: MultiTitlePdDashboardInput,
): MultiTitlePdDashboardResult {
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.actorId,
    claimedRole: input.actorRole,
    resolveActorGrant: input.resolveActorGrant,
  });
  assertRoleCapabilityAuthorized({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "review-multi-title-dashboard",
  });
  const nowMs = assertIntegerInRange(input.authoritativeNowMs, "authoritativeNowMs", 1_000_000_000_000, 9_999_999_999_999);
  if (!Array.isArray(input.titles as unknown) || input.titles.length === 0) {
    throw new RoleCockpitError("INVALID_INPUT", "검수할 작품 목록이 비어 있습니다.");
  }

  const poolMap = new Map<
    string,
    {
      readonly memberId: string;
      readonly memberName: string;
      readonly roleId: StudioSpecializedRoleId;
      readonly maxCapacityHours: number;
      currentAssignedHours: number;
      readonly availableForReassignment: boolean;
    }
  >();

  for (const member of input.collaboratorPool) {
    const memberId = assertSafeMachineId(member.memberId, "collaborator.memberId");
    const memberName = assertSafeIdentifier(member.memberName, `${memberId}.memberName`);
    const roleId = assertAllowedLiteral(STUDIO_SPECIALIZED_ROLE_IDS, member.roleId, `${memberId}.roleId`);
    const maxCapacityHours = assertFiniteInRange(member.maxCapacityHours, `${memberId}.maxCapacityHours`, 1, 168);
    const currentAssignedHours = assertFiniteInRange(member.currentAssignedHours, `${memberId}.currentAssignedHours`, 0, 300);
    poolMap.set(memberId, {
      memberId,
      memberName,
      roleId,
      maxCapacityHours,
      currentAssignedHours,
      availableForReassignment: member.availableForReassignment === true,
    });
  }

  const titleCards: MultiTitleHealthCard[] = [];
  const bottleneckAlerts: BottleneckWorkerAlert[] = [];
  const reassignmentSuggestions: WorkloadReassignmentSuggestion[] = [];
  let maxDays = 0;
  let criticalTitleCount = 0;
  let totalLoreConflicts = 0;
  let totalPlatformViolations = 0;

  for (const title of input.titles) {
    const titleId = assertSafeMachineId(title.titleId, "title.titleId");
    const titleName = assertSafeIdentifier(title.titleName, `${titleId}.titleName`);
    // F4: 프로토타입 체인 키(__proto__·constructor 등) 우회 차단
    const spec = assertOwnEnum(PLATFORM_DELIVERY_SPECS, title.targetPlatform, `${titleId}.targetPlatform`);
    const colorSpace = assertAllowedLiteral(MANUSCRIPT_COLOR_SPACES, title.colorSpace, `${titleId}.colorSpace`);
    const episodeNumber = assertIntegerInRange(title.episodeNumber, `${titleId}.episodeNumber`, 1, 10000);
    const deadlineMs = assertIntegerInRange(title.deadlineMs, `${titleId}.deadlineMs`, 1_000_000_000_000, 9_999_999_999_999);
    const totalPanels = assertIntegerInRange(title.totalPanels, `${titleId}.totalPanels`, 1, 500);
    const completedPanels = assertIntegerInRange(title.completedPanels, `${titleId}.completedPanels`, 0, totalPanels);
    const canvasWidthPx = assertIntegerInRange(title.canvasWidthPx, `${titleId}.canvasWidthPx`, 320, 4096);
    const panelCount = assertIntegerInRange(title.panelCount, `${titleId}.panelCount`, 1, 500);

    if (
      title.idealRemainingPanelsByDay.length === 0 ||
      title.idealRemainingPanelsByDay.length !== title.actualRemainingPanelsByDay.length
    ) {
      throw new RoleCockpitError("INVALID_INPUT", `작품(${titleId})의 이상/실제 번다운 일별 데이터 길이가 일치하지 않습니다.`);
    }
    for (let i = 0; i < title.idealRemainingPanelsByDay.length; i += 1) {
      assertFiniteInRange(title.idealRemainingPanelsByDay[i], `${titleId}.ideal[${i}]`, 0, 1000);
      assertFiniteInRange(title.actualRemainingPanelsByDay[i], `${titleId}.actual[${i}]`, 0, 1000);
    }
    maxDays = Math.max(maxDays, title.idealRemainingPanelsByDay.length);

    const violationsKo: string[] = [];
    if (canvasWidthPx < spec.minWidthPx || canvasWidthPx > spec.maxWidthPx) {
      violationsKo.push(`${spec.labelKo} 가로 규격(${spec.minWidthPx}~${spec.maxWidthPx}px) 위반: 현재 ${canvasWidthPx}px`);
    }
    if (panelCount < spec.minRecommendedPanels || panelCount > spec.maxRecommendedPanels) {
      violationsKo.push(
        `${spec.labelKo} 권장 컷 수(${spec.minRecommendedPanels}~${spec.maxRecommendedPanels}컷) 이탈: 현재 ${panelCount}컷`,
      );
    }
    if (colorSpace !== spec.requiredColorSpace) {
      violationsKo.push(`${spec.labelKo} 납품 색 공간(${spec.requiredColorSpace}) 불일치: 현재 ${colorSpace}`);
    }
    totalPlatformViolations += violationsKo.length;

    const loreConflicts = title.unresolvedLoreConflicts.map((item) => item.trim()).filter((item) => item.length > 0);
    totalLoreConflicts += loreConflicts.length;

    const remainingPanels = totalPanels - completedPanels;
    const completionRatePct = roundTo((completedPanels / totalPanels) * 100, 1);
    const hoursUntilDeadline = roundTo((deadlineMs - nowMs) / 3_600_000, 1);
    const lastIdx = title.actualRemainingPanelsByDay.length - 1;
    const burndownLagPanels = roundTo(title.actualRemainingPanelsByDay[lastIdx] - title.idealRemainingPanelsByDay[lastIdx], 1);

    let riskLevel: MultiTitleHealthCard["riskLevel"] = "on-track";
    if ((hoursUntilDeadline <= 24 && remainingPanels > 0) || burndownLagPanels >= 12 || violationsKo.length > 0) {
      riskLevel = "critical";
      criticalTitleCount += 1;
    } else if (burndownLagPanels >= 5 || loreConflicts.length > 0 || hoursUntilDeadline <= 48) {
      riskLevel = "watch";
    }

    titleCards.push({
      titleId,
      titleName,
      episodeNumber,
      targetPlatform: spec.platformId,
      completionRatePct,
      remainingPanels,
      hoursUntilDeadline,
      burndownLagPanels,
      riskLevel,
      loreConflictCount: loreConflicts.length,
      unresolvedLoreConflicts: loreConflicts,
      platformCompliance: {
        platformId: spec.platformId,
        platformLabelKo: spec.labelKo,
        passed: violationsKo.length === 0,
        violationsKo,
      },
    });

    for (const assignment of title.assignments) {
      const memberId = assertSafeMachineId(assignment.memberId, `${titleId}.assignment.memberId`);
      const memberName = assertSafeIdentifier(assignment.memberName, `${memberId}.memberName`);
      const roleId = assertAllowedLiteral(STUDIO_SPECIALIZED_ROLE_IDS, assignment.roleId, `${memberId}.roleId`);
      const assignedPanels = assertIntegerInRange(assignment.assignedPanels, `${memberId}.assignedPanels`, 0, 500);
      const donePanels = assertIntegerInRange(assignment.completedPanels, `${memberId}.completedPanels`, 0, assignedPanels);
      const estHours = assertFiniteInRange(assignment.estimatedHoursRemaining, `${memberId}.estimatedHoursRemaining`, 0, 240);
      const workerRemainingPanels = assignedPanels - donePanels;
      const poolMember = poolMap.get(memberId);
      const utilizationRatio = poolMember
        ? roundTo(poolMember.currentAssignedHours / poolMember.maxCapacityHours, 2)
        : roundTo(estHours / 20, 2);

      const isBottleneck =
        utilizationRatio > 1.0 || (riskLevel === "critical" && workerRemainingPanels >= 6 && estHours >= 8);
      if (!isBottleneck || workerRemainingPanels <= 0) continue;

      bottleneckAlerts.push({
        titleId,
        titleName,
        memberId,
        memberName,
        roleId,
        remainingPanels: workerRemainingPanels,
        estimatedHoursRemaining: estHours,
        utilizationRatio,
        reasonKo:
          utilizationRatio > 1.0
            ? `가용 부하 ${Math.round(utilizationRatio * 100)}% 초과(잔여 ${workerRemainingPanels}컷 / ${estHours}시간)`
            : `마감 임박 작품에서 잔여 ${workerRemainingPanels}컷(${estHours}시간) 집중`,
      });

      const hoursPerPanel = estHours > 0 ? estHours / workerRemainingPanels : 1;
      const candidates = [...poolMap.values()]
        .filter(
          (candidate) =>
            candidate.memberId !== memberId &&
            candidate.roleId === roleId &&
            candidate.availableForReassignment &&
            candidate.currentAssignedHours / candidate.maxCapacityHours < 0.72,
        )
        .sort(
          (a, b) =>
            b.maxCapacityHours * 0.9 - b.currentAssignedHours - (a.maxCapacityHours * 0.9 - a.currentAssignedHours),
        );

      // F12: 컷 수·시간 일관성 검증 + 90% 상한 엄수 + 원본 작업자 부하 차감
      for (const candidate of candidates) {
        const safeSpareHours = Math.max(0, candidate.maxCapacityHours * 0.9 - candidate.currentAssignedHours);
        const excessHours = poolMember
          ? Math.max(0, poolMember.currentAssignedHours - poolMember.maxCapacityHours * 0.85)
          : Math.max(0, estHours * 0.4);
        const budgetHours = Math.min(safeSpareHours, excessHours, estHours);
        if (budgetHours < 0.25) continue;

        const transferPanels = Math.min(workerRemainingPanels, Math.floor(budgetHours / Math.max(0.25, hoursPerPanel)));
        if (transferPanels < 1) continue;

        const transferHours = roundTo(transferPanels * hoursPerPanel, 1);
        if (transferHours < 0.25 || transferHours > safeSpareHours + 1e-6) continue;

        candidate.currentAssignedHours = roundTo(candidate.currentAssignedHours + transferHours, 1);
        if (poolMember) {
          poolMember.currentAssignedHours = roundTo(Math.max(0, poolMember.currentAssignedHours - transferHours), 1);
        }
        const targetUtilizationAfterRatio = roundTo(
          candidate.currentAssignedHours / candidate.maxCapacityHours,
          2,
        );

        reassignmentSuggestions.push({
          titleId,
          titleName,
          roleId,
          fromMemberId: memberId,
          fromMemberName: memberName,
          toMemberId: candidate.memberId,
          toMemberName: candidate.memberName,
          suggestedTransferPanels: transferPanels,
          suggestedTransferHours: transferHours,
          targetUtilizationAfterRatio,
          rationaleKo: `${memberName} 병목 컷 중 ${transferPanels}컷(${transferHours}시간)을 여유 인력 ${candidate.memberName}(이관 후 부하 ${Math.round(targetUtilizationAfterRatio * 100)}%)에게 분산 권장`,
        });
        break;
      }
    }
  }

  const aggregateIdealRemainingByDay = Array.from({ length: maxDays }, (_, dayIdx) =>
    roundTo(
      input.titles.reduce((sum, item) => sum + (item.idealRemainingPanelsByDay[dayIdx] ?? item.idealRemainingPanelsByDay.at(-1) ?? 0), 0),
      1,
    ),
  );
  const aggregateActualRemainingByDay = Array.from({ length: maxDays }, (_, dayIdx) =>
    roundTo(
      input.titles.reduce((sum, item) => sum + (item.actualRemainingPanelsByDay[dayIdx] ?? item.actualRemainingPanelsByDay.at(-1) ?? 0), 0),
      1,
    ),
  );

  return {
    authoritativeNowMs: nowMs,
    totalTitles: titleCards.length,
    criticalTitleCount,
    totalLoreConflicts,
    totalPlatformViolations,
    titleCards,
    bottleneckAlerts,
    reassignmentSuggestions,
    aggregateIdealRemainingByDay,
    aggregateActualRemainingByDay,
  };
}
