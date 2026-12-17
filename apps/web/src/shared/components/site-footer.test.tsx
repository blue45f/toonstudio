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
  it("바닥은 한 줄(약관·개인정보·문의·언어)이고 나머지 안내는 접힌 서비스 정보 안에 있다", () => {
    const view = render(<MemoryRouter><SiteFooter /></MemoryRouter>);
    const disclosure = view.container.querySelector("details");
    expect(disclosure?.open).toBe(false);
    const line = screen.getByRole("navigation", { name: "이용 정책" });
    expect(line.closest("details")).toBeNull();
    expect(within(line).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([["이용약관", "/terms"], ["개인정보처리방침", "/privacy"], ["문의", "/contact"]]);
    expect(screen.getByRole("button", { name: "English" }).closest("details")).toBeNull();
    const quick = screen.getByRole("navigation", { name: "도움말과 사이트맵" });
    expect(quick.closest("details")).toBe(disclosure);
    expect(within(quick).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([["도움말", "/help"], ["앱 설치", "/install"], ["사이트맵", "/sitemap"]]);
    const summary = disclosure?.querySelector("summary");
    if (!summary) throw new Error("서비스 정보 펼치기가 없습니다.");
    expect(summary.textContent).toBe("서비스 정보");
    fireEvent.click(summary);
    expect(disclosure?.open).toBe(true);
    expect(within(screen.getByRole("navigation", { name: "소재 · 리서치 · 배움" })).getByRole("link", { name: "제작 기술" }).getAttribute("href")).toBe("/about/technology");
  });

  it("언어 단추 하나로 한국어와 영어를 오간다", () => {
    render(<MemoryRouter><SiteFooter /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(useI18n.getState().lang).toBe("en");
    const back = screen.getByRole("button", { name: "Korean" });
    expect(back.textContent ?? "").not.toMatch(/[가-힣]/u);
    fireEvent.click(back);
    expect(useI18n.getState().lang).toBe("ko");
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
      "/", "/about/principles", "/about", "/features", "/sitemap", "/help", "/pricing", "/product-tour", "/accessibility", "/terms", "/privacy", "/copyright", "/contact",
      SITE_NAVIGATION_ITEMS.make.href,
      SITE_NAVIGATION_ITEMS.research.href,
      SITE_NAVIGATION_ITEMS.technology.href,
      ...SITE_UTILITY_NAVIGATION.map((item) => item.href),
    ];
    for (const href of expectedDestinations) expect(hrefs.has(href), href).toBe(true);
    for (const group of SITE_NAVIGATION_GROUPS) {
      const navigation = within(footer).getByRole("navigation", { name: siteNavigationText(group.label, locale) });
      const groupLinks = within(navigation).getAllByRole("link");
      expect(groupLinks.length, group.id).toBeLessThanOrEqual(5);
      for (const link of groupLinks) {
        const href = link.getAttribute("href");
        if (href === `/sitemap/${group.id}`) continue;
        const item = group.items.find((candidate) => candidate.href === href);
        expect(item, `${group.id} ${href}`).toBeDefined();
        if (item) expect(link.textContent).toBe(siteNavigationText(item.label, locale));
      }
      const shownHrefs = new Set(groupLinks.map((link) => link.getAttribute("href")));
      const hidden = group.items.filter((item) => !shownHrefs.has(item.href));
      if (hidden.length > 0) expect(shownHrefs.has(`/sitemap/${group.id}`), group.id).toBe(true);
    }
    expect([...hrefs].filter((href) => href?.includes("benchmarks") || href === "/about/technology/infrastructure")).toEqual([]);
    expect(footer.textContent ?? "").not.toMatch(/상상에서 첫 장면으로|From an idea to your first scene/u);
    const brand = within(footer).getByRole("link", { name: locale === "ko" ? "ToonStudio 홈" : "ToonStudio home" });
    expect(brand.getAttribute("href")).toBe("/");
    expect(brand.textContent).toBe("ToonStudio");
    for (const link of links) expect(link.textContent?.trim()).not.toBe("");
  });

  it("약관 화면에서는 바닥 줄의 약관 링크 하나만 현재 화면으로 표시한다", () => {
    render(<MemoryRouter initialEntries={["/terms"]}><SiteFooter /></MemoryRouter>);
    const policy = screen.getByRole("navigation", { name: "이용 정책" });
    expect(policy.closest("details")).toBeNull();
    expect(within(policy).getByRole("link", { name: "이용약관" }).getAttribute("aria-current")).toBe("page");
    expect(policy.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("접근성·저작권 정책은 접힌 서비스 정보 안에서 현재 화면을 표시한다", () => {
    render(<MemoryRouter initialEntries={["/accessibility?from=help#contact"]}><SiteFooter /></MemoryRouter>);
    const rights = screen.getByRole("navigation", { name: "권리와 접근성" });
    expect(rights.closest("details")).not.toBeNull();
    const accessibility = within(rights).getByRole("link", { name: "접근성" });
    expect(accessibility.getAttribute("href")).toBe("/accessibility");
    expect(accessibility.getAttribute("aria-current")).toBe("page");
    expect(within(rights).getByRole("link", { name: "저작권·콘텐츠 안내" }).getAttribute("href")).toBe("/copyright");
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
      expect([...footer.querySelectorAll("img")].filter((img) => !img.closest(".site-footer__brand"))).toEqual([]);
      expect(footer.querySelector(".site-footer__story")?.textContent).toBe(
        locale === "ko"
          ? "한 컷의 영감부터 3D 무대·작화·연재·독자 발견까지 잇는 웹툰 아틀리에."
          : "A webtoon atelier connecting a single panel's spark to 3D staging, drawing, serialization and reader discovery.",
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
