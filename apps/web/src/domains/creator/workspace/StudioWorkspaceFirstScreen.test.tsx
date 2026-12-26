// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioProjectLibraryEntry } from "../project/project-library-reader";
import { createStudioProject } from "../project/project-library-store";
import { StudioWorkspacePage } from "./StudioWorkspacePage";
import { WorkspaceExploreContent, WorkspaceTeamContent } from "./StudioWorkspaceSections";
import { workspaceProjectLinks } from "./studio-workspace-model";

const state = vi.hoisted(() => ({
  projects: [] as StudioProjectLibraryEntry[],
  loaded: true,
  error: null as string | null,
  reload: vi.fn(),
}));

vi.mock("../studio-shell/useStudioProjectLibrary", () => ({
  useStudioProjectLibrary: () => ({
    projects: state.projects,
    state: state.loaded ? { schemaVersion: 1, projects: state.projects } : null,
    error: state.error,
    reload: state.reload,
  }),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null }),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/components/open-search-button", () => ({
  OpenSearchButton: ({ children, ...props }: { children: ReactNode; className?: string; "aria-label"?: string }) => (
    <button type="button" {...props}>{children}</button>
  ),
}));
vi.mock("@/shared/components/workspace/WorkspaceContextPanel", () => ({
  WorkspaceContextPanel: () => null,
}));
vi.mock("./StudioWorkspaceSpotlightTour", () => ({
  StudioWorkspaceSpotlightTour: () => null,
}));

function makeProject(id: string, title: string, createdAt: string) {
  const values = new Map<string, string>();
  return createStudioProject(
    { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } },
    { id, title, kind: "webtoon", createdAt },
  );
}

function renderHome(entry = "/home") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/home" element={<StudioWorkspacePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  state.loaded = true;
  state.error = null;
  state.projects = [
    makeProject("work-1", "첫 번째 원고", "2026-10-01T00:00:00.000Z"),
    makeProject("work-2", "두 번째 원고", "2026-10-02T00:00:00.000Z"),
    makeProject("work-3", "세 번째 원고", "2026-10-03T00:00:00.000Z"),
    makeProject("work-4", "네 번째 원고", "2026-10-04T00:00:00.000Z"),
    makeProject("work-5", "다섯 번째 원고", "2026-10-05T00:00:00.000Z"),
  ];
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("작업 홈(/home) 첫 화면 이어 그리기 우선 계약", () => {
  it("최근 원고가 있으면 이어 그리기 큰 카드 1개 + 새 원고 보조 버튼 + 최근 목록 3개 이하만 첫 화면에 보이고 나머지는 단일 깊이 details로 접는다", () => {
    const { container } = renderHome("/home?project=work-5");

    const hero = container.querySelector<HTMLElement>("[data-manuscript-shelf='selected']");
    expect(hero).not.toBeNull();
    expect(within(hero!).getByRole("link", { name: /작품 열기|원고 이어하기/ })).toBeTruthy();
    expect(within(hero!).getByRole("link", { name: "새 원고" }).getAttribute("href")).toBe("/create");

    // 주 섹션(.workspace-main) 안의 주 CTA는 이어 그리기 1개만 둔다.
    const main = container.querySelector<HTMLElement>(".workspace-main");
    expect(main?.querySelectorAll(".workspace-primary")).toHaveLength(1);

    // 최근 목록 첫 화면 카드는 3개 이하이고, 4번째 이후는 닫힌 details로 접는다.
    const primaryGrid = container.querySelector<HTMLElement>('[data-workspace-recent-primary-grid="true"]');
    expect(primaryGrid?.querySelectorAll(".workspace-volume")).toHaveLength(3);
    const moreRecent = container.querySelector<HTMLDetailsElement>('[data-workspace-more-recent-works="true"]');
    expect(moreRecent?.open).toBe(false);
    expect(moreRecent?.querySelectorAll(".workspace-volume")).toHaveLength(2);

    // 바로가기 묶음과 가상 스튜디오 가이드는 닫힌 단일 깊이 details로 접는다.
    const shortcuts = container.querySelector<HTMLDetailsElement>('[data-workspace-shortcuts-disclosure="true"]');
    const virtualStudio = container.querySelector<HTMLDetailsElement>('[data-workspace-virtual-studio-disclosure="true"]');
    expect(shortcuts?.open).toBe(false);
    expect(virtualStudio?.open).toBe(false);

    // 중첩 details가 0건이어야 한다.
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("최근 원고가 없으면 첫 원고 시작 1 CTA만 또렷하게 보여 주고 중복 빈 목록 카드를 그리지 않는다", () => {
    state.projects = [];
    const { container } = renderHome("/home");

    const hero = container.querySelector<HTMLElement>("[data-manuscript-shelf='empty']");
    expect(hero).not.toBeNull();
    expect(within(hero!).getByText("첫 원고 시작")).toBeTruthy();
    const heroLinks = within(hero!).getAllByRole("link");
    expect(heroLinks).toHaveLength(1);
    expect(heroLinks[0]?.getAttribute("href")).toBe("/create");

    expect(container.querySelector(".workspace-recent")).toBeNull();
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("팀·탐색 섹션도 첫 화면 목적지 카드를 3개 이하로 제한하고 나머지는 닫힌 details로 접는다", () => {
    const teamView = render(
      <MemoryRouter initialEntries={["/team?tab=members"]}>
        <WorkspaceTeamContent project={null} links={workspaceProjectLinks(null, null)} />
      </MemoryRouter>,
    );
    const teamPrimary = teamView.container.querySelector('[data-workspace-destination-primary-list="true"]');
    expect(teamPrimary?.querySelectorAll("a")).toHaveLength(3);
    const teamMore = teamView.container.querySelector<HTMLDetailsElement>('[data-workspace-more-destinations="true"]');
    expect(teamMore?.open).toBe(false);
    expect(teamView.container.querySelectorAll("details details")).toHaveLength(0);
    teamView.unmount();

    const exploreView = render(
      <MemoryRouter initialEntries={["/hub?tab=people"]}>
        <WorkspaceExploreContent />
      </MemoryRouter>,
    );
    const explorePrimary = exploreView.container.querySelector('[data-workspace-destination-primary-list="true"]');
    expect(explorePrimary?.querySelectorAll("a")).toHaveLength(3);
    const exploreMore = exploreView.container.querySelector<HTMLDetailsElement>('[data-workspace-more-destinations="true"]');
    expect(exploreMore?.open).toBe(false);
    expect(exploreView.container.querySelectorAll("details details")).toHaveLength(0);
  });
});
