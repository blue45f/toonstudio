// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { NotFoundPage } from "./NotFoundPage";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderNotFound() {
  return render(
    <MemoryRouter initialEntries={["/missing"]}>
      <Routes>
        <Route path="*" element={<><NotFoundPage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("NotFoundPage", () => {
  it("무엇이 없는지 한 줄과 갈 곳(홈·내 작업·검색)만 보여 준다", () => {
    renderNotFound();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText("주소가 바뀌었거나 없어진 페이지예요.")).toBeTruthy();

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/", "/studio"]);
    expect(screen.getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("search")).toBeTruthy();
  });

  it("놀이용 404 버튼·장식 이미지를 두지 않는다", () => {
    const { container } = renderNotFound();
    expect(screen.queryByRole("button", { name: /숫자를 툭/ })).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    // 버튼은 검색 제출 하나뿐이다.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["검색"]);
  });

  it("검색어를 넣으면 전체 새로고침 없이 검색 화면으로 이동한다", () => {
    renderNotFound();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  안개 신호 " } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe(`/search?q=${encodeURIComponent("안개 신호")}`);
  });
});
