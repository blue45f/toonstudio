// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION, TEAM_COLLABORATION_SUMMARY_MIN_COHORT } from "@toonstudio/contracts/community-participation";

import { useI18n } from "@/shared/lib/i18n";

import {
  getParticipationStatus,
  getTeamCollaborationDemandSummary,
  submitParticipation,
  withdrawParticipation,
} from "./participation-api";
import { TeamPilotDemandSection } from "./TeamPilotDemandSection";

vi.mock("./participation-api", () => ({
  getParticipationStatus: vi.fn(),
  getTeamCollaborationDemandSummary: vi.fn(),
  submitParticipation: vi.fn(),
  withdrawParticipation: vi.fn(),
}));

const initialLanguage = useI18n.getState().lang;

const suppressedSummary = {
  source: "self-reported-survey" as const,
  totalResponses: 3,
  minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
  breakdownAvailable: false,
  teamSizeCounts: null,
  collaborationToolCounts: null,
  collaborationPainCounts: null,
  handoffWaitCounts: null,
  collaborationIntentCounts: null,
  updatedAt: "2026-12-14T08:00:00.000Z",
};

const fullSummary = {
  source: "self-reported-survey" as const,
  totalResponses: 7,
  minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
  breakdownAvailable: true,
  teamSizeCounts: { solo: 1, "2-3": 2, "4-6": 3, "7-10": 1, "11-plus": 0, forming: 0 },
  collaborationToolCounts: { chat: 6, email: 2, "shared-drive": 5, spreadsheet: 1, "project-tool": 2, "in-person": 0, none: 0 },
  collaborationPainCounts: { "version-confusion": 3, "unclear-feedback": 1, "approval-delay": 2, "handoff-context": 1, "role-ownership": 0, none: 0, unsure: 0 },
  handoffWaitCounts: { "under-hour": 0, "same-day": 2, "one-two-days": 4, "three-plus-days": 1, unknown: 0, "not-applicable": 0 },
  collaborationIntentCounts: { yes: 5, maybe: 2, no: 0 },
  updatedAt: "2026-12-14T08:00:00.000Z",
};

beforeEach(() => {
  sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
  vi.mocked(getParticipationStatus).mockResolvedValue({
    available: true,
    privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
    retentionDays: 180,
  });
  vi.mocked(getTeamCollaborationDemandSummary).mockResolvedValue(suppressedSummary);
  vi.mocked(submitParticipation).mockImplementation(async (input) => ({ accepted: true, receiptId: input.submissionId }));
  vi.mocked(withdrawParticipation).mockImplementation(async (input) => ({ withdrawn: true, receiptId: input.submissionId }));
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  useI18n.setState({ lang: initialLanguage });
});

describe("공개 팀 규모·파일럿 수요 퍼널 섹션", () => {
  it("5건 미만 응답에서는 총 응답 수와 k-익명성 보호 안내만 보여준다", async () => {
    render(<MemoryRouter><TeamPilotDemandSection /></MemoryRouter>);
    expect(await screen.findByTestId("team-pilot-total-responses")).toHaveProperty("textContent", "3건");
    expect(screen.getByText(/개별 제작팀이 특정되지 않도록 응답이 5건 이상 모이면/)).toBeTruthy();
    expect(screen.queryByText("응답 팀 규모 분포")).toBeNull();
  });

  it("5건 이상 응답에서는 팀 규모·병목·2주 파일럿 의향 분포를 실측 실적과 구분해 보여준다", async () => {
    vi.mocked(getTeamCollaborationDemandSummary).mockResolvedValueOnce(fullSummary);
    render(<MemoryRouter><TeamPilotDemandSection /></MemoryRouter>);
    expect(await screen.findByTestId("team-pilot-total-responses")).toHaveProperty("textContent", "7건");
    expect(screen.getByText("6건")).toBeTruthy();
    expect(screen.getByText(/사용 의향 5건 · 팀 상의 후 결정 2건/)).toBeTruthy();
    expect(screen.getByText("응답 팀 규모 분포")).toBeTruthy();
    expect(screen.getByText("가장 자주 막히는 협업 병목")).toBeTruthy();
  });

  it("집계 서버 오류 시 안전하게 재시도할 수 있고, 제출 완료 후 집계를 새로고침한다", async () => {
    vi.mocked(getTeamCollaborationDemandSummary)
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(suppressedSummary)
      .mockResolvedValueOnce(fullSummary);

    render(<MemoryRouter><TeamPilotDemandSection defaultExpanded={false} /></MemoryRouter>);
    const retry = await screen.findByRole("button", { name: "집계 다시 불러오기" });
    fireEvent.click(retry);
    expect(await screen.findByTestId("team-pilot-total-responses")).toHaveProperty("textContent", "3건");

    fireEvent.click(screen.getByTestId("team-pilot-demand-toggle"));
    await screen.findByText("서버 접수를 이용할 수 있어요");
    fireEvent.change(screen.getByLabelText("지금 함께 제작하는 인원은 몇 명인가요?"), { target: { value: "4-6" } });
    fireEvent.click(screen.getByRole("button", { name: "답변 확인" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /위 항목의 수집·보관에 동의/ }));
    fireEvent.click(screen.getByRole("button", { name: "동의하고 보내기" }));

    await screen.findByRole("heading", { name: "팀 협업 의견이 접수됐어요" });
    await waitFor(() => {
      expect(screen.getByTestId("team-pilot-total-responses")).toHaveProperty("textContent", "7건");
    });
  });
});
