// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { NotFoundPage } from "./NotFoundPage";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderNotFound(initialEntries = ["/missing"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route path="/discover" element={<><p>Discover page</p><LocationProbe /></>} />
        <Route path="*" element={<><NotFoundPage /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("NotFoundPage", () => {
  it("잘못된 경로와 이전 화면 복귀·핵심 5축 링크·검색을 44px 터치 영역과 keep-all로 보여 준다", () => {
    const { container } = renderNotFound(["/missing/episode-99"]);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText("주소가 바뀌었거나 없어진 페이지예요.")).toBeTruthy();
    expect(screen.getByTestId("not-found-path").textContent).toBe("/missing/episode-99");
    expect(container.querySelector("section")?.className).toContain("[word-break:keep-all]");

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/studio",
      "/market",
      "/discover",
      "/community",
      "/learn",
    ]);
    for (const link of links) {
      expect(link.className).toContain("min-h-11");
    }
    const backButton = screen.getByRole("button", { name: "이전 화면으로" });
    expect(backButton.className).toContain("min-h-11");
    expect(screen.getByRole("search")).toBeTruthy();
  });

  it("이전 화면으로 버튼을 누르면 직전 라우트로 돌아간다", () => {
    renderNotFound(["/discover", "/missing"]);
    fireEvent.click(screen.getByRole("button", { name: "이전 화면으로" }));
    expect(screen.getByTestId("location").textContent).toBe("/discover");
  });

  it("놀이용 404 버튼·장식 이미지를 두지 않고 영문 모드에서 한글을 남기지 않는다", () => {
    const { container } = renderNotFound();
    expect(screen.queryByRole("button", { name: /숫자를 툭/ })).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["이전 화면으로", "검색"]);

    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByRole("button", { name: "Go back" })).toBeTruthy();
    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("검색어를 넣으면 전체 새로고침 없이 검색 화면으로 이동한다", () => {
    renderNotFound();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  안개 신호 " } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe(`/search?q=${encodeURIComponent("안개 신호")}`);
  });
});
