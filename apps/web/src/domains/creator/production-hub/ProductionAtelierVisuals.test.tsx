// @vitest-environment jsdom

import { initialOperationPolicy, resolveOperationPolicy } from "@toonstudio/contracts/operation-policy";
import { FREE_USAGE_POLICY } from "@toonstudio/contracts/production-workspace";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ATELIER_EDITORIAL_ASSETS,
  resolveAtelierStageFromProcessKey,
  summarizeAtelierStages,
} from "./production-atelier-visuals";
import {
  AtelierProcessRibbon,
  AtelierStageThumb,
  AtelierTeamFlowStrip,
} from "./ProductionAtelierVisuals";
import { createProductionDemoProject } from "./production-demo";
import { ProductionLandingOverview } from "./ProductionLandingOverview";
import { ProductionOverviewNextActionCard } from "./ProductionOverviewNextActionCard";
import { TeamPeopleOverviewStrip } from "./TeamPeopleOverview";
import { TeamWorkspacePage } from "./TeamWorkspacePage";

import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/shared/lib/store", () => ({ useApp: () => mocks.userId }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async (_e: unknown, fb: string) => fb }));
vi.mock("./production-dashboard-api", () => ({ listProductionProjects: vi.fn().mockResolvedValue({ projects: [] }) }));
vi.mock("../workspace/team-client", () => ({
  inviteStudioTeamMember: vi.fn(),
  getStudioTeam: vi.fn().mockResolvedValue({
    workId: "work-a",
    viewer: {
      userId: "owner",
      role: "owner",
      status: "active",
      capabilities: { view: true, comment: true, edit: true, manageMembers: true, respondInvite: false },
    },
    members: [],
  }),
}));
vi.mock("./team-workspace-api", () => ({
  getEffectiveOperationPolicy: vi.fn().mockResolvedValue(
    resolveOperationPolicy({ revision: 0, draft: initialOperationPolicy(), updatedAt: "2026-10-01T00:00:00Z" }, null, new Date()),
  ),
  listTeamWorkspaces: vi.fn().mockResolvedValue({ workspaces: [] }),
  getTeamWorkspace: vi.fn(),
  getTeamUsage: vi.fn().mockResolvedValue({
    policy: FREE_USAGE_POLICY,
    workspaceId: "team-a",
    operationMode: "free",
    policyRevision: 0,
    counters: { ownedWorkspaces: 0, projects: 0, members: 0, pendingInvites: 0 },
    originalStorage: { status: "not-instrumented", usedBytes: null },
    externalAiEnabled: false,
    meteredProvidersEnabled: false,
    nextDailyResetAt: "2026-12-27T00:00:00Z",
  }),
  createTeamWorkspace: vi.fn(),
  commandTeamWorkspace: vi.fn(),
  acceptTeamInvite: vi.fn(),
  previewTeamInvite: vi.fn(),
}));

