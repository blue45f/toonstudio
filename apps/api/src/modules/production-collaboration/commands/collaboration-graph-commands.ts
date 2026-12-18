import { BadRequestException } from "@nestjs/common";
import {
  evaluateReviewApproval,
  validateCollaborationGraph,
  validateCreativeBranch,
  validateCreativeCharter,
  validateCreativeMergeRequest,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import {
  assertAssignmentCanAct,
  assertProjectIdentity,
  upsertById,
} from "./command-state-helpers";
import type { ProductionCommandResult, SingleProductionCommand } from "./command-types";

export type CollaborationGraphCommand = Extract<
  SingleProductionCommand,
  {
    readonly type:
      | "configure-collaboration"
      | "upsert-clarification"
      | "upsert-branch"
      | "upsert-merge-request";
  }
>;

export function applyCollaborationGraphCommand(
  aggregate: ProductionProjectAggregate,
  command: CollaborationGraphCommand,
  actorUserId: string,
): ProductionCommandResult {
  switch (command.type) {
    case "configure-collaboration": {
      const issues = validateCollaborationGraph({
        parties: command.parties,
        assignments: command.assignments,
        authorityRules: command.authorityRules,
      });
      if (issues.length > 0) {
        throw new BadRequestException({ message: "협업 역할·권한 그래프가 올바르지 않아요.", issues });
      }
      for (const party of aggregate.parties.filter((entry) => entry.accountUserId === actorUserId)) {
        if (!command.parties.some((entry) => entry.id === party.id && entry.accountUserId === actorUserId)) {
          throw new BadRequestException("프로젝트 소유 당사자는 협업 설정에서 제거할 수 없어요.");
        }
      }
      const charters = command.charter
        ? upsertById(aggregate.charters, command.charter)
        : aggregate.charters;
      if (command.charter) {
        assertProjectIdentity(aggregate, command.charter);
        const criticalAssignments = command.assignments
          .filter((assignment) => assignment.lead && ["story-lead", "art-lead", "producer"].includes(assignment.roleType))
          .map((assignment) => assignment.id);
        const charterIssues = validateCreativeCharter(command.charter, criticalAssignments);
        if (charterIssues.length > 0) {
          throw new BadRequestException({ message: "Creative Charter가 완료되지 않았어요.", issues: charterIssues });
        }
      }
      return {
        aggregate: {
          ...aggregate,
          parties: Object.freeze([...command.parties]),
          assignments: Object.freeze([...command.assignments]),
          authorityRules: Object.freeze([...command.authorityRules]),
          charters,
        },
      };
    }
    case "upsert-clarification": {
      const clarification = command.clarification;
      if (!aggregate.handoffs.some((handoff) => handoff.id === clarification.handoffId)) {
        throw new BadRequestException("질문이 참조하는 인수인계 패키지가 없어요.");
      }
      const current = aggregate.clarifications.find((thread) => thread.id === clarification.id);
      if (clarification.status === "decision-recorded" || clarification.status === "answered") {
        if (!current || current.handoffId !== clarification.handoffId) {
          throw new BadRequestException("답변을 기록할 기존 인계 질문이 없어요.");
        }
        assertAssignmentCanAct(aggregate, actorUserId, current.answerOwnerAssignmentId);
        if (current.status === clarification.status && current.answer === clarification.answer
          && current.decisionRecordId === clarification.decisionRecordId) return { aggregate };
        if (current.status !== "open" && current.status !== "answered") {
          throw new BadRequestException("이미 결정된 질문은 다시 답변할 수 없어요.");
        }
        if (!clarification.answer?.trim() || (clarification.status === "decision-recorded" && !clarification.decisionRecordId)) {
          throw new BadRequestException("답변과 결정 근거를 확인해 주세요.");
        }
        // The stored thread is authoritative for identity, scope, and blocking status.
        const recorded = {
          ...current,
          status: clarification.status,
          answer: clarification.answer,
          decisionRecordId: clarification.decisionRecordId,
          updatedAt: clarification.updatedAt,
        };
        return { aggregate: { ...aggregate, clarifications: upsertById(aggregate.clarifications, recorded) } };
      }
      assertAssignmentCanAct(aggregate, actorUserId, current?.askedByAssignmentId ?? clarification.askedByAssignmentId);
      return {
        aggregate: {
          ...aggregate,
          clarifications: upsertById(aggregate.clarifications, clarification),
        },
      };
    }
    case "upsert-branch": {
      assertProjectIdentity(aggregate, command.branch);
      assertAssignmentCanAct(aggregate, actorUserId, command.branch.ownerAssignmentId);
      const current = aggregate.branches.find((entry) => entry.id === command.branch.id) ?? null;
      const issues = validateCreativeBranch({
        branch: command.branch,
        current,
        aggregate,
      });
      if (issues.length > 0) {
        throw new BadRequestException({ message: "창작 branch를 저장할 수 없어요.", issues });
      }
      return {
        aggregate: {
          ...aggregate,
          branches: upsertById(aggregate.branches, command.branch),
        },
      };
    }
    case "upsert-merge-request": {
      assertProjectIdentity(aggregate, command.mergeRequest);
      assertAssignmentCanAct(aggregate, actorUserId, command.mergeRequest.createdByAssignmentId);
      const branch = aggregate.branches.find((entry) => entry.id === command.mergeRequest.sourceBranchId) ?? null;
      const current = aggregate.mergeRequests.find((entry) => entry.id === command.mergeRequest.id) ?? null;
      const issues = validateCreativeMergeRequest({
        request: command.mergeRequest,
        current,
        branch,
      });
      if (issues.length > 0) {
        throw new BadRequestException({ message: "병합 요청을 저장할 수 없어요.", issues });
      }
      if (["approved", "merged"].includes(command.mergeRequest.status)) {
        const policy = aggregate.reviewPolicies.find((entry) => entry.id === command.mergeRequest.mergePolicyId);
        if (!policy) throw new BadRequestException("병합 승인 정책을 찾을 수 없어요.");
        const requiredLanes = new Set(command.mergeRequest.requiredReviewLanes);
        const scopedPolicy = {
          ...policy,
          lanes: policy.lanes.filter((lane) => requiredLanes.has(lane.lane)),
        };
        if (scopedPolicy.lanes.length !== requiredLanes.size) {
          throw new BadRequestException("병합 요청의 필수 검수 lane이 정책에 모두 포함되지 않았어요.");
        }
        const approval = evaluateReviewApproval(
          scopedPolicy,
          aggregate.reviewDecisions.filter(
            (decision) => decision.reviewRoundId === command.mergeRequest.id,
          ),
        );
        if (!approval.approved) {
          throw new BadRequestException({ message: "필수 검수 lane이 승인되지 않았어요.", approval });
        }
      }
      let branches = aggregate.branches;
      let episodes = aggregate.episodes;
      if (command.mergeRequest.status === "merged") {
        if (!branch || !command.mergeRequest.mergedRevisionRef) {
          throw new BadRequestException("병합 결과 revision과 source branch가 필요해요.");
        }
        branches = upsertById(branches, Object.freeze({ ...branch, status: "merged" as const }));
        const episode = episodes.find((entry) => entry.episodeId === command.mergeRequest.episodeId);
        if (!episode) throw new BadRequestException("병합 대상 회차를 찾을 수 없어요.");
        const revision = command.mergeRequest.mergedRevisionRef;
        const nextEpisode = command.mergeRequest.targetLineage === "narrative"
          ? { ...episode, narrativeRevisionRef: revision, revision: episode.revision + 1 }
          : command.mergeRequest.targetLineage === "visual"
            ? { ...episode, visualRevisionRef: revision, revision: episode.revision + 1 }
            : { ...episode, integratedRevisionRef: revision, revision: episode.revision + 1 };
        episodes = upsertById(episodes, Object.freeze(nextEpisode));
      }
      return {
        aggregate: {
          ...aggregate,
          branches,
          episodes,
          mergeRequests: upsertById(aggregate.mergeRequests, command.mergeRequest),
        },
      };
    }
  }
}
