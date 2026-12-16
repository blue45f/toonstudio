import { BadRequestException } from "@nestjs/common";
import {
  evaluateHandoffReadiness,
  resolveDecisionAuthority,
  transitionEpisodeCollaboration,
  transitionHandoff,
  validateAssetRequirement,
  validateCutPlan,
  validateDecisionRecord,
  validateEpisodePlan,
  validatePlanningRevision,
  validateProductionRisk,
  validateProjectBrief,
  validateScenePlan,
  validateSeasonPlan,
  validateSeriesMaster,
  type EpisodeCollaboration,
  type ProductionProjectAggregate,
  type StoryToArtHandoffPackage,
} from "@toonstudio/contracts/production";

import {
  assertAssignmentCanAct,
  assertProjectIdentity,
  upsertById,
} from "./command-state-helpers";
import type { PlanningRecordCommand, ProductionCommandResult } from "./command-types";

export function applyEpisodeCommand(
  aggregate: ProductionProjectAggregate,
  episode: EpisodeCollaboration,
): ProductionProjectAggregate {
  assertProjectIdentity(aggregate, episode);
  const current = aggregate.episodes.find((entry) => entry.id === episode.id);
  let nextEpisode = episode;
  if (!current) {
    if (episode.revision !== 0 || !["episode-planning", "story-drafting"].includes(episode.state)) {
      throw new BadRequestException("새 회차 협업은 기획 또는 스토리 초안 상태의 revision 0으로 시작해야 해요.");
    }
  } else if (current.state !== episode.state) {
    nextEpisode = transitionEpisodeCollaboration(current, episode.state, {
      at: episode.updatedAt,
      narrativeRevisionRef: episode.narrativeRevisionRef,
      visualRevisionRef: episode.visualRevisionRef,
      integratedRevisionRef: episode.integratedRevisionRef,
      activeHandoffId: episode.activeHandoffId,
      openBlockerCount: episode.openBlockerCount,
      storyLockApproved: episode.storyLockApproved,
      thumbnailLockApproved: episode.thumbnailLockApproved,
      jointProofApproved: episode.jointProofApproved,
      creditPreflightPassed: episode.creditPreflightPassed,
      publicationPreflightPassed: episode.publicationPreflightPassed,
    });
  } else {
    nextEpisode = Object.freeze({ ...current, ...episode, revision: current.revision + 1 });
  }
  return { ...aggregate, episodes: upsertById(aggregate.episodes, nextEpisode) };
}

export function applyHandoffCommand(
  aggregate: ProductionProjectAggregate,
  handoff: StoryToArtHandoffPackage,
): ProductionCommandResult {
  assertProjectIdentity(aggregate, handoff);
  const readiness = evaluateHandoffReadiness({
    package: handoff,
    clarifications: aggregate.clarifications.filter((thread) => thread.handoffId === handoff.id),
  });
  const current = aggregate.handoffs.find((entry) => entry.id === handoff.id);
  let next = handoff;
  if (current && current.status !== handoff.status) {
    next = transitionHandoff(current, handoff.status, {
      readiness,
      assignmentId: handoff.acceptedByAssignmentId ?? undefined,
      at: handoff.acceptedAt ?? handoff.createdAt,
    });
    next = Object.freeze({ ...handoff, ...next, handoffRevision: current.handoffRevision + 1 });
  }
  if (["accepted-by-art", "production-started"].includes(next.status) && !readiness.ready) {
    throw new BadRequestException({
      message: "인수인계 준비 조건이 충족되지 않았어요.",
      readiness,
    });
  }
  return {
    aggregate: { ...aggregate, handoffs: upsertById(aggregate.handoffs, next) },
    derived: { readiness },
  };
}

function assertApprovedPlanningEvidence(
  aggregate: ProductionProjectAggregate,
  record: PlanningRecordCommand,
): void {
  if (
    !("approvedByAssignmentIds" in record.value)
    || !("status" in record.value)
    || (record.value.status !== "approved" && record.value.status !== "locked")
  ) {
    return;
  }
  const activeIds = new Set(aggregate.assignments
    .filter((assignment) => assignment.status === "active")
    .map((assignment) => assignment.id));
  const inactive = record.value.approvedByAssignmentIds.filter(
    (assignmentId) => !activeIds.has(assignmentId),
  );
  const approvals = new Set(aggregate.reviewDecisions
    .filter((decision) => decision.reviewRoundId === record.value.id
      && (decision.value === "approve" || decision.value === "approve-with-conditions"))
    .map((decision) => decision.assignmentId));
  const missingEvidence = record.value.approvedByAssignmentIds.filter(
    (assignmentId) => !approvals.has(assignmentId),
  );
  if (inactive.length > 0 || missingEvidence.length > 0) {
    throw new BadRequestException({
      message: "승인된 기획 문서의 역할·검수 증빙이 부족해요.",
      inactiveAssignmentIds: inactive,
      missingApprovalEvidenceAssignmentIds: missingEvidence,
    });
  }
}

