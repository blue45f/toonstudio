// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteContextualSubNav } from "./site-contextual-subnav";

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

afterEach(cleanup);

describe("맥락 메뉴의 수평 1클릭 리본과 현재 위치 표시", () => {
  it("핵심 형제 탭을 상시 노출 리본으로 즉시 보여 주고 안내·초과 항목을 서랍으로 여닫을 수 있다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/recommend"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "작품 탐색 · 큐레이션" });
    const primaryList = nav.querySelector(".site-contextual-subnav__list--primary");
    expect(primaryList).not.toBeNull();
    expect(Array.from(primaryList?.children ?? []).every((el) => el.tagName === "LI")).toBe(true);
    expect(primaryList?.querySelector('a[href="/calendar"]')).not.toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(nav.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/recommend");
    const disclosure = container.querySelector("details");
    expect(disclosure?.open).toBe(false);
    const summary = disclosure?.querySelector("summary");
    expect(summary).not.toBeNull();
    if (summary) fireEvent.click(summary);
    expect(disclosure?.open).toBe(true);
    expect(screen.getByTestId("site-ux-simplicity-pill").textContent).toContain("이곳에서 할 수 있는 일");
    expect(nav.querySelectorAll("a").length).toBeGreaterThan(4);
    if (summary) fireEvent.click(summary);
    expect(disclosure?.open).toBe(false);
  });

  it.each([
    ["/library", "/library"],
    ["/library?tab=diary", "/library?tab=diary"],
    ["/library?tab=rated", "/library?tab=rated"],
    ["/library?tab=collections", "/library?tab=collections"],
  ])("%s의 쿼리 탭을 현재 위치 하나로 표시한다", (url, href) => {
    const { container } = render(
      <MemoryRouter initialEntries={[url]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const current = container.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe(href);
  });

  it.each([
    ["/publish", "게시 정보 준비", "/publish"],
    ["/studio/publish", "회차 게시", "/studio/publish"],
  ])("%s의 게시 목적과 현재 위치를 상단 가시 리본에 승격해 구분한다", (url, label, href) => {
    const { container } = render(
      <MemoryRouter initialEntries={[url]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const current = container.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    const activeLink = screen.getByRole("link", { name: new RegExp(label, "u") });
    expect(activeLink.getAttribute("href")).toBe(href);
    expect(current[0]?.getAttribute("href")).toBe(href);
  });

  it("모바일 폭에서 가로 스크롤 링크 트랙과 더보기 트리거를 분리된 행으로 배치해 겹침을 원천 차단하고 허브 위치 라벨을 유지한다", () => {
    const css = readFileSync(resolve(__dirname, "./site-contextual-subnav.css"), "utf8");
    expect(css).toContain("min-width: 0;");
    expect(css).toContain("flex-shrink: 0;");
    expect(css).toContain("white-space: nowrap;");
    expect(css).toContain('.site-contextual-subnav__link[aria-current="page"]::before');
    expect(css).not.toMatch(/@media \(max-width: 639px\)[\s\S]*\.site-contextual-subnav__hub-chip\s*\{\s*display:\s*none/u);
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*\.site-contextual-subnav__ribbon\s*\{[\s\S]*flex-direction:\s*column/u);
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*\.site-contextual-subnav__more\s*\{[\s\S]*width:\s*100%/u);
  });

  it("서브내비·스튜디오 라우트·홍보 스튜디오 CSS는 웹킷 블러 페어링·한국어 타이포·단일행 셀렉트·오버스크롤·저모션 계약을 지킨다", () => {
    const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//gu, "");
    const sheets = [
      ["site-contextual-subnav.css", resolve(__dirname, "./site-contextual-subnav.css")],
      ["studio-route.css", resolve(__dirname, "../styles/studio-route.css")],
      ["promo-studio.css", resolve(__dirname, "../../domains/creator/promo/promo-studio.css")],
    ] as const;

    for (const [label, filePath] of sheets) {
      const css = stripComments(readFileSync(filePath, "utf8"));
      const standardBackdrop = (css.match(/(?<![-\w])backdrop-filter\s*:/gu) ?? []).length;
      const webkitBackdrop = (css.match(/-webkit-backdrop-filter\s*:/gu) ?? []).length;
      expect(webkitBackdrop, `${label} -webkit-backdrop-filter 1:1 pairing`).toBe(standardBackdrop);
      expect(css.match(/transition(?:-property)?\s*:\s*[^;]*\ball\b/gu) ?? [], `${label} transition: all`).toEqual([]);
      expect(css, `${label} prefers-reduced-motion`).toContain("@media (prefers-reduced-motion: reduce)");
      expect(css, `${label} word-break: keep-all`).toContain("word-break: keep-all;");
      expect(css, `${label} tabular-nums`).toContain("font-variant-numeric: tabular-nums;");
      expect(css, `${label} overscroll-behavior`).toMatch(/overscroll-behavior(?:-x)?:\s*contain;/u);
    }

    const promoCss = stripComments(readFileSync(resolve(__dirname, "../../domains/creator/promo/promo-studio.css"), "utf8"));
    expect(promoCss).toContain("text-wrap: balance;");
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*appearance:\s*none;/u);
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*-webkit-appearance:\s*none;/u);
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*min-height:\s*44px;/u);
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*white-space:\s*nowrap;/u);
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*text-overflow:\s*ellipsis;/u);
    expect(promoCss).toMatch(/\.promo-studio select:not\(\[multiple\]\):not\(\[size\]\)(?::not\(\[data-select-native\]\))?\s*\{[^}]*background-image:\s*url\(/u);
    expect(promoCss).not.toMatch(/\.promo-studio\s+input:not\(\[type=range\]\),\s*\.promo-studio\s+textarea,\s*\.promo-studio\s+select\s*\{[^}]*\bbackground:/u);

    const studioCss = stripComments(readFileSync(resolve(__dirname, "../styles/studio-route.css"), "utf8"));
    expect(studioCss).toContain("text-wrap: balance;");
    expect(studioCss).toMatch(/\[data-studio-inspector="true"\],\s*\[data-studio-layer-navigator="true"\]\s*\{[^}]*overscroll-behavior:\s*contain;/u);
    expect(studioCss).toMatch(/\[data-studio-asset-sidebar="true"\]\s*\{[^}]*overscroll-behavior:\s*contain;/u);
    expect(studioCss).toMatch(/\[data-studio-asset-detail-pane="true"\]\s*\{[^}]*overscroll-behavior:\s*contain;/u);
  });
});
