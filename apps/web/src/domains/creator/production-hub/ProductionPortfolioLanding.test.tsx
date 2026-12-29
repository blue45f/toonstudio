// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProductionLandingPage } from "./ProductionLandingPage";

import { useApp } from "@/shared/lib/store";

const api = vi.hoisted(() => ({
  listProductionProjects: vi.fn(),
  getProductionPersonalInbox: vi.fn(),
  getProductionProjectCollabRecord: vi.fn(),
  listStudioTeamComments: vi.fn(),
}));

vi.mock("./production-dashboard-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./production-dashboard-api")>();
  return {
    ...actual,
    listProductionProjects: (...args: unknown[]) => api.listProductionProjects(...args),
    getProductionPersonalInbox: (...args: unknown[]) => api.getProductionPersonalInbox(...args),
    getProductionProjectCollabRecord: (...args: unknown[]) => api.getProductionProjectCollabRecord(...args),
  };
});

vi.mock("../workspace/team-comment-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../workspace/team-comment-client")>();
  return {
    ...actual,
    listStudioTeamComments: (...args: unknown[]) => api.listStudioTeamComments(...args),
  };
});

/** 협업 알림 투영이 읽는 프로젝트 기록의 최소 형태: 내가 맡은 배정과 나를 언급한 서버 알림 1건. */
const collabRecord = {
  aggregate: {
    projectId: "project-risk",
    title: "위험한 연재작",
    parties: [{ id: "party-me", accountUserId: "user-portfolio", publicDisplayName: "나" }],
    assignments: [{ id: "assignment-me", partyId: "party-me", status: "active" }],
    notifications: [{
      id: "notification-mention",
      assignmentId: "assignment-me",
      type: "mention",
      title: "18화 12컷에서 나를 언급했어요",
      body: "선화 톤을 한 번 봐 주세요",
      href: "/production/projects/project-risk/episodes/episode-18?thread=thread-1",
      urgency: "normal",
      sourceType: "team-comment",
      sourceId: "thread-1",
      status: "unread",
      createdAt: "2026-09-17T01:00:00.000Z",
    }],
    reviewDecisions: [],
    handoffs: [],
  },
};

/** 협업 알림은 작품 목록을 받은 뒤 프로젝트 기록을 한 번 더 읽고 나서 모인다. 두 번의 왕복을 기다린다. */
const COLLAB_WAIT_MS = 8000;

function resetUser(userId: string | null) {
  useApp.setState({ userId, sessionToken: userId ? "session-token" : null });
}