afterEach(() => {
  cleanup();
  mocks.userId = null;
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("ProductionAtelierVisuals warm editorial contracts", () => {
  it("공정 키를 콘티·선화·채색·마감 4대 색띠 버킷으로 일관되게 매핑하고 합산한다", () => {
    expect(resolveAtelierStageFromProcessKey("story")).toBe("storyboard");
    expect(resolveAtelierStageFromProcessKey("thumbnail")).toBe("storyboard");
    expect(resolveAtelierStageFromProcessKey("line-art")).toBe("line-art");
    expect(resolveAtelierStageFromProcessKey("background")).toBe("line-art");
    expect(resolveAtelierStageFromProcessKey("color")).toBe("color");
    expect(resolveAtelierStageFromProcessKey("lettering")).toBe("finish");
    expect(resolveAtelierStageFromProcessKey("joint-proof")).toBe("finish");
    expect(resolveAtelierStageFromProcessKey("publication")).toBe("finish");

    const summary = summarizeAtelierStages(["story", "thumbnail", "line-art", "color", "publication"]);
    expect(summary).toEqual([
      { key: "storyboard", count: 2 },
      { key: "line-art", count: 1 },
      { key: "color", count: 1 },
      { key: "finish", count: 1 },
    ]);
  });

  it("AtelierStageThumb는 실측 크기·object-cover를 지정하고 로드 실패 시 폴백으로 복구한다", () => {
    render(
      <AtelierStageThumb
        src={ATELIER_EDITORIAL_ASSETS.inkStage.src}
        alt="선화 원고"
        width={ATELIER_EDITORIAL_ASSETS.inkStage.width}
        height={ATELIER_EDITORIAL_ASSETS.inkStage.height}
        fallbackLabel="원고 책상"
      />,
    );
    const img = screen.getByAltText("선화 원고") as HTMLImageElement;
    expect(img.getAttribute("width")).toBe("960");
    expect(img.getAttribute("height")).toBe("540");
    expect(img.className).toContain("object-cover");

    fireEvent.error(img);
    expect(screen.queryByAltText("선화 원고")).toBeNull();
    expect(screen.getByRole("img", { name: "원고 책상" })).toBeTruthy();
  });

  it("제작 개요·랜딩·팀 현황에 기존 아틀리에 이미지와 4대 공정 색띠가 연결된다", () => {
    const demo = createProductionDemoProject();
    const overview = render(
      <MemoryRouter>
        <ProductionOverviewNextActionCard aggregate={demo} />
      </MemoryRouter>,
    );
    const overviewRibbon = overview.container.querySelector("[data-production-process-ribbon]");
    expect(overviewRibbon?.textContent).toContain("콘티");
    expect(overviewRibbon?.textContent).toContain("선화");
    expect(overviewRibbon?.textContent).toContain("채색");
    expect(overviewRibbon?.textContent).toContain("마감");
    expect(overview.container.querySelector('img[src*="/brand/atelier-editorial/production-"]')).not.toBeNull();
    overview.unmount();

    const landing = render(
      <MemoryRouter>
        <ProductionLandingOverview projects={[]} inboxItems={[]} />
      </MemoryRouter>,
    );
    expect(landing.container.querySelector("[data-production-process-ribbon]")).not.toBeNull();
    expect(landing.container.querySelector('img[src*="/brand/atelier-editorial/production-ink-stage.webp"]')).not.toBeNull();
    landing.unmount();

    const team = render(
      <MemoryRouter>
        <TeamPeopleOverviewStrip
          items={[{
            id: "team-1",
            name: "아틀리에 팀",
            ownerUserId: "u1",
            role: "owner",
            revision: 1,
            createdAt: "2026-10-01T00:00:00Z",
            projectCount: 1,
            memberCount: 3,
            pendingInvites: 1,
          }]}
        />
      </MemoryRouter>,
    );
    expect(team.container.querySelector('img[src="/brand/atelier-editorial/flow-team-01-drawing.webp"]')).not.toBeNull();
    expect(team.container.querySelector('img[src="/brand/atelier-editorial/flow-team-02-review.webp"]')).not.toBeNull();
    expect(team.container.querySelector('img[src="/brand/atelier-editorial/flow-team-03-handoff.webp"]')).not.toBeNull();
    expect(team.container.querySelector("[data-production-process-ribbon]")).not.toBeNull();
    team.unmount();
  });

  it("TeamWorkspacePage 비로그인 화면은 중첩 <details> 0건과 역할 안내 토글을 유지한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/team/people"]}>
        <Routes>
          <Route path="/team/people" element={<TeamWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    const toggle = screen.getByRole("button", { name: "역할과 초대 방법 알아보기" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("영어 로케일에서 공용 공정 색띠·팀 흐름 썸네일 문구에 한글이 섞이지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const view = render(
      <div>
        <AtelierProcessRibbon showCounts stages={summarizeAtelierStages(["story", "line-art", "color", "publication"])} />
        <AtelierTeamFlowStrip />
      </div>,
    );
    expect(view.container.textContent).not.toMatch(/\p{Script=Hangul}/u);
    const altText = Array.from(view.container.querySelectorAll("img")).map((img) => img.alt).join(" ");
    expect(altText).not.toMatch(/\p{Script=Hangul}/u);
  });
});
