// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const chunk = { ready: Promise.resolve(), attempts: 0 };

let resolveChunk: () => void;
let rejectChunk: (error: Error) => void;
beforeEach(() => {
  vi.resetModules();
  chunk.attempts = 0;
  chunk.ready = new Promise<void>((resolve, reject) => { resolveChunk = resolve; rejectChunk = reject; });
  vi.doMock("./WorkspaceMenuNavigation", async () => {
    chunk.attempts += 1;
    await chunk.ready;
    return {
      WorkspaceMenuNavigation: ({ activeId }: { readonly activeId?: string }) => (
        <nav data-testid="loaded-workspace-menu" data-active-id={activeId}>새 메뉴</nav>
      ),
    };
  });
});
afterEach(() => { cleanup(); vi.doUnmock("./WorkspaceMenuNavigation"); });

async function sidebar() {
  const { WorkspaceSidebar } = await import("./WorkspaceChrome");
  render(<MemoryRouter><WorkspaceSidebar activeId="studio"><button type="button">원고 열기</button></WorkspaceSidebar></MemoryRouter>);
}

/** 레일 다섯 칸과, 레일 아래 '전체'(모든 기능·도움말·베타 안내로 가는 판)·설정이 그대로 있다. */
function originalLinks() {
  const navigation = screen.getByRole("navigation", { name: "주 메뉴" });
  expect(within(navigation).getAllByRole("link").map(link => link.getAttribute("href")))
    .toEqual(["/home", "/studio", "/production", "/discover", "/community"]);
  expect(navigation.hasAttribute("data-site-mobile-utilities")).toBe(false);
  const support = screen.getByRole("navigation", { name: "전체와 설정" });
  expect(within(support).getByRole("button", { name: "전체" })).toBeTruthy();
  expect(within(support).getByRole("link", { name: "설정" }).getAttribute("href")).toBe("/settings");
}

describe("Workspace 메뉴 구현 지연 경계", () => {
  it("받는 동안 기존 목적지와 본문을 유지하고 준비되면 같은 활성 문맥을 전달한다", async () => {
    await sidebar();
    originalLinks();
    expect(screen.getByRole("button", { name: "원고 열기" })).toBeTruthy();
    await waitFor(() => expect(chunk.attempts).toBe(1));
    await act(async () => resolveChunk());
    const loaded = await screen.findByTestId("loaded-workspace-menu");
    expect(loaded.getAttribute("data-active-id")).toBe("studio");
    expect(chunk.attempts).toBe(1);
  });

  it("선택 메뉴 청크 실패에도 레일·전체·설정 진입을 보존한다", async () => {
    await sidebar();
    originalLinks();
    await waitFor(() => expect(chunk.attempts).toBe(1));
    await act(async () => rejectChunk(new Error("명시적 선택 메뉴 청크 실패")));
    await waitFor(() => expect(chunk.attempts).toBe(1));
    originalLinks();
    expect(screen.queryByTestId("loaded-workspace-menu")).toBeNull();
    expect(document.querySelector('[data-site-mobile-utilities="available"]')).toBeNull();
  });

  it.each([
    ["/settings", "설정"],
    ["/help", "전체"],
    ["/sitemap", "전체"],
  ])("데스크톱 %s에서는 레일 아래 %s만 현재 위치로 강조하고 주 메뉴 다섯 칸은 비운다", async (pathname, current) => {
    const { WorkspaceSidebar } = await import("./WorkspaceChrome");
    render(
      <MemoryRouter initialEntries={[pathname]}>
        <WorkspaceSidebar />
      </MemoryRouter>,
    );
    const supportNav = screen.getByRole("navigation", { name: "전체와 설정" });
    const settings = within(supportNav).getByRole("link", { name: "설정" });
    const all = within(supportNav).getByRole("button", { name: "전체" });
    expect(settings.getAttribute("aria-current")).toBe(current === "설정" ? "page" : null);
    expect(all.getAttribute("aria-current")).toBe(current === "전체" ? "page" : null);
    const primaryNav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(primaryNav.querySelectorAll("[aria-current]")).toHaveLength(0);
  });
});
