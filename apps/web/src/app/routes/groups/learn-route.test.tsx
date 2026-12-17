// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { creatorRoutes } from "./creator.routes";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("학습 라우트의 지연 로딩", () => {
  it("실제 와일드카드 라우트에서 연출 화면을 빵부스러기 없이 표시한다", async () => {
    const route = creatorRoutes.find((item) => item.path === "/learn/*");
    if (!route) throw new Error("학습 라우트가 등록되어야 한다.");
    render(
      <MemoryRouter initialEntries={["/learn/direction"]}>
        <Suspense fallback={<p>불러오는 중</p>}>{route.element}</Suspense>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: "눈으로 익히는 컷 연출" }, { timeout: 15_000 })).toBeTruthy();
    // 보이는 빵부스러기(홈 > 웹툰 배우기 > …)는 없다. 위치는 머리 메뉴와 이웃 이름표가 맡는다.
    expect(screen.queryByRole("navigation", { name: "현재 위치" })).toBeNull();
    expect(screen.queryByText("불러오는 중")).toBeNull();
  });
});
