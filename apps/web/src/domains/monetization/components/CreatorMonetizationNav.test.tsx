// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { CreatorMonetizationNav } from "./CreatorMonetizationNav";

import { useI18n } from "@/shared/lib/i18n-core";

const initialLang = useI18n.getState().lang;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
});

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="monetization-location">{location.pathname}</output>;
}

describe("CreatorMonetizationNav", () => {
  it("라우터 안에서는 SPA Link로 페이지 새로고침 없이 수익·멤버십 화면을 오간다", () => {
    useI18n.setState({ lang: "ko" });
    render(
      <MemoryRouter initialEntries={["/creator/revenue"]}>
        <LocationProbe />
        <Routes>
          <Route path="/creator/revenue" element={<CreatorMonetizationNav current="/creator/revenue" />} />
          <Route path="/creator/membership" element={<CreatorMonetizationNav current="/creator/membership" />} />
          <Route path="/memberships" element={<CreatorMonetizationNav current="/memberships" />} />
          <Route path="/asset-points" element={<div>포인트 지갑 도착</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const go = (from: string, to: string) => {
      const nav = screen.getByRole("navigation", { name: "수익·멤버십" });
      fireEvent.keyDown(within(nav).getByRole("button", { name: `${from}, 수익·멤버십` }), { key: "Enter" });
      const menu = within(screen.getByRole("menu"));
      expect(menu.getByRole("menuitem", { name: from }).getAttribute("aria-current")).toBe("page");
      expect(menu.getAllByRole("menuitem")).toHaveLength(7);
      const target = menu.getByRole("menuitem", { name: to });
      expect(target.className).toContain("more-menu__item");
      expect(target.getAttribute("aria-current")).toBeNull();
      fireEvent.click(target);
    };
    go("수익·정산", "후원 등급");
    expect(screen.getByTestId("monetization-location").textContent).toBe("/creator/membership");
    go("후원 등급", "내 구독");
    expect(screen.getByTestId("monetization-location").textContent).toBe("/memberships");
    go("내 구독", "포인트 지갑");
    expect(screen.getByTestId("monetization-location").textContent).toBe("/asset-points");
  });

  it("지금 화면 이름이 이름표에 보이고 나머지 화면의 주소를 모두 갖는다", () => {
    useI18n.setState({ lang: "ko" });
    render(<MemoryRouter><CreatorMonetizationNav current="/creator/early-access" /></MemoryRouter>);

    const nav = screen.getByRole("navigation", { name: "수익·멤버십" });
    const trigger = within(nav).getByRole("button", { name: "선공개, 수익·멤버십" });
    expect(trigger.textContent).toBe("선공개");
    fireEvent.keyDown(trigger, { key: "Enter" });
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(new Set(items.map((item) => item.querySelector("img")?.getAttribute("src")).filter(Boolean)).size).toBe(items.length);
    expect(items.map((item) => item.getAttribute("href"))).toEqual([
      "/creator/revenue", "/creator/membership", "/creator/early-access", "/memberships",
      "/market/seller", "/asset-points", "/studio/growth",
    ]);
  });
});
