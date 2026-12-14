// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";

import { CommandPaletteHost } from "../command-palette-host";
import { SiteMenuDestinations } from "../SiteMenuDestinations";
import { resolveNavigationGroupsFor } from "../site-navigation";
import { PageRoleAndJourneyNavigator } from "./PageRoleAndJourneyNavigator";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import { WorkspaceTaskFrame } from "./WorkspaceTaskFrame";
import {
  CORE_SURFACE_QUICK_LINKS,
  CREATOR_JOURNEY_STAGES,
  PAGE_ROLE_JOURNEY_ENTRIES,
  journeyStageForNavigationGroupId,
  journeyStageForNumber,
  resolvePageRoleJourney,
} from "./page-role-journey-map";
import { accentToneChipClasses, resolveShellJourneySummary } from "./page-role-journey-shell-lite";
import { workspaceTaskRoute } from "./workspace-task-route";

vi.mock("@/shared/components/open-search-button", () => ({
  OpenSearchButton: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
    "aria-label"?: string;
    className?: string;
  }) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null, ready: true }),
}));

const originalResizeObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");

beforeEach(() => {
  // jsdom에는 cmdk가 마운트할 때 사용하는 레이아웃 관찰 API가 없다.
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    writable: true,
    value: class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  });
  useI18n.getState().setLang("ko");
  useUi.setState({ commandPaletteOpen: false });
});

afterEach(() => {
  try {
    cleanup();
  } finally {
    if (originalResizeObserver) {
      Object.defineProperty(globalThis, "ResizeObserver", originalResizeObserver);
    } else {
      Reflect.deleteProperty(globalThis, "ResizeObserver");
    }
  }
});

