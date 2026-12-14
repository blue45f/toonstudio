import { describe, expect, it } from "vitest";

import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  CommunityParticipationSchema,
  TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
  TeamCollaborationDemandSummarySchema,
} from "./community-participation";

const base = {
  submissionId: "c41b7b19-8dd9-4b20-a3ca-8d1748a9d154",
  withdrawalToken: "a".repeat(64),
  ageGroup: "18-29",
  consent: { storage: true, contact: false, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION },
};

describe("공개 참여 계약", () => {
  it("제작팀 설문은 선택한 범주만 받고 전달 방식의 중복을 정리한다", () => {
    const parsed = CommunityParticipationSchema.parse({ ...base, role: "creator", answers: {
      teamSize: "2-3", collaborationTools: ["shared-drive", "chat", "chat"],
      collaborationPain: "version-confusion", handoffWait: "one-two-days", collaborationIntent: "yes",
    } });
    expect(parsed.answers).toEqual({
      teamSize: "2-3", collaborationTools: ["chat", "shared-drive"],
      collaborationPain: "version-confusion", handoffWait: "one-two-days", collaborationIntent: "yes",
    });
    expect(parsed).not.toHaveProperty("contact");
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers: {
      teamSize: "forming", collaborationTools: ["none"], collaborationPain: "none", handoffWait: "not-applicable", collaborationIntent: "no",
    } }).success).toBe(true);
  });

  it.each([
    { teamSize: "1000" }, { teamSize: 3 }, { collaborationTools: ["unknown"] },
    { collaborationTools: ["chat", "none"] }, { collaborationTools: Array.from({ length: 8 }, () => "chat") },
    { collaborationPain: "private-description" }, { handoffWait: -2 }, { handoffWait: "instant" },
    { collaborationIntent: "guaranteed" }, { projectId: "private-project" },
  ])("제작팀 설문의 임의 값과 프로젝트 메타데이터는 거부한다: %j", (answers) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers }).success).toBe(false);
  });

  it("팀 설문 선택 항목을 독자 응답이나 동의 없는 입력에 섞지 않는다", () => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "reader", answers: { teamSize: "solo" } }).success).toBe(false);
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers: { teamSize: "solo" },
      consent: { ...base.consent, storage: false } }).success).toBe(false);
  });

  it.each(["reader", "creator"])("%s는 모든 선택 응답을 건너뛸 수 있다", (role) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role, answers: {} }).success).toBe(true);
    expect(CommunityParticipationSchema.safeParse({ ...base, role, ageGroup: "under14", answers: {} }).success).toBe(true);
  });

  it("이메일과 선택 배열을 정규화한다", () => {
    const parsed = CommunityParticipationSchema.parse({ ...base, role: "reader",
      consent: { ...base.consent, contact: true }, contact: { email: "  Reader@Example.test  " },
      answers: { purchases: ["support", "episodes", "support"], feedback: "  의견  " } });
    expect(parsed.contact?.email).toBe("reader@example.test");
    expect(parsed.answers).toEqual({ purchases: ["episodes", "support"], feedback: "의견" });
  });

  it.each([
    { extra: "unexpected" }, { answers: { unexpected: "response" } },
    { consent: { ...base.consent, storage: false } },
    { consent: { ...base.consent, version: "old" } },
    { answers: { need: "arbitrary" } }, { answers: { purchases: ["none", "support"] } },
    { answers: { seasonBudget: -1 } }, { answers: { seasonBudget: 1_000_001 } },
    { answers: { seasonBudget: "1000" } }, { answers: { feedback: "x".repeat(1_001) } },
    { answers: { feedback: "\u0000" } }, { withdrawalToken: "guessable" },
  ])("임의 필드와 범위 밖 응답은 저장 계약을 통과하지 않는다: %j", (patch) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "reader", answers: {}, ...patch }).success).toBe(false);
  });

  it.each(["under14", "undisclosed"])("%s 연령은 연락 동의를 체크해도 개인정보를 받지 않는다", (ageGroup) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, ageGroup, role: "reader", answers: {},
      consent: { ...base.consent, contact: true }, contact: { email: "reader@example.test" } }).success).toBe(false);
  });

  it("연락 정보가 있으면 별도 동의를 요구하고 독자에게 작가 정보를 받지 않는다", () => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "reader", answers: {},
      contact: { email: "reader@example.test" } }).success).toBe(false);
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "reader", answers: {},
      consent: { ...base.consent, contact: true }, contact: { email: "reader@example.test", penName: "필명" } }).success).toBe(false);
  });

  it("소식 신청은 이메일만 받으며 주소 없는 응답을 승인하지 않는다", () => {
    const input = { ...base, role: "updates", answers: {}, consent: { ...base.consent, contact: true } };
    expect(CommunityParticipationSchema.safeParse(input).success).toBe(false);
    expect(CommunityParticipationSchema.safeParse({ ...input, contact: { email: "bad" } }).success).toBe(false);
    expect(CommunityParticipationSchema.safeParse({ ...input, contact: { email: "updates@example.test" } }).success).toBe(true);
    expect(CommunityParticipationSchema.safeParse({ ...input, answers: { feedback: "추가" }, contact: { email: "updates@example.test" } }).success).toBe(false);
  });

  it.each(["https://example.test/portfolio", "https://example.test/portfolio?work=1"])("작가 HTTPS 포트폴리오 %s를 허용한다", (portfolio) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers: {},
      consent: { ...base.consent, contact: true }, contact: { portfolio } }).success).toBe(true);
  });

  it.each(["invalid", "http://example.test", "javascript:alert(1)"])("작가 포트폴리오 %s를 안전하게 거부한다", (portfolio) => {
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers: {},
      consent: { ...base.consent, contact: true }, contact: { portfolio } }).success).toBe(false);
  });

  it("포트폴리오 주소에 포함된 테스트용 인증 정보도 거부한다", () => {
    const portfolio = new URL("https://portfolio.example.test");
    portfolio.username = "test-reader";
    portfolio.password = "test-only";
    expect(CommunityParticipationSchema.safeParse({ ...base, role: "creator", answers: {},
      consent: { ...base.consent, contact: true }, contact: { portfolio: portfolio.href } }).success).toBe(false);
  });

  it("팀 수요 익명 집계 계약은 최소 인원 미만에서 분포를 숨기고 5건 이상에서만 허용한다", () => {
    const emptyCounts = {
      teamSizeCounts: { solo: 1, "2-3": 2, "4-6": 2, "7-10": 0, "11-plus": 0, forming: 0 },
      collaborationToolCounts: { chat: 4, email: 1, "shared-drive": 3, spreadsheet: 0, "project-tool": 1, "in-person": 0, none: 0 },
      collaborationPainCounts: { "version-confusion": 2, "unclear-feedback": 1, "approval-delay": 2, "handoff-context": 0, "role-ownership": 0, none: 0, unsure: 0 },
      handoffWaitCounts: { "under-hour": 0, "same-day": 2, "one-two-days": 3, "three-plus-days": 0, unknown: 0, "not-applicable": 0 },
      collaborationIntentCounts: { yes: 4, maybe: 1, no: 0 },
    };
    const updatedAt = "2026-12-14T08:00:00.000Z";

    expect(TeamCollaborationDemandSummarySchema.safeParse({
      source: "self-reported-survey",
      totalResponses: TEAM_COLLABORATION_SUMMARY_MIN_COHORT - 1,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable: false,
      teamSizeCounts: null,
      collaborationToolCounts: null,
      collaborationPainCounts: null,
      handoffWaitCounts: null,
      collaborationIntentCounts: null,
      updatedAt,
    }).success).toBe(true);

    expect(TeamCollaborationDemandSummarySchema.safeParse({
      source: "self-reported-survey",
      totalResponses: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable: true,
      ...emptyCounts,
      updatedAt,
    }).success).toBe(true);

    // 5건 미만에서 분포를 노출하거나 5건 이상인데 분포를 빼면 거부한다.
    expect(TeamCollaborationDemandSummarySchema.safeParse({
      source: "self-reported-survey",
      totalResponses: 2,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable: false,
      ...emptyCounts,
      updatedAt,
    }).success).toBe(false);

    expect(TeamCollaborationDemandSummarySchema.safeParse({
      source: "self-reported-survey",
      totalResponses: 5,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable: true,
      ...emptyCounts,
      teamSizeCounts: null,
      updatedAt,
    }).success).toBe(false);

    expect(TeamCollaborationDemandSummarySchema.safeParse({
      source: "measured-usage",
      totalResponses: 0,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable: false,
      teamSizeCounts: null,
      collaborationToolCounts: null,
      collaborationPainCounts: null,
      handoffWaitCounts: null,
      collaborationIntentCounts: null,
      updatedAt,
    }).success).toBe(false);
  });
});
