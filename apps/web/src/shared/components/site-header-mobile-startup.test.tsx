// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "./site-header";
import { resetSiteBetaNoticeForTest } from "./site-header-beta-notice-store";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";

let viewportWidth = 1023;
const viewportListeners = new Set<() => void>();

function resizeViewport(width: number) {
  act(() => {
    viewportWidth = width;
    vi.stubGlobal("innerWidth", width);
    for (const listener of viewportListeners) listener();
  });
}

function renderHeader(pathname = "/discover") {
  return render(<MemoryRouter initialEntries={[pathname]}><SiteHeader /></MemoryRouter>);
}

beforeEach(() => {
  viewportWidth = 1023;
  vi.stubGlobal("innerWidth", viewportWidth);
  viewportListeners.clear();
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    get matches() {
      return (query === "(max-width: 1023px)" && viewportWidth <= 1023) ||
        (query === "(min-width: 1024px)" && viewportWidth >= 1024);
    },
    media: query,
    onchange: null,
    addEventListener: (_event: string, listener: () => void) => {
      if (query === "(max-width: 1023px)") viewportListeners.add(listener);
    },
    removeEventListener: (_event: string, listener: () => void) => viewportListeners.delete(listener),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  useI18n.getState().setLang("ko");
  useUi.getState().closeCommandPalette();
});