describe("페이지 역할 · 작업실 위치와 바로가기", () => {
  it("다섯 공간의 순서와 정본 메타데이터를 빠짐없이 정의한다", () => {
    expect(CREATOR_JOURNEY_STAGES).toHaveLength(5);
    expect(CREATOR_JOURNEY_STAGES.map((stage) => stage.stageNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(CREATOR_JOURNEY_STAGES.map((stage) => stage.stepCode)).toEqual(["01", "02", "03", "04", "05"]);
    expect(CREATOR_JOURNEY_STAGES.map((stage) => stage.badgeKo)).toEqual([
      "기획·콘티",
      "3D·소재·리서치",
      "작화·채색·식자",
      "검수·연재 협업",
      "출고·독자 발견",
    ]);
    expect(CREATOR_JOURNEY_STAGES.map((stage) => stage.primaryHref)).toEqual([
      "/create",
      "/studio/bg3d",
      "/studio",
      "/production",
      "/studio/publish",
    ]);
    for (const stage of CREATOR_JOURNEY_STAGES) {
      expect(journeyStageForNumber(stage.stageNumber)).toBe(stage);
      expect(stage.badgeKo.length).toBeGreaterThan(0);
      expect(stage.badgeEn.length).toBeGreaterThan(0);
    }
  });

  it("핵심 표면 4종(/studio · /production · /market · /support·/creator-support)의 역할을 혼동 없이 분리한다", () => {
    const studio = resolvePageRoleJourney("/studio");
    const production = resolvePageRoleJourney("/production");
    const market = resolvePageRoleJourney("/market");
    const support = resolvePageRoleJourney("/support");
    const studioSupport = resolvePageRoleJourney("/studio/support");
    const creatorSupport = resolvePageRoleJourney("/creator-support");

    expect(studio.stageNumber).toBe(3);
    expect(studio.accentTone).toBe("creation");
    expect(studio.roleHeadlineKo).toContain("그리던 원고");

    expect(production.stageNumber).toBe(4);
    expect(production.accentTone).toBe("collab");
    expect(production.roleHeadlineKo).toContain("다음 화 마감");

    expect(market.stageNumber).toBe(2);
    expect(market.accentTone).toBe("market");
    expect(market.roleHeadlineKo).toContain("가격과 사용 조건");

    expect(support.stageNumber).toBe(5);
    expect(support.accentTone).toBe("support");
    expect(support.roleHeadlineKo).toContain("원고 복구, 계정, 결제");

    expect(studioSupport.stageNumber).toBe(5);
    expect(studioSupport.accentTone).toBe("support");
    expect(studioSupport.roleHeadlineKo).toContain("AI 상담");
    expect(studioSupport.clearDistinctionKo).toContain("비밀 키는 보내지 마세요");

    expect(creatorSupport.stageNumber).toBe(5);
    expect(creatorSupport.accentTone).toBe("support");

    const headlines = new Set([
      studio.roleHeadlineKo,
      production.roleHeadlineKo,
      market.roleHeadlineKo,
      support.roleHeadlineKo,
    ]);
    expect(headlines.size).toBe(4);
  });

  it("하위 경로·프로젝트 경로·미지정 경로를 일관되게 해석하고 2~3개의 다음 동선을 제공한다", () => {
    expect(resolvePageRoleJourney("/production/projects/demo/overview").stageNumber).toBe(4);
    expect(resolvePageRoleJourney("/market/resource/brush-pack").stageNumber).toBe(2);
    expect(resolvePageRoleJourney("/studio/bg3d/scene-1").accentTone).toBe("three-d");
    expect(resolvePageRoleJourney("/studio/p/project-1/overview").stageNumber).toBe(3);
    expect(resolvePageRoleJourney("/studio/p/project-1/space").stageNumber).toBe(4);
    expect(resolvePageRoleJourney("/studio/work/w-1/review").stageNumber).toBe(4);
    expect(resolvePageRoleJourney("/studio/work/w-1/versions").stageNumber).toBe(5);
    expect(resolvePageRoleJourney("/unknown-future-route").stageNumber).toBe(1);

    const names = new Map<string, string>();
    const shortcuts = new Set(CREATOR_JOURNEY_STAGES.map((stage) => stage.primaryHref));
    for (const entry of PAGE_ROLE_JOURNEY_ENTRIES) {
      expect(entry.roleHeadlineKo).not.toMatch(/\/(?:studio|home|production|market|create)\b|1클릭|BOM|운영 대시보드/u);
      const destinations = entry.recommendedNextSteps.map((next) => next.href);
      expect(new Set(destinations).size, entry.pathPattern).toBe(destinations.length);
      expect(entry.recommendedNextSteps.length, entry.pathPattern).toBeGreaterThanOrEqual(2);
      expect(entry.recommendedNextSteps.length, entry.pathPattern).toBeLessThanOrEqual(3);
      for (const next of entry.recommendedNextSteps) {
        expect(shortcuts.has(next.href), entry.pathPattern).toBe(false);
        expect(next.href, entry.pathPattern).not.toBe(entry.pathPattern);
        const labels = JSON.stringify([next.labelKo, next.labelEn]);
        if (names.has(next.href)) expect(names.get(next.href), next.href).toBe(labels);
        names.set(next.href, labels);
        expect(next.href.startsWith("/"), `${entry.pathPattern}->${next.href}`).toBe(true);
        expect(next.reasonKo.length).toBeGreaterThan(0);
        expect(next.reasonEn.length).toBeGreaterThan(0);
      }
    }

    expect(journeyStageForNavigationGroupId("personal").stageNumber).toBe(1);
    expect(journeyStageForNavigationGroupId("stage3d").stageNumber).toBe(2);
    expect(journeyStageForNavigationGroupId("create").stageNumber).toBe(3);
    expect(journeyStageForNavigationGroupId("connect").stageNumber).toBe(4);
    expect(journeyStageForNavigationGroupId("discover").stageNumber).toBe(5);
    expect(CORE_SURFACE_QUICK_LINKS.map((item) => item.href)).toEqual([
      "/research/materials",
      "/studio/bg3d",
      "/production",
      "/market",
      "/studio/support",
      "/creator-support",
    ]);
    expect(resolvePageRoleJourney("/research/materials").stageNumber).toBe(2);
    expect(resolvePageRoleJourney("/research/materials").accentTone).toBe("market");
  });

  it("/studio/ai-lab을 Stage 2 AI 창작 실험실(three-d)로 정확히 분류하고 사이트 홈으로 오분류하지 않는다", () => {
    const aiLab = resolvePageRoleJourney("/studio/ai-lab");
    expect(aiLab.stageNumber).toBe(2);
    expect(aiLab.stageBadgeKo).toContain("3D·소재·리서치");
    expect(aiLab.accentTone).toBe("three-d");
    expect(aiLab.pageLabelKo).toBe("AI 창작 실험실");
    expect(aiLab.pageLabelEn).toBe("AI Creative Lab");
    expect(aiLab.roleHeadlineKo).toBe("루나와 장면을 구상하고 한 컷에 쓸 표현을 비교해 보세요.");
    expect(aiLab.clearDistinctionKo).toBe("도구를 쓰기 전에 요금과 전송할 자료, 결과물의 사용 조건을 확인하세요.");
    expect(aiLab.recommendedNextSteps.map((step) => step.href)).toEqual([
      "/studio/canvas",
      "/studio/character",
      "/studio/assets",
    ]);

    expect(resolvePageRoleJourney("/studio/ai-lab/director").pageLabelKo).toBe("AI 창작 실험실");
    expect(resolveShellJourneySummary("/studio/ai-lab")).toMatchObject({
      stageNumber: 2,
      accentTone: "three-d",
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/studio/ai-lab"]}>
        <PageRoleAndJourneyNavigator pathname="/studio/ai-lab" />
      </MemoryRouter>,
    );
    const bar = container.querySelector('[data-role-journey-bar="true"]');
    expect(bar?.getAttribute("data-journey-stage")).toBe("2");
    expect(bar?.getAttribute("data-accent-tone")).toBe("three-d");
    expect(bar?.textContent).toContain("AI 창작 실험실");
    expect(bar?.textContent).not.toContain("누구나 보는 첫 화면이에요");
  });
});

describe("PageRoleAndJourneyNavigator 컴포넌트", () => {
  it.each(["ko", "en"] as const)("%s에서 현재 위치와 페이지 역할, 이어서 할 일을 정확히 렌더링한다", (locale) => {
    useI18n.getState().setLang(locale);
    const { container } = render(
      <MemoryRouter initialEntries={["/production"]}>
        <PageRoleAndJourneyNavigator
          pathname="/production"
          context={{ projectId: "alpha" }}
        />
      </MemoryRouter>,
    );

    const bar = container.querySelector('[data-role-journey-bar="true"]');
    expect(bar).not.toBeNull();
    expect(bar?.getAttribute("data-journey-stage")).toBe("4");
    expect(bar?.getAttribute("data-accent-tone")).toBe("collab");

    const stepList = screen.getByRole("list", {
      name: locale === "ko" ? "주요 공간" : "Workspace destinations",
    });
    const steps = within(stepList).getAllByRole("link");
    expect(steps).toHaveLength(5);
    expect(stepList.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(stepList.querySelector('[aria-current="step"]')?.getAttribute("data-journey-stage")).toBe("4");
    expect(steps[0]?.getAttribute("data-stage-state")).toBe("completed");
    expect(steps[1]?.getAttribute("data-stage-state")).toBe("completed");
    expect(steps[2]?.getAttribute("data-stage-state")).toBe("completed");
    expect(steps[3]?.getAttribute("data-stage-state")).toBe("current");
    expect(steps[4]?.getAttribute("data-stage-state")).toBe("upcoming");
    // 프로젝트 맥락이 3D·연재 관리·출고·팀 이동에도 보존된다.
    expect(steps[1]?.getAttribute("href")).toBe("/studio/bg3d?project=alpha");
    expect(steps[3]?.getAttribute("href")).toBe("/production?project=alpha");

    const nextNav = screen.getByRole("navigation", {
      name: locale === "ko" ? "이어서 할 일" : "Related actions",
    });
    const nextLinks = within(nextNav).getAllByRole("link");
    expect(nextLinks).toHaveLength(3);
    expect(nextLinks[0]?.getAttribute("href")).toBe("/team?project=alpha");
    expect(nextLinks[0]?.className).toContain("min-h-11");
    // 단계 배지(알약)는 그리지 않는다: '분업·협업 / AI 고객센터' 같은 배지가 화면 뜻과 어긋났다.
    expect(bar?.querySelector(".rounded-full")).toBeNull();
    expect(bar?.textContent).not.toMatch(/분업 OS|Production OS|AI 고객센터 ·/u);
    // 단계마다 다른 색 대신 중립 칩: 현재 칩도 강조색·단계 색을 쓰지 않는다.
    const current = stepList.querySelector('[aria-current="step"]');
    expect(current?.className).toContain("border-line-strong");
    expect(current?.className).not.toMatch(/(?:bg|border|text)-(?:accent|info|warning|success)/u);
  });

  it("WorkspaceTaskFrame 작업 화면에서 지연 마운트되고 집중 셸에서는 노출하지 않는다", async () => {
    const taskView = render(
      <MemoryRouter initialEntries={["/production"]}>
        <WorkspaceTaskFrame route={workspaceTaskRoute("/production")}>
          <div>Production content</div>
        </WorkspaceTaskFrame>
      </MemoryRouter>,
    );

    await waitFor(() => {
      const bar = taskView.container.querySelector('[data-role-journey-bar="true"]');
      expect(bar).not.toBeNull();
      expect(bar?.getAttribute("data-journey-stage")).toBe("4");
      expect(bar?.getAttribute("data-accent-tone")).toBe("collab");
    });

    taskView.unmount();

    const focusedView = render(
      <MemoryRouter initialEntries={["/studio/new"]}>
        <WorkspaceTaskFrame route={workspaceTaskRoute("/studio/new")}>
          <div>New project</div>
        </WorkspaceTaskFrame>
      </MemoryRouter>,
    );
    expect(focusedView.container.querySelector('[data-role-journey-bar="true"]')).toBeNull();
  });

  it("전체 메뉴는 목적별 펼침·검색으로 모든 동선을 보존하고 역할 바는 단일 5단계 제작 순서를 유지한다", () => {
    const stageHrefs = ["/create", "/studio/bg3d", "/studio", "/production", "/studio/publish"];
    const menuHrefs = new Set([
      ...stageHrefs,
      ...CORE_SURFACE_QUICK_LINKS.map((item) => item.href),
      ...resolveNavigationGroupsFor().flatMap((group) => group.items.map((item) => item.href)),
    ]);
    const menuView = render(
      <MemoryRouter initialEntries={["/market"]}>
        <SiteMenuDestinations
          locale="ko"
          currentGroupId="grow"
          currentPathname="/market"
          isActive={(href) => href === "/market"}
          menuId="parity-menu"
        />
      </MemoryRouter>,
    );
    const menu = within(menuView.container);
    expect(menuView.container.querySelector(".site-menu-journey")).toBeNull();
    expect(menuView.container.querySelector(".site-menu-journey__grid")).toBeNull();
    expect(menuView.container.querySelectorAll("details[open]")).toHaveLength(1);
    expect(menuView.container.querySelector("details[open]")?.getAttribute("data-menu-group")).toBe("grow");
    const currentLinks = menu.getAllByRole("link").filter((link) => link.hasAttribute("aria-current"));
    expect(currentLinks).toHaveLength(1);
    expect(currentLinks[0]?.getAttribute("href")).toBe("/market");
    expect(currentLinks[0]?.getAttribute("aria-current")).toBe("page");

    // 접힌 DOM의 존재만 세지 않고 각 목적을 펼친 뒤 실제 접근 가능한 링크를 모은다.
    const reachableHrefs = new Set(menu.getAllByRole("link").map((link) => link.getAttribute("href")));
    const groups = menuView.container.querySelectorAll<HTMLDetailsElement>("details[data-menu-group]");
    expect(groups).toHaveLength(6);
    for (const group of groups) {
      const summary = group.querySelector("summary");
      if (!summary) throw new Error("목적별 메뉴의 펼침 버튼이 필요합니다.");
      if (!group.open) {
        expect(summary.getAttribute("aria-expanded")).toBe("false");
        expect(within(group).queryAllByRole("link")).toHaveLength(0);
        fireEvent.click(summary);
      }
      expect(group.open).toBe(true);
      expect(summary.getAttribute("aria-expanded")).toBe("true");
      expect(group.querySelector("[id]")?.id).toBe(summary.getAttribute("aria-controls"));
      expect(menuView.container.querySelectorAll("details[open]")).toHaveLength(1);
      for (const link of within(group).getAllByRole("link")) reachableHrefs.add(link.getAttribute("href"));
    }
    for (const href of menuHrefs) expect(reachableHrefs.has(href), href).toBe(true);

    const search = menu.getByRole("searchbox", { name: "어떤 작업을 찾으세요?" });
    for (const href of menuHrefs) {
      fireEvent.change(search, { target: { value: href } });
      const matches = menu.getAllByRole("link").filter((link) => link.getAttribute("href") === href);
      expect(matches, href).toHaveLength(1);
      expect(matches[0]?.getAttribute("aria-label"), href).toBeTruthy();
      if (href === "/market") expect(matches[0]?.getAttribute("aria-current")).toBe("page");
    }
    fireEvent.click(menu.getByRole("button", { name: "메뉴 검색 지우기" }));
    expect(document.activeElement).toBe(search);
    menuView.unmount();

    const lnbView = render(
      <MemoryRouter initialEntries={["/production"]}>
        <WorkspaceNavigation />
      </MemoryRouter>,
    );
    // 좌측 LNB는 중복 5단계 여정 블록을 그리지 않고 단일 역할 바에 위임한다.
    expect(lnbView.container.querySelector('[data-workspace-journey-hub="true"]')).toBeNull();
    lnbView.unmount();

    render(
      <MemoryRouter initialEntries={["/production"]}>
        <PageRoleAndJourneyNavigator pathname="/production" />
      </MemoryRouter>,
    );
    const roleSteps = screen.getByRole("list", { name: "주요 공간" });
    expect(within(roleSteps).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(stageHrefs);
    expect(roleSteps.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(roleSteps.querySelector('[aria-current="step"]')?.getAttribute("href")).toBe("/production");
    expect(roleSteps.querySelector('[aria-current="step"]')?.getAttribute("data-journey-stage")).toBe("4");
  });

  it("원시 HEX·transition-all·any 없이 시맨틱 OKLCH 토큰과 모션 감소 가드를 준수한다", () => {
    const baseDir = path.resolve(process.cwd(), "apps/web/src/shared/components/workspace");
    const mapSource = readFileSync(path.join(baseDir, "page-role-journey-map.ts"), "utf8");
    const shellLiteSource = readFileSync(path.join(baseDir, "page-role-journey-shell-lite.ts"), "utf8");
    const navSource = readFileSync(path.join(baseDir, "PageRoleAndJourneyNavigator.tsx"), "utf8");
    for (const source of [mapSource, shellLiteSource, navSource]) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source).not.toContain("transition-all");
      expect(source).not.toMatch(/:\s*any\b|as\s+any\b/u);
    }
    expect(shellLiteSource).toContain("motion-reduce:transition-none");
    expect(navSource).toContain("overscroll-x-contain");
    expect(navSource).toContain("min-h-11");

    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <PageRoleAndJourneyNavigator pathname="/studio" />
      </MemoryRouter>,
    );
    const chipLinks = Array.from(container.querySelectorAll("a"));
    expect(chipLinks.length).toBeGreaterThanOrEqual(7);
    for (const link of chipLinks) {
      expect(link.className).toContain("motion-reduce:transition-none");
      expect(link.className).toContain("min-h-11");
    }
  });

  it("소재 검색 (⌘⇧K) 런처 버튼 클릭 및 Ctrl/Cmd+Shift+K 단축키로 전역 소재 검색 팔레트를 단독 지연 마운트하고 ⌘K·/와 충돌하지 않는다", async () => {
    window.history.replaceState({}, "", "/production");
    render(
      <MemoryRouter initialEntries={["/production"]}>
        <CommandPaletteHost />
        <PageRoleAndJourneyNavigator pathname="/production" />
      </MemoryRouter>,
    );

    const launcher = screen.getByTestId("journey-asset-search-launcher");
    expect(launcher.textContent).toMatch(/소재 검색 \((?:⌘⇧K|Ctrl\+Shift\+K)\)/u);
    expect(launcher.getAttribute("aria-keyshortcuts")).toBe("Meta+Shift+K Control+Shift+K");
    expect(launcher.querySelector("kbd")?.className).toContain("pointer-fine:");
    expect(launcher.className).toContain("min-h-11");
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();

    // 전역 Cmd+K와 /는 CommandPaletteHost만 열고 소재 검색 팔레트를 중복 오픈하지 않는다.
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();

    // Cmd+Shift+K는 전역 커맨드 팔레트를 닫고 소재 검색 팔레트만 단독 오픈한다.
    fireEvent.keyDown(window, { key: "k", metaKey: true, shiftKey: true });
    expect(useUi.getState().commandPaletteOpen).toBe(false);
    expect(launcher.getAttribute("aria-expanded")).toBe("true");
    // 첫 키 입력이 시작한 실제 lazy import와 React commit을 기다린다.
    await act(() => vi.dynamicImportSettled());
    expect(screen.getByTestId("global-asset-search-dialog")).not.toBeNull();

    // Ctrl+Shift+K로 닫기 토글
    fireEvent.keyDown(window, { key: "k", ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
    });

    // '/'는 소재 검색 팔레트를 가로채지 않는다.
    fireEvent.keyDown(document.body, { key: "/" });
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();

    // 런처 버튼 클릭 시 기존 전역 커맨드 팔레트를 닫고 소재 검색 팔레트만 단독 오픈한다.
    fireEvent.click(launcher);
    expect(useUi.getState().commandPaletteOpen).toBe(false);
    await waitFor(() => {
      expect(screen.getByTestId("global-asset-search-dialog")).not.toBeNull();
    });

    // 소재 검색 팔레트가 열린 상태에서 Ctrl+K를 누르면 소재 검색 팔레트를 닫아 이중 모달을 방지한다.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
    });
    expect(useUi.getState().commandPaletteOpen).toBe(true);
  });

  it("설정의 공간 안내가 닫혀 있어도 단축키로 소재 검색을 열고 입력란에 초점을 옮긴다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/settings/ai"]}>
        <PageRoleAndJourneyNavigator pathname="/settings/ai" defaultCollapsed />
      </MemoryRouter>,
    );
    const guide = container.querySelector("details");
    expect(guide?.open).toBe(false);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true, shiftKey: true });
    expect(screen.getByTestId("journey-asset-search-launcher").getAttribute("aria-expanded")).toBe("true");
    await act(() => vi.dynamicImportSettled());
    const dialog = screen.getByRole("dialog");
    expect(guide?.open).toBe(false);
    expect(dialog.closest("details")).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByRole("combobox"));
  });

  it("캐시된 소재 검색을 Enter로 다시 열면 첫 프레임 전 Escape가 팔레트만 닫는다", async () => {
    const { container, unmount } = render(
      <MemoryRouter initialEntries={["/production"]}>
        <PageRoleAndJourneyNavigator pathname="/production" defaultCollapsed />
      </MemoryRouter>,
    );
    const guide = container.querySelector<HTMLDetailsElement>('details[data-role-journey-bar="true"]');
    const summary = guide?.querySelector("summary");
    if (!guide || !summary) throw new Error("작업 바로가기 안내가 없습니다.");
    fireEvent.click(summary);
    expect(guide.open).toBe(true);
    const launcher = within(guide).getByTestId("journey-asset-search-launcher");

    // 첫 열기로 실제 lazy 모듈을 준비하고 정상 닫기 경로를 지난다.
    fireEvent.click(launcher);
    expect(launcher.getAttribute("aria-expanded")).toBe("true");
    await act(() => vi.dynamicImportSettled());
    const firstDialog = screen.getByTestId("global-asset-search-dialog");
    const firstInput = within(firstDialog).getByRole("combobox");
    expect(document.activeElement).toBe(firstInput);
    fireEvent.keyDown(firstInput, { key: "Escape" });
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
    expect(guide.open).toBe(true);

    // 다시 열 때는 frame을 진행하지 않는다. 보이는 것만으로 입력 초점이 준비되어야 한다.
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
    try {
      launcher.focus();
      fireEvent.keyDown(launcher, { key: "Enter", code: "Enter" });
      // jsdom은 Enter의 버튼 기본 동작을 합성하지 않으므로 키보드 활성화 click을 이어 준다.
      fireEvent.click(launcher, { detail: 0 });
      fireEvent.keyUp(document.activeElement ?? launcher, { key: "Enter", code: "Enter" });
      const dialog = screen.getByTestId("global-asset-search-dialog");
      const input = within(dialog).getByRole("combobox");
      const focusedAtOpen = document.activeElement;
      // 입력란을 강제로 선택하지 않고 실제 초점으로 보내야 바탕 안내의 Escape 가로채기를 잡는다.
      fireEvent.keyDown(focusedAtOpen ?? document.body, { key: "Escape" });
      expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
      expect(guide.open).toBe(true);
      expect(focusedAtOpen).toBe(input);

      // 팔레트가 닫힌 뒤에는 기존 안내 닫기와 summary 초점 복귀를 유지한다.
      launcher.focus();
      fireEvent.keyDown(launcher, { key: "Escape" });
      expect(guide.open).toBe(false);
      expect(document.activeElement).toBe(summary);
    } finally {
      unmount();
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
    }
  });

  it("캐시된 소재 검색을 Enter로 다시 열면 첫 프레임 전 Escape가 팔레트만 닫는다", async () => {
    const { container, unmount } = render(
      <MemoryRouter initialEntries={["/production"]}>
        <PageRoleAndJourneyNavigator pathname="/production" defaultCollapsed />
      </MemoryRouter>,
    );
    const guide = container.querySelector<HTMLDetailsElement>('details[data-role-journey-bar="true"]');
    const summary = guide?.querySelector("summary");
    if (!guide || !summary) throw new Error("작업 바로가기 안내가 없습니다.");
    fireEvent.click(summary);
    expect(guide.open).toBe(true);
    const launcher = within(guide).getByTestId("journey-asset-search-launcher");

    // 첫 열기로 실제 lazy 모듈을 준비하고 정상 닫기 경로를 지난다.
    fireEvent.click(launcher);
    const firstDialog = await screen.findByTestId("global-asset-search-dialog");
    const firstInput = within(firstDialog).getByRole("combobox");
    await waitFor(() => expect(document.activeElement).toBe(firstInput));
    fireEvent.keyDown(firstInput, { key: "Escape" });
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
    expect(guide.open).toBe(true);

    // 다시 열 때는 frame을 진행하지 않는다. 보이는 것만으로 입력 초점이 준비되어야 한다.
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
    try {
      launcher.focus();
      fireEvent.keyDown(launcher, { key: "Enter", code: "Enter" });
      // jsdom은 Enter의 버튼 기본 동작을 합성하지 않으므로 키보드 활성화 click을 이어 준다.
      fireEvent.click(launcher, { detail: 0 });
      fireEvent.keyUp(document.activeElement ?? launcher, { key: "Enter", code: "Enter" });
      const dialog = screen.getByTestId("global-asset-search-dialog");
      const input = within(dialog).getByRole("combobox");
      const focusedAtOpen = document.activeElement;
      // 입력란을 강제로 선택하지 않고 실제 초점으로 보내야 바탕 안내의 Escape 가로채기를 잡는다.
      fireEvent.keyDown(focusedAtOpen ?? document.body, { key: "Escape" });
      expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
      expect(guide.open).toBe(true);
      expect(focusedAtOpen).toBe(input);

      // 팔레트가 닫힌 뒤에는 기존 안내 닫기와 summary 초점 복귀를 유지한다.
      launcher.focus();
      fireEvent.keyDown(launcher, { key: "Escape" });
      expect(guide.open).toBe(false);
      expect(document.activeElement).toBe(summary);
    } finally {
      unmount();
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
    }
  });

  it("영문 소재 검색에서 기기에 맞는 키를 안내한다", () => {
    useI18n.getState().setLang("en");
    render(
      <MemoryRouter initialEntries={["/production"]}>
        <PageRoleAndJourneyNavigator pathname="/production" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("journey-asset-search-launcher").textContent).toMatch(/Assets \((?:⌘⇧K|Ctrl\+Shift\+K)\)/u);
  });

  it("/devices·/watch·/integrations·/guide 경로는 시작·홈으로 폴백하지 않고 각 단계 역할로 안내한다", () => {
    useI18n.getState().setLang("ko");
    const entry = resolvePageRoleJourney("/devices");
    expect(entry.pathPattern).toBe("/devices");
    expect(entry.stageNumber).toBe(5);
    expect(entry.accentTone).toBe("support");
    expect(resolvePageRoleJourney("/watch").stageNumber).toBe(5);
    expect(resolvePageRoleJourney("/integrations").stageNumber).toBe(5);
    expect(resolvePageRoleJourney("/guide").stageNumber).toBe(5);
    expect(resolveShellJourneySummary("/devices").stageNumber).toBe(5);
    expect(resolveShellJourneySummary("/integrations").stageNumber).toBe(5);
    expect(resolveShellJourneySummary("/watch").stageNumber).toBe(5);
    expect(resolveShellJourneySummary("/guide").stageNumber).toBe(5);
    const { container } = render(
      <MemoryRouter initialEntries={["/devices"]}>
        <PageRoleAndJourneyNavigator pathname="/devices" />
      </MemoryRouter>,
    );
    expect(container.textContent).toContain("기기·연결 설정");
    expect(container.textContent).not.toContain("사이트 홈");
  });

  it("/character-chat·/cuts·/studio/motion-webtoon은 사이트 홈으로 폴백하지 않고 고유 라벨과 높은 대비(text-fg-2)를 유지한다", () => {
    useI18n.getState().setLang("ko");
    const characterChat = resolvePageRoleJourney("/character-chat");
    expect(characterChat.pageLabelKo).toBe("캐릭터 토크");
    expect(characterChat.stageNumber).toBe(4);
    expect(resolveShellJourneySummary("/character-chat").stageNumber).toBe(4);

    const cuts = resolvePageRoleJourney("/cuts");
    expect(cuts.pageLabelKo).toBe("컷츠");
    expect(cuts.stageNumber).toBe(5);
    expect(resolveShellJourneySummary("/cuts").stageNumber).toBe(5);

    const motionWebtoon = resolvePageRoleJourney("/studio/motion-webtoon");
    expect(motionWebtoon.pageLabelKo).toBe("모션 웹툰");
    expect(motionWebtoon.stageNumber).toBe(3);
    expect(resolveShellJourneySummary("/studio/motion-webtoon").stageNumber).toBe(3);

    const navSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/components/workspace/PageRoleAndJourneyNavigator.tsx"),
      "utf8",
    );
    expect(navSource).not.toContain("text-fg-3");
    expect(navSource).not.toContain("text-[11px]");
  });

  it("접힌 위치 줄은 번호 칩 없이 머리 경로와 같은 이름 하나를 쓰고, 펼친 안내는 떠 있는 면으로 열려 Esc·바깥 누르기로 닫힌다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/my"]}>
        <PageRoleAndJourneyNavigator pathname="/my" defaultCollapsed />
      </MemoryRouter>,
    );
    const details = container.querySelector<HTMLDetailsElement>('details[data-role-journey-bar="true"]')!;
    const summary = details.querySelector("summary")!;
    // 위치 이름은 작업 경로표의 이름("내 공간") 하나. 예전의 "05" 번호 칩·"내 공간·지원 · 내 정보" 겹 이름은 없다.
    expect(summary.querySelector("[data-journey-location]")?.textContent).toBe("내 공간");
    expect(summary.textContent).not.toMatch(/0[1-5]|내 정보|·/u);
    // 단축키는 실제로 검색을 여는 버튼에만 보인다. 내 공간은 AI 상담 화면이 아니다.
    expect(summary.querySelector("kbd")).toBeNull();
    expect(details.querySelector("[data-role-journey-body]")).not.toBeNull();
    expect(details.querySelectorAll("[data-area-icon]")).toHaveLength(5);
    expect(details.querySelector("[data-journey-progress-rail]")).toBeNull();
    expect(details.querySelector('[data-journey-stage-list] [aria-current="step"]')?.getAttribute("data-journey-stage")).toBe("5");
    expect(details.querySelector("[data-stage-step-code]")).toBeNull();
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    fireEvent.keyDown(summary, { key: "Escape" });
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    fireEvent.click(summary);
    fireEvent.pointerDown(document.body);
    expect(details.open).toBe(false);
  });

  it("펼친 공간 안내는 작업 영역 안에서만 넓어지고, 넓은 화면은 5칸 격자에 다 들어오며, 폭이 부족하면 현재 위치까지 스크롤한다", () => {
    const { container } = render(
        <MemoryRouter initialEntries={["/studio/support"]}>
          <PageRoleAndJourneyNavigator pathname="/studio/support" defaultCollapsed />
      </MemoryRouter>,
    );
    const details = container.querySelector<HTMLDetailsElement>('details[data-role-journey-bar="true"]')!;
    const list = details.querySelector<HTMLElement>("[data-journey-stage-list]")!;
    const current = list.querySelector<HTMLElement>('[aria-current="step"]')!;
    expect(current.getAttribute("data-journey-stage")).toBe("5");
    // 375 폭: 면 왼쪽 12px, 목록 325px 안에 556px가 들어 있고 지금 단계(5번째)는 오른쪽 밖에 있다.
    const box = (left: number, width: number) => ({ left, width, right: left + width, top: 0, bottom: 44, height: 44, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    details.getBoundingClientRect = () => box(12, 351);
    list.getBoundingClientRect = () => box(25, 325);
    current.getBoundingClientRect = () => box(468, 113);
    Object.defineProperty(list, "scrollWidth", { configurable: true, value: 556 });
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 325 });
    Object.defineProperty(list, "scrollLeft", { configurable: true, writable: true, value: 0 });
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 375 });
    try {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
      expect(details.style.getPropertyValue("--journey-panel-room")).toBe("351px");
      expect(list.scrollLeft).toBe(337);
    } finally {
      Reflect.deleteProperty(document.documentElement, "clientWidth");
    }

    // 넓은 화면의 5칸 격자는 공통 여정 규칙(display:flex, 유틸리티 층보다 셈)을 이기는 프레임 CSS가 맡는다.
    const navSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/components/workspace/PageRoleAndJourneyNavigator.tsx"),
      "utf8",
    );
    const frameCss = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/components/workspace/workspace-task-frame.css"),
      "utf8",
    );
    expect(navSource).not.toContain("lg:overflow-visible");
    expect(frameCss).toMatch(/@media\(min-width:64rem\)\{\s*\.workspace-task-shell \[data-role-journey-bar\] ol\[data-journey-stage-list\]\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/u);
    expect(frameCss).toContain("ol[data-journey-stage-list] a{width:100%;min-width:0");
    expect(frameCss).toContain("width:min(60rem,var(--journey-panel-room,calc(100vw - 24px)))");
    // 작업 화면 안에서는 같은 다섯 곳을 두 번 나열하지 않는다.
    expect(frameCss).toContain('[data-workspace-surface="task"] [data-workspace-journey-hub]{display:none}');
    // 작업 틀 빵부스러기도 위치 줄과 겹치므로 틀 안에서만 숨긴다.
    expect(frameCss).toContain(':is([data-workspace-surface="task"],[data-workspace-surface="focused"]) [data-route-breadcrumb]{display:none}');
  });

  it("단계·다음 동선 칩의 안료 클래스는 Tailwind가 만들 수 있게 소스에 완성된 글자로 있다", () => {
    const liteSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/shared/components/workspace/page-role-journey-shell-lite.ts"),
      "utf8",
    );
    // 템플릿 문자열로 이어 붙인 임의 클래스(`${pigment}`)는 빌드가 만들지 못한다.
    expect(liteSource).not.toMatch(/\[[^\]]*\$\{/u);
    const tones = [["creation", "draw"], ["three-d", "3d"], ["collab", "collab"], ["market", "market"], ["support", "character"]] as const;
    const actives = new Set<string>();
    for (const [tone, pigment] of tones) {
      const active = accentToneChipClasses(tone, true).split(" ");
      const idle = accentToneChipClasses(tone, false).split(" ");
      // 톤은 완성된 클래스 하나로 안료 변수만 정한다.
      const toneClass = `[--journey-pigment:var(--spectrum-pigment-${pigment})]`;
      expect(liteSource).toContain(`"${toneClass}"`);
      expect(active).toContain(toneClass);
      expect(idle).toContain(toneClass);
      for (const name of ["border-b-[var(--journey-pigment)]", "bg-[color-mix(in_oklch,var(--journey-pigment)_10%,var(--color-raised))]"]) {
        expect(active).toContain(name);
        expect(liteSource).toContain(name);
      }
      const hover = "hover:bg-[color-mix(in_oklch,var(--journey-pigment)_8%,var(--color-raised))]";
      expect(idle).toContain(hover);
      expect(liteSource).toContain(hover);
      actives.add(active.join(" "));
    }
    // 톤마다 다른 색이다.
    expect(actives.size).toBe(tones.length);
  });

  it("1280px 미만 태블릿·모바일 뷰포트에서는 기본적으로 1줄 접힘 요약 바로 표시하고 ⌘⇧K를 유지한다", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes("1279px"),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    try {
      const { container } = render(
        <MemoryRouter initialEntries={["/production"]}>
          <PageRoleAndJourneyNavigator pathname="/production" />
        </MemoryRouter>,
      );
      const details = container.querySelector<HTMLDetailsElement>('details[data-role-journey-bar="true"]');
      expect(details).not.toBeNull();
      expect(details?.open).toBe(false);
      fireEvent.keyDown(window, { key: "k", ctrlKey: true, shiftKey: true });
      await waitFor(() => {
        expect(screen.getByTestId("global-asset-search-dialog")).not.toBeNull();
      });
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });
});
