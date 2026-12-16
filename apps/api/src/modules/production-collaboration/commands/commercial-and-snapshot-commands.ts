import { BadRequestException, ForbiddenException } from "@nestjs/common";
import {
  createPlanningSnapshot,
  preflightCreditManifest,
  validateContractChangeOrder,
  validateContractMilestones,
  validateDeliveryRevision,
  validateInvoice,
  validatePaymentRecord,
  validateProcurementProposal,
  validateProductionAgreement,
  validateProductionDispute,
  type ProductionProjectAggregate,
} from "@toonstudio/contracts/production";

import type { ProductionCommand } from "../production-collaboration.dto";
import {
  activeActorAssignmentIds,
  actorPartyId,
  assertAssignmentCanAct,
  assertProjectIdentity,
  upsertById,
} from "./command-state-helpers";
import type { CommercialRecordCommand, ProductionCommandResult } from "./command-types";

function commercialActorParty(
  aggregate: ProductionProjectAggregate,
  actorUserId: string,
): string {
  const partyId = actorPartyId(aggregate, actorUserId);
  if (!partyId) throw new ForbiddenException("프로젝트 당사자만 상업 기록을 작성할 수 있어요.");
  return partyId;
}

export function applyCommercialRecord(
  aggregate: ProductionProjectAggregate,
  record: CommercialRecordCommand,
  actorUserId: string,
): ProductionProjectAggregate {
  assertProjectIdentity(aggregate, record.value);
  const actorParty = commercialActorParty(aggregate, actorUserId);
  switch (record.kind) {
    case "proposal": {
      if (["draft", "submitted", "clarification", "withdrawn"].includes(record.value.status)
        && record.value.proposerPartyId !== actorParty) {
        throw new ForbiddenException("제안 당사자만 제안서를 작성·제출·철회할 수 있어요.");
      }
      const scopePackage = aggregate.scopePackages.find(
        (entry) => entry.id === record.value.scopePackageId
          && entry.revision === record.value.scopePackageRevision,
      ) ?? null;
      const issues = validateProcurementProposal(record.value, scopePackage);
      if (issues.length > 0) throw new BadRequestException({ message: "제안서를 저장할 수 없어요.", issues });
      return { ...aggregate, proposals: upsertById(aggregate.proposals, record.value) };
    }
    case "agreement": {
      const scopePackage = aggregate.scopePackages.find(
        (entry) => entry.id === record.value.scopePackageId
          && entry.revision === record.value.scopePackageRevision,
      ) ?? null;
      const proposal = record.value.selectedProposalId
        ? aggregate.proposals.find((entry) => entry.id === record.value.selectedProposalId) ?? null
        : null;
      const current = aggregate.agreements.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [...validateProductionAgreement({ agreement: record.value, scopePackage, proposal })];
      if (record.value.partyIds.some((partyId) => !aggregate.parties.some((party) => party.id === partyId))) {
        issues.push("agreement-party-missing");
      }
      if (proposal && proposal.status !== "selected") issues.push("agreement-proposal-not-selected");
      if (current) {
        if (record.value.revision !== current.revision + 1) issues.push("agreement-revision-not-sequential");
        const transitions: Readonly<Record<typeof current.status, readonly typeof record.value.status[]>> = {
          draft: ["party-review", "signed", "superseded"],
          "party-review": ["draft", "signed", "superseded"],
          signed: ["active", "terminated", "superseded"],
          active: ["paused", "completed", "terminated", "superseded"],
          paused: ["active", "terminated", "superseded"],
          completed: [],
          terminated: [],
          superseded: [],
        };
        if (current.status !== record.value.status && !transitions[current.status].includes(record.value.status)) {
          issues.push(`illegal-agreement-transition:${current.status}:${record.value.status}`);
        }
      }
      if (issues.length > 0) throw new BadRequestException({ message: "계약 기록을 저장할 수 없어요.", issues });
      return { ...aggregate, agreements: upsertById(aggregate.agreements, record.value) };
    }
    case "change-order": {
      const agreement = aggregate.agreements.find((entry) => entry.id === record.value.agreementId) ?? null;
      const issues = [...validateContractChangeOrder(
        record.value,
        agreement,
        aggregate.changeRequests.map((entry) => entry.id),
        aggregate.scopePackageAddenda.map((entry) => entry.id),
      )];
      if (record.value.approvedByAssignmentIds.some((assignmentId) =>
        !aggregate.assignments.some((assignment) => assignment.id === assignmentId && assignment.status === "active"))) {
        issues.push("change-order-approver-inactive");
      }
      if (issues.length > 0) throw new BadRequestException({ message: "ChangeOrder를 저장할 수 없어요.", issues });
      return { ...aggregate, changeOrders: upsertById(aggregate.changeOrders, record.value) };
    }
    case "milestone": {
      const agreement = aggregate.agreements.find((entry) => entry.id === record.value.agreementId);
      if (!agreement) throw new BadRequestException("마일스톤의 계약을 찾을 수 없어요.");
      const milestones = upsertById(aggregate.contractMilestones, record.value);
      const issues = [...validateContractMilestones(agreement, milestones)];
      if (record.value.acceptedSubmissionIds.some((submissionId) =>
        !aggregate.submissions.some((submission) => submission.id === submissionId && submission.status === "approved"))) {
        issues.push("milestone-approved-submission-missing");
      }
      if (issues.length > 0) throw new BadRequestException({ message: "계약 마일스톤을 저장할 수 없어요.", issues });
      return { ...aggregate, contractMilestones: milestones };
    }
    case "delivery-revision": {
      assertAssignmentCanAct(aggregate, actorUserId, record.value.submittedByAssignmentId);
      const milestone = aggregate.contractMilestones.find((entry) => entry.id === record.value.milestoneId) ?? null;
      const current = aggregate.deliveryRevisions.find((entry) => entry.id === record.value.id) ?? null;
      const issues = [...validateDeliveryRevision({
        delivery: record.value,
        milestone,
        submissions: aggregate.submissions,
        activeAssignmentIds: aggregate.assignments
          .filter((assignment) => assignment.status === "active")
          .map((assignment) => assignment.id),
      })];
      if (current && record.value.revision !== current.revision + 1) {
        issues.push("delivery-revision-not-sequential");
      }
      if (current?.status === "accepted" && record.value.status !== "superseded") {
        issues.push("accepted-delivery-requires-supersession");
      }
      if (issues.length > 0) throw new BadRequestException({ message: "납품 revision을 저장할 수 없어요.", issues });
      return { ...aggregate, deliveryRevisions: upsertById(aggregate.deliveryRevisions, record.value) };
    }
    case "invoice": {
      if (["draft", "issued"].includes(record.value.status) && record.value.issuerPartyId !== actorParty) {
        throw new ForbiddenException("청구 발행 당사자만 청구서를 작성·발행할 수 있어요.");
      }
      const agreement = aggregate.agreements.find((entry) => entry.id === record.value.agreementId) ?? null;
      const milestone = record.value.milestoneId
        ? aggregate.contractMilestones.find((entry) => entry.id === record.value.milestoneId) ?? null
        : null;
      const issues = validateInvoice(record.value, agreement, milestone);
      if (issues.length > 0) throw new BadRequestException({ message: "청구 기록을 저장할 수 없어요.", issues });
      return { ...aggregate, invoices: upsertById(aggregate.invoices, record.value) };
    }
    case "payment": {
      const invoice = aggregate.invoices.find((entry) => entry.id === record.value.invoiceId) ?? null;
      const issues = validatePaymentRecord(
        record.value,
        invoice,
        aggregate.assignments.filter((assignment) => assignment.status === "active").map((assignment) => assignment.id),
      );
      if (issues.length > 0) throw new BadRequestException({ message: "지급 기록을 저장할 수 없어요.", issues });
      return { ...aggregate, paymentRecords: upsertById(aggregate.paymentRecords, record.value) };
    }
    case "dispute": {
      if (["open", "response"].includes(record.value.status) && record.value.openedByPartyId !== actorParty) {
        throw new ForbiddenException("분쟁 제기 당사자만 이 진술을 기록할 수 있어요.");
      }
      const agreement = aggregate.agreements.find((entry) => entry.id === record.value.agreementId) ?? null;
      const issues = [...validateProductionDispute(record.value, agreement)];
      if (record.value.respondentPartyIds.some((partyId) =>
        !aggregate.parties.some((party) => party.id === partyId))) {
        issues.push("dispute-respondent-party-missing");
      }
      if (issues.length > 0) throw new BadRequestException({ message: "분쟁 기록을 저장할 수 없어요.", issues });
      return { ...aggregate, disputes: upsertById(aggregate.disputes, record.value) };
    }
  }
}

