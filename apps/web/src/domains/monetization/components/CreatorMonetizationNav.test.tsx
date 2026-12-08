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

    const nav = screen.getByRole("navigation", { name: "창작자 수익·멤버십 내비게이션" });
    expect(within(nav).getByRole("link", { name: "수익·정산 대시보드" }).getAttribute("aria-current")).toBe("page");

    const membershipLink = within(nav).getByRole("link", { name: "창작자 멤버십 설정" });
    expect(membershipLink.className).toContain("min-h-11");
    fireEvent.click(membershipLink);
    expect(screen.getByTestId("monetization-location").textContent).toBe("/creator/membership");
    expect(screen.getByRole("link", { name: "창작자 멤버십 설정" }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(screen.getByRole("link", { name: "내 구독 멤버십" }));
    expect(screen.getByTestId("monetization-location").textContent).toBe("/memberships");
    expect(screen.getByRole("link", { name: "내 구독 멤버십" }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(screen.getByRole("link", { name: "포인트 지갑" }));
    expect(screen.getByTestId("monetization-location").textContent).toBe("/asset-points");
  });

  it("라우터 밖 단독 렌더링에서도 표준 앵커 링크로 안전 폴백한다", () => {
    useI18n.setState({ lang: "ko" });
    render(<CreatorMonetizationNav current="/creator/early-access" />);

    const nav = screen.getByRole("navigation", { name: "창작자 수익·멤버십 내비게이션" });
    expect(within(nav).getByRole("link", { name: "선공개 관리" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "포인트 지갑" }).getAttribute("href")).toBe("/asset-points");
  });
});
