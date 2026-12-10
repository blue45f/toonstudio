// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BackToTop } from "./back-to-top";

afterEach(() => {
  cleanup();
});

/**
 * 우하단 플로팅 스태킹 계약 (floating-menu.css · app/styles/sitewide-visual-ux.css 참조):
 *  데스크톱: BackToTop(bottom 4.5rem) → FloatingControls 행(bottom 1rem) — 겹치지 않는다.
 *  모바일: 하단 탭 위 한 열 — ⚙(--site-float-base) → 음성 안내 → BackToTop(--site-float-top-bottom).
 */
describe("BackToTop floating stack contract", () => {
  it("데스크톱에서 FloatingControls 행과 겹치지 않는 위치에 렌더된다", () => {
    render(<BackToTop />);
    const btn = screen.getByRole("button", { hidden: true });
    expect(btn.getAttribute("data-back-to-top")).toBe("true");
    // 이전 bottom-4 (FloatingControls 행과 정확히 겹침) 회귀 방지
    expect(btn.className).not.toContain("bottom-4 ");
    expect(btn.className).toContain("bottom-[4.5rem]");
    expect(btn.className).toContain("ts-float");
    expect(btn.className).toContain("z-[70]");
  });

  it("광장 작업대 화면에서는 떠 있는 열 공용 층(z-40)으로 내려 HUD 팝오버를 덮지 않는다", () => {
    render(<BackToTop />);
    const btn = screen.getByRole("button", { hidden: true });
    const floating = readFileSync(path.resolve(process.cwd(), "apps/web/src/shared/components/FloatingControls.tsx"), "utf8");
    const css = readFileSync(path.resolve(process.cwd(), "apps/web/src/app/styles/sitewide-visual-ux.css"), "utf8");
    // 새 z 값을 만들지 않는다: ⚙ 묶음(FloatingControls)과 같은 층이다.
    expect(floating).toContain("fixed right-4 bottom-4 z-40");
    expect(css).toMatch(/html:has\(\[data-plaza-workbench\]\) \[data-back-to-top="true"\] \{\s*z-index: 40;\s*\}/u);
    expect(btn.matches('[data-back-to-top="true"]')).toBe(true);
  });

  it("모바일에서 하단 탭 위 플로팅 열의 맨 위 칸에 위치한다", () => {
    render(<BackToTop />);
    const btn = screen.getByRole("button", { hidden: true });
    // 이전 8.75rem (토글과 0.25rem 차이로 40px 겹침)·고정 4.5rem(탭 높이와 무관) 회귀 방지
    expect(btn.className).not.toContain("8.75rem");
    expect(btn.className).not.toContain("max-md:bottom-[calc(4.5rem");
    expect(btn.className).toContain("max-md:bottom-[var(--site-float-top-bottom)]");
  });

  it("긴 문서에서 640px 이상 스크롤하면 나타나고 포커스를 최상단으로 옮긴다", async () => {
    render(
      <main>
        <div id="main-content" tabIndex={-1} />
        <BackToTop />
      </main>
    );
    const btn = screen.getByRole("button", { hidden: true });
    expect(btn.className).toContain("opacity-0");

    Object.defineProperty(window, "innerHeight", { value: 812, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", { value: 812 * 5, configurable: true });
    Object.defineProperty(window, "scrollY", { value: 700, configurable: true });
    fireEvent.scroll(window);

    await waitFor(() => expect(btn.className).toContain("opacity-100"));
    expect(btn.getAttribute("tabIndex")).toBe("0");
  });

  it.each([
    ["데스크톱 소개(3.24장)", 900, 3820, 1200],
    ["폰 긴 화면(3.3장)", 812, 3492, 1200],
  ])("내려갈 거리가 화면 3.2장 이상인 문서(%s)에서는 띄운다", async (_label, viewport, documentHeight, scrollY) => {
    render(<BackToTop />);
    const btn = screen.getByRole("button", { hidden: true });
    Object.defineProperty(window, "innerHeight", { value: viewport, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", { value: documentHeight, configurable: true });
    Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
    fireEvent.scroll(window);
    await waitFor(() => expect(btn.className).toContain("opacity-100"));
  });

  it.each([
    ["폰 홈", 812, 3113, 2300],
    ["데스크톱 홈", 900, 3655, 2755],
  ])("내려갈 거리가 화면 3.2장보다 짧은 문서(%s)에서는 끝까지 내려가도 띄우지 않는다", async (_label, viewport, documentHeight, scrollY) => {
    render(<BackToTop />);
    const btn = screen.getByRole("button", { hidden: true });
    Object.defineProperty(window, "innerHeight", { value: viewport, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", { value: documentHeight, configurable: true });
    Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
    fireEvent.scroll(window);
    // 같은 rAF 뒤의 상태를 기다린 다음에도 숨김이어야 한다.
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(btn.className).toContain("opacity-0");
    expect(btn.getAttribute("tabIndex")).toBe("-1");
    expect(btn.getAttribute("aria-hidden")).toBe("true");
  });
});