export function applyPlanningSnapshot(
  aggregate: ProductionProjectAggregate,
  input: Extract<ProductionCommand, { readonly type: "create-planning-snapshot" }>["snapshot"],
  actorUserId: string,
): ProductionCommandResult {
  assertProjectIdentity(aggregate, input);
  if (aggregate.planningSnapshots.some((entry) => entry.id === input.id)) {
    throw new BadRequestException("같은 기획 snapshot 식별자가 이미 있어요.");
  }
  const activeIds = new Set(aggregate.assignments
    .filter((assignment) => assignment.status === "active")
    .map((assignment) => assignment.id));
  if (input.approvedByAssignmentIds.some((assignmentId) => !activeIds.has(assignmentId))) {
    throw new BadRequestException("기획 snapshot 승인자는 모두 활성 역할 배정이어야 해요.");
  }
  const actorAssignments = activeActorAssignmentIds(aggregate, actorUserId);
  if (!actorAssignments.some((assignmentId) => input.approvedByAssignmentIds.includes(assignmentId))) {
    throw new ForbiddenException("snapshot 승인자 중 한 명만 snapshot을 확정할 수 있어요.");
  }
  const approvalAssignments = new Set(aggregate.reviewDecisions
    .filter((decision) => decision.reviewRoundId === input.id
      && (decision.value === "approve" || decision.value === "approve-with-conditions"))
    .map((decision) => decision.assignmentId));
  const missingApprovalEvidence = input.approvedByAssignmentIds.filter(
    (assignmentId) => !approvalAssignments.has(assignmentId),
  );
  if (missingApprovalEvidence.length > 0) {
    throw new BadRequestException({
      message: "snapshot 승인 결정 증빙이 부족해요.",
      missingApprovalAssignmentIds: missingApprovalEvidence,
    });
  }
  const snapshot = createPlanningSnapshot(input);
  let episodes = aggregate.episodes;
  if (["story-lock", "thumbnail-lock", "joint-proof", "publication"].includes(snapshot.type)) {
    if (snapshot.scope.kind !== "episode") {
      throw new BadRequestException("회차 잠금 snapshot은 episode scope여야 해요.");
    }
    const episode = episodes.find((entry) => entry.episodeId === snapshot.scope.id);
    if (!episode) throw new BadRequestException("snapshot 대상 회차를 찾을 수 없어요.");
    let next = { ...episode, revision: episode.revision + 1, updatedAt: snapshot.createdAt };
    if (snapshot.type === "story-lock") {
      const revision = [...snapshot.sourceRevisionRefs].reverse().find((entry) => entry.lineage === "narrative");
      if (!revision) throw new BadRequestException("StoryLock에는 narrative revision이 필요해요.");
      next = { ...next, storyLockApproved: true, narrativeRevisionRef: revision };
    } else if (snapshot.type === "thumbnail-lock") {
      const revision = [...snapshot.sourceRevisionRefs].reverse().find((entry) => entry.lineage === "visual");
      if (!revision) throw new BadRequestException("ThumbnailLock에는 visual revision이 필요해요.");
      next = { ...next, thumbnailLockApproved: true, visualRevisionRef: revision };
    } else if (snapshot.type === "joint-proof") {
      const revision = [...snapshot.sourceRevisionRefs].reverse().find((entry) => entry.lineage === "integrated");
      if (!revision) throw new BadRequestException("JointProof에는 integrated revision이 필요해요.");
      next = { ...next, jointProofApproved: true, integratedRevisionRef: revision };
    } else {
      if (!episode.jointProofApproved) throw new BadRequestException("게시 snapshot 전에 JointProof 승인이 필요해요.");
      const manifest = [...aggregate.creditManifests]
        .filter((entry) => entry.episodeId === episode.episodeId)
        .sort((left, right) => right.revision - left.revision)[0] ?? null;
      const preflight = preflightCreditManifest({
        manifest,
        contentRevisionRefs: snapshot.sourceRevisionRefs,
        contributions: aggregate.contributions,
        rightsInterests: aggregate.rightsInterests,
        requiredApproverAssignmentIds: input.approvedByAssignmentIds,
      });
      if (!preflight.passed) {
        throw new BadRequestException({ message: "게시 snapshot의 크레딧·권리 preflight가 실패했어요.", preflight });
      }
      next = { ...next, creditPreflightPassed: true, publicationPreflightPassed: true };
    }
    episodes = upsertById(episodes, Object.freeze(next));
  }
  return {
    aggregate: {
      ...aggregate,
      episodes,
      planningSnapshots: Object.freeze([...aggregate.planningSnapshots, snapshot]),
    },
    derived: { snapshot },
  };
}
