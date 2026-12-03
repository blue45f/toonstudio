// @vitest-environment jsdom
import { readFileSync } from "node:fs";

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
      "/", "/about/principles", "/about", "/features", "/sitemap", "/help", "/pricing", "/product-tour", "/accessibility", "/terms", "/privacy", "/copyright",
      SITE_NAVIGATION_ITEMS.make.href,
      SITE_NAVIGATION_ITEMS.research.href,
      SITE_NAVIGATION_ITEMS.technology.href,
      ...SITE_UTILITY_NAVIGATION.map((item) => item.href),
    ];
    for (const href of expectedDestinations) expect(hrefs.has(href), href).toBe(true);
    for (const group of SITE_NAVIGATION_GROUPS) {
      const navigation = within(footer).getByRole("navigation", { name: siteNavigationText(group.label, locale) });
      const groupLinks = within(navigation).getAllByRole("link");
      // 묶음마다 링크는 다섯 개 안쪽이다(목적지 넷 + '전체 보기').
      expect(groupLinks.length, group.id).toBeLessThanOrEqual(5);
      const listed = group.items.filter((item) => item.href !== "/");
      for (const link of groupLinks) {
        const href = link.getAttribute("href");
        if (href === `/sitemap/${group.id}`) continue;
        // 보이는 목적지는 단일 지도의 정본 라벨 그대로다 (표면별 덮어씀 없음).
        const item = listed.find((candidate) => candidate.href === href);
        expect(item, `${group.id} ${href}`).toBeDefined();
        if (item) expect(link.textContent).toBe(siteNavigationText(item.label, locale));
      }
      // 숨긴 목적지가 있으면 그 묶음의 사이트맵으로 가는 '전체 보기'가 있다(목적지는 사이트맵이 모두 보여 준다).
      const shownHrefs = new Set(groupLinks.map((link) => link.getAttribute("href")));
      const hidden = listed.filter((item) => !shownHrefs.has(item.href));
      if (hidden.length > 0) expect(shownHrefs.has(`/sitemap/${group.id}`), group.id).toBe(true);
    }
    // 기술 비교·인프라 문서는 푸터에 늘어놓지 않는다(메뉴 검색·사이트맵에서 닿는다).
    expect([...hrefs].filter((href) => href?.includes("benchmarks") || href === "/about/technology/infrastructure")).toEqual([]);
    expect(footer.textContent ?? "").not.toMatch(/상상에서 첫 장면으로|From an idea to your first scene/u);
    const brand = within(footer).getByRole("link", { name: locale === "ko" ? "ToonStudio 홈" : "ToonStudio home" });
    expect(brand.getAttribute("href")).toBe("/");
    expect(brand.textContent).toBe("ToonStudio");
    for (const link of links) expect(link.textContent?.trim()).not.toBe("");
  });

  it("접근성과 이용 정책 링크는 접기를 열지 않아도 찾을 수 있고 현재 화면을 표시한다", () => {
    render(<MemoryRouter initialEntries={["/accessibility?from=help#contact"]}><SiteFooter /></MemoryRouter>);
    const policy = screen.getByRole("navigation", { name: "이용 정책" });
    expect(policy.closest("details")).toBeNull();
    const accessibility = within(policy).getByRole("link", { name: "접근성" });
    expect(accessibility.getAttribute("href")).toBe("/accessibility");
    expect(accessibility.getAttribute("aria-current")).toBe("page");
    expect(policy.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("사이트맵의 현재 위치는 사이트맵 링크에 표시한다", () => {
    render(<MemoryRouter initialEntries={["/sitemap"]}><SiteFooter /></MemoryRouter>);
    const quick = screen.getByRole("navigation", { name: "도움말과 사이트맵" });
    expect(within(quick).getByRole("link", { name: "사이트맵" }).getAttribute("aria-current")).toBe("page");
    expect(within(quick).getByRole("link", { name: "도움말" }).hasAttribute("aria-current")).toBe(false);
  });

  it("푸터에는 배경 그림·영상 띠가 없고 소개 문장은 한 줄, 시작 링크는 테두리형 보조 행동이다", () => {
    for (const locale of ["ko", "en"] as const) {
      useI18n.getState().setLang(locale);
      const view = render(
        <MemoryRouter>
          <SiteExperienceContext.Provider value={{ mode: "vivid", setMode: () => {} }}>
            <SiteFooter />
          </SiteExperienceContext.Provider>
        </MemoryRouter>,
      );
      const footer = view.getByRole("contentinfo");
      expect(view.queryByTestId("site-footer-ambient-strip")).toBeNull();
      expect(footer.querySelector("video")).toBeNull();
      // 브랜드 마크 말고는 그림이 없다.
      expect([...footer.querySelectorAll("img")].filter((img) => !img.closest(".site-footer__brand"))).toEqual([]);
      expect(footer.querySelector(".site-footer__story")?.textContent).toBe(
        locale === "ko" ? "웹툰과 만화를 브라우저에서 그리는 작업실." : "A studio for drawing webtoons and comics in your browser.",
      );
      expect(footer.textContent ?? "").not.toMatch(/살아나요|come alive|내일의 작품/u);
      if (locale === "en") expect(footer.querySelector(".site-footer__story-band")?.textContent ?? "").not.toMatch(/[가-힣]/u);
      expect(footer.querySelector(".site-footer__create")?.getAttribute("href")).toBe(SITE_NAVIGATION_ITEMS.make.href);
      view.unmount();
    }
    const css = readFileSync("apps/web/src/shared/components/site-footer.css", "utf8");
    const createRule = /\.site-footer \.site-footer__create \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(createRule).toContain("background: transparent");
    expect(createRule).not.toContain("var(--color-accent)");
    expect(css).not.toContain("ambient");
  });
});
