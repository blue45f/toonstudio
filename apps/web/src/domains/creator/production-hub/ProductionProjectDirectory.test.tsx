// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { ProductionProjectDirectory } from "./ProductionProjectDirectory";
import type { ProductionProjectListResponse, ProductionProjectSummary } from "./production-dashboard-api";

import { AuthMenuShell } from "@/domains/auth/public/auth-menu-shell";
import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { subscribeAuthModalRequests } from "@/shared/lib/auth-modal-intent";

const { listProductionProjects } = vi.hoisted(() => ({ listProductionProjects: vi.fn<() => Promise<ProductionProjectListResponse>>() }));
vi.mock("./production-dashboard-api", () => ({ listProductionProjects }));

function actor(id: string): SessionContextValue {
  const data = { user: { id, name: null, email: null, image: null, role: "creator" as const }, token: null };
  return { data, ready: true, status: "authenticated", update: async () => data };
}

function project(projectId: string, title: string): ProductionProjectSummary {
  return {
    projectId, workId: `work-${projectId}`, title, coverImageUrl: null, collaborationModel: "studio-production",
    revision: 1, updatedAt: "2026-11-27T00:00:00Z",
    access: { view: true, comment: false, edit: false, manage: false, owner: false, role: "viewer" },
    healthScore: 0, activeEpisodeCount: 0, readyBufferCount: 0, criticalRiskCount: 0, overdueTaskCount: 0,
    blockedTaskCount: 0, unassignedTaskCount: 0, reviewTaskCount: 0, nextReleaseAt: null,
    forecastFinishAt: null, scheduleConfidencePercent: null,
  };
}

function directory(value: SessionContextValue) {
  return <MemoryRouter><SessionContext.Provider value={value}><ProductionProjectDirectory /></SessionContext.Provider></MemoryRouter>;
}

afterEach(() => {
  cleanup();
  listProductionProjects.mockReset();
});

it("로그인 모달이 열릴 때 프로젝트 디렉터리의 로그인 버튼에 포커스가 있다", () => {
  render(directory({ data: null, ready: true, status: "unauthenticated", update: async () => null }));
  const login = screen.getByRole("button", { name: "로그인" });
  const opened = vi.fn();
  const unsubscribe = subscribeAuthModalRequests((detail) => opened(detail, document.activeElement));
  try {
    fireEvent.click(login);
    expect(opened).toHaveBeenCalledExactlyOnceWith({ mode: "login", source: "production-project-directory" }, login);
  } finally {
    unsubscribe();
  }
});

it("waits for account verification before requesting the directory", async () => {
  const current = actor("account-current");
  listProductionProjects.mockResolvedValue({ projects: [] });
  const { rerender } = render(directory({ ...current, ready: false }));
  expect(screen.getByRole("status").textContent).toBe("현재 계정으로 프로젝트를 찾고 있어요");
  expect(listProductionProjects).not.toHaveBeenCalled();

  rerender(directory(current));
  expect(await screen.findByRole("heading", { name: "이 계정에서 열 수 있는 제작 프로젝트가 없어요" })).toBeTruthy();
  expect(listProductionProjects).toHaveBeenCalledOnce();
});

it("discards the former account response even when it resolves last", async () => {
  const previous = Promise.withResolvers<ProductionProjectListResponse>();
  const current = Promise.withResolvers<ProductionProjectListResponse>();
  listProductionProjects.mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise);

  const { rerender } = render(directory(actor("account-previous")));
  await waitFor(() => expect(listProductionProjects).toHaveBeenCalledTimes(1));
  rerender(directory(actor("account-current")));
  await waitFor(() => expect(listProductionProjects).toHaveBeenCalledTimes(2));

  await act(async () => current.resolve({ projects: [project("current", "현재 계정 프로젝트")] }));
  expect(await screen.findByRole("link", { name: /현재 계정 프로젝트/u })).toBeTruthy();
  await act(async () => previous.resolve({ projects: [project("previous", "이전 계정 프로젝트")] }));
  expect(screen.queryByText("이전 계정 프로젝트")).toBeNull();
  expect(screen.getByRole("link", { name: /현재 계정 프로젝트/u })).toBeTruthy();
});

it("목록에서 연 로그인 창을 닫으면 원래 목록 버튼으로 초점이 돌아온다", async () => {
  const guest: SessionContextValue = { data: null, ready: true, status: "unauthenticated", update: async () => null };
  render(<MemoryRouter><SessionContext.Provider value={guest}>
    <header><AuthMenuShell /></header>
    <ProductionProjectDirectory />
  </SessionContext.Provider></MemoryRouter>);
  const directoryLogin = within(screen.getByRole("heading", { level: 1, name: "제작 프로젝트" }).closest<HTMLElement>("header")!)
    .getByRole("button", { name: "로그인" });
  fireEvent.click(directoryLogin);
  const dialog = await screen.findByRole("dialog", {}, { timeout: 5000 });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(directoryLogin));
});