describe("ProductionLandingPage portfolio", () => {
  beforeEach(() => {
    resetUser("user-portfolio");
    api.listProductionProjects.mockResolvedValue({
      projects: [{
        projectId: "project-risk",
        workId: "work-risk",
        title: "위험한 연재작",
        collaborationModel: "studio-production",
        revision: 8,
        updatedAt: "2026-09-17T00:00:00.000Z",
        access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
        healthScore: 42,
        activeEpisodeCount: 3,
        readyBufferCount: 1,
        criticalRiskCount: 2,
        overdueTaskCount: 2,
        blockedTaskCount: 1,
        unassignedTaskCount: 1,
        reviewTaskCount: 2,
        nextReleaseAt: "2026-09-19T12:00:00.000Z",
        forecastFinishAt: "2026-09-20T12:00:00.000Z",
        scheduleConfidencePercent: 48,
      }],
    });
    api.getProductionPersonalInbox.mockResolvedValue({
      items: [{
        bucket: "inProgress",
        projectId: "project-risk",
        projectTitle: "위험한 연재작",
        taskId: "task-line-art",
        taskTitle: "18화 선화 마무리",
        processKey: "line-art",
        status: "in-progress",
        dueAt: "2026-09-17T09:00:00.000Z",
        estimateHours: 6,
        episodeId: "episode-18",
      }],
      counts: { dueToday: 0, inProgress: 1, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 },
    });
    api.getProductionProjectCollabRecord.mockResolvedValue(collabRecord);
    api.listStudioTeamComments.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    cleanup();
    resetUser(null);
    vi.clearAllMocks();
  });

  it.each(["guest", "empty", "member", "error"] as const)(
    "검수 바로가기는 %s 상태의 실제 대상에 스크롤하고 초점을 둔다",
    async (mode) => {
      const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
      const scroll = vi.fn();
      Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scroll });
      try {
        if (mode === "guest") resetUser(null);
        if (mode === "empty") api.listProductionProjects.mockResolvedValueOnce({ projects: [] });
        if (mode === "error") api.listProductionProjects.mockRejectedValueOnce(new Error("network"));
        render(<MemoryRouter initialEntries={["/production#review-inbox"]}><ProductionLandingPage /></MemoryRouter>);

        const sample = mode === "guest" || mode === "empty";
        if (sample) expect(await screen.findByRole("heading", { name: "내가 처리할 검수" })).toBeTruthy();
        await waitFor(() => {
          const anchor = document.getElementById("review-inbox");
          expect(anchor).toBeTruthy();
          expect(document.activeElement).toBe(anchor);
          expect(scroll).toHaveBeenCalledWith({ block: "start" });
          expect(anchor?.closest("[hidden]")).toBeNull();
        });
        const anchor = document.activeElement;
        if (mode === "member") {
          expect(anchor?.textContent).toBe("내가 맡은 일");
          const inbox = anchor?.closest("section");
          expect(inbox?.querySelectorAll('[data-production-next-action="landing"]')).toHaveLength(1);
          expect(screen.getAllByText("18화 선화 마무리")).toHaveLength(1);
        }
        if (mode === "error") expect(anchor?.getAttribute("role")).toBe("alert");
        if (sample) {
          fireEvent.keyDown(screen.getByRole("button", { name: "검수, 제작 도구" }), { key: "Enter" });
          const toggle = screen.getByRole("menuitemcheckbox", { name: "검수" });
          expect(toggle.getAttribute("aria-checked")).toBe("true");
          fireEvent.click(toggle);
          expect(screen.getByRole("button", { name: "제작 도구" }).textContent).toBe("제작 도구");
          expect(screen.queryByRole("region", { name: "검수" })).toBeNull();
          expect(scroll).toHaveBeenCalledTimes(1);
        }
      } finally {
        if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
        else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      }
    },
  );

  it("첫 연재에서는 예시 벽과 저장 작품 연결 단추 하나를 보이고 목록 도구는 숨긴다", async () => {
    api.listProductionProjects.mockResolvedValueOnce({ projects: [] });
    api.getProductionPersonalInbox.mockResolvedValueOnce({ items: [], counts: {} });
    render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);

    const action = await screen.findByRole("button", { name: "내 작품 연결하기" });
    expect(action.getAttribute("aria-haspopup")).toBe("dialog");
    const wall = screen.getByRole("region", { name: "이번 주 원고 벽" });
    await waitFor(() => expect(wall.getAttribute("data-example")).toBe("true"));
    expect(screen.getByRole("heading", { level: 1 }).closest("header")?.textContent).toContain("예시");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "새 작품 시작" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("menuitem", { name: "예시 작품" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
    expect(screen.queryByRole("menuitem", { name: /목록과 할 일 받기|목록 주소 복사/u })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("맡은 일의 회차가 마감일 칸에 걸리고, 지난 마감은 삐져나오며, 공개일에는 깃발이 꽂힌다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-18T10:00:00+09:00"));
    try {
      render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
      const page = await screen.findByRole("link", { name: /위험한 연재작 18화, 선, 마감 지남/u });
      expect(page.getAttribute("href")).toBe("/production/projects/project-risk/episodes/episode-18");
      expect(page.getAttribute("data-late")).toBe("true");
      expect(page.closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-09-17");
      const flag = screen.getByRole("link", { name: "위험한 연재작 공개일" });
      expect(flag.closest("[data-wall-day]")?.getAttribute("data-wall-day")).toBe("2026-09-19");
      expect(screen.getByRole("region", { name: "이번 주 원고 벽" }).textContent).not.toContain("예시");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows risk-sorted project cards and a cross-project personal inbox", async () => {
    render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "내 작품과 일정" })).toBeTruthy();
    // 현황은 맨 아래 "제작 도구"에서 "현황"을 고르면 보인다.
    // The heading belongs to the loading shell; both API results settle before cards appear.
    expect(await screen.findByText("위험한 연재작")).toBeTruthy();
    expect(screen.getByText("내가 맡은 일")).toBeTruthy();
    const next = screen.getByRole("region", { name: "지금 할 일" });
    expect(next.textContent).toContain("18화 선화 마무리");
    expect(within(next).getByRole("link", { name: /캔버스 열기/u }).getAttribute("href")).toBe("/studio/work/work-risk/canvas");
    expect(screen.queryByText("맡은 일 없음")).toBeNull();
    // 작업함과 현황을 모두 열어도 추천 작업은 한 번만 나타난다.
    // 현황은 펼치기 전에는 그리지 않는다.
    expect(screen.queryByText("오늘의 제작 현황")).toBeNull();
    expect(screen.getAllByText("18화 선화 마무리")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "제작 도구" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "현황" }));
    expect(screen.getByText("오늘의 제작 현황")).toBeTruthy();
    expect(screen.getAllByText("18화 선화 마무리")).toHaveLength(1);
    const row = within(screen.getByRole("article", { name: "위험한 연재작" }));
    expect(row.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/production/projects/project-risk/overview", "/production/projects/project-risk/episodes",
      "/production/projects/project-risk/review", "/production/projects/project-risk/schedule",
    ]);
    expect(screen.queryByText(/연결된 팀 프로젝트가 아직 없어/u)).toBeNull();
    expect(screen.getByRole("link", { name: /개요 열기/u }).getAttribute("href"))
      .toBe("/production/projects/project-risk/overview");
    await waitFor(() => expect(api.listProductionProjects).toHaveBeenCalledTimes(1));
    expect(api.getProductionPersonalInbox).toHaveBeenCalledTimes(1);
  });

  it("계정을 바꾸면 이전 작품과 알림을 비우고 목록 확인 중에는 예시 검수 요청을 섞지 않는다", async () => {
    render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    expect(await screen.findByText("18화 12컷에서 나를 언급했어요", undefined, { timeout: COLLAB_WAIT_MS })).toBeTruthy();
    api.listProductionProjects.mockImplementationOnce(() => new Promise(() => undefined));
    act(() => resetUser("different-member"));
    expect(screen.queryByText("위험한 연재작")).toBeNull();
    expect(screen.queryByText("18화 12컷에서 나를 언급했어요")).toBeNull();
    expect(screen.queryByText(/연결된 팀 프로젝트가 아직 없어/u)).toBeNull();
  });

  it("협업 알림은 전체 제작 API 대신 얇은 대시보드 클라이언트로 프로젝트 기록을 읽어 인박스에 모은다", async () => {
    render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);

    expect(await screen.findByText("18화 12컷에서 나를 언급했어요", undefined, { timeout: COLLAB_WAIT_MS })).toBeTruthy();
    expect(api.getProductionProjectCollabRecord).toHaveBeenCalledWith("project-risk");
    expect(api.listStudioTeamComments).toHaveBeenCalledWith("work-risk", expect.objectContaining({ status: "all" }));
  });

  it("한 프로젝트의 기록을 못 읽어도 포트폴리오와 작업함은 그대로 보이고 알림은 빈 상태로 남는다", async () => {
    api.getProductionProjectCollabRecord.mockRejectedValue(new Error("network"));
    render(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);

    expect(await screen.findByText("내가 맡은 일")).toBeTruthy();
    await waitFor(() => expect(api.getProductionProjectCollabRecord).toHaveBeenCalledWith("project-risk"));
    expect(await screen.findByText(/아직 협업 알림이 없어요/u)).toBeTruthy();
    expect(screen.queryByText("18화 12컷에서 나를 언급했어요")).toBeNull();
  });
});
