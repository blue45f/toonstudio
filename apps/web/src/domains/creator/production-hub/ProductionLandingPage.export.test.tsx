// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";

import { ProductionLandingPage } from "./ProductionLandingPage";
import type { ProductionPersonalInboxItem } from "./production-dashboard-api";
import {
  buildProductionPortfolioCsv,
  escapeProductionLandingCsvCell,
  parsePortfolioHealthFilterParam,
} from "./production-landing-csv";

const landingMocks = vi.hoisted(() => ({
  collabRecord: vi.fn(),
  teamComments: vi.fn(),
}));

vi.mock("./ProductionMyReviewTriageSection", () => ({
  ProductionMyReviewTriageSection: ({ aggregates }: { aggregates: readonly { projectId: string }[] }) =>
    <span data-testid="review-queue-projects">{aggregates.map((project) => project.projectId).join(",")}</span>,
}));

vi.mock("./production-dashboard-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./production-dashboard-api")>();
  return {
    ...actual,
    listProductionProjects: vi.fn().mockResolvedValue({
      projects: [
        {
          projectId: "proj-risk",
          workId: "work-risk",
          title: "위험 프로젝트",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 45,
          activeEpisodeCount: 2,
          readyBufferCount: 0,
          criticalRiskCount: 1,
          overdueTaskCount: 1,
          blockedTaskCount: 1,
          unassignedTaskCount: 0,
          reviewTaskCount: 1,
          nextReleaseAt: "2026-12-10T00:00:00.000Z",
          forecastFinishAt: "2026-12-11T00:00:00.000Z",
          scheduleConfidencePercent: 50,
        },
        {
          projectId: "proj-ok",
          workId: "work-ok",
          title: "안정 프로젝트",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 90,
          activeEpisodeCount: 1,
          readyBufferCount: 3,
          criticalRiskCount: 0,
          overdueTaskCount: 0,
          blockedTaskCount: 0,
          unassignedTaskCount: 0,
          reviewTaskCount: 0,
          nextReleaseAt: "2026-12-15T00:00:00.000Z",
          forecastFinishAt: "2026-12-14T00:00:00.000Z",
          scheduleConfidencePercent: 92,
        },
      ],
    }),
    getProductionPersonalInbox: vi.fn().mockResolvedValue({
      items: Array.from({ length: 9 }, (_, index) => ({
        bucket: "inProgress", projectId: "proj-risk", projectTitle: "위험 프로젝트",
        taskId: "change-" + index, taskTitle: "수정할 컷 " + (index + 1), processKey: "line-art",
        status: "in-progress", dueAt: null, estimateHours: 2, episodeId: "ep-1",
      })),
      counts: { dueToday: 0, inProgress: 9, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 },
    }),
    getProductionProjectCollabRecord: landingMocks.collabRecord.mockImplementation(async (projectId: string) => ({
      aggregate: {
        projectId,
        title: projectId,
        episodes: [],
        parties: [],
        assignments: [],
        notifications: [],
        reviewDecisions: [],
        handoffs: [],
      },
    })),
  };
});

vi.mock("../workspace/team-comment-client", () => ({
  listStudioTeamComments: landingMocks.teamComments,
}));

