import {
  episodeScope,
  isProductionIdentity,
  productionSubmissionBlockingClarifications,
  productionSubmissionStaleDependencyTasks,
  scopeContains,
  type Deliverable,
  type EpisodeCollaboration,
  type ProductionProjectAggregate,
  type ReviewDecision,
  type Submission,
} from "@toonstudio/contracts/production";

import { currentEpisodeHandoff, episodeHandoffHref, handoffBoardHref, handoffNextProcess } from "./handoff-next-process-model";
import { productionEpisodeRoomPath, productionSurfacePath } from "./production-project-surfaces";
import { decisionsForProductionSubmission, plainSubmissionApproval, policyForProductionSubmission } from "./production-review-submission";

export type CollaborationApprovalState = "no-submission" | "no-policy" | "changes-requested" | "input-changed" | "waiting" | "confirm" | "approved";
export type CollaborationHandoffState = "missing" | "preparing" | "ready" | "sent" | "accepted" | "unconfirmed";
export type CollaborationNextAction = "answer-question" | "revise" | "update-input" | "set-review" | "review" | "confirm-review" | "submit" | "prepare-handoff" | "check-receipt" | "continue" | "view-record";

export interface CollaborationEpisodeEvidence {
  readonly episodeId: string;
  readonly episodeNumber: number | null;
  readonly title: string | null;
  readonly submissionCount: number;
  readonly approval: CollaborationApprovalState;
  readonly handoff: CollaborationHandoffState;
  readonly blockingQuestionCount: number;
  readonly nextAction: CollaborationNextAction;
  readonly href: string;
}

export interface CollaborationDecisionTiming {
  readonly medianMs: number | null;
  readonly sampleSize: number;
  readonly pendingCount: number;
  readonly unavailableCount: number;
}

export interface ProductionCollaborationEvidenceModel {
  readonly isExample: boolean;
  readonly episodes: readonly CollaborationEpisodeEvidence[];
  /** 예시는 실제 사용 집계에 들어갈 수 없다. 화면의 체험 동선만 제공한다. */
  readonly metrics: {
    readonly activeAccountCount: number;
    readonly currentSubmissionCount: number;
    readonly approvedEpisodeCount: number;
    readonly sentHandoffCount: number;
    readonly acceptedHandoffCount: number;
    readonly decisionTiming: CollaborationDecisionTiming;
  } | null;
}

interface SubmissionEvidence {
  readonly submission: Submission;
  readonly state: Exclude<CollaborationApprovalState, "no-submission">;
  readonly recordedDecisions: readonly ReviewDecision[];
}

const NEXT_PRIORITY: Readonly<Record<CollaborationNextAction, number>> = {
  "answer-question": 0, revise: 1, "update-input": 2, "set-review": 3,
  review: 4, "confirm-review": 5, "check-receipt": 6, "prepare-handoff": 7,
  submit: 8, continue: 9, "view-record": 10,
};
const APPROVAL_PRIORITY: readonly SubmissionEvidence["state"][] = [
  "changes-requested", "input-changed", "no-policy", "waiting", "confirm", "approved",
];

function timestamp(value: string | null): number | null {
  const result = value ? Date.parse(value) : NaN;
  return Number.isFinite(result) ? result : null;
}

function episodeIdFor(deliverable: Deliverable): string | null {
  return deliverable.scope.kind === "episode" ? deliverable.scope.id
    : deliverable.scope.ancestors.find((ancestor) => ancestor.kind === "episode")?.id ?? null;
}

function submissionEvidence(
  aggregate: ProductionProjectAggregate,
  deliverable: Deliverable,
  submission: Submission,
): SubmissionEvidence {
  // 응답 시간은 서버에 저장된 같은 제출본의 이력이다. 현재 역할 종료로 과거 응답을 지우지 않는다.
  const recordedDecisions = aggregate.reviewDecisions.filter((decision) => decision.reviewRoundId === submission.id);
  const policy = policyForProductionSubmission(aggregate, submission);
  if (!policy?.lanes.length) return { submission, state: "no-policy", recordedDecisions };
  // 저장된 상태와 같은 시점으로 기존 권한·정족수 게이트를 읽는다.
  const decisions = timestamp(aggregate.updatedAt) === null ? []
    : decisionsForProductionSubmission(aggregate, submission, policy, aggregate.updatedAt);
  const gate = plainSubmissionApproval(policy, decisions);
  const changesRequested = gate.laneResults.some((lane) => lane.changeRequestedByAssignmentIds.length > 0 || lane.vetoedByAssignmentIds.length > 0);
  let state: SubmissionEvidence["state"] = "waiting";
  if (submission.status === "changes-requested" || changesRequested) state = "changes-requested";
  else if (productionSubmissionStaleDependencyTasks(aggregate, submission).length) state = "input-changed";
  else if (gate.approved && productionSubmissionBlockingClarifications(aggregate, submission).length === 0) {
    // 검수 조건 충족과 서버의 승인 확정을 구별한다. 예전 승인본 포인터는 재사용하지 않는다.
    state = submission.status === "approved" && deliverable.approvedSubmissionId === submission.id ? "approved" : "confirm";
  }
  return { submission, state, recordedDecisions };
}