export function applyPlanningRecord(
  aggregate: ProductionProjectAggregate,
  record: PlanningRecordCommand,
  actorUserId: string,
): ProductionProjectAggregate {
  assertProjectIdentity(aggregate, record.value);
  assertApprovedPlanningEvidence(aggregate, record);
  switch (record.kind) {
    case "project-brief": {
      const current = aggregate.projectBriefs.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateProjectBrief(record.value),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "Project Brief를 저장할 수 없어요.", issues });
      return { ...aggregate, projectBriefs: upsertById(aggregate.projectBriefs, record.value) };
    }
    case "series-master": {
      const current = aggregate.seriesMasters.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateSeriesMaster(record.value),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "Series Master를 저장할 수 없어요.", issues });
      return { ...aggregate, seriesMasters: upsertById(aggregate.seriesMasters, record.value) };
    }
    case "season-plan": {
      const current = aggregate.seasonPlans.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateSeasonPlan(record.value),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "시즌 계획을 저장할 수 없어요.", issues });
      return { ...aggregate, seasonPlans: upsertById(aggregate.seasonPlans, record.value) };
    }
    case "episode-plan": {
      const current = aggregate.episodePlans.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateEpisodePlan(record.value),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "회차 계획을 저장할 수 없어요.", issues });
      return { ...aggregate, episodePlans: upsertById(aggregate.episodePlans, record.value) };
    }
    case "scene-plan": {
      const current = aggregate.scenePlans.find((entry) => entry.id === record.value.id) ?? null;
      const episodePlan = [...aggregate.episodePlans]
        .filter((entry) => entry.episodeId === record.value.episodeId)
        .sort((left, right) => right.revision - left.revision)[0] ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateScenePlan(record.value, episodePlan),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "장면 계획을 저장할 수 없어요.", issues });
      return { ...aggregate, scenePlans: upsertById(aggregate.scenePlans, record.value) };
    }
    case "cut-plan": {
      const current = aggregate.cutPlans.find((entry) => entry.id === record.value.id) ?? null;
      const scenePlan = [...aggregate.scenePlans]
        .filter((entry) => entry.sceneId === record.value.sceneId && entry.episodeId === record.value.episodeId)
        .sort((left, right) => right.revision - left.revision)[0] ?? null;
      const issues = [
        ...validatePlanningRevision(current, record.value),
        ...validateCutPlan(record.value, scenePlan),
      ];
      if (issues.length > 0) throw new BadRequestException({ message: "컷 계획을 저장할 수 없어요.", issues });
      return { ...aggregate, cutPlans: upsertById(aggregate.cutPlans, record.value) };
    }
    case "asset-requirement": {
      const issues = validateAssetRequirement(record.value);
      if (issues.length > 0) throw new BadRequestException({ message: "소재 요구사항을 저장할 수 없어요.", issues });
      return { ...aggregate, assetRequirements: upsertById(aggregate.assetRequirements, record.value) };
    }
    case "risk": {
      if (record.value.ownerAssignmentId) {
        const owner = aggregate.assignments.find((entry) => entry.id === record.value.ownerAssignmentId);
        if (!owner || owner.status !== "active") {
          throw new BadRequestException("위험 담당자는 활성 역할 배정이어야 해요.");
        }
      }
      const issues = validateProductionRisk(record.value);
      if (issues.length > 0) throw new BadRequestException({ message: "위험 항목을 저장할 수 없어요.", issues });
      return { ...aggregate, risks: upsertById(aggregate.risks, record.value) };
    }
    case "decision": {
      assertAssignmentCanAct(aggregate, actorUserId, record.value.decidedByAssignmentId);
      const authority = resolveDecisionAuthority({
        assignmentId: record.value.decidedByAssignmentId,
        domain: record.value.domain,
        scope: record.value.scope,
        at: record.value.createdAt,
        assignments: aggregate.assignments,
        rules: aggregate.authorityRules,
      });
      const mayDecide = authority.levels.includes("decide") || authority.levels.includes("mediate");
      const issues = [...validateDecisionRecord(
        record.value,
        mayDecide ? [record.value.decidedByAssignmentId] : [],
      )];
      if (record.value.supersedesDecisionId) {
        const superseded = aggregate.decisions.find((entry) => entry.id === record.value.supersedesDecisionId);
        if (!superseded || superseded.domain !== record.value.domain) {
          issues.push("superseded-decision-missing-or-domain-mismatch");
        }
      }
      if (issues.length > 0) throw new BadRequestException({ message: "결정 기록을 저장할 수 없어요.", issues });
      return { ...aggregate, decisions: upsertById(aggregate.decisions, record.value) };
    }
  }
}