beforeEach(() => {
  landingMocks.teamComments.mockResolvedValue({ items: [] });
  useApp.setState({ userId: "user-1", sessionToken: "tok" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useApp.setState({ userId: null, sessionToken: null });
});

describe("ProductionLandingPage health filter & portfolio CSV", () => {
  it("parses health filter param and builds BOM-prefixed portfolio CSV", () => {
    expect(parsePortfolioHealthFilterParam("risk")).toBe("risk");
    expect(parsePortfolioHealthFilterParam("healthy")).toBe("healthy");
    expect(parsePortfolioHealthFilterParam("other")).toBe("all");
    expect(escapeProductionLandingCsvCell("@작업")).toBe("'@작업");

    const task = {
      bucket: "dueToday", projectId: "p-1", projectTitle: "내 원고", taskId: "line-1",
      taskTitle: "1화 선화", processKey: "line-art", status: "in-progress", dueAt: null,
      estimateHours: 2, episodeId: "ep-1",
    } satisfies ProductionPersonalInboxItem;
    const csv = buildProductionPortfolioCsv(
      [
        {
          projectId: "p-1",
          workId: "w-1",
          title: "=위험원고",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 55,
          activeEpisodeCount: 2,
          readyBufferCount: 1,
          criticalRiskCount: 1,
          overdueTaskCount: 1,
          blockedTaskCount: 0,
          unassignedTaskCount: 0,
          reviewTaskCount: 1,
          nextReleaseAt: null,
          forecastFinishAt: null,
          scheduleConfidencePercent: 60,
        },
      ],
      [task, { ...task, projectId: "other", taskTitle: "다른 작품의 작업" }],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험원고");
    expect(csv).toContain("1화 선화");
    expect(csv).not.toContain("다른 작품의 작업");
  });

  it("filters portfolio cards by health query param and exports CSV", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:portfolio-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/production?health=healthy"]}>
        <ProductionLandingPage />
      </MemoryRouter>,
    );

    const work = await screen.findByRole("article", { name: "안정 프로젝트" });
    expect(work.querySelector("h3")?.textContent).toBe("안정 프로젝트");
    expect((await screen.findByTestId("review-queue-projects")).textContent).toBe("proj-ok");

    expect(screen.queryByText("수정할 컷 9")).toBeNull();
    expect(screen.queryByText("수정할 컷 1")).toBeNull();
    // 주소 복사·CSV는 더보기 안에 있다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "목록과 할 일 받기 (CSV)" }));
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    const bar = screen.getByTestId("production-portfolio-visual-bar");
    const risk = bar.querySelector("button[data-health=risk]");
    if (!risk) throw new Error("확인 필요 필터가 없습니다");
    fireEvent.click(risk);
    expect(risk.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("article", { name: "안정 프로젝트" })).toBeNull();
    expect(screen.queryAllByText("안정 프로젝트")).toHaveLength(0);
    expect(screen.getByTestId("review-queue-projects").textContent).toBe("proj-risk");
    expect(screen.getByText("수정할 컷 8")).toBeTruthy();
    expect(screen.queryByText("수정할 컷 9")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "할 일 1건 더 보기" }));
    expect(screen.getByText("수정할 컷 9")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "할 일 접기" }));
    expect(screen.queryByText("수정할 컷 9")).toBeNull();
  });
});

describe("ProductionLandingPage 협업 알림 부분 실패", () => {
  it("일부 작품 알림을 못 불러오면 목록이 완전하지 않을 수 있다고 알린다", async () => {
    landingMocks.teamComments.mockRejectedValueOnce(new Error("boom"));
    render(
      <MemoryRouter initialEntries={["/production"]}>
        <ProductionLandingPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/일부 작품의 협업 알림을 불러오지 못했어요/)).toBeTruthy();
    expect(screen.getByRole("article", { name: "안정 프로젝트" })).toBeTruthy();
  });
});

describe("ProductionLandingPage 제작 품질 도구 연결", () => {
  it("해시가 없으면 품질 도구 패널을 마운트하지 않는다", async () => {
    render(
      <MemoryRouter initialEntries={["/production"]}>
        <ProductionLandingPage />
      </MemoryRouter>,
    );

    await screen.findByRole("article", { name: "안정 프로젝트" });
    fireEvent.keyDown(screen.getByRole("button", { name: "제작 도구" }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "품질 도구" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(document.getElementById("production-quality-gaps-title")).toBeNull();
    expect(screen.queryByRole("heading", { name: "제작 품질 도구" })).toBeNull();
  });

  it("품질 도구 해시로 들어오면 패널을 열고 제목으로 포커스를 옮긴다", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
    try {
      render(
        <MemoryRouter initialEntries={["/production#production-quality-gaps-title"]}>
          <ProductionLandingPage />
        </MemoryRouter>,
      );

      const title = await screen.findByRole("heading", { name: "제작 품질 도구" }, { timeout: 15000 });
      // 44px 높이와 초점 테두리는 공용 이름표 단추가 맡는다.
      const toggle = screen.getByRole("button", { name: "품질 도구, 제작 도구" });
      expect(toggle.textContent).toBe("품질 도구");
      expect(toggle.className).toContain("more-menu__trigger");
      expect(screen.getByRole("region", { name: "품질 도구" })).toBeTruthy();
      expect(screen.getByText(/베타 시범 서비스/u)).toBeTruthy();
      await waitFor(() => expect(document.activeElement).toBe(title), { timeout: 15000 });
      expect(scrollIntoView.mock.contexts).toContain(title);
    } finally {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
    }
  });
});
