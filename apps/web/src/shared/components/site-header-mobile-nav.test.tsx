// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef, useCallback, useRef, useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SiteMenuReturn } from "./site-menu-return";
import { MobileHeaderNavigation } from "./site-header-mobile-nav";
import { SITE_UTILITY_NAVIGATION, siteNavigationGroupsForPath } from "./site-navigation";

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
  useT: () => (key: string) => key,
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function menu(
  menuOpen = true, closeMenu = vi.fn(), pathname = "/market", onOpenMenu?: () => void, returnTo?: SiteMenuReturn,
) {
  return <MemoryRouter initialEntries={[pathname]}>
    <button data-testid="page-action">페이지 작업</button>
    <MobileHeaderNavigation
      menuOpen={menuOpen}
      returnTo={returnTo}
      menuId="site-menu"
      panelRef={createRef<HTMLDivElement>()}
      closeMenu={closeMenu}
      onOpenMenu={onOpenMenu}
      isActive={(href) => href === pathname}
      isPurposeActive={(href) => href === "/discover"}
    />
  </MemoryRouter>;
}

async function renderReadyMenu(...args: Parameters<typeof menu>) {
  const view = render(menu(...args));
  await within(screen.getByRole("dialog")).findByRole("searchbox");
  return view;
}

function StatefulMenuOwner() {
  const [open, setOpen] = useState(true);
  const panelRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const closeMenu = useCallback(() => setOpen(false), []);
  return <>
    <output data-testid="menu-route">{location.pathname}{location.search}</output>
    <MobileHeaderNavigation
      menuOpen={open}
      menuId="stateful-site-menu"
      panelRef={panelRef}
      closeMenu={closeMenu}
      isActive={(href) => href === location.pathname}
      isPurposeActive={() => false}
    />
  </>;
}

async function renderStatefulMenu() {
  const view = render(<MemoryRouter initialEntries={["/community"]}><StatefulMenuOwner /></MemoryRouter>);
  await within(screen.getByRole("dialog")).findByRole("searchbox");
  return view;
}

function rankingMenuLink() {
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "랭킹" } });
  const link = dialog.querySelector<HTMLAnchorElement>('a[href="/ranking"]');
  if (!link) throw new Error("전체 메뉴의 랭킹 링크가 없습니다.");
  return link;
}

