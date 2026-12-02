// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessibleTooltipLayer } from "./AccessibleTooltipLayer";
import { SiteHeader } from "./site-header";
import { SiteExperienceContext } from "./site-experience/site-experience-context";
import type { ExperienceMode } from "./site-experience/site-experience-model";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";
import { SITE_OST_PANEL_OPEN_EVENT } from "@/shared/lib/site-background-music";

vi.mock("../../domains/auth/components/auth-menu-shell", () => ({
  AuthMenuShell: () => <button type="button">계정</button>,
}));

vi.mock("@/domains/engagement/EngagementHeaderNotifications", () => ({
  EngagementHeaderNotifications: () => <button type="button">알림</button>,
}));

function HeaderWithAppearance({ pathname = "/" }: { pathname?: string }) {
  const [mode, setMode] = useState<ExperienceMode>("vivid");
  return (
    <MemoryRouter initialEntries={[pathname]}>
      <SiteExperienceContext.Provider value={{ mode, setMode }}>
        <SiteHeader
          authMenuSlot={<button type="button">계정</button>}
          notificationsSlot={<button type="button">알림</button>}
        />
      </SiteExperienceContext.Provider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query === "(min-width: 1180px)",
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
  useI18n.getState().setLang("ko");
  useUi.getState().closeCommandPalette();
});

afterEach(() => {
  cleanup();
  useUi.getState().closeCommandPalette();
  vi.unstubAllGlobals();
});

