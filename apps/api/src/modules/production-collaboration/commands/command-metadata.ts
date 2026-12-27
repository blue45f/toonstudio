import type { ProductionCommand } from "../production-collaboration.dto";

export function eventTarget(command: ProductionCommand): { type: string; id: string } {
  switch (command.type) {
    case "upsert-planning-record":
      return { type: `planning-${command.record.kind}`, id: command.record.value.id };
    case "create-planning-snapshot":
      return { type: "planning-snapshot", id: command.snapshot.id };
    case "upsert-commercial-record":
      return { type: `commercial-${command.record.kind}`, id: command.record.value.id };
    case "configure-workflow": return { type: "workflow", id: command.profile.id };
    case "instantiate-workflow": return { type: "workflow-instance", id: command.instanceId };
    case "transition-task-batch":
      return { type: "task-transition-batch", id: command.transitions[0]?.taskId ?? "batch" };
    case "configure-collaboration":
      return { type: "collaboration", id: command.charter?.id ?? "collaboration-graph" };
    case "upsert-episode":
      return { type: "episode", id: command.episode.id };
    case "upsert-handoff":
      return { type: "handoff", id: command.handoff.id };
    case "upsert-clarification":
      return { type: "clarification", id: command.clarification.id };
    case "upsert-branch":
      return { type: "creative-branch", id: command.branch.id };
    case "upsert-merge-request":
      return { type: "merge-request", id: command.mergeRequest.id };
    case "upsert-deliverable":
      return { type: "deliverable", id: command.deliverable.id };
    case "upsert-submission":
      return { type: "submission", id: command.submission.id };
    case "resubmit-for-review":
      return { type: "submission", id: command.previousSubmissionId };
    case "submit-task-output":
      return { type: "submission", id: command.submissionId };
    case "upsert-studio-revision-link":
      return { type: "studio-revision-link", id: command.link.id };
    case "upsert-review-policy":
      return { type: "review-policy", id: command.policy.id };
    case "record-review-decision":
      return { type: "review-decision", id: command.decision.id };
    case "upsert-task":
      return { type: "task", id: command.task.id };
    case "upsert-task-batch":
      return { type: "task-batch", id: command.tasks[0]?.id ?? "task-batch" };
    case "upsert-episode-operations":
      return { type: "episode-operations", id: command.episodeId };
    case "batch-upsert-episode-operations":
      return { type: "episode-operations-batch", id: command.items[0]?.episodeId ?? "episode-operations-batch" };
    case "upsert-operations-record":
      return { type: `operations-${command.record.kind}`, id: command.record.value.id };
    case "apply-automation-execution":
      return {
        type: "automation-execution",
        id: command.evaluatedRules[0]?.id ?? command.notifications[0]?.id ?? command.tasks[0]?.id ?? "automation-execution",
      };
    case "apply-schedule-scenario":
      return { type: "schedule-scenario", id: command.baseline.id };
    case "upsert-change-request":
      return { type: "change-request", id: command.request.id };
    case "publish-scope-package":
      return { type: "scope-package", id: command.scopePackage.id };
    case "amend-scope-package":
      return { type: "scope-package-addendum", id: command.addendumId };
    case "upsert-contribution":
      return { type: "contribution", id: command.contribution.id };
    case "upsert-credit-manifest":
      return { type: "credit-manifest", id: command.manifest.id };
    case "upsert-rights-interest":
      return { type: "rights-interest", id: command.interest.id };
    case "upsert-compensation-plan":
      return { type: "compensation-plan", id: command.plan.id };
    case "upsert-risk":
      return { type: "risk", id: command.risk.id };
    case "transition-risk":
      return { type: "risk", id: command.riskId };
    case "upsert-risk-response":
      return { type: "risk-response", id: command.response.id };
    case "transition-risk-response":
      return { type: "risk-response", id: command.responseId };
    case "suppress-risk-signal":
      return { type: "risk-signal", id: command.signalId };
    case "update-risk-policy":
      return { type: "risk-policy", id: command.policy.id };
    case "evaluate-risks":
      return { type: "risk-evaluation", id: "project-risks" };
    case "rebaseline-task":
      return { type: "task-baseline", id: command.taskId };
    case "set-board-order":
      return { type: "board-order", id: "board-order" };
    case "set-project-cover":
      return { type: "project-cover", id: "project-cover" };
  }
}

export function commandCapability(command: ProductionCommand): "comment" | "edit" | "manage" {
  if (command.type === "submit-task-output") return "edit";
  if (command.type === "record-review-decision") return "comment";
  if (command.type === "upsert-submission" && ["in-review", "changes-requested", "approved"].includes(command.submission.status)) return "comment";
  if (command.type === "transition-risk-response" && command.toStatus === "approved") return "manage";
  if (command.type === "apply-automation-execution" || command.type === "configure-workflow") return "manage";
  if (command.type === "upsert-operations-record") {
    if (command.record.kind === "saved-view" && command.record.value.shared && command.record.value.filters["board-kind"] === "workflow-board") return "manage";
    return [
      "resource-calendar",
      "external-review-access",
      "automation-rule",
      "notification-policy",
    ].includes(command.record.kind) ? "manage" : "edit";
  }
  if (command.type === "upsert-commercial-record") {
    const record = command.record;
    if (record.kind === "proposal") {
      return ["draft", "submitted", "clarification", "withdrawn"].includes(record.value.status)
        ? "comment"
        : "manage";
    }
    if (record.kind === "delivery-revision") {
      return ["draft", "submitted"].includes(record.value.status) ? "comment" : "manage";
    }
    if (record.kind === "invoice") {
      return ["draft", "issued"].includes(record.value.status) ? "comment" : "manage";
    }
    if (record.kind === "dispute") {
      return ["open", "response"].includes(record.value.status) ? "comment" : "manage";
    }
    return "manage";
  }
  if (
    command.type === "configure-collaboration"
    || command.type === "upsert-review-policy"
    || command.type === "publish-scope-package"
    || command.type === "amend-scope-package"
    || command.type === "upsert-rights-interest"
    || command.type === "upsert-compensation-plan"
  ) {
    return "manage";
  }
  return "edit";
}
