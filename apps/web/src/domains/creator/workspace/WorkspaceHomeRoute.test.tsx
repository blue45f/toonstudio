// @vitest-environment jsdom
import { act, cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceHomeRoute } from "./WorkspaceHomeRoute";
import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import {
  endGuestSession,
  getGuestIdentity,
  startGuestSession,
} from "@/domains/auth/public/session/guest-session";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  endGuestSession();
});

function renderWithSession(session: SessionContextValue, entry: string) {
  render(
    <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/home"
            element={
              <WorkspaceHomeRoute>
                <h1>Workspace dashboard</h1>
              </WorkspaceHomeRoute>
            }
          />
          <Route path="/" element={<p>Front door</p>} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

const loadingSession: SessionContextValue = {
  data: null,
  ready: false,
  status: "unauthenticated",
  update: async () => null,
};

const visitorSession: SessionContextValue = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

const userSession = {
  data: {
    user: { id: "user-1", name: "테스트", email: "test@example.com" },
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  },
  ready: true,
  status: "authenticated",
  update: async () => null,
} as SessionContextValue;

describe("WorkspaceHomeRoute", () => {
  it("renders the workspace for authenticated creators", () => {
    renderWithSession(userSession, "/home");
    expect(screen.getByRole("heading", { name: "Workspace dashboard" })).toBeTruthy();
  });

  it("shows a friendly gate instead of a silent redirect for visitors", () => {
    renderWithSession(visitorSession, "/home");
    expect(screen.queryByText("Workspace dashboard")).toBeNull();
    expect(screen.queryByText("Front door")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "지금 바로 그릴 수 있어요" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "로그인하기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "로그인 없이 둘러보기" })).toBeTruthy();
  });

  it("makes drawing the one filled primary action and keeps sign-in as an outline button", () => {
    renderWithSession(visitorSession, "/home");
    const gate = screen.getByRole("heading", { name: "지금 바로 그릴 수 있어요" }).closest("section");
    const draw = screen.getByRole("link", { name: "바로 그리기" });
    expect(draw.getAttribute("href")).toBe("/create");
    expect(draw.className).toContain("bg-accent");
    const signIn = screen.getByRole("button", { name: "로그인하기" });
    expect(signIn.className).not.toContain("bg-accent");
    expect(signIn.className).toContain("border-line-strong");
    // 채움 강조는 그리기 하나뿐이다.
    expect(gate?.querySelectorAll(".bg-accent")).toHaveLength(1);
    // 폰에서는 카드가 화면 아래에 붙어 주 행동이 엄지 영역에 온다. 넓은 화면은 가운데.
    expect(gate?.className.split(/\s+/u)).toEqual(expect.arrayContaining(["items-end", "sm:items-center", "min-h-dvh"]));
  });

  it("offers to continue the latest work on this device instead of a new drawing", async () => {
    const { createStudioProject } = await import("../project/project-library-store");
    createStudioProject(window.localStorage, { id: "local-work", title: "골목의 고양이", kind: "webtoon" });
    renderWithSession(visitorSession, "/home");
    const resume = await screen.findByRole("link", { name: "이어서 그리기" });
    expect(resume.getAttribute("href")).toContain("/studio/p/local-work/");
    expect(screen.getByRole("heading", { name: "이 기기에 그리던 작품이 있어요" })).toBeTruthy();
    expect(screen.getByText("골목의 고양이")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "바로 그리기" })).toBeNull();
  });

  it("gives the header-less gate its own exits and no decorative art or kicker", () => {
    renderWithSession(visitorSession, "/home");
    const exits = screen.getByRole("navigation", { name: "다른 곳으로 가기" });
    expect(within(exits).getByRole("link", { name: "홈으로" }).getAttribute("href")).toBe("/");
    expect(within(exits).getByRole("link", { name: "내 작업 열기" }).getAttribute("href")).toBe("/studio");
    // 짧은 글자 링크('홈으로')도 누르는 면이 44×44px 아래로 줄지 않아야 한다.
    for (const link of within(exits).getAllByRole("link")) {
      expect(link.className.split(/\s+/u)).toEqual(expect.arrayContaining(["min-h-11", "min-w-11"]));
    }
    const gate = screen.getByRole("heading", { name: "지금 바로 그릴 수 있어요" }).closest("section");
    expect(gate?.querySelector("img, picture")).toBeNull();
    expect(gate?.textContent).not.toContain("TOONSTUDIO");
  });

  it("lets guests straight into the workspace with a banner", () => {
    startGuestSession();
    expect(getGuestIdentity()).not.toBeNull();
    renderWithSession(visitorSession, "/home");
    expect(screen.getByRole("heading", { name: "Workspace dashboard" })).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("guest entry button starts a guest session and enters the workspace", () => {
    renderWithSession(visitorSession, "/home");
    fireEvent.click(screen.getByRole("button", { name: "로그인 없이 둘러보기" }));
    expect(getGuestIdentity()).not.toBeNull();
    expect(screen.getByRole("heading", { name: "Workspace dashboard" })).toBeTruthy();
  });

  it("guest banner can be dismissed", () => {
    startGuestSession();
    renderWithSession(visitorSession, "/home");
    fireEvent.click(screen.getByRole("button", { name: "안내 닫기" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("opens the authentication modal when clicking the sign-in button on the welcome gate", async () => {
    renderWithSession(visitorSession, "/home");
    // 첫 인증 요청은 실제 모달 청크를 지연 로드하므로 모듈 준비 후 열린 상태를 검증한다.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "로그인하기" }));
      await vi.dynamicImportSettled();
    });
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("opens the authentication modal when clicking the sign-in button in the guest mode banner", async () => {
    startGuestSession();
    renderWithSession(visitorSession, "/home");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "로그인하고 저장하기" }));
      await vi.dynamicImportSettled();
    });
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows a loading state while the session is not ready", () => {
    renderWithSession(loadingSession, "/home");
    expect(screen.getByLabelText("ToonStudio")).toBeTruthy();
    expect(screen.queryByText("Workspace dashboard")).toBeNull();
  });
});
