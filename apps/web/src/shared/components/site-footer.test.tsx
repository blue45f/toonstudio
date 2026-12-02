// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteExperienceContext } from "./site-experience/site-experience-context";
import { SiteFooter } from "./site-footer";
import { SITE_NAVIGATION_GROUPS, SITE_NAVIGATION_ITEMS, SITE_UTILITY_NAVIGATION, siteNavigationText } from "./site-navigation";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useI18n.getState().setLang("ko");
});

describe("공통 브랜드 푸터의 이동 계약", () => {
  it("긴 서비스 목록은 접어 두고 도움말·사이트맵·정책은 바로 제공한다", () => {
    const view = render(<MemoryRouter><SiteFooter /></MemoryRouter>);
    const disclosure = view.container.querySelector("details");
    expect(disclosure?.open).toBe(false);
    const quick = screen.getByRole("navigation", { name: "도움말과 사이트맵" });
    expect(within(quick).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([["도움말", "/help"], ["사이트맵", "/sitemap"]]);
    expect(screen.getByRole("navigation", { name: "이용 정책" }).closest("details")).toBeNull();
    const summary = disclosure?.querySelector("summary");
    if (!summary) throw new Error("서비스 안내 펼치기가 없습니다.");
    fireEvent.click(summary);
    expect(disclosure?.open).toBe(true);
    expect(within(screen.getByRole("navigation", { name: "자료·성장" })).getByRole("link", { name: "제작 기술" }).getAttribute("href")).toBe("/about/technology");
  });

  it.each(["ko", "en"] as const)("%s에서도 기존 목적별 메뉴·계정·정책 목적지를 보존한다", (locale) => {
    useI18n.getState().setLang(locale);
    render(<MemoryRouter initialEntries={["/learn"]}><SiteFooter /></MemoryRouter>);
    const footer = screen.getByRole("contentinfo");
    const quick = within(footer).getByRole("navigation", { name: locale === "ko" ? "도움말과 사이트맵" : "Help and sitemap" });
    expect(within(quick).getByRole("link", { name: locale === "ko" ? "사이트맵" : "Sitemap" }).getAttribute("href"))
      .toBe("/sitemap");
    const links = within(footer).getAllByRole("link");
    const hrefs = new Set(links.map((link) => link.getAttribute("href")));
    const expectedDestinations = [
      "/", "/about/principles", "/about", "/guide", "/sitemap", "/help", "/pricing", "/terms", "/privacy", "/copyright",
      SITE_NAVIGATION_ITEMS.make.href,
      SITE_NAVIGATION_ITEMS.research.href,
      ...SITE_UTILITY_NAVIGATION.map((item) => item.href),
      ...SITE_NAVIGATION_GROUPS.flatMap((group) => group.items.filter((item) => item.id !== "technology" && item.id !== "home").map((item) => item.href)),
    ];
    for (const href of expectedDestinations) expect(hrefs.has(href), href).toBe(true);
    for (const group of SITE_NAVIGATION_GROUPS) {
      const navigation = within(footer).getByRole("navigation", { name: siteNavigationText(group.label, locale) });
      for (const item of group.items.filter((item) => item.id !== "technology" && item.id !== "home")) {
        // 모든 목적지는 단일 지도의 정본 라벨 그대로 노출한다 (표면별 덮어씀 없음).
        const name = siteNavigationText(item.label, locale);
        expect(within(navigation).getByRole("link", { name }).getAttribute("href")).toBe(item.href);
      }
    }
    const brand = within(footer).getByRole("link", { name: locale === "ko" ? "ToonStudio 홈" : "ToonStudio home" });
    expect(brand.getAttribute("href")).toBe("/");
    expect(brand.textContent).toBe("ToonStudio");
    for (const link of links) expect(link.textContent?.trim()).not.toBe("");
  });

  it("사이트맵의 현재 위치는 사이트맵 링크에 표시한다", () => {
    render(<MemoryRouter initialEntries={["/sitemap"]}><SiteFooter /></MemoryRouter>);
    const quick = screen.getByRole("navigation", { name: "도움말과 사이트맵" });
    expect(within(quick).getByRole("link", { name: "사이트맵" }).getAttribute("aria-current")).toBe("page");
    expect(within(quick).getByRole("link", { name: "도움말" }).hasAttribute("aria-current")).toBe(false);
  });

  it("푸터 앰비언트 스트립은 reduced-motion에서는 정지 포스터를 유지하고 vivid 모션에서는 경량 루프 영상을 붙인다", () => {
    vi.stubGlobal("IntersectionObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    let reduced = true;
    vi.stubGlobal("matchMedia", () => ({
      get matches() { return reduced; },
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    const first = render(
      <MemoryRouter>
        <SiteExperienceContext.Provider value={{ mode: "vivid", vivid: true, toggle: () => {} }}>
          <SiteFooter />
        </SiteExperienceContext.Provider>
      </MemoryRouter>,
    );
    const stripReduced = first.getByTestId("site-footer-ambient-strip");
    expect(stripReduced.dataset.motion).toBe("static");
    expect(stripReduced.querySelector("video")).toBeNull();
    expect(stripReduced.querySelector("img")).not.toBeNull();
    first.unmount();

    reduced = false;
    const second = render(
      <MemoryRouter>
        <SiteExperienceContext.Provider value={{ mode: "vivid", vivid: true, toggle: () => {} }}>
          <SiteFooter />
        </SiteExperienceContext.Provider>
      </MemoryRouter>,
    );
    const stripActive = second.getByTestId("site-footer-ambient-strip");
    expect(stripActive.dataset.motion).toBe("active");
    const video = stripActive.querySelector<HTMLVideoElement>("video");
    expect(video?.getAttribute("preload")).toBe("none");
    expect(video?.getAttribute("src")).toBe("/brand/brand-clips/brand-1-dawn-studio.mp4");
  });
});
