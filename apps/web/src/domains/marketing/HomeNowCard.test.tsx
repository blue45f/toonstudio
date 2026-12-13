// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { listProductionProjects } from "@/domains/creator/public/production-projects";
import { useTabManuscriptDetails } from "@/domains/creator/public/manuscript-return";
import { useApp } from "@/shared/lib/store";
import { HomeNowCard } from "./HomeNowCard";

vi.mock("@/domains/creator/public/production-projects", () => ({ listProductionProjects: vi.fn() }));

vi.mock("@/domains/creator/public/manuscript-return", () => ({ useTabManuscriptDetails: vi.fn() }));
const manus = vi.mocked(useTabManuscriptDetails);
const listProjects = vi.mocked(listProductionProjects);
type ProjectList = Awaited<ReturnType<typeof listProductionProjects>>;

function signedIn(id: string, ready = true): SessionContextValue {
  return { data: { user: { id, name: id } }, ready, status: "authenticated", update: async () => null };
}

const guest: SessionContextValue = {
  data: null, ready: true, status: "unauthenticated", update: async () => null,
};

function projects(id: string): ProjectList {
  return { projects: [{
    projectId: id, workId: `work-${id}`, title: `원고 ${id}`, coverImageUrl: null,
    collaborationModel: "solo", revision: 1, updatedAt: "2026-11-27T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 80, activeEpisodeCount: 1, readyBufferCount: 0, criticalRiskCount: 0,
    overdueTaskCount: 0, blockedTaskCount: 0, unassignedTaskCount: 0, reviewTaskCount: 0,
    nextReleaseAt: null, forecastFinishAt: null, scheduleConfidencePercent: null,
  }] };
}

function home(session: SessionContextValue) {
  return (
    <MemoryRouter>
      <SessionContext.Provider value={session}>
        <HomeNowCard />
      </SessionContext.Provider>
    </MemoryRouter>
  );
}

function pendingProjects() {
  let resolve: (value: ProjectList) => void = () => { throw new Error("프로젝트 응답을 초기화하지 못했습니다."); };
  const response = new Promise<ProjectList>((done) => { resolve = done; });
  listProjects.mockReturnValueOnce(response);
  return resolve;
}

beforeEach(() => {
  listProjects.mockReset();
  manus.mockReset().mockReturnValue(null);
  useApp.setState({ userId: null });
});

afterEach(() => {
  cleanup();
  useApp.setState({ userId: null });
});

describe("홈 이어서 하기 줄의 계정 범위", () => {
  it("공개일이 도착해도 먼저 보인 원고의 위치와 초점이 바뀌지 않는다", async () => {
    useApp.setState({ userId: "actor-a" });
    const resolve = pendingProjects();
    const local = { title: "항구 · 7화", href: "/studio/p/harbor/d/7" };
    manus.mockImplementation((owner, ready) => owner === "actor-a" && ready ? local : null);
    const page = render(home(signedIn("actor-a")));
    const resume = screen.getByRole("link", { name: "원고 이어하기" });
    resume.focus();
    expect(resume.textContent).toContain(local.title);
    const data = projects("letter");
    const nextReleaseAt = new Date(Date.now() + 86_400_000).toISOString();
    await act(async () => {
      resolve({ ...data, projects: data.projects.map((project) => ({ ...project, nextReleaseAt })) });
    });
    expect(screen.getByRole("link", { name: "원고 이어하기" })).toBe(resume);
    expect(document.activeElement).toBe(resume);
    expect(resume.getAttribute("href")).toBe(local.href);
    const release = screen.getByRole("link", { name: "일정 확인하기" });
    expect(release.getAttribute("href")).toBe("/production/projects/letter/schedule");
    expect(release.textContent).toContain("원고 letter");
    page.rerender(home(guest));
    expect(screen.queryByText(local.title)).toBeNull();
    expect(screen.queryByText(/원고 letter/u)).toBeNull();
  });

  it("진행 중인 회차와 다른 작품의 공개 일정을 함께 보여 주고 각 작품의 화면으로 보낸다", async () => {
    useApp.setState({ userId: "actor-a" });
    const resolve = pendingProjects();
    const release = projects("night").projects[0]!;
    const nextReleaseAt = new Date(Date.now() + 86_400_000).toISOString();
    render(home(signedIn("actor-a")));
    await act(async () => {
      resolve({ projects: [...projects("harbor").projects, { ...release, activeEpisodeCount: 0, nextReleaseAt }] });
    });
    const work = screen.getByRole("link", { name: "이어서 작업" });
    expect(work.getAttribute("href")).toBe("/production/projects/harbor/episodes");
    const calendar = screen.getByRole("link", { name: "일정 확인하기" });
    expect(calendar.getAttribute("href")).toBe("/production/projects/night/schedule");
    expect(calendar.textContent).toContain("원고 night");
  });

  it("열 원고가 없을 때는 가까운 일정만 한 번 표시한다", async () => {
    useApp.setState({ userId: "actor-a" });
    const resolve = pendingProjects();
    const release = projects("night").projects[0]!;
    const nextReleaseAt = new Date(Date.now() + 86_400_000).toISOString();
    render(home(signedIn("actor-a")));
    await act(async () => {
      resolve({ projects: [{ ...release, activeEpisodeCount: 0, nextReleaseAt }] });
    });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "일정 확인하기" }).getAttribute("href"))
      .toBe("/production/projects/night/schedule");
  });

  it("두 계정이 바로 전환되면 이전 계정의 원고를 바로 지우고 새 계정의 원고만 보여 준다", async () => {
    const resolveFirst = pendingProjects();
    const resolveSecond = pendingProjects();
    useApp.setState({ userId: "actor-a" });
    const page = render(home(signedIn("actor-a")));
    await act(async () => { resolveFirst(projects("actor-a")); });
    expect(screen.getByText(/원고 actor-a/u)).toBeTruthy();
    expect(document.querySelector('[data-now-card="resume"]')).not.toBeNull();

    act(() => {
      useApp.setState({ userId: "actor-b" });
      page.rerender(home(signedIn("actor-b")));
    });
    expect(screen.queryByText(/원고 actor-a/u)).toBeNull();

    await act(async () => { resolveSecond(projects("actor-b")); });
    expect(screen.getByText(/원고 actor-b/u)).toBeTruthy();
    expect(screen.queryByText(/원고 actor-a/u)).toBeNull();
  });

  it("서로 다른 세션·앱 계정과 준비되지 않은 세션에서는 예전 응답을 적용하지 않는다", async () => {
    const resolveFirst = pendingProjects();
    const resolveSecond = pendingProjects();
    useApp.setState({ userId: "actor-a" });
    const page = render(home(signedIn("actor-a")));

    page.rerender(home(signedIn("actor-b")));
    await act(async () => { resolveFirst(projects("actor-a")); });
    expect(screen.queryByText(/원고 actor-a/u)).toBeNull();
    expect(listProjects).toHaveBeenCalledTimes(1);

    page.rerender(home(signedIn("actor-b", false)));
    act(() => { useApp.setState({ userId: "actor-b" }); });
    expect(listProjects).toHaveBeenCalledTimes(1);

    page.rerender(home(signedIn("actor-b")));
    await act(async () => { resolveSecond(projects("actor-b")); });
    expect(listProjects).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/원고 actor-b/u)).toBeTruthy();

    page.rerender(home(guest));
    expect(screen.queryByText(/원고 actor-b/u)).toBeNull();
    expect(document.querySelector("[data-now-card]")).toBeNull();
  });
});