describe("모바일 전체 메뉴", () => {
  it.each(["/", "/about", "/help", "/support", "/community", "/research"])("%s의 전체 메뉴는 주 행동과 모든 목적지를 하나씩만 두고 두 시작 행동·여섯 균형 그룹·내 공간 유틸리티 바를 보존한다", async (pathname) => {
    await renderReadyMenu(true, vi.fn(), pathname);
    const dialog = screen.getByRole("dialog");
    const links = Array.from(dialog.querySelectorAll("a[href]"), (link) => link.getAttribute("href"));
    expect(links).toHaveLength(new Set(links).size);
    expect(links.filter((href) => href === "/create")).toHaveLength(1);
    expect(links.filter((href) => href === "/studio")).toHaveLength(1);
    const tiles = dialog.querySelectorAll<HTMLElement>(".site-menu-tile button");
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) { tile.focus(); expect(document.activeElement).toBe(tile); expect(tile.textContent).toBeTruthy(); }
    expect(dialog.querySelectorAll("[data-menu-primary]")).toHaveLength(2);
    expect(dialog.querySelector(".site-menu-journey")).toBeNull();
    expect(links).toContain("/home");
    expect(links).toContain("/library");
    expect(links).toContain("/my");
    expect(links).toContain("/settings");
    expect(links).toContain("/studio/support");
  });

  it("실제 메뉴를 닫아도 RouterLink 이동을 먼저 처리하고 본문을 유지한다", async () => {
    await renderStatefulMenu();
    const link = rankingMenuLink();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    fireEvent(link, click);
    await waitFor(() => expect(screen.getByTestId("menu-route").textContent).toBe("/ranking"));
    expect(click.defaultPrevented).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("링크의 이동 취소 가드가 실행되면 메뉴와 현재 경로를 유지한다", async () => {
    await renderStatefulMenu();
    const link = rankingMenuLink();
    const guard = vi.fn((event: Event) => {
      expect(link.isConnected).toBe(true);
      event.preventDefault();
    });
    link.addEventListener("click", guard);
    fireEvent.click(link);
    expect(guard).toHaveBeenCalledOnce();
    expect(screen.getByTestId("menu-route").textContent).toBe("/community");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it.each([
    { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 },
  ])("수정키·보조 클릭 %j는 현재 메뉴를 닫거나 경로를 바꾸지 않는다", async (modifier) => {
    await renderStatefulMenu();
    const link = rankingMenuLink();
    const preventNativeNavigation = (event: Event) => event.preventDefault();
    document.addEventListener("click", preventNativeNavigation);
    try { fireEvent.click(link, modifier); }
    finally { document.removeEventListener("click", preventNativeNavigation); }
    expect(screen.getByTestId("menu-route").textContent).toBe("/community");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("여섯 목적을 타일로만 보여 주고 안쪽 화면은 누르기 전까지 숨긴다", async () => {
    await renderReadyMenu();
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelectorAll(".site-menu-tile")).toHaveLength(6);
    expect(dialog.querySelectorAll("[data-menu-group]")).toHaveLength(7);
    expect(dialog.querySelectorAll("[data-menu-group]:not([hidden])")).toHaveLength(0);
    // 첫 화면에서 누를 것은 열여섯 개를 넘지 않는다. 앱 설치는 '내 공간'에, 보조·실험실 링크는 닫힌 '더 둘러보기'에 둔다.
    const pressable = [...dialog.querySelectorAll("a[href], button, input")].filter((element) => !element.closest("[hidden], details:not([open])"));
    expect(pressable.length).toBeLessThanOrEqual(16);
    expect([...dialog.querySelectorAll("a.site-menu-group__all")].map((link) => link.getAttribute("href"))).toEqual([
      "/sitemap/create", "/sitemap/stage3d", "/sitemap/publish", "/sitemap/grow",
      "/sitemap/discover", "/sitemap/connect",
    ]);
    expect(dialog.querySelector('a[href="/production"]')).not.toBeNull();
    expect(dialog.querySelector('a[href="/studio/bg3d"]')).not.toBeNull();
    expect(dialog.querySelector('a[href="/play"]')).not.toBeNull();
  });

  it("검색과 그림을 먼저 보여주고 세 그룹의 보조 링크는 아래 더 둘러보기에서 한 번에 펼친다", async () => {
    await renderReadyMenu(true, vi.fn(), "/production");
    const dialog = screen.getByRole("dialog");
    const allDetails = [...dialog.querySelectorAll<HTMLDetailsElement>("details")];
    expect(allDetails).toHaveLength(1);
    const exploreMore = allDetails[0]!;
    expect(exploreMore.getAttribute("data-site-menu-explore-more")).toBe("true");
    expect(exploreMore.open).toBe(false);
    expect(exploreMore.querySelector("details")).toBeNull();
    const summary = exploreMore.querySelector("summary");
    expect(summary?.textContent).toContain("더 둘러보기");
    expect(summary?.className).toContain("min-h-11");

    const search = within(dialog).getByRole("searchbox");
    const tiles = within(dialog).getByRole("group", { name: "목적별 메뉴" });
    expect(search.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tiles.compareDocumentPosition(exploreMore) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(summary!);
    expect(exploreMore.open).toBe(true);
    const journeySection = within(dialog).getByRole("region", { name: "보조 도구와 자료" });
    const journeyItems = [...journeySection.querySelectorAll<HTMLElement>("[data-journey-group]")];
    expect(journeyItems.map((el) => el.getAttribute("data-journey-group"))).toEqual([
      "draw", "series-team", "assets-learn",
    ]);
    expect(journeyItems.map((el) => el.querySelector("p")?.textContent)).toEqual([
      "그리기", "연재/팀", "소재/배움",
    ]);
    expect(journeySection.querySelectorAll('[data-active="true"]')).toHaveLength(1);
    expect(journeySection.querySelector('[data-active="true"]')?.getAttribute("data-journey-group")).toBe("series-team");

    const groupedLinks = [...exploreMore.querySelectorAll<HTMLElement>("[data-explore-journey-group]")];
    expect(groupedLinks.map((el) => el.getAttribute("data-explore-journey-group"))).toEqual([
      "draw", "series-team", "assets-learn",
    ]);
    const exploreLinks = [...exploreMore.querySelectorAll<HTMLAnchorElement>("a[href]")];
    expect(exploreLinks).toHaveLength(6);
    for (const link of exploreLinks) {
      expect(link.className).toContain("min-h-11");
    }
  });

  it("작품 시작하기와 내 작업을 앞에 두고 상세 디렉터리·도움말로 연결한다", async () => {
    await renderReadyMenu();
    const navigation = within(screen.getByRole("dialog")).getByRole("navigation", { name: "전체 서비스 메뉴" });
    expect(within(navigation).getByRole("link", { name: "작품 시작하기" }).getAttribute("href")).toBe("/create");
    expect(within(navigation).getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    expect(within(navigation).getByRole("link", { name: "전체 기능" }).getAttribute("href")).toBe("/sitemap/all");
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "도움말" }).getAttribute("href")).toBe("/help");
  });

  it("모든 기존 목적지를 메뉴 이름 검색으로 직접 찾고 중복 결과를 만들지 않는다", async () => {
    await renderReadyMenu();
    const dialog = screen.getByRole("dialog");
    const destinations = [
      ...siteNavigationGroupsForPath("/market").flatMap((group) => group.items),
      ...SITE_UTILITY_NAVIGATION,
    ];
    for (const item of destinations) {
      fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: item.label.ko } });
      const hrefs = [...dialog.querySelectorAll(".site-menu-results a")].map((link) => link.getAttribute("href"));
      expect(hrefs, item.id).toContain(item.href);
      expect(new Set(hrefs).size, item.id).toBe(hrefs.length);
    }
  });

  it.each([
    ["/market", "소재 · 리서치 · 배움", "/sitemap/grow"],
    ["/studio/bg3d", "3D 무대 · 캐릭터", "/sitemap/stage3d"],
    ["/team/people", "연재 · 출고 · 팀", "/sitemap/publish"],
    ["/studio/publish", "연재 · 출고 · 팀", "/sitemap/publish"],
    ["/production", "연재 · 출고 · 팀", "/sitemap/publish"],
    ["/publish", "연재 · 출고 · 팀", "/sitemap/publish"],
    ["/community", "커뮤니티 · 쉬어가기", "/sitemap/connect"],
  ])("%s에서 현재 목적 하나를 강조하고 해당 기능 페이지를 연다", async (pathname, groupLabel, href) => {
    await renderReadyMenu(true, vi.fn(), pathname);
    const dialog = screen.getByRole("dialog");
    const highlighted = dialog.querySelectorAll<HTMLElement>(".site-menu-tile[aria-current]");
    expect(highlighted).toHaveLength(1);
    const tile = highlighted[0]?.querySelector("button");
    if (!tile) throw new Error("현재 묶음 타일이 필요합니다.");
    expect(tile.getAttribute("aria-label")).toContain(groupLabel);
    fireEvent.click(tile);
    const opened = within(dialog).getByRole("region", { name: groupLabel });
    expect(opened.getAttribute("data-current-group")).toBe("true");
    expect(within(opened).getByRole("link", { name: "전부 보기" }).getAttribute("href")).toBe(href);
  });

  it("Esc는 묶음 안에서 뒤로 가고 첫 화면에서 닫으며, 찾기 단축키는 묶음 안에서도 찾기 칸으로 데려간다", async () => {
    const closeMenu = vi.fn();
    await renderReadyMenu(true, closeMenu);
    const dialog = screen.getByRole("dialog");
    const tile = within(dialog).getByRole("button", { name: /^작품\./u });
    fireEvent.click(tile);
    const back = within(dialog).getByRole("button", { name: "뒤로" });
    expect(document.activeElement).toBe(back);
    fireEvent.keyDown(back, { key: "Escape" });
    expect(closeMenu).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole("button", { name: "뒤로" })).toBeNull();
    expect(document.activeElement).toBe(tile);

    fireEvent.click(tile);
    fireEvent.keyDown(document.activeElement ?? dialog, { key: "k", metaKey: true });
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("searchbox")));

    fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" });
    expect(closeMenu).toHaveBeenCalledOnce();
  });

  it("키보드 포커스를 메뉴 안에 유지하고 닫힐 때 배경 조작을 복원한다", async () => {
    const closeMenu = vi.fn();
    const view = await renderReadyMenu(true, closeMenu);
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "nav.allMenu common.close" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    expect(screen.getByTestId("page-action").hasAttribute("inert")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    const first = within(dialog).getByRole("link", { name: "도움말" });
    const last = dialog.querySelector("summary");
    if (!last) throw new Error("보조 도구를 펼칠 단추가 필요합니다.");
    expect(last.textContent).toContain("더 둘러보기");
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Escape" });
    expect(closeMenu).toHaveBeenCalledOnce();

    view.rerender(menu(false, closeMenu));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("page-action").hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
    expect(screen.getByRole("navigation", { name: "nav.quickAccess" })).toBeTruthy();
  });

  it("하단 탭바는 모바일 뷰포트에서만 렌더하고 canonical 경로를 유지한다", () => {
    const tabs = (isMobileViewport?: boolean) => (
      <MemoryRouter initialEntries={["/market"]}>
        <MobileHeaderNavigation
          menuOpen={false}
          menuId="site-menu"
          panelRef={createRef<HTMLDivElement>()}
          closeMenu={vi.fn()}
          isActive={(href) => href === "/market"}
          isPurposeActive={() => false}
          isMobileViewport={isMobileViewport}
        />
      </MemoryRouter>
    );

    const { unmount } = render(tabs(true));
    const navigation = screen.getByRole("navigation", { name: "nav.quickAccess" });
    const hrefs = within(navigation).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/create", "/studio", "/production", "/sitemap"]);
    for (const href of hrefs) {
      expect(href).not.toMatch(/^\/(new|more)(\/|$)/u);
    }
    unmount();

    render(tabs(false));
    expect(screen.queryByRole("navigation", { name: "nav.quickAccess" })).toBeNull();
  });

  it("현재 경로를 가리키는 링크를 눌러도 전체 메뉴를 닫고 도움 링크 이름은 자르지 않는다", async () => {
    const closeMenu = vi.fn();
    await renderReadyMenu(true, closeMenu, "/market");
    const dialog = screen.getByRole("dialog", { name: "nav.allMenu" });
    expect(dialog.parentElement?.className).toContain("z-[110]");

    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "소재 마켓" } });
    const currentRouteLink = dialog.querySelector<HTMLAnchorElement>('a[href="/market"]');
    expect(currentRouteLink).not.toBeNull();
    expect(currentRouteLink?.getAttribute("aria-current")).toBe("page");
    fireEvent.click(currentRouteLink!);
    expect(closeMenu).toHaveBeenCalledOnce();

    expect(dialog.querySelector('a[href="/notifications"]')).toBeNull();
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "내 공간" }));
    const notificationsLink = dialog.querySelector<HTMLAnchorElement>('a[href="/notifications"]');
    const labelSpan = notificationsLink?.querySelector("span:last-child");
    expect(labelSpan?.className).not.toContain("truncate");
    expect(labelSpan?.textContent).toBe(notificationsLink?.getAttribute("aria-label"));
  });
});


