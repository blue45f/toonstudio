import {
  createProductionProjectAggregate,
  episodeScope,
  type ProductionProjectAggregate,
  type ReviewDecision,
  type ReviewPolicy,
  type Submission,
} from "@toonstudio/contracts/production";
import { describe, expect, it } from "vitest";

import { deriveProductionCollaborationEvidence } from "./production-collaboration-evidence";
import { createProductionDemoProject } from "./production-demo";

const CREATED_AT = "2026-12-14T00:00:00.000Z";
const SUBMITTED_AT = "2026-12-14T01:00:00.000Z";
const DECIDED_AT = "2026-12-14T03:00:00.000Z";
const OBSERVED_AT = "2026-12-14T06:00:00.000Z";

function fixture() {
  const empty = createProductionProjectAggregate({ projectId: "evidence-project", workId: "evidence-work", title: "함께 만드는 원고",
    collaborationModel: "studio-production", ownerPartyId: "party-owner", ownerUserId: "owner-account", ownerDisplayName: "작업자", at: CREATED_AT });
  const demo = createProductionDemoProject();
  const sourceEpisode = demo.episodes.find((episode) => episode.episodeId === "episode-12");
  const sourceHandoff = demo.handoffs[0], sourcePlan = demo.episodePlans.find((plan) => plan.episodeId === "episode-12");
  const owner = empty.assignments[0], party = empty.parties[0];
  if (!sourceEpisode || !sourceHandoff || !sourcePlan || !owner || !party) throw new Error("협업 검증 fixture가 없어요.");
  const episode = { ...sourceEpisode, projectId: empty.projectId, episodeId: "episode-1", state: "thumbnail-joint-review" as const,
    activeHandoffId: "handoff-current", updatedAt: OBSERVED_AT };
  const scope = episodeScope(empty.projectId, episode.episodeId);
  const submission: Submission = { id: "submission-current", projectId: empty.projectId, deliverableId: "deliverable-current",
    revisionRef: { id: "revision-current", revision: 2, lineage: "visual", digest: `sha256:${"a".repeat(64)}`, createdAt: SUBMITTED_AT },
    submittedByAssignmentId: owner.id, submittedAt: SUBMITTED_AT, status: "approved", inputRevisionRefs: [], evidenceRefs: [] };
  const deliverable = { id: submission.deliverableId, projectId: empty.projectId, scope, type: "lineart", expectedFormat: "PNG",
    completionCriteria: [], currentSubmissionId: submission.id, approvedSubmissionId: submission.id };
  const policy: ReviewPolicy = { id: "review-policy", projectId: empty.projectId, scope, quorumBasis: "accounts", responseDueHours: 24,
    expiredReviewAction: "escalate", lanes: [{ lane: "visual-direction", eligibleAssignmentIds: [owner.id], requiredAssignmentIds: [owner.id],
      quorum: 1, vetoAssignmentIds: [owner.id], blocksPublication: true }] };
  const decision: ReviewDecision = { id: "decision-current", reviewRoundId: submission.id, assignmentId: owner.id, reviewerAccountUserId: "owner-account",
    lane: "visual-direction", value: "approve", conditions: [], reasonCode: null, evidenceScopeRefs: [scope], createdAt: DECIDED_AT };
  const handoff = { ...sourceHandoff, id: "handoff-current", projectId: empty.projectId, episodeId: episode.episodeId,
    status: "offered-to-art" as const, createdByAssignmentId: owner.id, acceptedByAssignmentId: null, acceptedAt: null, createdAt: CREATED_AT };
  const aggregate: ProductionProjectAggregate = { ...empty, updatedAt: OBSERVED_AT, episodes: [episode], handoffs: [handoff],
    submissions: [submission], deliverables: [deliverable], reviewPolicies: [policy], reviewDecisions: [decision],
    episodePlans: [{ ...sourcePlan, projectId: empty.projectId, episodeId: episode.episodeId, episodeNumber: 1, title: "첫 협업 원고" }] };
  return { aggregate, empty, owner, party, episode, handoff, submission, deliverable, policy, decision };
}

