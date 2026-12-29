// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { ProductionDayAction } from "./ProductionDayAction";
import { selectProductionDayTasks, useProductionToday } from "./production-day-tasks";
import { ProductionLandingOverview } from "./ProductionLandingOverview";
import { selectSeries } from "./series-status";

function project(overrides: Partial<ProductionProjectSummary>): ProductionProjectSummary {
  return {
    projectId: "project-a",
    workId: "work-a",
    title: "작품 A",
    coverImageUrl: null,
    collaborationModel: "studio-production",
    revision: 1,
    updatedAt: "2026-09-17T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 80,
    activeEpisodeCount: 0,
    readyBufferCount: 0,
    criticalRiskCount: 0,
    overdueTaskCount: 0,
    blockedTaskCount: 0,
    unassignedTaskCount: 0,
    reviewTaskCount: 0,
    nextReleaseAt: null,
    forecastFinishAt: null,
    scheduleConfidencePercent: null,
    ...overrides,
  };
}

const PROJECTS: readonly ProductionProjectSummary[] = [
  project({
    projectId: "project-a",
    title: "작품 A",
    activeEpisodeCount: 3,
    readyBufferCount: 1,
    criticalRiskCount: 2,
    overdueTaskCount: 2,
    blockedTaskCount: 1,
    reviewTaskCount: 2,
    nextReleaseAt: "2026-09-19T12:00:00.000Z",
  }),
  project({
    projectId: "project-b",
    workId: "work-b",
    title: "작품 B",
    activeEpisodeCount: 2,
    readyBufferCount: 0,
    overdueTaskCount: 0,
    blockedTaskCount: 4,
    reviewTaskCount: 1,
    nextReleaseAt: "2026-09-25T12:00:00.000Z",
  }),
];

const TASK: ProductionPersonalInboxItem = {
  bucket: "dueToday",
  projectId: "project-a",
  projectTitle: "작품 A",
  taskId: "task-1",
  taskTitle: "18화 선화 마무리",
  processKey: "line-art",
  status: "in-progress",
  dueAt: "2026-09-17T09:00:00.000Z",
  estimateHours: 6,
  episodeId: "episode-18",
};
const INBOX = [TASK];
const TODAY = new Date("2026-09-17T00:00:00Z");

function CurrentTask() {
  const today = useProductionToday();
  const { next } = selectProductionDayTasks(PROJECTS, INBOX, today);
  return <ProductionDayAction item={next} today={today} />;
}

