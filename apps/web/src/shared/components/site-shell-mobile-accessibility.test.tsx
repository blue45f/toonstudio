// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { FloatingControls } from "./FloatingControls";
import { SiteContextualSubNav } from "./site-contextual-subnav";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

import { NORMALIZED_LOCALE_OPTIONS, useI18n } from "@/shared/lib/i18n";

const contextualSubnavCss = readFileSync(
  resolve(__dirname, "./site-contextual-subnav.css"),
  "utf8"
);

vi.mock("../../domains/auth/components/auth-menu-shell", () => ({
  AuthMenuShell: () => <button type="button">계정</button>,
}));
// 언어 선택·초점 계약은 로컬 사전으로 검증하고 외부 번역 요청은 격리한다.
vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});

/**
 * 헤더 1차 메뉴 목적지 (2026-12-02 가상 스튜디오 승격): 창작 여정 순서의 6개 축이다.
 * 협업(/production)은 내 작업 패널의 "함께 만들기" 묶음으로 들어갔다.
 */
// 데스크톱 헤더 1차 링크는 내 작업 · 가상 스튜디오 · 작품 찾기 · 배우기 네 개다. 마켓·커뮤니티는 전체 메뉴가 품는다.
const PRIMARY_ENTRY_HREFS = ["/studio", "/studio/space", "/discover", "/learn"];

const mediaMatches = new Map<string, boolean>();
const mediaListeners = new Map<string, Set<(event: MediaQueryListEvent) => void>>();

/** Install a controllable mobile `matchMedia` test double. */
function installMobileMatchMedia(): void {
  mediaMatches.clear();
  mediaListeners.clear();
  mediaMatches.set("(max-width: 1179px)", true);
  mediaMatches.set("(min-width: 1180px)", false);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => {
      const listeners = mediaListeners.get(query) ?? new Set();
      mediaListeners.set(query, listeners);
      return {
        get matches() {
          return mediaMatches.get(query) ?? false;
        },
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.add(listener);
        },
        removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          listeners.delete(listener);
        },
        addListener: (listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
        removeListener: (listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
        dispatchEvent: vi.fn(),
      };
    }),
  });
}

function setMediaMatch(query: string, matches: boolean): void {
  mediaMatches.set(query, matches);
  const event = { matches, media: query } as MediaQueryListEvent;
  for (const listener of mediaListeners.get(query) ?? []) listener(event);
}

function fullMenuTrigger(): HTMLElement {
  // 음악 상태 배지는 앱 CSS에서 조건부 표시된다. jsdom에서도 메뉴 자체의 의미 이름을 유지한다.
  const trigger = screen.getByRole("button", { name: /^전체 메뉴(?:\s*음악 켜짐)?$/u });
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
  return trigger;
}

function menuDestination(dialog: HTMLElement, href: string, name: string): HTMLElement {
  let destination = dialog.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
  if (!destination) {
    const search = within(dialog).getByRole("searchbox");
    fireEvent.change(search, { target: { value: href } });
    destination = dialog.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
  }
  if (!destination) throw new Error(`전체 메뉴 목적지가 없습니다: ${href}`);
  const group = destination.closest("details");
  if (group && !group.open) {
    const summary = group.querySelector("summary");
    if (!summary) throw new Error(`전체 메뉴 그룹 진입점이 없습니다: ${href}`);
    fireEvent.click(summary);
    expect(group.open).toBe(true);
  }
  const matched = within(dialog)
    .getAllByRole("link", { name })
    .find((link) => link.getAttribute("href") === href);
  if (!matched) throw new Error(`전체 메뉴 링크 역할이 없습니다: ${name} (${href})`);
  return matched;
}

