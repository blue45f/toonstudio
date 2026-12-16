import { BadRequestException, ConflictException } from "@nestjs/common";
import {
  analyzeProductionChangeImpact,
  createImmutableScopePackage,
  createScopePackageAddendum,
  preflightCreditManifest,
  transitionProductionRisk,
  transitionProductionRiskResponse,
  validateCompensationPlan,
  validateProductionRisk,
  type CompensationPlan,
  type ContributionRecord,
  type CreditManifest,
  type ProductionProjectAggregate,
  type ProductionRisk,
  type ProductionRiskSignal,
  type RightsInterest,
  type ScopePackage,
} from "@toonstudio/contracts/production";

import {
  assertAssignmentCanAct,
  assertProjectIdentity,
  upsertById,
} from "./command-state-helpers";
import type { ProductionCommandResult, SingleProductionCommand } from "./command-types";

export type GovernanceAndRiskCommand = Extract<
  SingleProductionCommand,
  {
    readonly type:
      | "upsert-change-request"
      | "publish-scope-package"
      | "amend-scope-package"
      | "upsert-contribution"
      | "upsert-credit-manifest"
      | "upsert-rights-interest"
      | "upsert-compensation-plan"
      | "upsert-risk"
      | "transition-risk"
      | "upsert-risk-response"
      | "transition-risk-response"
      | "suppress-risk-signal"
      | "update-risk-policy"
      | "evaluate-risks";
  }
>;