function hasAcceptanceReference(aggregate: ProductionProjectAggregate, episode: EpisodeCollaboration,
  assignmentId: string | null, acceptedAt: number): boolean {
  if (!isProductionIdentity(assignmentId)) return false;
  const assignment = aggregate.assignments.find((entry) => entry.id === assignmentId && entry.projectId === aggregate.projectId);
  if (!assignment || !scopeContains(assignment.scope, episodeScope(aggregate.projectId, episode.episodeId))) return false;
  if (!aggregate.parties.some((party) => party.id === assignment.partyId && isProductionIdentity(party.id))) return false;
  const startsAt = timestamp(assignment.startsAt), endsAt = timestamp(assignment.endsAt);
  // 현재 종료·일시정지 상태가 되어도 수락 당시의 유효한 역할 참조는 유지한다.
  return startsAt !== null && acceptedAt >= startsAt
    && (assignment.endsAt === null || (endsAt !== null && acceptedAt <= endsAt));
}

function handoffEvidence(aggregate: ProductionProjectAggregate, episode: EpisodeCollaboration): {
  readonly state: CollaborationHandoffState;
  readonly blockingQuestionCount: number;
} {
  const handoff = currentEpisodeHandoff(aggregate, episode);
  if (!handoff) return { state: "missing", blockingQuestionCount: 0 };
  const blockingQuestionCount = new Set(aggregate.clarifications.filter((thread) => thread.handoffId === handoff.id
    && thread.blocking && (thread.status === "open" || thread.status === "answered")).map((thread) => thread.id)).size;
  let state: CollaborationHandoffState = "preparing";
  if (handoff.status === "ready-to-offer") state = "ready";
  if (handoff.status === "offered-to-art" || handoff.status === "clarification-open") state = "sent";
  if (handoff.status === "accepted-by-art" || handoff.status === "production-started") {
    const acceptedAt = timestamp(handoff.acceptedAt), createdAt = timestamp(handoff.createdAt);
    state = acceptedAt !== null && createdAt !== null && acceptedAt >= createdAt
      && hasAcceptanceReference(aggregate, episode, handoff.acceptedByAssignmentId, acceptedAt)
      ? "accepted" : "unconfirmed";
  }
  return { state, blockingQuestionCount };
}

function episodeNextAction(episode: EpisodeCollaboration, approval: CollaborationApprovalState,
  handoff: CollaborationHandoffState, blockingQuestions: number): CollaborationNextAction {
  if (episode.state === "published") return "view-record";
  if (blockingQuestions > 0) return "answer-question";
  if (approval === "changes-requested") return "revise";
  if (approval === "input-changed") return "update-input";
  if (approval === "no-submission") return "submit";
  if (approval === "no-policy") return "set-review";
  if (approval === "waiting") return "review";
  if (approval === "confirm") return "confirm-review";
  if (handoff === "sent" || handoff === "unconfirmed") return "check-receipt";
  if (handoff === "accepted") return "continue";
  return "prepare-handoff";
}

function nextHref(aggregate: ProductionProjectAggregate, episodeId: string, action: CollaborationNextAction): string {
  if (["answer-question", "prepare-handoff", "check-receipt"].includes(action)) return episodeHandoffHref(aggregate.projectId, episodeId);
  if (action === "continue") {
    const process = handoffNextProcess(aggregate, episodeId);
    if (process) return handoffBoardHref(aggregate.projectId, episodeId, process.key);
  }
  if (["review", "confirm-review", "set-review", "revise"].includes(action)) {
    return productionSurfacePath(aggregate.projectId, "review", new URLSearchParams({ episode: episodeId }).toString());
  }
  return productionEpisodeRoomPath(aggregate.projectId, episodeId);
}