describe("ProductionLandingOverview", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("종합 점수가 높아도 막힘·기한 초과·경고가 있는 작품은 확인 필요로 한 번만 센다", () => {
    const all = [...PROJECTS,
      project({ projectId: "c", criticalRiskCount: 2 }),
      project({ projectId: "d", overdueTaskCount: 1 }),
      project({ projectId: "e", healthScore: 63, unassignedTaskCount: 3 }),
      project({ projectId: "f", healthScore: 64 }),
    ];
    const risk = selectSeries(all, "risk");
    const healthy = selectSeries(all, "healthy");
    expect(risk.attentionCount).toBe(5);
    expect(risk.projectIds).toEqual(new Set(["project-a", "project-b", "c", "d", "e"]));
    expect(risk.unassigned).toBe(3);
    expect(healthy.projectIds).toEqual(new Set(["f"]));
    expect(healthy.unassigned).toBe(0);
    expect(selectSeries([], "all").visible).toHaveLength(0);
  });

  it("진행 현황을 단계별 합산과 가장 가까운 다음 공개로 보여 준다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-19T11:59:59Z"));
    render(<MemoryRouter><ProductionLandingOverview projects={PROJECTS} inboxItems={INBOX} /></MemoryRouter>);
    expect(screen.getByText("오늘의 제작 현황")).toBeTruthy();
    expect(screen.getByText("작품 2개")).toBeTruthy();
    expect(screen.getByText(/만드는 중 5개/u)).toBeTruthy();
    expect(screen.getByText(/검수 대기 3건/u)).toBeTruthy();
    expect(screen.getByText(/게시 준비 1회/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /다음 공개 작품 A/u }).getAttribute("href"))
      .toBe("/production/projects/project-a/schedule");
    expect(screen.getByText("21:00 KST")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.getByRole("link", { name: /다음 공개 작품 B/u }).getAttribute("href"))
      .toBe("/production/projects/project-b/schedule");
    expect(screen.queryByRole("link", { name: /다음 공개 작품 A/u })).toBeNull();
  });

  it("오늘 그릴 일은 한 번만 보이고 배정 내용과 작품 캔버스를 따로 연다", () => {
    const tasks: ProductionPersonalInboxItem[] = [
      { ...TASK, taskId: "later", dueAt: "2026-09-19", bucket: "ready", status: "ready" },
      TASK,
      { ...TASK, bucket: "inProgress" },
    ];
    const { next, remaining } = selectProductionDayTasks([project({ workId: "work/A ?" })], tasks, TODAY);
    expect(remaining.map((item) => item.taskId)).toEqual(["later"]);
    expect(tasks.map((item) => item.taskId)).toEqual(["later", "task-1", "task-1"]);
    render(<MemoryRouter>
      <ProductionDayAction item={next} today={TODAY} />
      <ProductionLandingOverview projects={PROJECTS} inboxItems={tasks} />
    </MemoryRouter>);
    expect(screen.getAllByText("18화 선화 마무리")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /18화 선화 마무리/u }).getAttribute("href"))
      .toBe("/production/projects/project-a/production?task=task-1");
    expect(screen.getByRole("link", { name: /캔버스 열기/u }).getAttribute("href"))
      .toBe("/studio/work/work%2FA%20%3F/canvas");
    expect(screen.getByText(/오늘 마감.*18:00 KST/u)).toBeTruthy();
    expect(screen.getByRole("listitem", { name: "선화 2건" })).toBeTruthy();
  });

  it("서버의 오늘 분류가 오래돼도 한국 날짜와 실제 마감 시각으로 다음 작업을 다시 고른다", () => {
    const tasks: ProductionPersonalInboxItem[] = [
      { ...TASK, taskId: "past", dueAt: "2026-09-16" },
      { ...TASK, taskId: "late-day", bucket: "inProgress", dueAt: "2026-09-17T14:00:00Z" },
      { ...TASK, taskId: "tomorrow", bucket: "inProgress", dueAt: "2026-09-17T15:00:00Z" },
      { ...TASK, bucket: "inProgress" },
    ];
    expect(selectProductionDayTasks(PROJECTS, tasks, TODAY).next?.taskId).toBe("task-1");
    expect(selectProductionDayTasks(PROJECTS, tasks, new Date("2026-09-17T15:00:00Z")).next?.taskId).toBe("tomorrow");
  });

  it("작품이 없거나 작업이 끝났으면 추천을 만들지 않는다", () => {
    const finished = ["approved", "done", "cancelled", "out-of-scope"].map((status) => ({ ...TASK, status }));
    for (const { next, remaining } of [
      selectProductionDayTasks([], INBOX, TODAY),
      selectProductionDayTasks(PROJECTS, [], TODAY),
      selectProductionDayTasks(PROJECTS, finished, TODAY),
    ]) {
      expect(next).toBeNull();
      expect(remaining).toEqual([]);
    }
    const { container } = render(<MemoryRouter><ProductionDayAction item={null} today={TODAY} /></MemoryRouter>);
    expect(container.firstChild).toBeNull();
  });

  it("편집할 수 없는 작업과 선행 작업 대기는 목록에만 두고 보이지 않는 작품은 제외한다", () => {
    const reader = project({ projectId: "reader",
      access: { view: true, comment: false, edit: false, manage: false, owner: false, role: "viewer" },
    });
    const hidden = project({ projectId: "hidden",
      access: { view: false, comment: false, edit: false, manage: false, owner: false, role: null },
    });
    const { next, remaining } = selectProductionDayTasks([...PROJECTS, reader, hidden], [
      { ...TASK, projectId: "hidden" },
      { ...TASK, projectId: "reader" },
      TASK,
      { ...TASK, bucket: "waitingInput" },
      { ...TASK, taskId: "blocked", status: "blocked" },
      { ...TASK, taskId: "paused", status: "paused" },
    ], TODAY);
    expect(next).toBeNull();
    expect(remaining.map((item) => [item.projectId, item.bucket])).toEqual([
      ["reader", "dueToday"], ["project-a", "waitingInput"], ["project-a", "dueToday"], ["project-a", "dueToday"],
    ]);
  });

  it("진행 중인 일은 마감이 없어도 열고, 잘못된 날짜를 오늘로 표시하지 않는다", () => {
    const { next } = selectProductionDayTasks(PROJECTS, [{
      ...TASK, dueAt: "2026-02-30", processKey: "rights-preflight", episodeId: null,
    }], TODAY);
    render(<MemoryRouter><ProductionDayAction item={next} today={TODAY} /></MemoryRouter>);
    expect(screen.getByText("마감 미정")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /작업 열기/u }).getAttribute("href"))
      .toBe("/production/projects/project-a/production?task=task-1");
  });

  it("페이지를 열어 둔 동안 한국 시각 자정에 오늘 마감이 지난 마감으로 바뀐다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-17T14:59:59Z"));
    render(<MemoryRouter><CurrentTask /></MemoryRouter>);
    expect(screen.getByText(/오늘 마감/u)).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.getByText(/마감 지남/u)).toBeTruthy();
    expect(screen.queryByText(/오늘 마감/u)).toBeNull();
  });

  it("막힌 지점은 합산과 가장 막힌 작품의 막힘 필터 링크를 보여 준다", () => {
    render(<MemoryRouter><ProductionLandingOverview projects={PROJECTS} inboxItems={INBOX} /></MemoryRouter>);
    expect(screen.getByText("막힌 작업 5건 · 기한 초과 2건")).toBeTruthy();
    expect(screen.getByText(/위험 신호 2건/u)).toBeTruthy();
    expect(screen.getByText(/작품 B에 가장 많아요/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /막힌 작업 보기/u }).getAttribute("href"))
      .toBe("/production/projects/project-b/production?boardFocus=blocked");
  });

  it("기한 초과와 막힘을 구분하고 잘못된 공개일은 일정 링크에서 제외한다", () => {
    const late = project({ projectId: "late/id", title: "지난 마감", overdueTaskCount: 3, nextReleaseAt: "unknown" });
    render(<MemoryRouter><ProductionLandingOverview projects={[late]} inboxItems={[]} /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: /막힌 작업 보기/u })).toBeNull();
    expect(screen.getByRole("link", { name: /지난 마감 기한 지난 작업 보기/u }).getAttribute("href"))
      .toBe("/production/projects/late%2Fid/production?boardFocus=overdue");
    expect(screen.getByText("다음 공개 일정이 없어요")).toBeTruthy();
  });

  it("개인 작업함이 비어도 팀에서 확인할 일은 남아 있음을 알린다", () => {
    render(<MemoryRouter><ProductionLandingOverview projects={PROJECTS} inboxItems={[]} /></MemoryRouter>);
    expect(screen.getByText("나에게 배정된 일이 없어요")).toBeTruthy();
    expect(screen.getByText("팀에서 확인할 일이 남아 있어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "작품 A 위험 신호 보기" }).getAttribute("href"))
      .toBe("/production/projects/project-a/control");
  });

  it("점수만 낮은 작품도 확인 필요 필터와 같은 안내로 연결한다", () => {
    render(<MemoryRouter><ProductionLandingOverview projects={[project({ healthScore: 50 })]} inboxItems={[]} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /진행 점수 50점/u }).getAttribute("href"))
      .toBe("/production/projects/project-a/overview");
    expect(screen.queryByText("막힌 작업이 없어요")).toBeNull();
  });

  it("막힌 작업이 없으면 막힘 없음 상태를 보여 준다", () => {
    const calm = [project({ projectId: "project-c", title: "작품 C", activeEpisodeCount: 1 })];
    render(<MemoryRouter><ProductionLandingOverview projects={calm} inboxItems={[]} /></MemoryRouter>);
    expect(screen.getByText("막힌 작업이 없어요")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /막힌 작업 보기/u })).toBeNull();
  });
});
