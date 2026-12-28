// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCompareShelf } from "./MarketCompareShelf";
import { MarketCompareToggle } from "./MarketCompareToggle";
import { MarketHomePresets } from "./MarketHomePresets";
import { MarketHomeSearch } from "./MarketHomeSearch";
import { MarketMaterialPreview } from "./MarketMaterialPreview";
import { MarketViewToggle } from "./MarketViewToggle";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { useI18n } from "@/shared/lib/i18n";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="테스트 경로">{location.pathname}{location.search}</output>;
}
beforeEach(() => { localStorage.clear(); useI18n.getState().setLang("ko"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); useI18n.getState().setLang("ko"); });

describe("market experience controls", () => {
  it("가려진 분류에 초점을 옮기면 분류 영역만 이동하고 선택과 창 위치는 보존한다", () => {
    const onSelect = vi.fn();
    render(<MemoryRouter><MarketHomePresets activeId="all" onSelect={onSelect} allButtonRef={null} /></MemoryRouter>);
    const group = screen.getByRole("group", { name: "소재 프리셋 선택" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(6);
    const first = buttons[0];
    const last = buttons[5];
    if (!first || !last) throw new Error("여섯 분류 버튼이 필요합니다.");
    const scrollBy = vi.fn();
    Object.defineProperty(group, "scrollBy", { configurable: true, value: scrollBy });
    Object.defineProperty(group, "scrollWidth", { configurable: true, value: 420 });
    Object.defineProperty(group, "clientWidth", { configurable: true, value: 300 });
    vi.spyOn(group, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 44));
    vi.spyOn(last, "getBoundingClientRect").mockReturnValue(new DOMRect(280, 0, 80, 44));
    vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(-20, 0, 80, 44));
    const scrollWindow = vi.spyOn(window, "scrollBy");
    const initialWindowY = window.scrollY;
    last.focus();
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 64, behavior: "instant" });
    first.focus();
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -24, behavior: "instant" });
    expect(onSelect).not.toHaveBeenCalled();
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(scrollWindow).not.toHaveBeenCalled();
    expect(window.scrollY).toBe(initialWindowY);
  });

  it("encodes a home search and keeps it inside the market", () => {
    render(<MemoryRouter initialEntries={["/market"]}><MarketHomeSearch /><LocationProbe /></MemoryRouter>);
    fireEvent.change(screen.getByRole("searchbox", { name: "찾고 싶은 소재" }), { target: { value: "  한옥 & 잉크  " } });
    fireEvent.submit(screen.getByRole("search", { name: "소재 마켓 통합 검색" }));
    expect(screen.getByLabelText("테스트 경로").textContent).toBe(`/market/browse?${new URLSearchParams({ q: "한옥 & 잉크" })}`);
  });

  it("carries active commercial-only filter into browse search navigation and suggestion links", () => {
    render(<MemoryRouter initialEntries={["/market?rights=commercial"]}><MarketHomeSearch /><LocationProbe /></MemoryRouter>);
    const input = screen.getByRole("searchbox", { name: "찾고 싶은 소재" });
    fireEvent.focus(input);
    expect(screen.getByRole("link", { name: "학교 배경" }).getAttribute("href"))
      .toBe(`/market/browse?${new URLSearchParams({ q: "학교 배경", commercial: "true" })}`);

    fireEvent.change(input, { target: { value: "G펜" } });
    fireEvent.submit(screen.getByRole("search", { name: "소재 마켓 통합 검색" }));
    expect(screen.getByLabelText("테스트 경로").textContent)
      .toBe(`/market/browse?${new URLSearchParams({ q: "G펜", commercial: "true" })}`);
  });

  it("does not submit intermediate Korean composition", () => {
    render(<MemoryRouter initialEntries={["/market"]}><MarketHomeSearch /><LocationProbe /></MemoryRouter>);
    const input = screen.getByRole("searchbox", { name: "찾고 싶은 소재" });
    expect(screen.queryByRole("button", { name: "검색" })).toBeNull();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "잉" } });
    fireEvent.submit(screen.getByRole("search", { name: "소재 마켓 통합 검색" }));
    expect(screen.getByLabelText("테스트 경로").textContent).toBe("/market");
    fireEvent.compositionEnd(input);
    fireEvent.change(input, { target: { value: "잉크" } });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    expect(screen.getByLabelText("테스트 경로").textContent).toContain("/market/browse?");
  });

  it("provides authored English labels and a pressed state for layout controls", () => {
    useI18n.getState().setLang("en");
    const onChange = vi.fn();
    render(<MarketViewToggle value="grid" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Grid view" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(onChange).toHaveBeenCalledWith("list");
  });

  it("shows and removes actual comparison selections without granting ownership", () => {
    const record = CREATOR_MARKETPLACE_STARTER_RECORDS[0];
    if (!record) throw new Error("Expected a starter material fixture");
    render(<MemoryRouter><MarketCompareToggle record={record} /><MarketCompareShelf /></MemoryRouter>);
    expect(screen.queryByRole("region", { name: "선택한 비교 후보" })).toBeNull();
    const addButton = screen.getByRole("button", { name: `비교하기 · ${record.name} 비교 목록에 추가` });
    expect(addButton.className).toContain("min-h-11");
    fireEvent.click(addButton);
    expect(screen.getByRole("button", { name: `비교 중 · ${record.name} 비교 목록에서 제거` })).toBeTruthy();
    expect(screen.getByRole("region", { name: "선택한 비교 후보" }).textContent).toContain("1/4");
    expect(screen.getByRole("link", { name: "선택한 소재 비교하기" }).getAttribute("href")).toBe("/market/compare");
    fireEvent.click(screen.getByRole("button", { name: `비교 후보 ${record.name} 제외` }));
    expect(screen.queryByRole("region", { name: "선택한 비교 후보" })).toBeNull();
    expect(screen.getByRole("button", { name: `비교하기 · ${record.name} 비교 목록에 추가` })).toBeTruthy();
  });

  it("reports invalid programmatic input instead of navigating silently", () => {
    render(<MemoryRouter initialEntries={["/market"]}><MarketHomeSearch /><LocationProbe /></MemoryRouter>);
    const input = screen.getByRole("searchbox", { name: "찾고 싶은 소재" });
    const maximum = Number(input.getAttribute("maxlength"));
    fireEvent.change(input, { target: { value: "a".repeat(maximum + 1) } });
    fireEvent.submit(screen.getByRole("search", { name: "소재 마켓 통합 검색" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("테스트 경로").textContent).toBe("/market");
  });

  it("switches Interactive Material Swatch Desk lenses with panel cross-wipe, swatch selection, and pointer tilt", () => {
    const { container } = render(<MemoryRouter><MarketMaterialPreview /></MemoryRouter>);
    expect(container.textContent).not.toContain("THE ARTIST'S MATERIAL DESK");

    const lensGroup = screen.getByRole("group", { name: "작업에 필요한 재료 선택" });
    const colorLens = within(lensGroup).getByRole("button", { name: "색과 분위기" });
    expect(colorLens.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector(".market-material-layer--wipe")).toBeNull();

    fireEvent.click(colorLens);
    expect(colorLens.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".market-material-layer--wipe")).toBeTruthy();
    expect(screen.getByRole("link", { name: "팔레트 탐색" }).getAttribute("href")).toBe("/market/browse?kind=palette");

    const swatchGroup = screen.getByRole("group", { name: "세부 견본 선택" });
    const midnightSwatch = within(swatchGroup).getByRole("button", { name: "심야 골목 네온" });
    fireEvent.click(midnightSwatch);
    expect(midnightSwatch.getAttribute("aria-pressed")).toBe("true");

    const desk = container.querySelector("figure.ink-stage-tilt") as HTMLElement;
    vi.spyOn(desk, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
    fireEvent.pointerMove(desk, { clientX: 300, clientY: 75 });
    expect(desk.style.getPropertyValue("--tilt-ry")).not.toBe("0deg");
    fireEvent.pointerLeave(desk);
    expect(desk.style.getPropertyValue("--tilt-rx")).toBe("0deg");
    expect(desk.style.getPropertyValue("--tilt-ry")).toBe("0deg");
  });
});