describe("모바일의 공통 다섯 행동 현재 위치", () => {
  it.each([["/", "홈"], ["/create", "만들기"], ["/studio", "내 작업"], ["/studio/new", "내 작업"], ["/production", "연재 관리"]])("%s의 현재 행동은 %s 하나다", (pathname, label) => {
    render(menu(false, vi.fn(), pathname));
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    expect(nav.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(within(nav).getByRole("link", { name: label }).getAttribute("aria-current")).toBe("page");
  });

  it("메뉴는 연결된 소유자의 메뉴를 열고 작업 화면에서는 독을 숨길 수 있다", () => {
    const onOpenMenu = vi.fn();
    const navigation = (hidden: boolean) => <MemoryRouter initialEntries={["/sitemap/all"]}>
      <MobileHeaderNavigation menuOpen={false} menuId="dock-menu" panelRef={createRef<HTMLDivElement>()}
        closeMenu={() => {}} onOpenMenu={onOpenMenu} isActive={() => false}
        isPurposeActive={() => false} hideBottomTabs={hidden} />
    </MemoryRouter>;
    const view = render(navigation(false));
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    expect(within(nav).getAllByRole("link")).toHaveLength(4);
    const more = within(nav).getByRole("button", { name: "nav.allMenu" });
    expect(nav.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(more.getAttribute("aria-current")).toBe("true");
    expect(more.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(more);
    expect(onOpenMenu).toHaveBeenCalledWith(more);
    view.rerender(navigation(true));
    expect(screen.queryByRole("navigation", { name: "nav.quickAccess" })).toBeNull();
  });

  it.each(["/sitemap", "/sitemap/all", "/sitemap/create", "/more"])("%s에서도 전체 메뉴의 정본 링크 하나를 현재 탭으로 읽는다", (pathname) => {
    render(<MemoryRouter initialEntries={[pathname]}><MobileHeaderNavigation
      menuOpen={false} menuId="section-menu" panelRef={createRef<HTMLDivElement>()}
      closeMenu={() => {}} isActive={() => false} isPurposeActive={() => false}
      currentPurposeHref={null} /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
    const current = nav.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/sitemap");
  });

  it.each(["/sitemap", "/sitemap/create", "/sitemap/all"])("%s에서 메뉴는 현재 탭이고 전체 기능 링크는 정확한 목적지만 표시한다", async (pathname) => {
    const onOpenMenu = vi.fn();
    const closeMenu = vi.fn();
    const view = render(menu(false, closeMenu, pathname, onOpenMenu));
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    expect(nav.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(within(nav).getByRole("button", { name: "nav.allMenu", current: true })).toBeTruthy();

    view.rerender(menu(true, closeMenu, pathname, onOpenMenu));
    await within(screen.getByRole("dialog")).findByRole("searchbox");
    const directory = within(screen.getByRole("dialog")).getByRole("link", { name: "전체 기능" });
    expect(directory.getAttribute("href")).toBe("/sitemap/all");
    expect(directory.getAttribute("aria-current")).toBe(pathname === "/sitemap/all" ? "page" : null);
  });

  // 작업공간 셸과 같은 규칙: 원고는 내 작업, 일정은 연재 관리, 작품 찾기·소재·계정은 메뉴(site-header-mobile-tabs.ts).
  it.each([
    ["/production/projects", "/production"], ["/studio/publish", "/production"], ["/publish", "/production"], ["/studio/assets", "/studio"],
    ["/discover", "/sitemap"], ["/market", "/sitemap"], ["/my", "/sitemap"],
  ] as const)("%s의 현재 탭은 %s 하나다", (pathname, href) => {
    render(<MemoryRouter initialEntries={[pathname]}><MobileHeaderNavigation
      menuOpen={false} menuId="purpose-menu" panelRef={createRef<HTMLDivElement>()}
      closeMenu={() => {}} isActive={() => false} isPurposeActive={() => false} /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    const current = nav.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe(href);
  });

  it("하단 탭은 다섯 칸이고 현재 칸 위 잉크 선이 그 칸 자리에 선다", () => {
    render(menu(false, vi.fn(), "/studio"));
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    expect([...nav.querySelectorAll("[data-mobile-tab]")].map((tab) => tab.getAttribute("data-mobile-tab")))
      .toEqual(["home", "make", "studio", "production", "all-menu"]);
    const grid = nav.querySelector<HTMLElement>(".site-bottom-tabs__grid");
    expect(grid?.style.getPropertyValue("--tab-index")).toBe("2");
    expect(nav.querySelector(".site-bottom-tabs__ink")?.getAttribute("data-visible")).toBe("true");
  });

  it("닫히는 동안 바로 뒤로 가도 출발한 검색어와 누른 항목에 초점을 돌려준다", async () => {
    const view = await renderReadyMenu();
    const input = screen.getByRole<HTMLInputElement>("searchbox");
    fireEvent.change(input, { target: { value: "소재 탐색" } });
    const result = document.querySelector<HTMLAnchorElement>('.site-menu-results a[href="/market/browse"]');
    expect(result?.dataset.menuItem).toBeTruthy();
    const returnTo = { group: null, query: input.value, expanded: false, itemId: result!.dataset.menuItem!, top: 0 };
    fireEvent.pointerDown(result!);
    view.rerender(menu(false));
    expect(document.querySelector('[data-menu-state="closing"]')).not.toBeNull();
    view.rerender(menu(true, vi.fn(), "/market", undefined, returnTo));
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe(returnTo.query);
    expect(document.activeElement?.getAttribute("data-menu-item")).toBe(returnTo.itemId);
  });

  it("메뉴 판은 연 곳에서 온다: 하단 탭에서 열면 아래, 머리에서 열면 위", () => {
    const { rerender } = render(menu(false, vi.fn(), "/market", vi.fn()));
    fireEvent.pointerDown(screen.getByRole("button", { name: "nav.allMenu" }));
    rerender(menu(true, vi.fn(), "/market", vi.fn()));
    expect(document.querySelector("[data-site-menu-overlay]")?.getAttribute("data-menu-origin")).toBe("bottom");

    rerender(menu(false, vi.fn(), "/market", vi.fn()));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.pointerDown(screen.getByTestId("page-action"));
    rerender(menu(true, vi.fn(), "/market", vi.fn()));
    expect(document.querySelector("[data-site-menu-overlay]")?.getAttribute("data-menu-origin")).toBe("top");
  });

  it("베타 안내는 메뉴를 열자마자 아래 도구 줄에 있다(머리의 BETA는 표시일 뿐이다)", async () => {
    await renderReadyMenu(true, vi.fn(), "/studio");
    const dialog = screen.getByRole("dialog");
    const tools = within(dialog).getByRole("region", { name: "설정과 음악" });
    expect(Array.from(tools.querySelectorAll("a, button"), (item) => item.textContent)).toEqual(["설정", "배경 음악", "베타 안내"]);
    expect(within(tools).getByRole("button", { name: "베타 안내" }).getAttribute("data-site-menu-beta-notice")).toBe("true");
    fireEvent.click(within(dialog).getByRole("button", { name: "내 공간" }));
    expect(document.querySelectorAll("[data-site-menu-beta-notice]")).toHaveLength(1);
  });
  it.each(["/opportunities", "/now"])("%s처럼 메뉴 시트로만 닿는 화면에서는 '메뉴'만 켜지고 '내 작업'은 켜지지 않는다", (pathname) => {
    render(menu(false, vi.fn(), pathname, vi.fn()));
    const nav = screen.getByRole("navigation", { name: "nav.quickAccess" });
    const current = nav.querySelectorAll("[aria-current]");
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(within(nav).getByRole("button", { name: "nav.allMenu" }));
    expect(within(nav).getByRole("link", { name: "내 작업" }).hasAttribute("aria-current")).toBe(false);
    expect(within(nav).getByRole("link", { name: "홈" }).hasAttribute("aria-current")).toBe(false);
  });

  it("목적 외 안내 페이지는 네 목적 중 하나를 거짓으로 활성화하지 않는다", () => {
    render(<MemoryRouter initialEntries={["/about"]}><MobileHeaderNavigation
      menuOpen={false} menuId="outside-purpose" panelRef={createRef<HTMLDivElement>()}
      closeMenu={() => {}} isActive={() => false} isPurposeActive={() => true}
      currentPurposeHref={null} /></MemoryRouter>);
    expect(screen.getByRole("navigation", { name: "nav.quickAccess" }).querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });
});
