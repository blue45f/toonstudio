// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import type { TeamWorkspaceSummary } from "@toonstudio/contracts/production-workspace";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { createProductionDemoProject } from "./production-demo";
import { resetProductionDemoSession } from "./production-demo-adapter";
import { ProductionProjectPage } from "./ProductionHubPage";
import { ProductionDayAction } from "./ProductionDayAction";
import { selectProductionDayTasks } from "./production-day-tasks";
import { ProductionLandingOverview } from "./ProductionLandingOverview";
import { ProductionOverviewNextActionCard } from "./ProductionOverviewNextActionCard";
import { ProductionOverviewSurface } from "./ProductionOverviewSurface";
import { TeamPeopleOverviewStrip } from "./TeamPeopleOverview";

import { useI18n } from "@/shared/lib/i18n";

const SAMPLE_PROJECTS: readonly ProductionProjectSummary[] = [
  {
    projectId: "proj-1",
    workId: "work-1",
    title: "Series Alpha",
    coverImageUrl: null,
    collaborationModel: "studio-production",
    revision: 2,
    updatedAt: "2026-09-17T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 76,
    activeEpisodeCount: 2,
    readyBufferCount: 1,
    criticalRiskCount: 0,
    overdueTaskCount: 1,
    blockedTaskCount: 0,
    unassignedTaskCount: 0,
    reviewTaskCount: 1,
    nextReleaseAt: "2026-09-20T12:00:00.000Z",
    forecastFinishAt: null,
    scheduleConfidencePercent: null,
  },
  {
    projectId: "proj-2",
    workId: "work-2",
    title: "Series Beta",
    coverImageUrl: null,
    collaborationModel: "studio-production",
    revision: 1,
    updatedAt: "2026-09-17T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 88,
    activeEpisodeCount: 1,
    readyBufferCount: 2,
    criticalRiskCount: 0,
    overdueTaskCount: 0,
    blockedTaskCount: 0,
    unassignedTaskCount: 0,
    reviewTaskCount: 0,
    nextReleaseAt: null,
    forecastFinishAt: null,
    scheduleConfidencePercent: null,
  },
];

const SAMPLE_INBOX: readonly ProductionPersonalInboxItem[] = [{
  bucket: "dueToday",
  projectId: "proj-1",
  projectTitle: "Series Alpha",
  taskId: "task-alpha",
  taskTitle: "Finish Ep 18 line art",
  processKey: "line-art",
  status: "in-progress",
  dueAt: "2026-09-17T09:00:00.000Z",
  estimateHours: 4,
  episodeId: "ep-18",
}];

const SAMPLE_WORKSPACES: readonly TeamWorkspaceSummary[] = [
  {
    id: "team-1",
    name: "Studio North",
    ownerUserId: "owner-1",
    role: "owner",
    revision: 1,
    createdAt: "2026-09-22T00:00:00Z",
    projectCount: 2,
    memberCount: 4,
    pendingInvites: 1,
  },
];

function planningEmptyAggregate(): ProductionProjectAggregate {
  const demo = createProductionDemoProject();
  return {
    ...demo,
    title: "Fresh Series",
    charters: [],
    projectBriefs: [],
    seriesMasters: [],
    seasonPlans: [],
    episodePlans: [],
    scenePlans: [],
    cutPlans: [],
    clarifications: [],
    tasks: [],
    episodes: [],
    reviewDecisions: [],
  };
}

