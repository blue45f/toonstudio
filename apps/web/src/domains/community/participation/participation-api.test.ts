import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMUNITY_PARTICIPATION_PRIVACY_VERSION, CommunityParticipationSchema } from "@toonstudio/contracts/community-participation";

import {
  getParticipationStatus,
  getTeamCollaborationDemandSummary,
  submitParticipation,
  withdrawParticipation,
} from "./participation-api";

const INPUT = CommunityParticipationSchema.parse({
  submissionId: "92d312a9-7b24-48d0-87e1-9b97c4b9a1f4", withdrawalToken: "a".repeat(64), role: "reader", ageGroup: "undisclosed",
  consent: { storage: true, contact: false, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION }, answers: {},
});
const signal = () => new AbortController().signal;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("참여 API의 서버 확인 경계", () => {
  it("제작팀 답변을 기존 접수 경로에 전송하고 정확한 접수 번호로만 확인한다", async () => {
    const input = CommunityParticipationSchema.parse({ ...INPUT, role: "creator", answers: {
      teamSize: "2-3", collaborationTools: ["chat", "shared-drive"], collaborationPain: "approval-delay",
      handoffWait: "same-day", collaborationIntent: "maybe",
    } });
    let received: unknown;
    const fetchMock = vi.fn(async (request: RequestInfo | URL) => {
      if (!(request instanceof Request)) throw new Error("공유 API 요청이 필요해요.");
      expect(request.url).toMatch(/\/api\/community\/participation$/u);
      received = CommunityParticipationSchema.parse(await request.clone().json());
      return json({ accepted: true, receiptId: input.submissionId });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await submitParticipation(input, signal())).toEqual({ accepted: true, receiptId: input.submissionId });
    expect(received).toEqual(input);
    expect(received).not.toHaveProperty("contact");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("실제 공유 API 클라이언트의 CSRF·AbortSignal을 사용하고 서버의 정확한 접수증만 성공으로 받는다", async () => {
    let body: unknown;
    const fetchMock = vi.fn(async (request: RequestInfo | URL) => {
      if (request instanceof Request) body = await request.clone().json();
      return json({ accepted: true, receiptId: INPUT.submissionId });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await submitParticipation(INPUT, signal())).toEqual({ accepted: true, receiptId: INPUT.submissionId });
    const request = fetchMock.mock.calls.at(0)?.[0];
    if (!(request instanceof Request)) throw new Error("공유 API 요청이 없어요.");
    expect(request.url).toMatch(/\/api\/community\/participation$/u);
    expect(request.headers.get("x-toonstudio-csrf")).toBe("1");
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(body).toEqual(INPUT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { accepted: false, receiptId: INPUT.submissionId },
    { accepted: true, receiptId: "27ca243d-1781-47c1-b903-10fae409bca5" },
    { offline: true },
  ])("HTTP 200이어도 거절·다른 접수번호·오프라인 응답은 성공으로 표시할 수 없다", async (response) => {
    vi.stubGlobal("fetch", vi.fn(async () => json(response)));
    await expect(submitParticipation(INPUT, signal())).rejects.toThrow();
  });

  it("실제 HTTP 503은 실패로 남기고 POST를 자동 재시도하지 않는다", async () => {
    const fetchMock = vi.fn(async () => json({ code: "community_participation_unavailable", message: "접수 불가" }, 503));
    vi.stubGlobal("fetch", fetchMock);
    await expect(submitParticipation(INPUT, signal())).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(getParticipationStatus(signal())).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("팀 수요 익명 집계 응답은 계약 스키마를 통과한 값만 반환한다", async () => {
    const valid = {
      source: "self-reported-survey",
      totalResponses: 2,
      minCohortForBreakdown: 5,
      breakdownAvailable: false,
      teamSizeCounts: null,
      collaborationToolCounts: null,
      collaborationPainCounts: null,
      handoffWaitCounts: null,
      collaborationIntentCounts: null,
      updatedAt: "2026-12-14T08:00:00.000Z",
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(valid))
      .mockResolvedValueOnce(json({ ...valid, source: "fake-source" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getTeamCollaborationDemandSummary(signal())).toEqual(valid);
    await expect(getTeamCollaborationDemandSummary(signal())).rejects.toThrow();
  });

  it("철회도 서버의 withdrawn:true와 같은 요청 번호가 필요하다", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ withdrawn: false, receiptId: INPUT.submissionId }))
      .mockResolvedValueOnce(json({ withdrawn: true, receiptId: INPUT.submissionId }));
    vi.stubGlobal("fetch", fetchMock);
    const credential = { submissionId: INPUT.submissionId, withdrawalToken: INPUT.withdrawalToken };
    await expect(withdrawParticipation(credential, signal())).rejects.toThrow();
    expect(await withdrawParticipation(credential, signal())).toEqual({ withdrawn: true, receiptId: INPUT.submissionId });
  });
});
