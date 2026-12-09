// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { creatorResourcesRoutes } from "./creator-resources.routes";
import { creatorCreateRoutes } from "./creator-showcase-routes";

import { useI18n } from "@/shared/lib/i18n";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

function HistoryBack() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>테스트 이전 주소</button>;
}

describe("작품 시작 라우트 리다이렉트", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
  });

  it("옛 /make 주소에서 실제 작품 시작 시트를 열고 뒤로 갈 때 별칭을 건너뛴다", async () => {
    const startRoutes = [...creatorResourcesRoutes, ...creatorCreateRoutes]
      .filter(({ path }) => path === "/make" || path === "/create");

    render(
      <MemoryRouter initialEntries={["/before-make", "/make"]} initialIndex={1}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/before-make" element={null} />
            {startRoutes.map(({ id, path, element }) => <Route key={id} path={path} element={element} />)}
          </Routes>
        </Suspense>
        <LocationProbe />
        <HistoryBack />
      </MemoryRouter>,
    );

    const draw = await screen.findByRole<HTMLButtonElement>("button", { name: "그리기" }, { timeout: 15_000 });
    expect(draw.disabled).toBe(false);
    expect(draw.getAttribute("data-create-start-selection")).toBe("draw");
    expect(screen.getByTestId("location").textContent).toBe("/create");

    fireEvent.click(screen.getByRole("button", { name: "테스트 이전 주소" }));
    expect(screen.getByTestId("location").textContent).toBe("/before-make");
  });
});