afterEach(() => {
  cleanup();
  resetProductionDemoSession();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("제작 관리 첫 화면 다음 행동 1개·상태 카드 3개 이하·단일 깊이 접기 계약", () => {
  it("연재 관리와 펼친 현황을 합쳐 지금 할 일 카드 1개, 상태 카드 3개, 닫힌 단일 깊이 상세 지표 표를 렌더링한다", () => {
    const { container } = render(
      <MemoryRouter>
        <ProductionDayAction item={selectProductionDayTasks(SAMPLE_PROJECTS, SAMPLE_INBOX, new Date()).next} today={new Date()} />
        <ProductionLandingOverview projects={SAMPLE_PROJECTS} inboxItems={SAMPLE_INBOX} />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('[data-production-next-action="landing"]')).toHaveLength(1);
    const statusCards = container.querySelectorAll("[data-production-status-card]");
    expect(statusCards).toHaveLength(3);
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    const details = container.querySelector("details") as HTMLDetailsElement | null;
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);

    const summary = details?.querySelector("summary");
    expect(summary?.textContent).toContain("작품별 상세 지표");
    if (summary) fireEvent.click(summary);
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("ProductionOverviewSurface는 지금 할 일 1개 + 상태 카드 3개만 상단에 두고 중첩 <details> 0건을 유지한다", () => {
    const aggregate = createProductionDemoProject();
    const { container } = render(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <ProductionOverviewSurface
          aggregate={aggregate}
          roleLens="producer"
          execute={vi.fn()}
          executeStrict={vi.fn()}
          isDemo
          viewerUserId={null}
          viewerAssignmentIds={[]}
          access={{ view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" }}
        />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('[data-production-next-action="overview"]')).toHaveLength(1);
    expect(container.querySelectorAll("[data-production-status-card]")).toHaveLength(3);
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    const allDetails = Array.from(container.querySelectorAll<HTMLDetailsElement>("details"));
    expect(allDetails.length).toBeGreaterThanOrEqual(7);
    expect(allDetails.every((entry) => !entry.open)).toBe(true);

    // 더 보기 접기를 열어도 내부에 중첩 <details>가 생기지 않는다.
    const moreFold = screen.getByTestId("production-dashboard-more") as HTMLDetailsElement;
    const moreSummary = moreFold.querySelector("summary");
    if (moreSummary) fireEvent.click(moreSummary);
    expect(moreFold.open).toBe(true);
    expect(moreFold.querySelectorAll("details")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "전체 회차" })).toBeTruthy();
  });

  it("개요 라우트에서는 헤더 상태 바의 중복 CTA를 숨겨 지금 할 일 주 CTA 1개만 유지한다", async () => {
    render(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <Routes>
          <Route path="/production/projects/:projectId/overview" element={<ProductionProjectPage surface="overview" />} />
        </Routes>
      </MemoryRouter>,
    );

    do {
      await act(async () => {
        await vi.dynamicImportSettled();
      });
    } while (document.querySelector('[data-route-pending="production-project"]'));

    const strip = document.querySelector("[data-production-status-strip]");
    expect(strip).not.toBeNull();
    expect(strip?.querySelectorAll("a")).toHaveLength(0);

    const primaryLinks = screen.getAllByRole("link", { name: "막힌 질문에 답하기" });
    expect(primaryLinks).toHaveLength(1);
    expect(primaryLinks[0]?.getAttribute("href")).toBe("/production/projects/sample-project/episodes/episode-12");
  });

  it("막힌 질문 카드의 마감 안내는 urgentEpisode가 아니라 막힌 질문 회차의 마감을 따른다", () => {
    const demo = createProductionDemoProject();
    const aggregate = {
      ...demo,
      handoffs: demo.handoffs.map((handoff) => (
        handoff.id === demo.clarifications.find((thread) => thread.blocking)?.handoffId
          ? { ...handoff, episodeId: "episode-13" }
          : handoff
      )),
    };
    render(
      <MemoryRouter>
        <ProductionOverviewNextActionCard aggregate={aggregate} now={new Date("2026-09-17T00:00:00.000Z")} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "막힌 질문에 답하기" }).getAttribute("href")).toBe(
      "/production/projects/sample-project/episodes/episode-13",
    );
    expect(screen.getByText("보낸 적 없는 편지 회차에서 답변이 필요해요.")).toBeTruthy();
    expect(screen.queryByText(/마감 전에 답이 필요해요/u)).toBeNull();
  });

  it("상위 3개 마감 목록 밖에 있는 막힌 질문 회차도 실제 회차 마감 D-day를 표시한다", () => {
    const demo = createProductionDemoProject();
    const episode13 = demo.episodes.find((entry) => entry.episodeId === "episode-13")!;
    const aggregate = {
      ...demo,
      episodes: [
        ...demo.episodes.map((entry) => (entry.episodeId === "episode-13"
          ? { ...entry, plannedReleaseAt: "2026-10-02T09:00:00.000Z" }
          : entry)),
        ...[1, 2, 3].map((offset) => ({
          ...episode13,
          id: `additional-episode-${offset}`,
          episodeId: `additional-episode-${offset}`,
          plannedReleaseAt: `2026-09-2${offset}T09:00:00.000Z`,
        })),
      ],
      handoffs: demo.handoffs.map((handoff) => ({ ...handoff, episodeId: "episode-13" })),
    };
    render(
      <MemoryRouter>
        <ProductionOverviewNextActionCard aggregate={aggregate} now={new Date("2026-09-17T00:00:00.000Z")} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "막힌 질문에 답하기" }).getAttribute("href")).toBe(
      "/production/projects/sample-project/episodes/episode-13",
    );
    expect(screen.getByText("D-16 마감 전에 답이 필요해요.")).toBeTruthy();
  });

  it("TeamPeopleOverviewStrip은 중첩 카드 없이 지금 할 일 1개와 상태 카드 3개만 표시한다", () => {
    const { container } = render(
      <MemoryRouter>
        <TeamPeopleOverviewStrip items={SAMPLE_WORKSPACES} />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('[data-production-next-action="team-people"]')).toHaveLength(1);
    expect(container.querySelectorAll("[data-production-status-card]")).toHaveLength(3);
    const outerSection = container.querySelector("[data-production-team-overview]");
    expect(outerSection?.className).not.toContain("border");
  });

  it("영어 로케일에서 ProductionLandingOverview·ProductionOverviewSurface·TeamPeopleOverviewStrip UI 문구에 한글이 섞이지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const emptyPlanning = planningEmptyAggregate();

    const landing = render(
      <MemoryRouter>
        <ProductionDayAction item={selectProductionDayTasks(SAMPLE_PROJECTS, SAMPLE_INBOX, new Date()).next} today={new Date()} />
        <ProductionLandingOverview projects={SAMPLE_PROJECTS} inboxItems={SAMPLE_INBOX} />
      </MemoryRouter>,
    );
    expect(landing.container.textContent).not.toMatch(/\p{Script=Hangul}/u);
    landing.unmount();

    const overview = render(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <ProductionOverviewSurface
          aggregate={emptyPlanning}
          roleLens="producer"
          execute={vi.fn()}
          executeStrict={vi.fn()}
          isDemo
          viewerUserId={null}
          viewerAssignmentIds={[]}
          access={{ view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" }}
        />
      </MemoryRouter>,
    );
    expect(overview.container.textContent).not.toMatch(/\p{Script=Hangul}/u);
    expect(screen.getByRole("link", { name: "Start with planning" })).toBeTruthy();
    overview.unmount();

    const team = render(
      <MemoryRouter>
        <TeamPeopleOverviewStrip items={SAMPLE_WORKSPACES} />
      </MemoryRouter>,
    );
    expect(team.container.textContent).not.toMatch(/\p{Script=Hangul}/u);
    expect(screen.getByRole("link", { name: "Invite people" })).toBeTruthy();
  });
});
