// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessibleTooltipLayer } from "./AccessibleTooltipLayer";
import { SiteHeader } from "./site-header";
import { resetSiteBetaNoticeForTest } from "./site-header-beta-notice-store";
import { SiteExperienceContext } from "./site-experience/site-experience-context";
import type { ExperienceMode } from "./site-experience/site-experience-model";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";
import { oklchContrastRatio, oklchRelativeLuminance } from "@/shared/lib/spectrum-editorial-tokens";
import { SITE_OST_PANEL_OPEN_EVENT } from "@/shared/lib/site-background-music";
import { PwaInstallShowcaseHost } from "@/shared/pwa/PwaInstallShowcaseHost";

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
    matches: query === "(min-width: 1024px)",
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
  resetSiteBetaNoticeForTest();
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
      const trigger = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
      expect(trigger.getAttribute("data-site-menu-entry")).toBe("available");
      fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" }, { timeout: 5000 });
      expect((await within(dialog).findByRole("link", { name: /^설정$/u })).getAttribute("href")).toBe("/settings");
      fireEvent.click(within(dialog).getByRole("button", { name: /배경 음악/u }));
      await waitFor(() => expect(listener).toHaveBeenCalledOnce());
      expect(trigger.isConnected).toBe(true);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
    } finally { window.removeEventListener(SITE_OST_PANEL_OPEN_EVENT, listener); }
  });

  it.each(["/promo-library", "/settings"])("%s의 메뉴에서 설정으로 이동하면 사라진 메뉴 링크 대신 전체 메뉴 버튼으로 초점을 돌린다", async (pathname) => {
    render(<HeaderWithAppearance pathname={pathname} />);
    const trigger = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const settings = await within(dialog).findByRole("link", { name: /^설정$/u });
    settings.focus();
    expect(document.activeElement).toBe(settings);
    fireEvent.click(settings);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await waitFor(() => expect(settings.isConnected).toBe(false));
    expect(trigger.isConnected).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.closest("[inert]")).toBeNull();
  });

  it("메뉴에서 연 앱 설치 안내를 Esc로 닫으면 메뉴를 연 단추로 초점이 돌아온다(두 번째에도)", async () => {
    render(<><HeaderWithAppearance pathname="/promo-library" /><MemoryRouter initialEntries={["/promo-library"]}><PwaInstallShowcaseHost /></MemoryRouter></>);
    const trigger = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
    for (let round = 0; round < 2; round += 1) {
      fireEvent.click(trigger);
      const menu = await screen.findByRole("dialog", { name: "전체 메뉴" });
      await within(menu).findByRole("searchbox");
      const install = menu.querySelector<HTMLElement>("[data-site-menu-install]");
      if (!install) throw new Error("앱 설치 단추가 없습니다.");
      install.focus();
      fireEvent.click(install);
      await waitFor(() => {
        const guide = screen.getByRole("dialog");
        expect(guide).not.toBe(menu);
        expect(guide.contains(document.activeElement)).toBe(true);
      }, { timeout: 10_000 });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(trigger);
    }
  });

  it("모바일과 PC 사이 크기를 바꾸어도 열린 메뉴의 검색·초점과 배경 잠금을 유지한다", async () => {
    let mobile = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      get matches() { return query === "(max-width: 1023px)" && mobile; },
      media: query, onchange: null,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    render(<HeaderWithAppearance pathname="/promo-library" />);
    const trigger = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const close = within(dialog).getByRole("button", { name: "전체 메뉴 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    const search = await within(dialog).findByRole("searchbox");
    const discoverTile = dialog.querySelector<HTMLElement>('[data-menu-opener="discover"] button');
    expect(discoverTile?.getAttribute("aria-label")).toContain("작품 찾기");
    expect(dialog.querySelector<HTMLElement>('[data-menu-group="discover"]')?.hidden).toBe(true);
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

  it("홈은 중복 바로가기 줄을 렌더하지 않고 5축 상시 GNB와 정돈된 드롭다운을 유지한다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const header = screen.getByRole("banner");
    const navigation = within(header).getByRole("navigation", { name: "주요 메뉴" });

    expect(header.getAttribute("data-site-home")).toBe("true");
    expect(container.querySelector(".public-site-journey")).toBeNull();
    expect(within(header).queryByRole("navigation", { name: "제작 기능 바로가기" })).toBeNull();
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("a[data-navigation-entry]")).map((link) => link.dataset.navigationEntry))
      .toEqual(["studio", "market", "explore", "community", "learn"]);
    expect(within(navigation).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual([
        "/studio",
        "/production#review-inbox", "/production", "/team/people", "/studio/publish", "/publish", "/studio/space", "/studio/assets", "/studio/growth",
        "/create", "/studio/comic", "/studio/easy-comic", "/studio/storyworld", "/studio/bg3d", "/studio/assets/characters/new", "/studio/poser", "/studio/motion-webtoon",
        "/market", "/market/browse", "/market/fit", "/research", "/insights",
        "/discover", "/explore", "/ranking", "/calendar", "/recommend", "/cuts",
        "/community", "/collaborate", "/reviews", "/showcase", "/opportunities",
        "/learn", "/studio/manual", "/learn/classroom", "/about/technology", "/integrations", "/devices", "/help",
      ]);
    expect(within(navigation).getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    expect(within(navigation).getByRole("link", { name: "소재 마켓" }).getAttribute("href")).toBe("/market");
    expect(within(navigation).getByRole("link", { name: "커뮤니티" }).getAttribute("href")).toBe("/community");
    const together = within(navigation).getByRole("list", { name: "팀 협업 · 승인" });
    expect(Array.from(together.querySelectorAll("a")).map((link) => link.getAttribute("href")))
      .toEqual(["/production#review-inbox", "/production", "/team/people", "/studio/publish", "/publish", "/studio/space", "/studio/assets", "/studio/growth"]);
    // 가벼운 즐길 거리(운세)는 주 메뉴가 아니라 전체 메뉴·푸터에서 찾는다.
    expect(within(navigation).queryByRole("link", { name: "운세" })).toBeNull();
    const createLink = within(header).getByRole("link", { name: "작품 시작하기" });
    expect(createLink.getAttribute("href")).toBe("/create");
    // /create CTA 아이콘은 Palette가 아니라 SquarePen을 사용한다.
    expect(createLink.querySelector("svg.lucide-square-pen")).not.toBeNull();
    expect(createLink.querySelector("svg.lucide-palette")).toBeNull();
  });

  it.each(["/create", "/studio"])("%s 진입 시에도 5축 GNB를 축소하지 않고 일관되게 유지한다", async (pathname) => {
    render(<HeaderWithAppearance pathname={pathname} />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("a[data-navigation-entry]"), (link) => link.dataset.navigationEntry))
      .toEqual(["studio", "market", "explore", "community", "learn"]);
    fireEvent.click(screen.getByRole("button", { name: /^전체 메뉴/u }));
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const search = await within(dialog).findByRole("searchbox");
    for (const [query, href] of [["작품 찾기", "/discover"], ["배우기", "/learn"]]) {
      fireEvent.change(search, { target: { value: query } });
      expect(within(dialog).getByRole("link", { name: query }).getAttribute("href")).toBe(href);
    }
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
  });

  it("주 메뉴 1차 표시는 고유한 아이콘과 글자 링크를 두고 브랜드 옆 BETA는 눌리지 않는 표시다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const header = screen.getByRole("banner");
    const betaBadge = container.querySelector(".site-header__beta");
    expect(betaBadge).not.toBeNull();
    expect(betaBadge?.textContent).toBe("BETA");
    expect(betaBadge?.getAttribute("data-site-brand-beta")).toBe("true");
    expect(within(header).getByText("BETA")).toBe(betaBadge);
    expect(betaBadge?.closest("a, button")).toBeNull();
    expect(within(header).queryByRole("button", { name: /BETA|베타/u })).toBeNull();
    const brand = within(header).getByRole("link", { name: /^Toon\s*Studio/u });
    expect(brand.textContent).toContain("웹툰 제작과 연재 관리");
    expect(brand.textContent).not.toContain("BETA");
    const wordmark = brand.querySelector("[data-toonstudio-wordmark]");
    expect(wordmark?.textContent).toBe("ToonStudio");
    expect(wordmark?.querySelector('svg[aria-hidden="true"][focusable="false"]')).toBeTruthy();
    expect(brand.getAttribute("href")).toBe("/");
    const descriptionId = brand.getAttribute("aria-describedby");
    expect(descriptionId && document.getElementById(descriptionId)?.textContent).toBe("웹툰 제작과 연재 관리");
    const navigation = within(header).getByRole("navigation", { name: "주요 메뉴" });
    // 5축 모두 1차 표시에는 펼침 표시(chevron) 하나만 둔다.
    for (const name of ["내 작업", "소재 마켓", "작품 찾기", "커뮤니티", "배우기"]) {
      const icons = within(navigation).getByRole("link", { name }).querySelectorAll("svg");
      expect(icons).toHaveLength(2);
      expect(icons[0]?.classList.contains("site-header__primary-icon")).toBe(true);
      expect(icons[0]?.getAttribute("aria-hidden")).toBe("true");
      expect(icons[0]?.querySelector('[data-duotone-layer="secondary"]')).not.toBeNull();
      expect(icons[1]?.classList.contains("site-header__chevron")).toBe(true);
    }
    // 가상 스튜디오는 1차 단독 축이 아니고, 내 작업 최상단은 나에게 온 승인 요청이다(결정 1-A·5).
    expect(navigation.querySelector('a[data-navigation-entry="virtual-studio"]')).toBeNull();
    const togetherList = within(navigation).getByRole("list", { name: "팀 협업 · 승인" });
    expect(togetherList.querySelector("a")?.getAttribute("href")).toBe("/production#review-inbox");
  });

  it("전체 메뉴의 베타 안내를 누르면 말풍선이 열리고, Esc로 닫으면 메뉴 단추로 초점이 돌아온다", async () => {
    render(<HeaderWithAppearance pathname="/discover" />);
    const menu = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
    menu.focus();
    fireEvent.pointerDown(menu);
    fireEvent.click(menu);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    fireEvent.click(await within(dialog).findByRole("button", { name: "베타 안내" }));
    const region = await screen.findByRole("region", { name: "툰스튜디오는 현재 베타 테스트 중이에요" });
    expect(region.getAttribute("data-site-beta-notice")).toBe("true");
    expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(region));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "툰스튜디오는 현재 베타 테스트 중이에요" })).toBeNull());
    expect(document.activeElement).toBe(menu);
  });

  it("5축 드롭다운은 각각 핵심 4~6개 목적지로 정돈하고 canonical 목적지로 연결한다", () => {
    render(<HeaderWithAppearance />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });

    const market = within(navigation).getByRole("link", { name: "소재 마켓" });
    expect(market.getAttribute("aria-haspopup")).toBe("true");
    expect(Array.from(market.parentElement?.querySelectorAll("ul a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/market/browse", "/market/fit", "/research", "/insights"]);

    const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
    expect(explore.getAttribute("aria-haspopup")).toBe("true");
    const exploreMenu = explore.parentElement?.querySelector("ul");
    expect(exploreMenu?.getAttribute("aria-label")).toBe("작품 찾기");
    expect(Array.from(exploreMenu?.querySelectorAll("a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/explore", "/ranking", "/calendar", "/recommend", "/cuts"]);

    const community = within(navigation).getByRole("link", { name: "커뮤니티" });
    expect(community.getAttribute("aria-haspopup")).toBe("true");
    expect(Array.from(community.parentElement?.querySelectorAll("ul a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/collaborate", "/reviews", "/showcase", "/opportunities"]);

    const learn = within(navigation).getByRole("link", { name: "배우기" });
    expect(learn.getAttribute("aria-haspopup")).toBe("true");
    const learnMenu = learn.parentElement?.querySelector("ul");
    expect(Array.from(learnMenu?.querySelectorAll("a") ?? []).map((link) => link.getAttribute("href")))
      .toEqual(["/studio/manual", "/learn/classroom", "/about/technology", "/integrations", "/devices", "/help"]);
  });

  it("Tab으로 초점만 옮겨서는 하위 메뉴가 열리지 않는다(↓·Enter·포인터로만 연다)", () => {
    render(<HeaderWithAppearance pathname="/" />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
    const panel = explore.parentElement?.querySelector(".site-header__panel");
    if (!panel) throw new Error("작품 찾기 하위 메뉴가 없습니다.");

    act(() => explore.focus());
    fireEvent.focus(explore);
    expect(explore.getAttribute("aria-expanded"), "초점이 지나가기만 해도 열리면 Tab이 하위 링크를 모두 거친다").toBe("false");
    expect(panel.hasAttribute("inert")).toBe(true);

    fireEvent.keyDown(explore, { key: "ArrowDown" });
    expect(explore.getAttribute("aria-expanded")).toBe("true");
  });

  it("내 작업의 첫 항목이 늦게 열려도 사용자가 옮긴 초점을 되찾아 오지 않는다", async () => {
    render(<HeaderWithAppearance pathname="/" />);
    const menu = screen.getByRole("navigation", { name: "주요 메뉴" });
    const studio = within(menu).getByRole("link", { name: "내 작업" });
    const first = studio.parentElement?.querySelector<HTMLAnchorElement>(".site-header__panel-link");
    if (!first) throw new Error("내 작업 하위 메뉴가 없습니다.");
    const focus = vi.spyOn(first, "focus").mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined);
    act(() => studio.focus());
    fireEvent.keyDown(studio, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(first.closest(".site-header__panel")?.getAttribute("data-keyboard-open")).toBe("true");
    fireEvent.keyDown(first, { key: "Escape" });
    expect(document.activeElement).toBe(studio);
    focus.mockImplementationOnce(() => undefined);
    fireEvent.keyDown(studio, { key: "ArrowDown" });
    const other = within(menu).getByRole("link", { name: "작품 찾기" });
    act(() => other.focus());
    await act(async () => { await new Promise<void>((done) => requestAnimationFrame(() => done())); });
    expect(document.activeElement).toBe(other);
    expect(studio.getAttribute("aria-expanded")).toBe("false");
    focus.mockRestore();
  });

  it("Escape로 닫힌 하위 메뉴를 ArrowDown으로 다시 열고 첫 링크에 초점을 준다", () => {
    render(<HeaderWithAppearance pathname="/ranking" />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
    const entry = explore.parentElement;
    const rankings = entry?.querySelector<HTMLAnchorElement>('a[href="/ranking"]');
    const first = entry?.querySelector<HTMLAnchorElement>(".site-header__panel-link");
    const panel = first?.closest(".site-header__panel");
    if (!first || !rankings || !panel) throw new Error("탐색 하위 메뉴가 없습니다.");

    act(() => explore.focus());
    fireEvent.keyDown(explore, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    act(() => rankings.focus());
    fireEvent.keyDown(rankings, { key: "Escape" });
    expect(document.activeElement).toBe(explore);
    expect(explore.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hasAttribute("inert")).toBe(true);

    const nativeFocus = first.focus.bind(first);
    const focus = vi.spyOn(first, "focus").mockImplementation((options) => {
      expect(panel.hasAttribute("inert")).toBe(false);
      nativeFocus(options);
    });
    fireEvent.keyDown(explore, { key: "ArrowDown" });
    expect(focus).toHaveBeenCalledOnce();
    expect(explore.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Escape", isComposing: true });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Escape" });
    expect(document.activeElement).toBe(explore);
  });

  it("홈 머리글도 뜻이 모호한 화면 분위기 전환 버튼 없이 주 행동만 남긴다", () => {
    const { container } = render(<HeaderWithAppearance />);
    expect(screen.queryAllByRole("button", { name: "차분한 화면" })).toHaveLength(0);
    expect(container.querySelector(".site-header__appearance")).toBeNull();
  });

  // 하단 탭은 한 벌이다: 홈을 포함해 어느 공개 경로든 폰 폭에서 같은 5칸(홈·만들기·내 작업·연재 관리·메뉴)을 둔다.
  it.each([
    "/",
    "/?from=gallery#works",
    "/discover",
    "/home",
    "/studio",
    "/library?tab=diary",
  ] as const)("%s에도 같은 하단 탭 5칸이 있다", async (pathname) => {
    const media = window.matchMedia("(max-width: 1023px)");
    vi.mocked(window.matchMedia).mockImplementation((query) => ({
      ...media,
      media: query,
      matches: query === "(max-width: 1023px)",
    }));
    const { container } = render(<HeaderWithAppearance pathname={pathname} />);

    await waitFor(() => expect(container.querySelector("[data-site-mobile-utilities]")).not.toBeNull());
    const quickAccess = screen.getByRole("navigation", { name: "빠른 이동" });
    expect(Array.from(quickAccess.querySelectorAll("a, button"), (item) => item.getAttribute("aria-label"))).toEqual(["홈", "만들기", "내 작업", "연재 관리", "전체 메뉴"]);
    expect(Array.from(quickAccess.querySelectorAll("a, button"), (item) => item.textContent)).toEqual(["홈", "만들기", "내 작업", "연재 관리", "메뉴"]);
  });

  it("공개 하위 페이지는 주 메뉴 한 줄만 두고 /market/* 진입 시 소재 마켓 축을 정확히 활성화한다", () => {
    const { container } = render(<HeaderWithAppearance pathname="/market/resource/brush" />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });

    expect(screen.queryByRole("navigation", { name: "창작 단계별 바로가기" })).toBeNull();
    expect(container.querySelector(".public-site-journey")).toBeNull();
    expect(container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
    expect(within(navigation).getByRole("link", { name: "소재 마켓" }).getAttribute("aria-current")).toBe("true");
    expect(screen.queryAllByRole("button", { name: "차분한 화면" })).toHaveLength(0);
    expect(container.querySelector(".site-header__appearance")).toBeNull();
  });

  it.each([
    ["/studio/space", "내 작업", ["소재 마켓", "작품 찾기", "커뮤니티", "배우기"]],
    ["/studio/p/project-1/space", "내 작업", ["소재 마켓", "작품 찾기", "커뮤니티", "배우기"]],
    ["/production/projects/demo/overview", "내 작업", ["소재 마켓", "작품 찾기", "커뮤니티", "배우기"]],
    ["/studio/assets/characters/new", "내 작업", ["소재 마켓", "작품 찾기", "커뮤니티", "배우기"]],
    ["/market/fit", "소재 마켓", ["내 작업", "작품 찾기", "커뮤니티", "배우기"]],
    ["/research", "소재 마켓", ["내 작업", "작품 찾기", "커뮤니티", "배우기"]],
    ["/ranking", "작품 찾기", ["내 작업", "소재 마켓", "커뮤니티", "배우기"]],
    ["/community/post/12", "커뮤니티", ["내 작업", "소재 마켓", "작품 찾기", "배우기"]],
    ["/collaborate", "커뮤니티", ["내 작업", "소재 마켓", "작품 찾기", "배우기"]],
    ["/learn/classroom", "배우기", ["내 작업", "소재 마켓", "작품 찾기", "커뮤니티"]],
  ])("%s에서는 %s만 현재 창작 축으로 표시한다", (pathname, current, others) => {
    render(<HeaderWithAppearance pathname={pathname} />);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(within(navigation).getByRole("link", { name: current }).getAttribute("aria-current")).toMatch(/^(page|true)$/u);
    for (const name of others) {
      expect(within(navigation).getByRole("link", { name }).getAttribute("aria-current")).toBeNull();
    }
  });

  it("1024px부터 검색을 표시하고, 모든 화면에서 알림 동기화·계정 진입과 전체 메뉴를 유지한다", () => {
    const { container } = render(<HeaderWithAppearance />);
    const shellCss = readFileSync(`${process.cwd()}/apps/web/src/app/styles/mobile-first-shell.css`, "utf8");
    const headerCss = readFileSync(`${process.cwd()}/apps/web/src/shared/components/public-site-shell.css`, "utf8");
    expect(shellCss).toMatch(/@media\s*\(max-width:\s*1023px\)\s*\{\s*\.site-header \.site-header__search\s*\{\s*display:\s*none;/u);
    expect(headerCss).toMatch(/@media\s*\(width >= 1024px\)\s*\{\s*\.site-header__primary\s*\{[^}]*\}\s*\.site-header \.site-header__search\s*\{\s*display:\s*inline-flex;/u);
    const search = within(screen.getByRole("banner")).getByRole("button", { name: /^검색 ⌘K/u });
    expect(search.classList.contains("site-header__search")).toBe(true);
    expect(search.getAttribute("aria-keyshortcuts")).toBe("Control+K Meta+K");
    expect(useUi.getState().commandPaletteOpen).toBe(false);
    fireEvent.click(search);
    expect(useUi.getState().commandPaletteOpen).toBe(true);
    expect(shellCss).toMatch(/^\.site-header \.site-header__notifications\s*\{\s*display:\s*none;\s*\}/mu);
    expect(container.querySelector(".site-header__notifications")?.textContent).toBe("알림");
    expect(screen.getByRole("button", { name: "계정" })).toBeTruthy();
    expect(container.querySelector("[data-site-mobile-menu-trigger]")?.getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("영문에서도 5축 목적지와 그룹 이름을 유지한다", () => {
    useI18n.getState().setLang("en");
    render(<HeaderWithAppearance />);

    const navigation = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(navigation).getByRole("link", { name: "My work" }).getAttribute("href"))
      .toBe("/studio");
    expect(within(navigation).getByRole("link", { name: "Asset Market" }).getAttribute("href"))
      .toBe("/market");
    expect(within(navigation).getByRole("link", { name: "Community" }).getAttribute("href"))
      .toBe("/community");
    expect(within(navigation).getByRole("list", { name: "Team review & approval" })).toBeTruthy();
    expect(within(navigation).getByRole("link", { name: "Learn" }).getAttribute("aria-haspopup"))
      .toBe("true");
  });

  it("영문 협업 구역에서는 내 작업이 현재 축이고 연재 관리는 우열 묶음 안에서 현재 위치가 된다", () => {
    useI18n.getState().setLang("en");
    render(<HeaderWithAppearance pathname="/production" />);

    const navigation = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("a[data-navigation-entry]")).map((link) => link.dataset.navigationEntry))
      .toEqual(["studio", "market", "explore", "community", "learn"]);
    expect(within(navigation).getByRole("link", { name: "My work" }).getAttribute("aria-current")).toBe("true");
    const together = within(navigation).getByRole("list", { name: "Team review & approval" });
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
      const market = within(navigation).getByRole("link", { name: "소재 마켓" });
      const explore = within(navigation).getByRole("link", { name: "작품 찾기" });
      const community = within(navigation).getByRole("link", { name: "커뮤니티" });
      const learn = within(navigation).getByRole("link", { name: "배우기" });

      // 서브메뉴가 있는 1차 항목도 설명 title과 aria-controls 연결을 유지한다.
      for (const trigger of [studio, market, explore, community, learn]) {
        expect(trigger.getAttribute("title")).toBeTruthy();
        const controlsId = trigger.getAttribute("aria-controls");
        expect(controlsId).toBeTruthy();
        expect(document.getElementById(controlsId!)).not.toBeNull();
      }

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

  it("홈 헤더는 테마의 불투명 바탕과 전경을 쓰고 BETA 배지는 12px 이상을 유지한다", () => {
    const publicShellCss = readFileSync(`${process.cwd()}/apps/web/src/shared/components/public-site-shell.css`, "utf8");
    const folio = readFileSync(`${process.cwd()}/apps/web/src/app/styles/folio.css`, "utf8");
    const themes = readFileSync(`${process.cwd()}/apps/web/src/app/styles/design-themes.css`, "utf8");
    // 루트 팔레트 → 문서의 종이·잉크 → 머리·브랜드·탐색 링크까지 실제 토큰 연결을 검사한다.
    for (const [palette, token] of [["canvas", "paper"], ["fg", "ink"], ["fg-2", "muted"]]) {
      expect(themes).toContain(`--color-${palette}: var(--ui-palette-${palette});`);
      expect(folio).toContain(`--folio-${token}: var(--color-${palette});`);
    }
    const header = publicShellCss.match(/^\.site-header\s*\{([^}]*)\}/mu)?.[1];
    expect(header).toContain("--color-panel: var(--folio-paper);");
    expect(header).toContain("--color-fg: var(--folio-ink);");
    expect(header).toContain("--color-fg-2: var(--folio-muted);");
    expect(publicShellCss).toMatch(/^\.site-header\[data-site-home\]:not\(\[data-scrolled\]\)\s*\{[^}]*background: var\(--color-panel\);[^}]*color: var\(--folio-ink\);/mu);
    expect(publicShellCss).toMatch(/\.site-header__inner \.site-header__brand-wordmark\s*\{\s*color: var\(--folio-ink\);/u);
    expect(publicShellCss).toMatch(/^\.site-header__primary-link\s*\{[^}]*color: var\(--color-fg-2\);/mu);
    expect(publicShellCss).toMatch(/^\.site-header__beta\s*\{[^}]*color: var\(--folio-muted\);[^}]*font: 650 0\.75rem\//mu);
    for (const theme of ["light", "dark"]) {
      const block = themes.split(`:root[data-design-theme="${theme}"],`)[1]?.split("}")[0] ?? "";
      const color = (name: string) => block.split(`--ui-palette-${name}:`)[1]?.split(";")[0]?.trim() ?? "";
      const paper = color("canvas");
      const ink = color("fg");
      expect(oklchRelativeLuminance(paper) > oklchRelativeLuminance(ink)).toBe(theme === "light");
      for (const foreground of [ink, color("fg-2")]) {
        expect(oklchContrastRatio(foreground, paper), theme).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(publicShellCss).not.toMatch(/\.site-header__beta\s*\{[^}]*font-size:\s*(?:9|10|11)px/u);
    expect(publicShellCss).not.toMatch(/font-size:\s*0\.625rem/u);
  });
});
