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
          <Route path="/team" element={<WorkspaceHomeRoute gate="team"><h1>Team dashboard</h1></WorkspaceHomeRoute>} />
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
      screen.getByRole("heading", { name: "지금 그려요" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "로그인" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "로그인 없이 둘러보기" })).toBeTruthy();
  });

  it("makes drawing the one filled primary action and keeps sign-in as an outline button", () => {
    renderWithSession(visitorSession, "/home");
    const gate = screen.getByRole("heading", { name: "지금 그려요" }).closest("section");
    const draw = screen.getByRole("link", { name: "그리기" });
    expect(draw.getAttribute("href")).toBe("/create");
    expect(draw.className).toContain("bg-accent");
    const signIn = screen.getByRole("button", { name: "로그인" });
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
    // 작품 목록 코드는 관문을 볼 때만 늦게 받으므로 넉넉히 기다린다.
    const resume = await screen.findByRole("link", { name: /^이어서 그리기/u }, { timeout: 10_000 });
    expect(resume.getAttribute("href")).toContain("/studio/p/local-work/");
    expect(screen.getByRole("heading", { name: "그리던 작품" })).toBeTruthy();
    // 이어 그릴 작품 이름은 단추 안에 있다. 새로 그리기 단추는 따로 두지 않는다.
    expect(resume.textContent).toContain("골목의 고양이");
    expect(screen.queryByRole("link", { name: "그리기" })).toBeNull();
  });

  it("gives the header-less gate its own exits, one decorative scene and no guidance paragraphs", () => {
    renderWithSession(visitorSession, "/home");
    const exits = screen.getByRole("navigation", { name: "다른 곳으로 가기" });
    expect(within(exits).getByRole("link", { name: "홈" }).getAttribute("href")).toBe("/");
    expect(within(exits).getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    // 짧은 글자 링크('홈')도 누르는 면이 44×44px 아래로 줄지 않아야 한다.
    for (const link of within(exits).getAllByRole("link")) {
      expect(link.className.split(/\s+/u)).toEqual(expect.arrayContaining(["min-h-11", "min-w-11"]));
    }
    const gate = screen.getByRole("heading", { name: "지금 그려요" }).closest("section");
    // 그림은 장면 한 장이고 화면 읽기에서 건너뛴다. 안내 문단·머리말은 없다.
    expect(gate?.querySelectorAll(".scene-panel")).toHaveLength(1);
    expect(gate?.querySelector(".scene-panel__frame")?.getAttribute("aria-hidden")).toBe("true");
    expect(gate?.querySelectorAll("p")).toHaveLength(0);
    expect(gate?.textContent).not.toContain("TOONSTUDIO");
  });

  it("tells team visitors why they stopped: sign-in is primary and drawing steps back", async () => {
    renderWithSession(visitorSession, "/team");
    const gate = screen.getByRole("heading", { name: "팀은 로그인 후" }).closest("section");
    const signIn = screen.getByRole("button", { name: "로그인" });
    expect(signIn.className).toContain("bg-accent");
    expect(gate?.querySelectorAll(".bg-accent")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "그리기" }).className).not.toContain("bg-accent");
    expect(screen.getByRole("button", { name: "로그인 없이 둘러보기" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(signIn);
      await vi.dynamicImportSettled();
    });
    expect(await screen.findByRole("dialog")).toBeTruthy();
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
      fireEvent.click(screen.getByRole("button", { name: "로그인" }));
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
