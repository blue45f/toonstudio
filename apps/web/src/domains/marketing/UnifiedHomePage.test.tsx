// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { UnifiedHomePage } from "./UnifiedHomePage";

vi.mock("@/domains/creator-resources/public/creator-home-page", () => ({
  CreatorHomePage: () => <div>사이트 홈</div>,
}));

afterEach(() => cleanup());

function renderHome(value: SessionContextValue) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <SessionContext.Provider value={value}>
        <Routes>
          <Route path="/" element={<UnifiedHomePage />} />
          <Route path="/home" element={<div>내 홈 페이지</div>} />
        </Routes>
      </SessionContext.Provider>
    </MemoryRouter>,
  );
}

describe("통합 홈(/)의 로그인 동선", () => {
  it("로그인 상태에서도 /home으로 강제 이동하지 않고 사이트 홈을 보여 준다", () => {
    renderHome({ data: { user: { name: "연우" } }, ready: true, status: "authenticated", update: async () => null });
    expect(screen.getByText("사이트 홈")).toBeTruthy();
    expect(screen.queryByText("내 홈 페이지")).toBeNull();
  });

  it("게스트에게도 같은 사이트 홈을 보여 준다", () => {
    renderHome({ data: null, ready: true, status: "unauthenticated", update: async () => null });
    expect(screen.getByText("사이트 홈")).toBeTruthy();
  });

  it("세션 확인 전(ready=false)에도 비로그인 첫 방문자를 스켈레톤으로 차단하지 않고 사이트 홈을 즉시 렌더한다", () => {
    const { container } = renderHome({ data: null, ready: false, status: "unauthenticated", update: async () => null });
    expect(screen.getByText("사이트 홈")).toBeTruthy();
    expect(container.querySelector("[data-route-silhouette='site-home']")).toBeNull();
  });
});
