import { describe, expect, it } from "vitest";

import { createProductionDemoProject } from "./production-demo";

import { dayCountLabel, deriveTaskTimeline, taskAssigneeNames, taskEpisodeNumber } from "./production-task-glance-model";

const aggregate = createProductionDemoProject();
const base = aggregate.tasks[0]!;
const now = new Date("2026-09-17T12:00:00+09:00");

describe("작업 한눈에 보기 계산", () => {
  it("열린 작업만 마감 순으로 놓고 마감 없는 작업은 맨 뒤에 둔다", () => {
    const { lines, today } = deriveTaskTimeline([
      { ...base, id: "none", status: "ready", dueAt: null },
      { ...base, id: "late", status: "ready", dueAt: "2026-09-15T09:00:00+09:00" },
      { ...base, id: "later", status: "in-progress", dueAt: "2026-09-27T09:00:00+09:00" },
      { ...base, id: "done", status: "done", dueAt: "2026-09-16T09:00:00+09:00" },
      { ...base, id: "soon", status: "ready", dueAt: "2026-09-18T00:00:00+09:00" },
    ], now);
    expect(lines.map((line) => [line.task.id, line.daysLeft, line.tone])).toEqual([
      ["late", -2, "late"],
      ["soon", 1, "soon"],
      ["later", 10, "normal"],
      ["none", null, "normal"],
    ]);
    expect(lines[3]?.bar).toBeNull();
    for (const line of lines) {
      if (!line.bar) continue;
      expect(line.bar.start).toBeGreaterThanOrEqual(0);
      expect(line.bar.start + line.bar.span).toBeLessThanOrEqual(1.0001);
    }
    expect(today).toBeGreaterThan(0);
    expect(today).toBeLessThan(1);
  });

  it("작업이 없어도 오늘을 담은 자를 만든다", () => {
    const empty = deriveTaskTimeline([], now);
    expect(empty.lines).toEqual([]);
    expect(empty.ticks).toHaveLength(3);
    expect(empty.today).toBeGreaterThan(0);
  });

  it("회차 번호와 담당자 이름을 찾고, 없으면 비워 둔다", () => {
    const project = { kind: "project" as const, id: aggregate.projectId, ancestors: [] };
    expect(taskEpisodeNumber(aggregate, { ...base, scope: { kind: "episode", id: "episode-13", ancestors: [] }, title: "콘티" })).toBe(13);
    expect(taskEpisodeNumber(aggregate, { ...base, scope: project, title: "12화 콘티" })).toBe(12);
    expect(taskEpisodeNumber(aggregate, { ...base, scope: project, title: "설정집 정리" })).toBeNull();
    expect(taskAssigneeNames(aggregate, { ...base, assignmentIds: [] })).toEqual([]);
    expect(taskAssigneeNames(aggregate, { ...base, assignmentIds: [aggregate.assignments[0]!.id] })).toHaveLength(1);
  });

  it("남은 날을 짧게 적는다", () => {
    expect([dayCountLabel(3), dayCountLabel(0), dayCountLabel(-2)]).toEqual(["D-3", "D-day", "D+2"]);
  });
});
