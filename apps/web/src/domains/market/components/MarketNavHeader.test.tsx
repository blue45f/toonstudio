// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MarketComparePage } from "../pages/MarketComparePage";

import { MarketCompareToggle } from "./MarketCompareToggle";
import { MarketNavHeader } from "./MarketNavHeader";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("MarketNavHeader", () => {
  it("keeps comparison as a secondary selection tool and marks the exact destination current", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketNavHeader />
        <Routes>
          <Route path="/market/browse" element={<p>탐색 결과</p>} />
          <Route path="/market/compare" element={<h1>비교 목록</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    const compare = screen.getByRole("link", { name: "후보 리소스 비교하기" });
    expect(compare.getAttribute("href")).toBe("/market/compare");
    expect(compare.getAttribute("aria-current")).toBeNull();
    fireEvent.click(compare);
    expect(screen.getByRole("heading", { name: "비교 목록" })).toBeTruthy();
    expect(compare.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "찾아보기" }).getAttribute("aria-current"))
      .toBeNull();
  });

  it("keeps production-fit as an optional selection tool instead of a permanent primary tab", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketNavHeader />
        <Routes>
          <Route path="/market/browse" element={<p>탐색 결과</p>} />
          <Route path="/market/fit" element={<h1>제작 적합성 랩</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    const fit = screen.getByRole("link", { name: "제작 조건으로 맞는 리소스 찾기" });
    expect(fit.getAttribute("href")).toBe("/market/fit");
    fireEvent.click(fit);
    expect(screen.getByRole("heading", { name: "제작 적합성 랩" })).toBeTruthy();
    expect(fit.getAttribute("aria-current")).toBe("page");
  });

  it.each(["/market/fit", "/market/compare"])(
    "keeps the selection tools panel closed on entry to %s (F-B09-2)",
    (route) => {
      render(<MemoryRouter initialEntries={[route]}><MarketNavHeader /></MemoryRouter>);
      const details = screen.getByText("선택 도구").closest("details");
      expect(details).not.toBeNull();
      expect(details?.hasAttribute("open")).toBe(false);
    },
  );

  it.each([
    ["/market/browse", "찾아보기"],
    ["/market/library", "내 소재"],
    ["/market/wishlist", "찜한 소재"],
    // 판매 진입은 판매자 센터 하나만 노출한다 (S1-5). 등록·관리 URL에서도 같은 탭이 현재 위치다.
    ["/market/seller", "판매자 센터"],
    ["/market/manage", "판매자 센터"],
    ["/market/publish", "판매자 센터"],
  ])("marks the current top-level market place for %s", (route, label) => {
    render(<MemoryRouter initialEntries={[route]}><MarketNavHeader /></MemoryRouter>);
    expect(screen.getByRole("link", { name: label }).getAttribute("aria-current"))
      .toBe("page");
  });

  it("sends 찾아보기 to the browse list at /market/browse, not the market home (P-10)", () => {
    render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketNavHeader />
        <Routes>
          <Route path="/market" element={<p>마켓 홈</p>} />
          <Route path="/market/browse" element={<p>탐색 결과</p>} />
        </Routes>
      </MemoryRouter>,
    );

    const browse = screen.getByRole("link", { name: "찾아보기" });
    expect(browse.getAttribute("href")).toBe("/market/browse");
    // 마켓 홈에서는 탐색 계열이라 강조(active)만 되고 현재 위치(current)는 아니다 — 도착지는 목록이다.
    expect(browse.getAttribute("aria-current")).toBeNull();
    expect(browse.className).toContain("bg-accent");
    fireEvent.click(browse);
    expect(screen.getByText("탐색 결과")).toBeTruthy();
    expect(screen.getByRole("link", { name: "찾아보기" }).getAttribute("aria-current"))
      .toBe("page");
  });

  it("keeps the store navigation to four places that all stay visible on narrow screens", () => {
    render(<MemoryRouter initialEntries={["/market/browse"]}><MarketNavHeader /></MemoryRouter>);
    const navigation = screen.getByRole("navigation", { name: "마켓 주요 내비게이션" });
    const places = ["찾아보기", "내 소재", "찜한 소재", "판매자 센터"].map((label) => screen.getByRole("link", { name: label }));
    expect(places[3]?.getAttribute("href")).toBe("/market/seller");
    // 네 장소는 좁은 화면에서 4열 격자로 모두 보인다(가로 스크롤 뒤로 숨지 않는다).
    const row = places[0]?.parentElement;
    expect(row?.className).toContain("grid-cols-4");
    expect(row?.className).not.toContain("overflow-x-auto");
    for (const place of places) expect(place.className).toContain("whitespace-nowrap");
    // 작업군 바로가기는 페이지 본문(공용 선택기)이 맡고 내비게이션에는 두지 않는다.
    expect(navigation.textContent).not.toContain("2D 소재");
    expect(screen.queryByRole("link", { name: "상세 탐색" })).toBeNull();
    expect(screen.queryByRole("link", { name: "소재 비교" })).toBeNull();
  });

  it("carries a real comparison selection through the secondary tool into the manifest table", () => {
    const record = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <Routes>
          <Route path="/market/browse" element={<><MarketNavHeader /><MarketCompareToggle record={record} /></>} />
          <Route path="/market/compare" element={<MarketComparePage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: `${record.name} 비교 목록에 추가` }));
    expect(screen.getByRole("button", { name: `${record.name} 비교 목록에서 제거` })
      .getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("link", { name: "후보 리소스 비교하기" }));
    expect(screen.getByRole("heading", { name: "소재 비교" })).toBeTruthy();
    expect(screen.getByRole("table").textContent).toContain(record.name);
    expect(screen.getByRole("link", { name: "후보 리소스 비교하기" }).getAttribute("aria-current"))
      .toBe("page");
  });
});