afterEach(() => {
  cleanup();
  resetSiteBetaNoticeForTest();
  useUi.getState().closeCommandPalette();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("모바일 헤더의 첫 진입", () => {
  it("숨긴 PC 메뉴를 만들지 않고 하단 탐색과 전체 메뉴 검색·초점 복귀를 제공한다", async () => {
    const { container } = renderHeader();
    expect(container.querySelector(".site-header__primary")).toBeNull();
    expect(container.querySelector(".site-header__panel")).toBeNull();
    await waitFor(() => expect(container.querySelector(".site-bottom-tabs")).not.toBeNull());
    const tabs = container.querySelector(".site-bottom-tabs");
    expect(tabs?.querySelector('a[href="/studio"]')).not.toBeNull();
    const trigger = tabs?.querySelector<HTMLButtonElement>('[data-mobile-tab="all-menu"]');
    if (!trigger) throw new Error("하단 전체 메뉴 버튼이 없습니다.");
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    fireEvent.change(await within(dialog).findByRole("searchbox"), { target: { value: "랭킹" } });
    const ranking = within(dialog).getByRole("link", { name: "랭킹" });
    expect(ranking.getAttribute("href")).toBe("/ranking");
    ranking.focus();
    fireEvent.keyDown(ranking, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(container.querySelector(".site-header__primary")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("1023px와 1024px 전환마다 5축·밑줄과 내 작업 하위 메뉴의 키보드 이동을 복원한다", async () => {
    let linkLeft = 300;
    const measurePrimary = vi.fn();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("site-header__primary")) {
        measurePrimary();
        return new DOMRect(20, 0, 700, 50);
      }
      if (this.dataset.navigationEntry === "studio") return new DOMRect(linkLeft, 0, 110, 40);
      return new DOMRect(0, 0, 500, 64);
    });
    const { container } = renderHeader("/production/projects/demo/overview");
    expect(container.querySelector(".site-header__primary")).toBeNull();
    expect(measurePrimary).not.toHaveBeenCalled();
    resizeViewport(1024);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(Array.from(navigation.querySelectorAll<HTMLAnchorElement>("[data-navigation-entry]"), (link) => link.dataset.navigationEntry))
      .toEqual(["studio", "market", "explore", "community", "learn"]);
    expect(navigation.querySelector<HTMLElement>(".site-header__ink")?.style.getPropertyValue("--ink-x")).toBe("290px");
    expect(navigation.querySelector<HTMLElement>(".site-header__ink")?.style.getPropertyValue("--ink-w")).toBe("90");
    expect(measurePrimary).toHaveBeenCalled();

    const studio = navigation.querySelector<HTMLAnchorElement>('[data-navigation-entry="studio"]');
    if (!studio) throw new Error("PC 내 작업 메뉴가 없습니다.");
    expect(studio.getAttribute("href")).toBe("/studio");
    expect(studio.getAttribute("aria-current")).toBe("true");
    studio.focus();
    fireEvent.keyDown(studio, { key: "ArrowDown" });
    const firstChild = studio.parentElement?.querySelector<HTMLAnchorElement>(".site-header__panel a[href]");
    if (!firstChild) throw new Error("내 작업의 하위 메뉴가 없습니다.");
    expect(firstChild.getAttribute("href")).toBe("/production#review-inbox");
    await waitFor(() => expect(document.activeElement).toBe(firstChild));
    const production = studio.parentElement?.querySelector<HTMLAnchorElement>('.site-header__panel a[href="/production"]');
    expect(production?.getAttribute("aria-current")).toBe("page");
    expect(navigation.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    fireEvent.keyDown(firstChild, { key: "Escape" });
    expect(document.activeElement).toBe(studio);
    expect(studio.getAttribute("aria-expanded")).toBe("false");

    resizeViewport(1023);
    expect(container.querySelector(".site-header__primary")).toBeNull();
    measurePrimary.mockClear();
    linkLeft = 360;
    resizeViewport(1024);
    const restored = screen.getByRole("navigation", { name: "주요 메뉴" });
    expect(restored).not.toBe(navigation);
    expect(restored.querySelector<HTMLElement>(".site-header__ink")?.style.getPropertyValue("--ink-x")).toBe("350px");
    expect(measurePrimary).toHaveBeenCalled();
  });

  it.each(["/create", "/studio"])("%s에서도 PC 전환 후 5축 메뉴를 축소하지 않고 내 작업을 현재 구역으로 복원한다", (pathname) => {
    const { container } = renderHeader(pathname);
    expect(container.querySelector(".site-header__primary")).toBeNull();
    resizeViewport(1024);
    const navigation = screen.getByRole("navigation", { name: "주요 메뉴" });
    const entries = Array.from(navigation.querySelectorAll<HTMLAnchorElement>("[data-navigation-entry]"));
    expect(entries.map((link) => link.dataset.navigationEntry))
      .toEqual(["studio", "market", "explore", "community", "learn"]);
    expect(entries.filter((link) => link.hasAttribute("aria-current")).map((link) => link.dataset.navigationEntry))
      .toEqual(["studio"]);
    expect(container.querySelector("[data-site-creator-hub]")).toBeNull();
    resizeViewport(1023);
    expect(container.querySelector(".site-header__primary")).toBeNull();
    expect(container.querySelector(".site-header__panel")).toBeNull();
  });

  it("전체 메뉴를 연 채 폭이 바뀌어도 검색어·현재 초점과 배경 잠금을 유지한다", async () => {
    const { container } = renderHeader();
    const trigger = within(screen.getByRole("banner")).getByRole("button", { name: /^전체 메뉴/u });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "전체 메뉴" });
    const search = await within(dialog).findByRole("searchbox");
    fireEvent.change(search, { target: { value: "랭킹" } });
    const ranking = within(dialog).getByRole("link", { name: "랭킹" });
    ranking.focus();
    for (const width of [1024, 1023]) {
      resizeViewport(width);
      expect(screen.getByRole("dialog", { name: "전체 메뉴" })).toBe(dialog);
      expect(within(dialog).getByDisplayValue("랭킹")).toBe(search);
      expect(document.activeElement).toBe(ranking);
      expect(document.body.style.overflow).toBe("hidden");
      expect(container.querySelector(".site-header__primary") !== null).toBe(width >= 1024);
    }
    fireEvent.keyDown(ranking, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(document.body.style.overflow).toBe("");
  });
});
