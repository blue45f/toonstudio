// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteContextualSubNav } from "./site-contextual-subnav";

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

afterEach(cleanup);

/** 이름표 단추를 키보드로 열고 나온 항목을 돌려준다. */
function openSwitch(button: HTMLElement) {
  fireEvent.keyDown(button, { key: "Enter" });
  return screen.getAllByRole("menuitem");
}

describe("이웃 화면 이름표 하나", () => {
  it("묶음 이름 하나만 보이고, 열면 이웃 화면이 나오며 현재 화면 하나에만 aria-current가 붙는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/recommend"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const wrapper = container.querySelector('[data-contextual-subnav="discover-hub"]');
    expect(wrapper).not.toBeNull();
    // 줄에 단추는 하나뿐이고, 이웃 링크·설명 글·펼침은 열기 전에는 없다.
    expect(within(wrapper as HTMLElement).getAllByRole("button")).toHaveLength(1);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelector("details")).toBeNull();
    expect(container.textContent).not.toContain("이곳에서 할 수 있는 일");
    // 현재 화면 이름이 단추에 보이고, 묶음의 첫 마디 이름은 nav 이름이 된다.
    expect(screen.getByRole("navigation", { name: "작품 탐색" })).not.toBeNull();
    const button = screen.getByRole("button", { name: "맞춤 추천, 작품 탐색" });
    expect(button.textContent).toBe("맞춤 추천");
    const items = openSwitch(button);
    expect(items).toHaveLength(6);
    expect(screen.getByRole("menuitem", { name: "연재 캘린더" }).getAttribute("href")).toBe("/calendar");
    const current = items.filter((item) => item.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/recommend");
  });

  it("항목을 고르면 이동하고 메뉴는 닫힌다", () => {
    render(
      <MemoryRouter initialEntries={["/recommend"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    openSwitch(screen.getByRole("button", { name: "맞춤 추천, 작품 탐색" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "연재 캘린더" }));
    expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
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
    const button = container.querySelector<HTMLElement>("button");
    if (!button) throw new Error("이름표 단추가 없습니다.");
    const current = openSwitch(button).filter((item) => item.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe(href);
  });

  it.each([
    ["/publish", "게시 정보 준비", "/publish"],
    ["/studio/publish", "회차 게시", "/studio/publish"],
  ])("%s의 게시 목적을 구분해 현재 위치 하나로 표시하고 단추에 그 이름을 보인다", (url, label, href) => {
    const { container } = render(
      <MemoryRouter initialEntries={[url]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const button = container.querySelector<HTMLElement>("button");
    if (!button) throw new Error("이름표 단추가 없습니다.");
    expect(button.textContent).toBe(label);
    const current = openSwitch(button).filter((item) => item.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe(href);
    expect(screen.getByRole("menuitem", { name: label }).getAttribute("href")).toBe(href);
  });

  it("pathnameOverride로 다른 화면의 묶음을 그려도 그 경로의 항목이 현재 위치가 된다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/somewhere"]}><SiteContextualSubNav pathnameOverride="/collaborate" /></MemoryRouter>,
    );
    expect(container.querySelector('[data-contextual-subnav="community-hub"]')).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "커뮤니티" })).not.toBeNull();
    const button = screen.getByRole("button", { name: "구인·의뢰, 커뮤니티" });
    const current = openSwitch(button).filter((item) => item.getAttribute("aria-current") === "page");
    expect(current.map((item) => item.getAttribute("href"))).toEqual(["/collaborate"]);
  });

  it("Esc로 닫으면 초점이 이름표 단추로 돌아온다", async () => {
    render(
      <MemoryRouter initialEntries={["/collaborate"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: "구인·의뢰, 커뮤니티" });
    button.focus();
    openSwitch(button);
    fireEvent.keyDown(screen.getAllByRole("menuitem")[0] as HTMLElement, { key: "Escape" });
    expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("묶음이 없는 경로에서는 아무것도 그리지 않는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/settings"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("3대 창작 여정 그룹(그리기·연재/팀·소재/배움)으로 data-journey-group과 목록 구분을 정렬한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/publish"]}><SiteContextualSubNav /></MemoryRouter>,
    );
    const wrapper = container.querySelector('[data-contextual-subnav="studio-hub"]');
    expect(wrapper?.getAttribute("data-journey-group")).toBe("series-team");
    const button = screen.getByRole("button", { name: "회차 게시, 창작 스튜디오" });
    const items = openSwitch(button);
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      "/create",
      "/studio",
      "/studio/new",
      "/studio/comic",
      "/studio/assets/characters/new",
      "/studio/import",
      "/showcase/promo",
      "/studio/publish",
      "/publish",
    ]);
  });

  it("옛 밑줄 줄·더보기 스타일시트는 남아 있지 않다", () => {
    expect(() => readFileSync(resolve(__dirname, "./site-contextual-subnav.css"), "utf8")).toThrow();
  });

  it("서브내비·스튜디오 라우트·홍보 스튜디오 CSS는 웹킷 블러 페어링·한국어 타이포·단일행 셀렉트·오버스크롤·저모션 계약을 지킨다", () => {
    const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//gu, "");
    const sheets = [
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
