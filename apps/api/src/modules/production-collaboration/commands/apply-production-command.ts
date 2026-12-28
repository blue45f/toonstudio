import type {
  ProductionProjectAggregate,
  ProductionTaskOutputCaptures,
} from "@toonstudio/contracts/production";

import { applyProductionReviewDecision } from "../production-approval-command";
import { applyProductionReviewPolicyCommand } from "../production-review-policy-command";
import { applyProductionSubmissionCommand } from "../production-submission-command";
import { applyProductionWorkflowCommand } from "../production-workflow-command";
import { applyCollaborationGraphCommand } from "./collaboration-graph-commands";
import type { ProductionCommandResult, SingleProductionCommand } from "./command-types";
import { applyCommercialRecord, applyPlanningSnapshot } from "./commercial-and-snapshot-commands";
import { applyGovernanceAndRiskCommand } from "./governance-and-risk-commands";
import { applyOperationsAndScheduleCommand } from "./operations-and-schedule-commands";
import {
  applyEpisodeCommand,
  applyHandoffCommand,
  applyPlanningRecord,
} from "./planning-and-handoff-commands";

export function applyProductionCommand(
  aggregate: ProductionProjectAggregate,
  command: SingleProductionCommand,
  actorUserId: string,
  at: string,
  taskOutputCaptures?: ProductionTaskOutputCaptures,
): ProductionCommandResult {
  switch (command.type) {
    case "upsert-planning-record":
      return { aggregate: applyPlanningRecord(aggregate, command.record, actorUserId) };
    case "create-planning-snapshot":
      return applyPlanningSnapshot(aggregate, command.snapshot, actorUserId);
    case "upsert-commercial-record":
      return { aggregate: applyCommercialRecord(aggregate, command.record, actorUserId) };
    case "configure-collaboration":
    case "upsert-clarification":
    case "upsert-branch":
    case "upsert-merge-request":
      return applyCollaborationGraphCommand(aggregate, command, actorUserId);
    case "upsert-episode":
      return { aggregate: applyEpisodeCommand(aggregate, command.episode) };
    case "upsert-handoff":
      return applyHandoffCommand(aggregate, command.handoff);
    case "upsert-deliverable":
    case "upsert-submission":
    case "upsert-studio-revision-link":
    case "submit-task-output":
      return applyProductionSubmissionCommand(aggregate, command, actorUserId, at, taskOutputCaptures);
    case "upsert-review-policy":
      return applyProductionReviewPolicyCommand(aggregate, command.policy, at);
    case "record-review-decision":
      return applyProductionReviewDecision(aggregate, command.policyId, command.decision, actorUserId, at);
    case "configure-workflow":
    case "instantiate-workflow":
    case "transition-task-batch":
      return { aggregate: applyProductionWorkflowCommand(aggregate, command, at) };
    case "upsert-task":
    case "upsert-task-batch":
    case "upsert-episode-operations":
    case "batch-upsert-episode-operations":
    case "upsert-operations-record":
    case "apply-automation-execution":
    case "apply-schedule-scenario":
    case "set-board-order":
    case "set-project-cover":
    case "rebaseline-task":
      return applyOperationsAndScheduleCommand(aggregate, command, actorUserId, at);
    case "upsert-change-request":
    case "publish-scope-package":
    case "amend-scope-package":
    case "upsert-contribution":
    case "upsert-credit-manifest":
    case "upsert-rights-interest":
    case "upsert-compensation-plan":
    case "upsert-risk":
    case "transition-risk":
    case "upsert-risk-response":
    case "transition-risk-response":
    case "suppress-risk-signal":
    case "update-risk-policy":
    case "evaluate-risks":
      return applyGovernanceAndRiskCommand(aggregate, command, actorUserId, at);
  }
}