describe("단일 창작 헤더", () => {
  it("PC 전체 메뉴를 닫은 뒤에도 음악 열기 요청을 전달하고 배경 잠금을 해제한다", async () => {
    const listener = vi.fn(() => {
      expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull();
      expect(document.body.style.overflow).toBe("");
    });
    window.addEventListener(SITE_OST_PANEL_OPEN_EVENT, listener);
    try {
      render(<HeaderWithAppearance pathname="/promo-library" />);
      const trigger = screen.getByRole("button", { name: /^전체 메뉴/u });
      expect(trigger.getAttribute("data-site-menu-entry")).toBe("available");
      fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" }, { timeout: 5000 });
      expect(within(dialog).getByRole("link", { name: /화면·언어 설정/u }).getAttribute("href")).toBe("/settings");
      fireEvent.click(within(dialog).getByRole("button", { name: /배경 음악/u }));
      await waitFor(() => expect(listener).toHaveBeenCalledOnce());
      expect(trigger.isConnected).toBe(true);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
    } finally { window.removeEventListener(SITE_OST_PANEL_OPEN_EVENT, listener); }
  });

  it("메뉴에서 설정으로 이동하면 사라진 메뉴 링크 대신 안정된 전체 메뉴 버튼으로 초점을 돌린다", async () => {
    render(<HeaderWithAppearance pathname="/promo-library" />);
    const trigger = screen.getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const settings = within(dialog).getByRole("link", { name: /화면·언어 설정/u });
    fireEvent.click(settings);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(settings.isConnected).toBe(false);
    expect(trigger.isConnected).toBe(true);
  });

  it("모바일과 PC 사이 크기를 바꾸어도 열린 메뉴의 검색·초점과 배경 잠금을 유지한다", async () => {
    let mobile = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      get matches() { return query === "(max-width: 1179px)" && mobile; },
      media: query, onchange: null,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    render(<HeaderWithAppearance pathname="/promo-library" />);
    const trigger = screen.getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const close = within(dialog).getByRole("button", { name: "전체 메뉴 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    const discoverGroup = dialog.querySelector<HTMLElement>('[data-menu-group="discover"] > summary');
    expect(discoverGroup?.textContent).toContain("작품 찾기");
    expect(discoverGroup?.getAttribute("aria-expanded")).toBe("false");
    const search = within(dialog).getByRole("searchbox");
    fireEvent.change(search, { target: { value: "랭킹" } });
    const destination = within(dialog).getByRole("link", { name: "랭킹" });
    expect(destination.getAttribute("href")).toBe("/ranking");
    destination.focus();
    for (const next of [false, true]) {
      act(() => { mobile = next; for (const listener of listeners) listener(); });
      expect(screen.getByRole("dialog", { name: "전체 메뉴" })).toBe(dialog);
      expect(within(dialog).getByRole("searchbox")).toBe(search);
      expect(within(dialog).getByDisplayValue("랭킹")).toBe(search);
      expect(within(dialog).getByRole("link", { name: "랭킹" })).toBe(destination);
      expect(document.activeElement).toBe(destination);
      expect(document.body.style.overflow).toBe("hidden");
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(trigger.closest("[inert]")).not.toBeNull();
    }
    fireEvent.keyDown(destination, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("홈은 중복 바로가기 줄을 렌더하지 않고 주요 목적지를 새 구조로 유지한다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const header = screen.getByRole("banner");
    const navigation = within(header).getByRole("navigation", { name: "주요 메뉴" });

    expect(header.getAttribute("data-site-home")).toBe("true");
    expect(container.querySelector(".public-site-journey")).toBeNull();
    expect(within(header).queryByRole("navigation", { name: "제작 기능 바로가기" })).toBeNull();
    // 2026-11-18 동선 재구성: 1차 메뉴는 창작 여정 순서(내 작업→작품 찾기→소재→배우기→커뮤니티) 5개.
    // 협업(/production, /team/people, /collaborate)은 내 작업 패널의 "함께 만들기" 묶음에서 1클릭으로 닿는다.
    // 2026-12-02 가상 스튜디오 승격: "만들기" 그룹 꼴찌에 숨어 있던 가상 스튜디오가 내 작업 다음 1차 축이 된다.
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("a[data-navigation-entry]")).map((link) => link.dataset.navigationEntry))
      .toEqual(["studio", "virtual-studio", "explore", "market", "learn", "community"]);
    expect(within(navigation).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual([
        "/studio", "/studio", "/create", "/studio/comic", "/studio/assets/characters/new", "/studio/bg3d",
        "/production", "/team/people", "/collaborate",
        "/studio/space",
        "/discover", "/explore", "/ranking", "/calendar",
        "/market",
        "/learn", "/research", "/about/technology", "/integrations", "/devices", "/learn/classroom", "/guide",
        "/community", "/reviews", "/showcase", "/opportunities",
      ]);
    // 헤더의 제작/전체 진입은 레거시 별칭(/new, /more)이 아닌 canonical 경로로 직접 연결한다.
    expect(within(navigation).getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    // 가상 스튜디오는 1차 메뉴에서 canonical 경로로 도달한다.
    expect(within(navigation).getByRole("link", { name: /^가상 스튜디오/u }).getAttribute("href")).toBe("/studio/space");
    // 협업은 1차 축이 아니라 내 작업 패널의 "함께 만들기" 묶음이다.
    expect(within(navigation).queryByRole("link", { name: "협업" })).toBeNull();
    const together = within(navigation).getByRole("list", { name: "함께 만들기" });
    expect(Array.from(together.querySelectorAll("a")).map((link) => link.getAttribute("href")))
      .toEqual(["/production", "/team/people", "/collaborate"]);
    // 가벼운 즐길 거리(운세)는 주 메뉴가 아니라 전체 메뉴·푸터에서 찾는다.
    expect(within(navigation).queryByRole("link", { name: "운세" })).toBeNull();
    expect(within(header).getByRole("link", { name: "작품 시작하기" }).getAttribute("href"))
      .toBe("/create");
  });

  it("주 메뉴 1차 표시는 글자 링크만 두고 브랜드 옆에 에디토리얼 BETA 배지를 표시한다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const header = screen.getByRole("banner");
    const betaBadge = container.querySelector(".site-header__beta");
    expect(betaBadge).not.toBeNull();
    expect(betaBadge?.textContent).toBe("BETA");
    expect(betaBadge?.getAttribute("data-site-brand-beta")).toBe("true");
    expect(within(header).getByText("BETA")).toBe(betaBadge);
    const navigation = within(header).getByRole("navigation", { name: "주요 메뉴" });
    // 드롭다운이 없는 목적지는 아이콘 없이 글자만으로 표시한다(가벼운 1차 표시).
    expect(within(navigation).getByRole("link", { name: "소재 찾기" }).querySelector("svg")).toBeNull();
    // 패널이 있는 목적지도 1차 표시에는 펼침 표시(chevron) 하나만 둔다.
    const communityIcons = within(navigation).getByRole("link", { name: "커뮤니티" }).querySelectorAll("svg");
    expect(communityIcons).toHaveLength(1);
    expect(communityIcons[0]?.classList.contains("site-header__chevron")).toBe(true);
    // 가상 스튜디오는 1차 메뉴 항목이다(패널이 없어 펼침 표시·아이콘이 없고, 제작 드롭다운에는 없다).
    const virtualStudioLink = within(navigation).getByRole("link", { name: "가상 스튜디오" });
    expect(virtualStudioLink.getAttribute("href")).toBe("/studio/space");
    expect(virtualStudioLink.querySelector("svg")).toBeNull();
    expect(virtualStudioLink.getAttribute("aria-haspopup")).toBeNull();
    const studioMenu = within(navigation).getByRole("link", { name: "내 작업" }).parentElement?.querySelector("ul");
    expect(studioMenu?.querySelector('a[href="/studio/space"]')).toBeNull();
    expect(navigation.querySelector('a[data-navigation-entry="virtual-studio"]')).toBe(virtualStudioLink);
  });

  it("탐색과 배우기 드롭다운은 필요한 곳에만 두고 canonical 목적지로 연결한다", () => {
    render(<HeaderWithAppearance />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });

    const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
    expect(explore.getAttribute("aria-haspopup")).toBe("true");
    const exploreMenu = explore.parentElement?.querySelector("ul");
    expect(exploreMenu?.getAttribute("aria-label")).toBe("작품 찾기");
    expect(Array.from(exploreMenu?.querySelectorAll("a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/explore", "/ranking", "/calendar"]);

    const learn = within(navigation).getByRole("link", { name: "배우기" });
    expect(learn.getAttribute("aria-haspopup")).toBe("true");
    const learnMenu = learn.parentElement?.querySelector("ul");
    expect(Array.from(learnMenu?.querySelectorAll("a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/research", "/about/technology", "/integrations", "/devices", "/learn/classroom", "/guide"]);

    // 커뮤니티 패널은 리뷰·창작 갤러리·창작 기회처럼 1차 메뉴에서 찾기 어렵던 나눔 목적지를 모은다.
    const community = within(navigation).getByRole("link", { name: "커뮤니티" });
    expect(community.getAttribute("aria-haspopup")).toBe("true");
    expect(Array.from(community.parentElement?.querySelector("ul")?.querySelectorAll("a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/reviews", "/showcase", "/opportunities"]);
    expect(within(navigation).getByRole("link", { name: "소재 찾기" }).getAttribute("href")).toBe("/market");
  });

  it("홈 머리글도 뜻이 모호한 화면 분위기 전환 버튼 없이 주 행동만 남긴다", () => {
    const { container } = render(<HeaderWithAppearance />);
    // 배경 연출 선택은 설정 화면(화면·언어 설정)에서 한다. 머리글은 이동과 주 행동만 둔다.
    expect(screen.queryAllByRole("button", { name: "차분한 화면" })).toHaveLength(0);
    expect(container.querySelector(".site-header__appearance")).toBeNull();
  });

  it.each([
    ["/", false],
    ["/?from=gallery#works", false],
    ["/discover", true],
    ["/home", true],
    ["/studio", true],
    ["/library?tab=diary", true],
  ] as const)("%s의 공개 홈 하단 바로가기 제한을 해당 화면에만 적용한다", async (pathname, showQuickAccess) => {
    const media = window.matchMedia("(max-width: 1179px)");
    vi.mocked(window.matchMedia).mockImplementation((query) => ({
      ...media,
      media: query,
      matches: query === "(max-width: 1179px)",
    }));
    const { container } = render(<HeaderWithAppearance pathname={pathname} />);

    await waitFor(() => expect(container.querySelector("[data-site-mobile-utilities]")).not.toBeNull());
    if (showQuickAccess) {
      expect(screen.getByRole("navigation", { name: "빠른 이동" })).toBeTruthy();
      return;
    }

    expect(screen.queryByRole("navigation", { name: "빠른 이동" })).toBeNull();
    const header = screen.getByRole("banner");
    fireEvent.click(within(header).getByRole("button", { name: /^검색/u }));
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    const menu = within(header).getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(menu);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(screen.queryByRole("navigation", { name: "빠른 이동" })).toBeNull();
  });

  it("공개 하위 페이지는 주 메뉴 한 줄만 두고 화면 전환 버튼으로 머리글을 붐비게 하지 않는다", () => {
    const { container } = render(<HeaderWithAppearance pathname="/market/resource/brush" />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });

    // 두 번째 탐색 줄이 주 메뉴와 동시에 선택 표시를 만들던 문제를 막는다.
    expect(screen.queryByRole("navigation", { name: "창작 단계별 바로가기" })).toBeNull();
    expect(container.querySelector(".public-site-journey")).toBeNull();
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
    expect(within(navigation).getByRole("link", { name: "소재 찾기" }).getAttribute("aria-current")).toBe("true");
    // 화면 분위기 전환은 설정 화면에서 한다.
    expect(screen.queryAllByRole("button", { name: "차분한 화면" })).toHaveLength(0);
    expect(container.querySelector(".site-header__appearance")).toBeNull();
  });

  it.each([
    // 가상 스튜디오는 2026-12-02부터 독립 1차 축이라 그 자체가 현재 축이다.
    ["/studio/space", "가상 스튜디오", ["내 작업", "작품 찾기", "커뮤니티", "배우기", "소재 찾기"]],
    ["/studio/p/project-1/space", "가상 스튜디오", ["내 작업", "작품 찾기", "커뮤니티", "배우기", "소재 찾기"]],
    // 협업은 내 작업 구역의 "함께 만들기" 묶음이라 1차 메뉴에서는 내 작업이 현재 축이다.
    ["/production/projects/demo/overview", "내 작업", ["작품 찾기", "커뮤니티"]],
    ["/collaborate", "내 작업", ["커뮤니티", "작품 찾기"]],
    ["/studio/assets/characters/new", "내 작업", ["작품 찾기", "커뮤니티", "배우기", "소재 찾기"]],
    ["/market", "소재 찾기", ["작품 찾기"]],
    ["/learn/classroom", "배우기", ["작품 찾기"]],
    ["/ranking", "작품 찾기", ["소재 찾기", "배우기"]],
  ])("%s에서는 %s만 현재 창작 축으로 표시한다", (pathname, current, others) => {
    render(<HeaderWithAppearance pathname={pathname} />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(within(navigation).getByRole("link", { name: current }).getAttribute("aria-current")).toMatch(/^(page|true)$/u);
    for (const name of others) {
      expect(within(navigation).getByRole("link", { name }).getAttribute("aria-current")).toBeNull();
    }
  });

  it("검색 실행과 계정 진입을 단일 헤더에서 유지한다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const search = container.querySelector<HTMLButtonElement>(".site-header__search");
    if (!search) throw new Error("상단 검색 버튼이 없습니다.");

    expect(search.getAttribute("aria-label")).toBeTruthy();
    expect(useUi.getState().commandPaletteOpen).toBe(false);
    fireEvent.click(search);
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    expect(screen.getByRole("button", { name: "계정" })).toBeTruthy();
  });

  it("영문에서도 현재 목적지와 화면 설정 이름을 유지한다", () => {
    useI18n.getState().setLang("en");
    render(<HeaderWithAppearance />);

    const navigation = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(navigation).getByRole("link", { name: "My work" }).getAttribute("href"))
      .toBe("/studio");
    expect(within(navigation).getByRole("link", { name: /^Virtual studio/u }).getAttribute("href"))
      .toBe("/studio/space");
    expect(within(navigation).getByRole("list", { name: "Make together" })).toBeTruthy();
    expect(within(navigation).getByRole("link", { name: "Learn" }).getAttribute("aria-haspopup"))
      .toBe("true");
  });

  it("영문 협업 구역에서는 내 작업이 현재 축이고 협업은 함께 만들기 묶음 안에서 현재 위치가 된다", () => {
    useI18n.getState().setLang("en");
    render(<HeaderWithAppearance pathname="/production" />);

    const navigation = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("a[data-navigation-entry]")).map((link) => link.dataset.navigationEntry))
      .toEqual(["studio", "virtual-studio", "explore", "market", "learn", "community"]);
    expect(within(navigation).getByRole("link", { name: "My work" }).getAttribute("aria-current")).toBe("true");
    const together = within(navigation).getByRole("list", { name: "Make together" });
    expect(together.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe("/production");
  });

  it("서브메뉴가 열리는 GNB 항목도 툴팁을 유지하되 서브메뉴와 겹치지 않고 하위 항목 이동 시 닫히지 않는다", () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <AccessibleTooltipLayer />
          <HeaderWithAppearance />
        </>,
      );

      const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
      const studio = within(navigation).getByRole("link", { name: "내 작업" });
      const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
      const learn = within(navigation).getByRole("link", { name: "배우기" });
      const community = within(navigation).getByRole("link", { name: "커뮤니티" });

      // 서브메뉴가 있는 1차 항목도 설명 title과 aria-controls 연결을 유지한다.
      for (const trigger of [studio, explore, learn]) {
        expect(trigger.getAttribute("title")).toBeTruthy();
        const controlsId = trigger.getAttribute("aria-controls");
        expect(controlsId).toBeTruthy();
        expect(document.getElementById(controlsId!)).not.toBeNull();
      }
      expect(community.getAttribute("title")).toBeTruthy();

      const exploreSubmenu = document.getElementById(explore.getAttribute("aria-controls")!)!;
      vi.spyOn(explore, "getBoundingClientRect").mockReturnValue(
        new DOMRect(180, 12, 56, 36),
      );
      vi.spyOn(exploreSubmenu, "getBoundingClientRect").mockReturnValue(
        new DOMRect(180, 56, 224, 152),
      );

      fireEvent.mouseEnter(explore.parentElement!);
      fireEvent.pointerOver(explore, { pointerType: "mouse" });
      act(() => vi.advanceTimersByTime(600));

      expect(explore.getAttribute("aria-expanded")).toBe("true");
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip.textContent).toContain("검색이나 취향, 추천으로 원하는 작품 찾기");
      expect(Number.parseFloat(tooltip.style.top)).toBeGreaterThanOrEqual(56 + 152 + 10);

      // 포인터가 포털 툴팁을 스쳐도 GNB 서브메뉴는 닫히지 않는다.
      fireEvent.mouseLeave(explore.parentElement!, { relatedTarget: tooltip });
      expect(explore.getAttribute("aria-expanded")).toBe("true");

      // 하위 서브메뉴 항목으로 포인터를 내리면 상위 툴팁은 즉시 닫히고 드롭다운은 열린 채로 유지된다.
      const ranking = within(explore.parentElement!).getByRole("link", { name: /^랭킹/u });
      fireEvent.pointerOut(explore, { pointerType: "mouse", relatedTarget: ranking });
      fireEvent.pointerOver(ranking, { pointerType: "mouse", relatedTarget: explore });

      expect(explore.getAttribute("aria-expanded")).toBe("true");
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