export function applyGovernanceAndRiskCommand(
  aggregate: ProductionProjectAggregate,
  command: GovernanceAndRiskCommand,
  actorUserId: string,
  at: string,
): ProductionCommandResult {
  switch (command.type) {
    case "upsert-change-request": {
      assertProjectIdentity(aggregate, command.request);
      const impact = analyzeProductionChangeImpact({
        request: command.request,
        ...command.impactHints,
      });
      return {
        aggregate: {
          ...aggregate,
          changeRequests: upsertById(aggregate.changeRequests, command.request),
        },
        derived: { impact },
      };
    }
    case "publish-scope-package": {
      assertProjectIdentity(aggregate, command.scopePackage);
      if (aggregate.scopePackages.some((entry) => entry.id === command.scopePackage.id)) {
        throw new BadRequestException("기존 발주 범위는 Addendum 명령으로만 변경할 수 있어요.");
      }
      const scopePackage = createImmutableScopePackage(command.scopePackage) as ScopePackage;
      return {
        aggregate: {
          ...aggregate,
          scopePackages: Object.freeze([...aggregate.scopePackages, scopePackage]),
        },
        derived: { digest: scopePackage.digest },
      };
    }
    case "amend-scope-package": {
      const previous = aggregate.scopePackages.find((entry) => entry.id === command.previousPackageId);
      if (!previous) throw new BadRequestException("변경할 발주 범위를 찾을 수 없어요.");
      assertProjectIdentity(aggregate, command.replacement);
      const replacement = createImmutableScopePackage(command.replacement) as ScopePackage;
      const addendum = createScopePackageAddendum({
        previous,
        replacement,
        reason: command.reason,
        createdAt: command.createdAt,
        id: command.addendumId,
        previousAddenda: aggregate.scopePackageAddenda,
      });
      return {
        aggregate: {
          ...aggregate,
          scopePackages: upsertById(aggregate.scopePackages, replacement),
          scopePackageRevisionArchive: Object.freeze([
            ...aggregate.scopePackageRevisionArchive,
            previous,
          ]),
          scopePackageAddenda: upsertById(aggregate.scopePackageAddenda, addendum),
        },
        derived: { addendum, digest: replacement.digest },
      };
    }
    case "upsert-contribution": {
      assertProjectIdentity(aggregate, command.contribution);
      assertAssignmentCanAct(aggregate, actorUserId, command.contribution.assignmentId);
      return {
        aggregate: {
          ...aggregate,
          contributions: upsertById(aggregate.contributions, command.contribution as ContributionRecord),
        },
      };
    }
    case "upsert-credit-manifest": {
      assertProjectIdentity(aggregate, command.manifest);
      const preflight = preflightCreditManifest({
        manifest: command.manifest as CreditManifest,
        contentRevisionRefs: command.manifest.contentRevisionRefs,
        contributions: aggregate.contributions,
        rightsInterests: aggregate.rightsInterests,
        requiredApproverAssignmentIds: command.requiredApproverAssignmentIds,
      });
      if (command.manifest.status === "approved" && !preflight.passed) {
        throw new BadRequestException({ message: "크레딧 승인 조건이 충족되지 않았어요.", preflight });
      }
      return {
        aggregate: {
          ...aggregate,
          creditManifests: upsertById(aggregate.creditManifests, command.manifest as CreditManifest),
        },
        derived: { preflight },
      };
    }
    case "upsert-rights-interest": {
      assertProjectIdentity(aggregate, command.interest);
      return {
        aggregate: {
          ...aggregate,
          rightsInterests: upsertById(aggregate.rightsInterests, command.interest as RightsInterest),
        },
      };
    }
    case "upsert-compensation-plan": {
      assertProjectIdentity(aggregate, command.plan);
      const issues = validateCompensationPlan(command.plan as CompensationPlan);
      if (issues.length > 0) {
        throw new BadRequestException({ message: "보상·수익 배분 계획이 올바르지 않아요.", issues });
      }
      return {
        aggregate: {
          ...aggregate,
          compensationPlans: upsertById(aggregate.compensationPlans, command.plan as CompensationPlan),
        },
      };
    }
    case "upsert-risk": {
      const risk = command.risk as ProductionRisk;
      assertProjectIdentity(aggregate, risk);
      const current = aggregate.risks.find((entry) => entry.id === risk.id) ?? null;
      if ((!current && risk.revision !== 1) || (current && risk.revision !== current.revision + 1)) {
        throw new ConflictException("위험 항목 revision이 현재 값과 일치하지 않아요.");
      }
      if (risk.ownerAssignmentId) {
        const owner = aggregate.assignments.find((entry) => entry.id === risk.ownerAssignmentId);
        if (!owner || owner.status !== "active") {
          throw new BadRequestException("위험 담당자는 활성 역할 배정이어야 해요.");
        }
      }
      const issues = validateProductionRisk(risk);
      if (issues.length > 0) {
        throw new BadRequestException({ message: "위험 항목을 저장할 수 없어요.", issues });
      }
      return { aggregate: { ...aggregate, risks: upsertById(aggregate.risks, risk) } };
    }
    case "transition-risk": {
      const risk = aggregate.risks.find((entry) => entry.id === command.riskId);
      if (!risk) throw new BadRequestException("변경할 위험 항목을 찾을 수 없어요.");
      if (risk.revision !== command.expectedRiskRevision) {
        throw new ConflictException("위험 항목이 다른 사용자에 의해 변경됐어요.");
      }
      const next = transitionProductionRisk(risk, command.toStatus, {
        reason: command.reason,
        at,
      });
      return { aggregate: { ...aggregate, risks: upsertById(aggregate.risks, next) } };
    }
    case "upsert-risk-response": {
      const response = command.response;
      assertProjectIdentity(aggregate, response);
      const current = aggregate.riskResponses.find((entry) => entry.id === response.id) ?? null;
      if (!aggregate.risks.some((risk) => risk.id === response.riskId)) {
        throw new BadRequestException("대응을 연결할 위험 항목을 찾을 수 없어요.");
      }
      if (current && current.riskId !== response.riskId) {
        throw new BadRequestException("위험 대응의 연결 대상은 변경할 수 없어요.");
      }
      if ((!current && response.status !== "proposed") || (current && response.status !== current.status)) {
        throw new BadRequestException("위험 대응 상태 변경은 전용 상태 전이 명령을 사용해야 해요.");
      }
      if (response.ownerAssignmentId) {
        const owner = aggregate.assignments.find((entry) => entry.id === response.ownerAssignmentId);
        if (!owner || owner.status !== "active") {
          throw new BadRequestException("위험 대응 담당자는 활성 역할 배정이어야 해요.");
        }
      }
      if (response.linkedTaskId && !aggregate.tasks.some((task) => task.id === response.linkedTaskId)) {
        throw new BadRequestException("위험 대응에 연결할 작업을 찾을 수 없어요.");
      }
      return {
        aggregate: {
          ...aggregate,
          riskResponses: upsertById(aggregate.riskResponses, response),
        },
      };
    }
    case "transition-risk-response": {
      const response = aggregate.riskResponses.find((entry) => entry.id === command.responseId);
      if (!response) throw new BadRequestException("상태를 변경할 위험 대응을 찾을 수 없어요.");
      if (command.expectedResponseRevision !== undefined && command.expectedResponseRevision !== (response.revision ?? 0)) {
        throw new ConflictException("위험 대응 revision이 현재 값과 일치하지 않아요.");
      }
      try {
        const next = transitionProductionRiskResponse(response, command.toStatus, {
          at,
          actualEffect: command.actualEffect,
          reason: command.reason,
        });
        return {
          aggregate: {
            ...aggregate,
            riskResponses: upsertById(aggregate.riskResponses, next),
          },
        };
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : "위험 대응 상태를 변경할 수 없어요.");
      }
    }
    case "suppress-risk-signal": {
      const signal = aggregate.riskSignals.find((entry) => entry.id === command.signalId);
      if (!signal) throw new BadRequestException("숨길 위험 신호를 찾을 수 없어요.");
      if (signal.severity === "critical") {
        throw new BadRequestException("긴급 위험 신호는 숨길 수 없어요.");
      }
      assertAssignmentCanAct(aggregate, actorUserId, command.suppressedByAssignmentId);
      const nextSignal: ProductionRiskSignal = Object.freeze({
        ...signal,
        state: "suppressed",
        suppression: {
          reason: command.reason,
          suppressedByAssignmentId: command.suppressedByAssignmentId,
          suppressedAt: at,
          expiresAt: command.expiresAt,
        },
      });
      return {
        aggregate: {
          ...aggregate,
          riskSignals: upsertById(aggregate.riskSignals, nextSignal),
        },
      };
    }
    case "update-risk-policy": {
      const policy = command.policy;
      assertProjectIdentity(aggregate, policy);
      if (policy.revision !== aggregate.riskPolicy.revision + 1) {
        throw new ConflictException("위험 정책 revision이 현재 값과 일치하지 않아요.");
      }
      if (policy.blockedWarningHours > policy.blockedCriticalHours) {
        throw new BadRequestException("차단 경고 기준은 긴급 기준보다 클 수 없어요.");
      }
      if (policy.capacityWarningPercent > policy.capacityCriticalPercent) {
        throw new BadRequestException("작업량 주의 기준은 긴급 기준보다 클 수 없어요.");
      }
      return { aggregate: { ...aggregate, riskPolicy: Object.freeze(policy) } };
    }
    case "evaluate-risks":
      return { aggregate };
  }
}
