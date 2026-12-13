// @vitest-environment jsdom

import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { UNDERLINE_INK_CLASS, underlineTabTriggerClass } from "@/shared/components/ui/segmented-underline-style";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";

afterEach(cleanup);

describe("작품 찾기 탭", () => {
  it("현재 탭은 목록 위치를 유지하고 검색으로 옮길 때는 공유 가능한 조건만 전달한다", () => {
    const href = "/explore?q=ink&status=completed&pricing=free&show=80&density=compact&utm_source=test";
    render(<MemoryRouter initialEntries={[href]}><DiscoverHubNavTabs current="explore" /></MemoryRouter>);
    const nav = within(screen.getByTestId("catalog-hub-nav"));
    expect(nav.getByRole("link", { name: "장르·조건" }).getAttribute("href")).toBe(href);
    const search = new URL(nav.getByRole("link", { name: "검색" }).getAttribute("href")!, "https://example.test");
    expect(search.pathname).toBe("/search");
    expect(Object.fromEntries(search.searchParams)).toEqual({ q: "ink", status: "completed", pricing: "free" });
    expect(nav.getByRole("link", { name: "요일별" }).getAttribute("href")).toBe("/calendar");
  });

  it("검색에서 장르·조건으로 넘길 때 전체 검색어를 로컬 필터로 오해하지 않는다", () => {
    render(<MemoryRouter initialEntries={["/search?q=ink&status=completed&view=list"]}>
      <DiscoverHubNavTabs current="search" />
    </MemoryRouter>);
    expect(screen.getByRole("link", { name: "장르·조건" }).getAttribute("href")).toBe("/explore?status=completed");
  });

  it("현재 위치를 공용 밑줄 탭과 같은 모양의 밑줄 하나로 보인다", () => {
    render(<MemoryRouter><DiscoverHubNavTabs current="ranking" /></MemoryRouter>);
    const nav = screen.getByTestId("catalog-hub-nav");
    const current = nav.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
    expect(current?.getAttribute("href")).toBe("/ranking");
    expect(current?.className).toBe(underlineTabTriggerClass(true));
    // 상자 채움(accent-soft·테두리 상자) 대신 밑줄 하나로 현재 위치를 보인다.
    expect(nav.innerHTML).not.toMatch(/bg-accent-soft|border-accent\/35|grid-cols-5/u);
    const ink = current?.querySelector('[data-slot="tabs-indicator"]');
    expect(nav.querySelectorAll('[data-slot="tabs-indicator"]')).toHaveLength(1);
    expect(ink?.getAttribute("aria-hidden")).toBe("true");
    expect(ink?.className).toBe(UNDERLINE_INK_CLASS);
  });
});