const derive = (aggregate: ProductionProjectAggregate) => deriveProductionCollaborationEvidence(aggregate, { isDemo: false });

describe("현재 프로젝트의 협업 근거", () => {
  it("연결된 활성 계정은 한 번만 세고 미연결·초대 중·종료 계정을 제외한다", () => {
    const { aggregate, owner, party } = fixture();
    const value = derive({ ...aggregate,
      parties: [party, { ...party, id: "same-account" }, { ...party, id: "another", accountUserId: "another-account" },
        { ...party, id: "not-linked", accountUserId: null }, { ...party, id: "invalid", accountUserId: " " },
        { ...party, id: "invited", accountUserId: "invited-account", status: "invited" },
        { ...party, id: "ended", accountUserId: "ended-account", status: "ended" }],
      assignments: [owner, { ...owner, id: "second-role", roleType: "art-lead" }],
    });
    expect(value.metrics?.activeAccountCount).toBe(2);
  });

  it("교체 전 승인과 이전 승인본 포인터로 현재 제출본을 완료 처리하지 않는다", () => {
    const { aggregate, submission, deliverable, decision } = fixture();
    const old = { ...submission, id: "submission-old", status: "superseded" as const };
    const value = derive({ ...aggregate,
      submissions: [old, { ...submission, status: "in-review" }],
      deliverables: [{ ...deliverable, approvedSubmissionId: old.id }],
      reviewDecisions: [{ ...decision, reviewRoundId: old.id }],
    });
    expect(value.metrics).toMatchObject({ currentSubmissionCount: 1, approvedEpisodeCount: 0 });
    expect(value.episodes[0]).toMatchObject({ approval: "waiting", nextAction: "review", href: "/production/projects/evidence-project/review?episode=episode-1" });
    expect(value.metrics?.decisionTiming).toEqual({ medianMs: null, sampleSize: 0, pendingCount: 1, unavailableCount: 0 });
  });

  it("같은 라운드의 나중 수정 요청과 조건부 승인을 최종 승인으로 세지 않는다", () => {
    const { aggregate, decision } = fixture();
    for (const latest of [
      { ...decision, id: "changes", value: "request-changes" as const, reasonCode: "fix-panel", createdAt: OBSERVED_AT },
      { ...decision, id: "conditional", value: "approve-with-conditions" as const, conditions: ["대사 수정"], createdAt: OBSERVED_AT },
    ]) {
      const value = derive({ ...aggregate, reviewDecisions: [decision, latest] });
      expect(value.metrics?.approvedEpisodeCount).toBe(0);
      expect(value.episodes[0]).toMatchObject({ approval: "changes-requested", nextAction: "revise" });
    }
  });

  it("필수 검수 충족과 서버에 확인된 승인 상태를 구별한다", () => {
    const { aggregate, submission, deliverable } = fixture();
    for (const pending of [
      { ...aggregate, submissions: [{ ...submission, status: "in-review" as const }] },
      { ...aggregate, deliverables: [{ ...deliverable, approvedSubmissionId: null }] },
    ]) {
      expect(derive(pending).episodes[0]).toMatchObject({ approval: "confirm", nextAction: "confirm-review" });
      expect(derive(pending).metrics?.approvedEpisodeCount).toBe(0);
    }
    expect(derive(aggregate).metrics?.approvedEpisodeCount).toBe(1);
  });

  it("다른 현재 제출본의 승인을 가져와 회차 전체 승인을 만들지 않는다", () => {
    const { aggregate, submission, deliverable } = fixture();
    const second = { ...submission, id: "submission-second", deliverableId: "deliverable-second", status: "in-review" as const };
    const value = derive({ ...aggregate, submissions: [submission, second],
      deliverables: [deliverable, { ...deliverable, id: second.deliverableId, currentSubmissionId: second.id, approvedSubmissionId: null }] });
    expect(value.metrics).toMatchObject({ currentSubmissionCount: 2, approvedEpisodeCount: 0 });
    expect(value.episodes[0]?.approval).toBe("waiting");
  });

  it.each(["unsubmitted", "dangling", "wrong-deliverable", "wrong-project", "superseded"] as const)(
    "같은 회차의 산출물에 유효한 현재 제출본이 없으면 승인·다음 공정 안내를 막는다: %s", (missing) => {
      const { aggregate, submission, deliverable, handoff, owner } = fixture();
      const secondId = "deliverable-second";
      const invalidSubmission = { ...submission, id: "submission-second",
        projectId: missing === "wrong-project" ? "other-project" : aggregate.projectId,
        deliverableId: missing === "wrong-deliverable" ? "unrelated-deliverable" : secondId,
        status: missing === "superseded" ? "superseded" as const : "approved" as const };
      const second = { ...deliverable, id: secondId, currentSubmissionId: missing === "unsubmitted" ? null : invalidSubmission.id,
        approvedSubmissionId: null };
      for (const currentHandoff of [handoff, { ...handoff, status: "accepted-by-art" as const,
        acceptedByAssignmentId: owner.id, acceptedAt: DECIDED_AT }]) {
        const value = derive({ ...aggregate, deliverables: [deliverable, second],
          submissions: missing === "unsubmitted" || missing === "dangling" ? [submission] : [submission, invalidSubmission],
          handoffs: [currentHandoff] });
        expect(value.metrics).toMatchObject({ currentSubmissionCount: 1, approvedEpisodeCount: 0 });
        expect(value.metrics?.decisionTiming).toMatchObject({ sampleSize: 1, pendingCount: 0 });
        expect(value.episodes[0]).toMatchObject({ approval: "no-submission", nextAction: "submit",
          href: "/production/projects/evidence-project/episodes/episode-1" });
      }
    },
  );

  it("회차 하위 컷의 미제출 산출물도 포함하되 다른 프로젝트·회차·범위의 항목은 가져오지 않는다", () => {
    const { aggregate, deliverable } = fixture();
    const missing = { ...deliverable, id: "missing-deliverable", currentSubmissionId: null, approvedSubmissionId: null };
    const cutScope = { kind: "cut" as const, id: "cut-1",
      ancestors: [{ kind: "project" as const, id: aggregate.projectId }, { kind: "episode" as const, id: "episode-1" }] };
    expect(derive({ ...aggregate, deliverables: [deliverable, { ...missing, scope: cutScope }] }).episodes[0]?.approval)
      .toBe("no-submission");
    for (const unrelated of [
      { ...missing, projectId: "other-project" },
      { ...missing, scope: episodeScope(aggregate.projectId, "other-episode") },
      { ...missing, scope: { kind: "project" as const, id: aggregate.projectId, ancestors: [] } },
    ]) {
      const value = derive({ ...aggregate, deliverables: [deliverable, unrelated] });
      expect(value.metrics?.approvedEpisodeCount).toBe(1);
      expect(value.episodes[0]).toMatchObject({ approval: "approved", nextAction: "check-receipt" });
    }
  });

  it("다른 계정 stamp의 승인은 현재 계정 기반 검수 조건을 충족하지 않는다", () => {
    const { aggregate, decision } = fixture();
    const value = derive({ ...aggregate, reviewDecisions: [{ ...decision, reviewerAccountUserId: "unrelated-account" }] });
    expect(value.metrics?.approvedEpisodeCount).toBe(0);
    expect(value.episodes[0]?.approval).toBe("waiting");
  });

  it("검수 기준이 없거나 선행 입력이 바뀌면 과거 승인 상태보다 보완할 작업을 먼저 보여준다", () => {
    const { aggregate, deliverable } = fixture();
    const noPolicy = derive({ ...aggregate, reviewPolicies: [] });
    expect(noPolicy.metrics?.approvedEpisodeCount).toBe(0);
    expect(noPolicy.episodes[0]).toMatchObject({ approval: "no-policy", nextAction: "set-review" });
    const sourceTask = createProductionDemoProject().tasks[0];
    if (!sourceTask) throw new Error("선행 입력 검증 fixture가 없어요.");
    const changedInput = derive({ ...aggregate, tasks: [{ ...sourceTask, id: "current-task", projectId: aggregate.projectId,
      scope: deliverable.scope, outputDeliverableIds: [deliverable.id], dependencyTaskIds: ["missing-upstream-task"] }] });
    expect(changedInput.metrics?.approvedEpisodeCount).toBe(0);
    expect(changedInput.episodes[0]).toMatchObject({ approval: "input-changed", nextAction: "update-input",
      href: "/production/projects/evidence-project/episodes/episode-1" });
  });

  it("측정 가능한 현재 제출본마다 한 표본을 쓰며 대기·시각 누락은 분리한다", () => {
    const { aggregate, submission, deliverable, decision } = fixture();
    const more = ["second", "pending", "missing-time"].map((suffix) => ({ ...submission, id: `submission-${suffix}`, deliverableId: `deliverable-${suffix}`,
      submittedAt: suffix === "missing-time" ? "" : SUBMITTED_AT }));
    const second = more[0], missing = more[2];
    if (!second || !missing) throw new Error("시간 측정 fixture가 없어요.");
    const value = derive({ ...aggregate, submissions: [submission, ...more],
      deliverables: [deliverable, ...more.map((entry) => ({ ...deliverable, id: entry.deliverableId, currentSubmissionId: entry.id, approvedSubmissionId: entry.id }))],
      reviewDecisions: [decision, { ...decision, id: "second-decision", reviewRoundId: second.id, createdAt: "2026-12-14T05:00:00.000Z" },
        { ...decision, id: "missing-decision", reviewRoundId: missing.id }],
    });
    expect(value.metrics?.decisionTiming).toEqual({ medianMs: 3 * 60 * 60 * 1_000, sampleSize: 2, pendingCount: 1, unavailableCount: 1 });
  });

  it.each([
    { submittedAt: "", createdAt: DECIDED_AT },
    { submittedAt: SUBMITTED_AT, createdAt: "" },
    { submittedAt: SUBMITTED_AT, createdAt: "not-a-date" },
    { submittedAt: SUBMITTED_AT, createdAt: CREATED_AT },
  ])("누락·잘못된·음수 시간은 현재 시각으로 메우지 않는다: %j", ({ submittedAt, createdAt }) => {
    const { aggregate, submission, decision } = fixture();
    const value = derive({ ...aggregate, submissions: [{ ...submission, submittedAt }], reviewDecisions: [{ ...decision, createdAt }] });
    expect(value.metrics?.decisionTiming).toEqual({ medianMs: null, sampleSize: 0, pendingCount: 0, unavailableCount: 1 });
  });

  it("여러 결정이 있어도 한 제출본의 최근 결정까지 한 번만 측정한다", () => {
    const { aggregate, decision } = fixture();
    const value = derive({ ...aggregate, reviewDecisions: [{ ...decision, id: "earlier", createdAt: SUBMITTED_AT }, decision] });
    expect(value.metrics?.decisionTiming).toEqual({ medianMs: 2 * 60 * 60 * 1_000, sampleSize: 1, pendingCount: 0, unavailableCount: 0 });
  });

  it("검수 담당자의 역할 종료·계정 변경·정책 제거로 저장된 응답 시간을 대기로 되돌리지 않는다", () => {
    const { aggregate, owner, party } = fixture();
    const endedAt = "2026-12-14T04:00:00.000Z";
    for (const changed of [
      { ...aggregate, assignments: [{ ...owner, endsAt: endedAt }] },
      { ...aggregate, assignments: [{ ...owner, endsAt: endedAt, status: "ended" as const }] },
      { ...aggregate, parties: [{ ...party, accountUserId: "replacement-account" }] },
      { ...aggregate, reviewPolicies: [] },
    ]) {
      const value = derive(changed);
      expect(value.metrics?.approvedEpisodeCount).toBe(0);
      expect(value.metrics?.decisionTiming).toEqual({ medianMs: 2 * 60 * 60 * 1_000, sampleSize: 1, pendingCount: 0, unavailableCount: 0 });
    }
  });

  it("같은 제출본의 저장 결정 중 시각이 빠지면 다른 결정으로 최근 시각을 추정하지 않는다", () => {
    const { aggregate, decision } = fixture();
    const value = derive({ ...aggregate, reviewDecisions: [decision, { ...decision, id: "undated-decision", createdAt: "" }] });
    expect(value.metrics?.decisionTiming).toEqual({ medianMs: null, sampleSize: 0, pendingCount: 0, unavailableCount: 1 });
  });

  it("전달 기록과 수락 확인을 구별하고 수락자·시각 누락을 완료로 세지 않는다", () => {
    const { aggregate, handoff, owner } = fixture();
    expect(derive(aggregate).metrics).toMatchObject({ sentHandoffCount: 1, acceptedHandoffCount: 0 });
    expect(derive(aggregate).episodes[0]).toMatchObject({ handoff: "sent", nextAction: "check-receipt" });
    for (const incomplete of [
      { ...handoff, status: "accepted-by-art" as const, acceptedByAssignmentId: owner.id, acceptedAt: null },
      { ...handoff, status: "accepted-by-art" as const, acceptedByAssignmentId: null, acceptedAt: DECIDED_AT },
      { ...handoff, status: "accepted-by-art" as const, acceptedByAssignmentId: owner.id, acceptedAt: "2026-12-13T23:00:00.000Z" },
    ]) {
      const value = derive({ ...aggregate, handoffs: [incomplete] });
      expect(value.metrics).toMatchObject({ sentHandoffCount: 1, acceptedHandoffCount: 0 });
      expect(value.episodes[0]?.handoff).toBe("unconfirmed");
    }
    const accepted = derive({ ...aggregate, handoffs: [{ ...handoff, status: "accepted-by-art", acceptedByAssignmentId: owner.id, acceptedAt: DECIDED_AT }] });
    expect(accepted.metrics).toMatchObject({ sentHandoffCount: 1, acceptedHandoffCount: 1 });
    expect(accepted.episodes[0]).toMatchObject({ handoff: "accepted", nextAction: "continue" });
    expect(accepted.episodes[0]?.href).toContain("boardEpisode=episode-1");
  });

  it("수락 역할·참여자 참조와 당시 범위·기간이 확인되지 않으면 수락 완료로 표시하지 않는다", () => {
    const { aggregate, handoff, owner } = fixture();
    const acceptor = { ...owner, id: "accepting-role" };
    const accepted = { ...handoff, status: "accepted-by-art" as const, acceptedByAssignmentId: acceptor.id, acceptedAt: DECIDED_AT };
    for (const assignments of [
      [owner],
      [owner, { ...acceptor, partyId: "missing-party" }],
      [owner, { ...acceptor, projectId: "other-project" }],
      [owner, { ...acceptor, scope: episodeScope(aggregate.projectId, "other-episode") }],
      [owner, { ...acceptor, startsAt: "2026-12-14T04:00:00.000Z" }],
      [owner, { ...acceptor, endsAt: "2026-12-14T02:00:00.000Z" }],
      [owner, { ...acceptor, startsAt: "" }],
      [owner, { ...acceptor, endsAt: "" }],
    ]) {
      const value = derive({ ...aggregate, assignments, handoffs: [accepted] });
      expect(value.metrics).toMatchObject({ sentHandoffCount: 1, acceptedHandoffCount: 0 });
      expect(value.episodes[0]).toMatchObject({ handoff: "unconfirmed", nextAction: "check-receipt" });
    }
  });

  it("수락 당시 유효했던 역할과 참여자가 나중에 종료되어도 과거 수락 확인을 보존한다", () => {
    const { aggregate, handoff, owner, party } = fixture();
    const pastParty = { ...party, id: "past-acceptor-party", accountUserId: "past-acceptor-account", status: "ended" as const };
    const pastRole = { ...owner, id: "past-acceptor-role", partyId: pastParty.id, status: "ended" as const,
      endsAt: "2026-12-14T04:00:00.000Z" };
    const value = derive({ ...aggregate, assignments: [owner, pastRole], parties: [party, pastParty],
      handoffs: [{ ...handoff, status: "accepted-by-art", acceptedByAssignmentId: pastRole.id, acceptedAt: DECIDED_AT }] });
    expect(value.metrics).toMatchObject({ activeAccountCount: 1, sentHandoffCount: 1, acceptedHandoffCount: 1 });
    expect(value.episodes[0]).toMatchObject({ handoff: "accepted", nextAction: "continue" });
  });

  it("취소·대체된 인계와 여러 후보 중 임의로 고른 인계를 집계하지 않는다", () => {
    const { aggregate, handoff, episode, owner } = fixture();
    for (const status of ["cancelled", "superseded"] as const) {
      const value = derive({ ...aggregate, handoffs: [{ ...handoff, status, acceptedByAssignmentId: owner.id, acceptedAt: DECIDED_AT }] });
      expect(value.metrics).toMatchObject({ sentHandoffCount: 0, acceptedHandoffCount: 0 });
      expect(value.episodes[0]?.handoff).toBe("missing");
    }
    const ambiguous = derive({ ...aggregate, episodes: [{ ...episode, activeHandoffId: null }], handoffs: [handoff, { ...handoff, id: "another" }] });
    expect(ambiguous.episodes[0]?.handoff).toBe("missing");
    const oldAccepted = { ...handoff, id: "old-accepted-package", status: "accepted-by-art" as const,
      acceptedByAssignmentId: owner.id, acceptedAt: DECIDED_AT };
    expect(derive({ ...aggregate, handoffs: [oldAccepted, handoff] }).metrics)
      .toMatchObject({ sentHandoffCount: 1, acceptedHandoffCount: 0 });
  });

  it("현재 인계의 차단 질문만 우선하며 해결한 질문은 다시 작업으로 잡지 않는다", () => {
    const { aggregate, handoff, owner, deliverable } = fixture();
    const question = { id: "question-current", handoffId: handoff.id, scope: deliverable.scope, category: "narrative-ambiguity" as const,
      blocking: true, question: "수정 위치를 확인해 주세요", askedByAssignmentId: owner.id, answerOwnerAssignmentId: owner.id,
      dueAt: null, status: "open" as const, answer: null, decisionRecordId: null, createdAt: CREATED_AT, updatedAt: OBSERVED_AT };
    const value = derive({ ...aggregate, clarifications: [question, { ...question, id: "old-question", handoffId: "old-package" }] });
    expect(value.metrics?.approvedEpisodeCount).toBe(0);
    expect(value.episodes[0]).toMatchObject({ blockingQuestionCount: 1, nextAction: "answer-question", href: "/production/projects/evidence-project/handoff?episode=episode-1" });
    expect(derive({ ...aggregate, clarifications: [{ ...question, status: "closed" }] }).episodes[0]?.nextAction).toBe("check-receipt");
  });

  it("빈 프로젝트와 취소된 회차는 성공률이나 측정 시간을 만들지 않는다", () => {
    const { aggregate, empty, episode } = fixture();
    for (const project of [empty, { ...aggregate, episodes: [{ ...episode, state: "cancelled" as const }] }]) {
      const value = derive(project);
      expect(value.episodes).toEqual([]);
      expect(value.metrics).toMatchObject({ currentSubmissionCount: 0, approvedEpisodeCount: 0, sentHandoffCount: 0, acceptedHandoffCount: 0,
        decisionTiming: { medianMs: null, sampleSize: 0, pendingCount: 0, unavailableCount: 0 } });
    }
  });

  it("샘플의 행동 경로는 보여주되 실제 팀·시간 집계를 반환하지 않는다", () => {
    const { aggregate } = fixture();
    const flagged = deriveProductionCollaborationEvidence(aggregate, { isDemo: true });
    const sample = derive(createProductionDemoProject());
    for (const value of [flagged, sample]) {
      expect(value.isExample).toBe(true);
      expect(value.metrics).toBeNull();
      expect(value.episodes.length).toBeGreaterThan(0);
    }
  });

  it("정렬과 집계를 위해 원본 프로젝트나 결정 배열을 바꾸지 않는다", () => {
    const { aggregate } = fixture();
    const before = structuredClone(aggregate);
    derive(aggregate);
    expect(aggregate).toEqual(before);
  });
});