beforeEach(() => {
  installMobileMatchMedia();
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("mobile site shell accessibility", () => {
  it("isolates the page, loops focus, closes with Escape, and restores the full-menu trigger", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteHeader />
        <button type="button" data-testid="page-action">본문 작업</button>
      </MemoryRouter>
    );
    // 이 파일의 첫 시험이 지연 로드 하단 탭 묶음을 처음 불러온다. 바쁜 기계에서는 1초를 넘길 수 있어 기다림만 늘린다.
    const quickNavigation = await screen.findByRole("navigation", { name: "빠른 이동" }, { timeout: 10_000 });
    const pageAction = screen.getByTestId("page-action");

    const primaryNavigation = container.querySelector<HTMLElement>('nav[aria-label="주요 메뉴"]');
    expect(primaryNavigation?.querySelector('a[data-navigation-entry][href="/about/technology"]')).toBeNull();
    expect(Array.from(primaryNavigation?.querySelectorAll("a[data-navigation-entry]") ?? []).map((link) => link.getAttribute("href"))).toEqual(PRIMARY_ENTRY_HREFS);

    const trigger = fullMenuTrigger();
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const close = within(dialog).getByRole("button", { name: "전체 메뉴 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    expect(menuDestination(dialog, "/research", "리서치 데스크").getAttribute("href")).toBe("/research");
    expect(menuDestination(dialog, "/market", "소재 찾기").getAttribute("href")).toBe("/market");
    const technologyEntry = menuDestination(dialog, "/about/technology", "제작 기술");
    expect(technologyEntry.getAttribute("href")).toBe("/about/technology");

    // 하단 버튼의 초점 복귀를 위해 노드는 유지하되 메뉴 동안 숨기고 배경을 격리한다.
    expect(quickNavigation.isConnected).toBe(true);
    expect(quickNavigation.hasAttribute("hidden")).toBe(true);
    expect(screen.queryByRole("navigation", { name: "빠른 이동" })).toBeNull();
    expect(pageAction.hasAttribute("inert")).toBe(true);
    expect(pageAction.getAttribute("aria-hidden")).toBe("true");

    const dialogLinks = within(dialog).getAllByRole("link");
    const lastLink = dialogLinks.at(-1);
    expect(lastLink).toBeDefined();
    lastLink?.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(close);

    close.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(lastLink);

    const backgroundHome = container.querySelector<HTMLElement>('header a[href="/"]');
    backgroundHome?.focus();
    await waitFor(() => expect(document.activeElement).toBe(close));

    expect(screen.queryByRole("button", { name: "설정 닫기" })).toBeNull();
    const backdrop = container.querySelector<HTMLElement>('[data-mobile-menu-backdrop="true"]');
    expect(backdrop?.tagName).toBe("DIV");
    expect(backdrop?.getAttribute("aria-hidden")).toBe("true");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    const restoredQuickNavigation = await screen.findByRole("navigation", { name: "빠른 이동" });
    expect(restoredQuickNavigation.hasAttribute("inert")).toBe(false);
    expect(restoredQuickNavigation.hasAttribute("aria-hidden")).toBe(false);
    expect(pageAction.hasAttribute("inert")).toBe(false);
    expect(pageAction.hasAttribute("aria-hidden")).toBe(false);
  });

  it("keeps desktop destinations and four stable mobile actions on discovery routes", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteHeader />
      </MemoryRouter>
    );

    const primaryNavigation = container.querySelector<HTMLElement>('nav[aria-label="주요 메뉴"]');
    expect(Array.from(primaryNavigation?.querySelectorAll("a[data-navigation-entry]") ?? []).map((link) => link.getAttribute("href"))).toEqual(PRIMARY_ENTRY_HREFS);

    const quickNavigation = await screen.findByRole("navigation", { name: "빠른 이동" });
    expect(Array.from(quickNavigation.querySelectorAll("a")).map((link) => link.getAttribute("href"))).toEqual(["/", "/create", "/studio"]);
    const grid = quickNavigation.querySelector<HTMLElement>(":scope > .grid");
    expect(grid?.classList.contains("grid-cols-[repeat(4,minmax(0,1fr))]")).toBe(true);
    expect(grid?.style.getPropertyValue("--tab-count")).toBe("4");
    expect(within(quickNavigation).getByRole("button", { name: "더보기" }).getAttribute("aria-current")).toBe("true");
    const trigger = fullMenuTrigger();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    expect(menuDestination(dialog, "/sitemap", "전체 메뉴").getAttribute("href")).toBe("/sitemap");
    expect(menuDestination(dialog, "/community", "커뮤니티").getAttribute("href")).toBe("/community");
    expect(menuDestination(dialog, "/", "사이트 홈").getAttribute("href")).toBe("/");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("공개 홈에도 같은 하단 탭 4칸이 있고, 더보기로 연 전체 메뉴를 닫으면 그 탭으로 돌아온다", async () => {
    render(<MemoryRouter initialEntries={["/"]}><SiteHeader /></MemoryRouter>);

    const quickNavigation = await screen.findByRole("navigation", { name: "빠른 이동" });
    expect(Array.from(quickNavigation.querySelectorAll("a")).map((link) => link.getAttribute("href"))).toEqual(["/", "/create", "/studio"]);
    expect(within(quickNavigation).getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBe("page");
    const more = within(quickNavigation).getByRole("button", { name: "더보기" });
    more.focus();
    fireEvent.click(more);

    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    expect(menuDestination(dialog, "/studio", "내 작업").getAttribute("href")).toBe("/studio");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(more));
  });

  it("더보기에서 연 메뉴는 닫은 뒤 같은 하단 버튼에 초점을 돌린다", async () => {
    render(<MemoryRouter initialEntries={["/discover"]}><SiteHeader /></MemoryRouter>);
    const quickNavigation = await screen.findByRole("navigation", { name: "빠른 이동" });
    const more = within(quickNavigation).getByRole("button", { name: "더보기" });
    fireEvent.click(more);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    expect(more.isConnected).toBe(true);
    expect(quickNavigation.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(within(dialog).getByRole("button", { name: "전체 메뉴 닫기" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(more));
    expect(quickNavigation.hasAttribute("inert")).toBe(false);
    expect(more.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows Korean on the closed search-first language picker", () => {
    useI18n.getState().setLang("ko-KR");

    render(<FloatingControls placement="static" showTheme={false} />);

    const language = screen.getByRole("button", { name: "한국어 / Korean · 언어 선택" });
    expect(useI18n.getState().lang).toBe("ko");
    expect(language.textContent).toContain("한국어");
    expect(screen.queryByRole("listbox", { name: "언어 검색 결과" })).toBeNull();
  });

  it("searches the worldwide catalog without rendering every locale while closed", () => {
    useI18n.getState().setLang("ko");
    render(<FloatingControls placement="static" showTheme={false} />);

    const trigger = screen.getByRole("button", { name: "한국어 / Korean · 언어 선택" });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    fireEvent.click(trigger);

    const initialOptions = screen.getAllByRole("option");
    expect(initialOptions.length).toBeGreaterThan(1);
    expect(initialOptions.length).toBeLessThan(NORMALIZED_LOCALE_OPTIONS.length);

    fireEvent.change(screen.getByRole("searchbox", { name: "언어 검색" }), {
      target: { value: "tlh" },
    });
    const klingon = screen.getByRole("option", { name: /tlh/i });
    fireEvent.click(klingon);

    expect(useI18n.getState().lang).toBe("tlh");
    expect(screen.queryByRole("dialog", { name: "언어 선택" })).toBeNull();
  });


  it("keeps the desktop full-menu reachable and releases its trap after an explicit close following resize", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteHeader />
      </MemoryRouter>
    );
    await screen.findByRole("navigation", { name: "빠른 이동" });
    const trigger = fullMenuTrigger();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const close = within(dialog).getByRole("button", { name: "전체 메뉴 닫기" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    expect(screen.queryByRole("navigation", { name: "빠른 이동" })).toBeNull();
    expect(document.body.style.overflow).toBe("hidden");

    act(() => {
      setMediaMatch("(max-width: 1179px)", false);
      setMediaMatch("(min-width: 1180px)", true);
    });
    // 전체 메뉴는 큰 화면에도 제공된다. 노출된 메뉴를 resize만으로 닫지 않는다.
    expect(screen.getByRole("dialog", { name: "전체 메뉴" })).toBe(dialog);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(screen.queryByRole("navigation", { name: "빠른 이동" })).toBeNull();
    expect(container.querySelector("header")?.hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
  });

  // 홈에도 하단 탭이 있으므로 모든 경로가 같은 탭 높이 변수(--site-bottom-tabs-height)를 비운다.
  it.each([
    ["/", "pb-[var(--site-bottom-tabs-height,0px)]"],
    ["/discover", "pb-[var(--site-bottom-tabs-height,0px)]"],
  ])("reserves the shared bottom-tab height under the footer on %s", (pathname, mobilePadding) => {
    render(
      <MemoryRouter initialEntries={[pathname]}>
        <SiteFooter />
      </MemoryRouter>
    );

    const footer = screen.getByRole("contentinfo");
    // S1-3: 푸터도 전체 메뉴·⌘K와 같은 목적지 집합을 쓰므로 "제작 기술"을 더 이상 따로 빼지 않는다.
    expect(screen.getByRole("link", { name: "제작 기술" }).getAttribute("href")).toBe("/about/technology");
    expect(Array.from(footer.classList).filter((className) => className.startsWith("pb-"))).toEqual([mobilePadding]);
    // 하단 탭이 1179px까지 유지되므로(LAYOUT_SITE_NAVIGATION.desktopMin=1180) 푸터 하단 여백 해제도 1180px에 맞춘다.
    expect(footer.classList.contains("min-[1180px]:pb-0")).toBe(true);
  });

  it("closes the mobile full-menu when clicking a link that points to the current pathname", async () => {
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <SiteHeader />
      </MemoryRouter>
    );

    fireEvent.click(fullMenuTrigger());
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const currentLink = menuDestination(dialog, "/market", "소재 찾기");
    expect(currentLink.getAttribute("aria-current")).toBe("page");

    fireEvent.click(currentLink);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull());
  });

  it("reopens a desktop primary nav submenu with ArrowDown after Escape and enforces 44px subnav touch targets", () => {
    setMediaMatch("(max-width: 1179px)", false);
    setMediaMatch("(min-width: 1180px)", true);
    const { container } = render(
      <MemoryRouter initialEntries={["/discover"]}>
        <SiteHeader />
        <SiteContextualSubNav pathnameOverride="/ranking" />
      </MemoryRouter>
    );

    const primaryNavigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    const exploreTrigger = within(primaryNavigation).getByRole("link", { name: "작품 찾기" });
    const panel = exploreTrigger.parentElement?.querySelector(".site-header__panel");
    const firstSubmenuLink = panel?.querySelector<HTMLAnchorElement>("ul a");
    if (!panel || !firstSubmenuLink) throw new Error("작품 찾기 하위 메뉴가 없습니다.");
    // Tab으로 지나갈 때는 접혀 있고, 사용자가 ↓로 열면 첫 링크로 이동한다.
    act(() => exploreTrigger.focus());
    expect(document.activeElement).toBe(exploreTrigger);
    expect(exploreTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(exploreTrigger, { key: "ArrowDown" });
    expect(exploreTrigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(firstSubmenuLink);

    fireEvent.keyDown(firstSubmenuLink, { key: "Escape" });
    expect(exploreTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(exploreTrigger);

    fireEvent.keyDown(exploreTrigger, { key: "ArrowDown" });
    expect(exploreTrigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(firstSubmenuLink);
    act(() => exploreTrigger.focus());
    fireEvent.keyDown(exploreTrigger, { key: "Escape" });
    expect(exploreTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(exploreTrigger);

    const subnav = container.querySelector<HTMLElement>('[data-contextual-subnav="discover-hub"]');
    if (!subnav) throw new Error("작품 찾기 화면별 메뉴가 없습니다.");
    expect(subnav).not.toBeNull();
    const subnavLinks = within(subnav).getAllByRole("link");
    expect(subnavLinks.length).toBeGreaterThan(0);
    for (const link of subnavLinks) {
      expect(link.classList.contains("site-contextual-subnav__link")).toBe(true);
    }
    expect(contextualSubnavCss).toContain("min-height: var(--site-control-size, 44px);");
    expect(contextualSubnavCss).toContain("flex-wrap: wrap;");
  });
});
