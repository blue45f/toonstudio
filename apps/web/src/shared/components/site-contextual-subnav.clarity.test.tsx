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

  it("상자 없는 한 줄 밑줄 탭: 현재 표시는 스크롤되는 목록 안 링크의 밑줄이고, 장식 점·폰 세로 쌓기가 없다", () => {
    const css = readFileSync(resolve(__dirname, "./site-contextual-subnav.css"), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    // 테두리·배경 상자를 걷었다: 줄은 아래 구분선(안쪽 그림자 1px) 하나만 가진다.
    expect(css).toMatch(/\.site-contextual-subnav\s*\{[^}]*box-shadow:\s*inset 0 -1px 0 var\(--color-line\)/u);
    expect(css).not.toMatch(/\.site-contextual-subnav\s*\{[^}]*\bborder:/u);
    expect(css).not.toMatch(/\.site-contextual-subnav\s*\{[^}]*\bbackground:/u);
    // 현재 항목 앞 장식 점과 바깥 잉크 막대를 쓰지 않는다. 밑줄은 링크 자신의 ::after라 목록과 함께 스크롤된다.
    expect(css).not.toContain('[aria-current="page"]::before');
    expect(css).not.toContain("site-contextual-subnav__ink");
    expect(css).toMatch(/\.site-contextual-subnav__link\[aria-current="page"\]::after\s*\{[^}]*background:\s*var\(--subnav-accent\)/u);
    // 폰에서도 한 줄: 세로 쌓기·더보기 전체 폭 줄을 두지 않고, 허브 이름은 아이콘만 남긴다(칩을 지우지 않는다).
    expect(css).not.toMatch(/flex-direction:\s*column/u);
    expect(css).toMatch(/\.site-contextual-subnav__ribbon\s*\{[^}]*flex-wrap:\s*nowrap/u);
    expect(css).not.toMatch(/\.site-contextual-subnav__more\s*\{[^}]*width:\s*100%/u);
    expect(css).not.toMatch(/\.site-contextual-subnav__hub-chip\s*\{[^}]*display:\s*none/u);
    // 더보기는 줄을 늘리지 않는 떠 있는 면(불투명 면 + 그림자 하나)으로 열린다.
    expect(css).toMatch(/\.site-contextual-subnav__additional\s*\{[^}]*position:\s*absolute[^}]*background:\s*var\(--color-panel\)[^}]*box-shadow:\s*var\(--elevation-2\)/u);
    // 누름 축소 없음.
    expect(css).not.toMatch(/scale\(0\.9/u);
  });

  it("허브 이름은 한 낱말만 보이고, 더보기는 같은 줄 끝에서 Esc·바깥 누르기로 닫힌다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/collaborate"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "커뮤니티 · 갤러리 · 홍보" });
    expect(nav.style.getPropertyValue("--subnav-hub-pigment")).toContain("--spectrum-pigment-collab");
    expect(nav.querySelector(".site-contextual-subnav__hub-chip")?.getAttribute("data-spectrum-domain")).toBe("collab");
    expect(nav.querySelector(".site-contextual-subnav__hub-title")?.textContent).toBe("커뮤니티");
    const ribbon = nav.querySelector(".site-contextual-subnav__ribbon");
    const more = container.querySelector("details");
    expect(more?.parentElement).toBe(ribbon);
    const summary = more?.querySelector("summary");
    expect(summary?.textContent).toContain("더보기");
    expect(summary?.textContent).toContain("+1");
    if (summary) fireEvent.click(summary);
    expect(more?.open).toBe(true);
    if (summary) fireEvent.keyDown(summary, { key: "Escape" });
    expect(more?.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    if (summary) fireEvent.click(summary);
    expect(more?.open).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(more?.open).toBe(false);
  });

  it("넘치는 줄에서 가려진 현재 항목을 줄 안으로 데려오고 잘린 쪽 끝에만 흐림 표시를 단다", () => {
    const widths = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("site-contextual-subnav__list--primary") ? 600 : 0;
    });
    const clients = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("site-contextual-subnav__list--primary") ? 300 : 0;
    });
    const rects = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const box = this.classList.contains("site-contextual-subnav__list--primary")
        ? { left: 0, right: 300, width: 300 }
        : this.getAttribute("aria-current") === "page" ? { left: 420, right: 500, width: 80 } : { left: 0, right: 0, width: 0 };
      return { ...box, top: 0, bottom: 44, height: 44, x: box.left, y: 0, toJSON: () => box } as DOMRect;
    });
    try {
      const { container } = render(
        <MemoryRouter initialEntries={["/collaborate"]}><SiteContextualSubNav /></MemoryRouter>,
      );
      const list = container.querySelector<HTMLUListElement>(".site-contextual-subnav__list--primary");
      // 현재 항목(420~500)을 300폭 줄 가운데로 맞추되 최대 스크롤(600 - 300 = 300) 안으로 제한한다.
      expect(list?.scrollLeft).toBe(300);
      expect(list?.dataset.fadeStart).toBe("true");
      expect(list?.dataset.fadeEnd).toBe("false");
    } finally {
      widths.mockRestore();
      clients.mockRestore();
      rects.mockRestore();
    }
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