/** 현재 제출본마다 서버에 저장된 최근 결정까지 한 표본으로 센다. 승인 시간이나 작업 시간은 아니다. */
function decisionTiming(entries: readonly SubmissionEvidence[]): CollaborationDecisionTiming {
  const durations: number[] = [];
  let pendingCount = 0, unavailableCount = 0;
  for (const { submission, recordedDecisions } of entries) {
    if (!recordedDecisions.length) { pendingCount += 1; continue; }
    const submittedAt = timestamp(submission.submittedAt);
    const decisionTimes = recordedDecisions.map((decision) => timestamp(decision.createdAt));
    if (submittedAt === null || decisionTimes.some((at) => at === null)) { unavailableCount += 1; continue; }
    const latest = Math.max(...decisionTimes.filter((at): at is number => at !== null));
    if (latest < submittedAt) { unavailableCount += 1; continue; }
    durations.push(latest - submittedAt);
  }
  durations.sort((left, right) => left - right);
  const middle = Math.floor(durations.length / 2);
  const right = durations[middle], left = durations[middle - 1];
  const medianMs = right === undefined ? null : durations.length % 2 === 0 && left !== undefined ? (left + right) / 2 : right;
  return { medianMs, sampleSize: durations.length, pendingCount, unavailableCount };
}

/** 서버에서 확인된 현재 프로젝트 기록만 읽는다. 별도 저장·자기신고·사용자 순위는 만들지 않는다. */
export function deriveProductionCollaborationEvidence(
  aggregate: ProductionProjectAggregate,
  options: { readonly isDemo: boolean },
): ProductionCollaborationEvidenceModel {
  const isExample = options.isDemo || aggregate.projectId === "sample-project";
  const activeEpisodes = aggregate.episodes.filter((episode) => episode.projectId === aggregate.projectId && episode.state !== "cancelled");
  const uniqueEpisodes = [...new Map(activeEpisodes.map((episode) => [episode.episodeId, episode])).values()];
  const submissionById = new Map(aggregate.submissions.filter((submission) => submission.projectId === aggregate.projectId
    && submission.status !== "superseded").map((submission) => [submission.id, submission]));
  const evidenceByEpisode = new Map<string, SubmissionEvidence[]>();
  const missingSubmissionEpisodes = new Set<string>();
  const episodeIds = new Set(uniqueEpisodes.map((episode) => episode.episodeId));
  for (const deliverable of aggregate.deliverables) {
    if (deliverable.projectId !== aggregate.projectId) continue;
    const episodeId = episodeIdFor(deliverable);
    if (!episodeId || !episodeIds.has(episodeId)) continue;
    const submission = deliverable.currentSubmissionId ? submissionById.get(deliverable.currentSubmissionId) : undefined;
    // 회차의 산출물 하나라도 현재 제출본이 없으면 나머지 승인본만으로 전체 승인을 만들지 않는다.
    if (!submission || submission.deliverableId !== deliverable.id) {
      missingSubmissionEpisodes.add(episodeId);
      continue;
    }
    const entries = evidenceByEpisode.get(episodeId) ?? [];
    if (!entries.some((entry) => entry.submission.id === submission.id)) entries.push(submissionEvidence(aggregate, deliverable, submission));
    evidenceByEpisode.set(episodeId, entries);
  }
  const episodes = uniqueEpisodes.map((episode): CollaborationEpisodeEvidence => {
    const entries = evidenceByEpisode.get(episode.episodeId) ?? [];
    const approval: CollaborationApprovalState = entries.length === 0 || missingSubmissionEpisodes.has(episode.episodeId) ? "no-submission"
      : APPROVAL_PRIORITY.find((state) => entries.some((entry) => entry.state === state)) ?? "waiting";
    const handoff = handoffEvidence(aggregate, episode);
    const plan = aggregate.episodePlans.filter((entry) => entry.projectId === aggregate.projectId && entry.episodeId === episode.episodeId
      && entry.status !== "archived" && entry.status !== "superseded").sort((left, right) => right.revision - left.revision)[0];
    const nextAction = episodeNextAction(episode, approval, handoff.state, handoff.blockingQuestionCount);
    return { episodeId: episode.episodeId, episodeNumber: plan?.episodeNumber ?? null, title: plan?.title ?? null,
      submissionCount: entries.length, approval, handoff: handoff.state, blockingQuestionCount: handoff.blockingQuestionCount,
      nextAction, href: nextHref(aggregate, episode.episodeId, nextAction) };
  }).sort((left, right) => NEXT_PRIORITY[left.nextAction] - NEXT_PRIORITY[right.nextAction]);
  const entries = [...evidenceByEpisode.values()].flat();
  return {
    isExample, episodes,
    metrics: isExample ? null : {
      activeAccountCount: new Set(aggregate.parties.filter((party) => party.status === "active" && isProductionIdentity(party.accountUserId))
        .map((party) => party.accountUserId)).size,
      currentSubmissionCount: entries.length,
      approvedEpisodeCount: episodes.filter((episode) => episode.approval === "approved").length,
      sentHandoffCount: episodes.filter((episode) => ["sent", "accepted", "unconfirmed"].includes(episode.handoff)).length,
      acceptedHandoffCount: episodes.filter((episode) => episode.handoff === "accepted").length,
      decisionTiming: decisionTiming(entries),
    },
  };
}
