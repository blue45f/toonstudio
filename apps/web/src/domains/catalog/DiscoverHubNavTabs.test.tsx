// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";

afterEach(cleanup);

/** 허브 이름표를 열고 나온 항목을 이름으로 찾게 해 준다. */
function openHubs(label: string) {
  const nav = screen.getByTestId("catalog-hub-nav");
  fireEvent.keyDown(within(nav).getByRole("button", { name: label }), { key: "Enter" });
  return (name: string) => screen.getByRole("menuitem", { name });
}

describe("작품 찾기 이름표", () => {
  it("지금 허브 이름 하나만 보이고, 열면 다섯 허브가 나오며 현재 허브에만 aria-current가 붙는다", () => {
    render(<MemoryRouter initialEntries={["/ranking"]}><DiscoverHubNavTabs current="ranking" /></MemoryRouter>);
    const nav = screen.getByTestId("catalog-hub-nav");
    expect(within(nav).getAllByRole("button")).toHaveLength(1);
    expect(nav.querySelectorAll("a")).toHaveLength(0);
    expect(within(nav).getByRole("navigation", { name: "작품 찾기" })).not.toBeNull();
    const trigger = within(nav).getByRole("button", { name: "인기, 작품 찾기" });
    expect(trigger.textContent).toBe("인기");
    fireEvent.keyDown(trigger, { key: "Enter" });
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("href"))).toEqual(["/discover", "/explore", "/ranking", "/calendar", "/search"]);
    const current = items.filter((item) => item.getAttribute("aria-current") === "page");
    expect(current.map((item) => item.getAttribute("href"))).toEqual(["/ranking"]);
  });

  it("현재 탭은 목록 위치를 유지하고 검색으로 옮길 때는 공유 가능한 조건만 전달한다", () => {
    const href = "/explore?q=ink&status=completed&pricing=free&show=80&density=compact&utm_source=test";
    render(<MemoryRouter initialEntries={[href]}><DiscoverHubNavTabs current="explore" /></MemoryRouter>);
    const item = openHubs("장르·조건, 작품 찾기");
    expect(item("장르·조건").getAttribute("href")).toBe(href);
    const search = new URL(item("검색").getAttribute("href")!, "https://example.test");
    expect(search.pathname).toBe("/search");
    expect(Object.fromEntries(search.searchParams)).toEqual({ q: "ink", status: "completed", pricing: "free" });
    expect(item("요일별").getAttribute("href")).toBe("/calendar");
  });

  it("검색에서 장르·조건으로 넘길 때 전체 검색어를 로컬 필터로 오해하지 않는다", () => {
    render(<MemoryRouter initialEntries={["/search?q=ink&status=completed&view=list"]}>
      <DiscoverHubNavTabs current="search" />
    </MemoryRouter>);
    const item = openHubs("검색, 작품 찾기");
    expect(item("장르·조건").getAttribute("href")).toBe("/explore?status=completed");
  });

  it("다른 허브로는 조건 없이 그 허브의 기본 주소로 보낸다", () => {
    render(<MemoryRouter initialEntries={["/calendar?day=fri"]}><DiscoverHubNavTabs current="calendar" /></MemoryRouter>);
    const item = openHubs("요일별, 작품 찾기");
    expect(item("요일별").getAttribute("href")).toBe("/calendar?day=fri");
    expect(item("인기").getAttribute("href")).toBe("/ranking");
    expect(item("발견 홈").getAttribute("href")).toBe("/discover");
  });
});
