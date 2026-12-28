import { describe, expect, it } from "vitest";

import { planCadenceEpisodeSchedule, toKstDateKey } from "./episode-cadence-schedule";
import { inferProductionTaskDepartment } from "./role-workflow";
import { episodeScope } from "./scope";

import type { ProductionTask } from "./types";

describe("planCadenceEpisodeSchedule (KST +09:00)", () => {
  it("선택한 연재 요일과 KST 공개 시각을 UTC ISO 시각으로 정확히 바꾼다", () => {
    const plan = planCadenceEpisodeSchedule({
      startDate: "2026-12-28", // 월요일
      releaseTime: "22:00",
      weekdays: [4, 1], // 정렬·중복 제거 검증
      episodeCount: 4,
      startEpisodeNumber: 1,
    });
    expect(plan.createCount).toBe(4);
    expect(plan.skippedCount).toBe(0);
    expect(plan.slots.map((slot) => [
      slot.episodeNumber,
      slot.episodeId,
      slot.releaseDateKst,
      slot.weekday,
      slot.releaseAt,
    ])).toEqual([
      [1, "episode-1", "2026-12-28", 1, "2026-12-28T13:00:00.000Z"],
      [2, "episode-2", "2026-12-31", 4, "2026-12-31T13:00:00.000Z"],
      [3, "episode-3", "2027-01-04", 1, "2027-01-04T13:00:00.000Z"],
      [4, "episode-4", "2027-01-07", 4, "2027-01-07T13:00:00.000Z"],
    ]);
  });

  it("자정 직후 KST 시각(00:30)은 전날 UTC 시각으로 변환한다", () => {
    const plan = planCadenceEpisodeSchedule({
      startDate: "2027-01-01",
      releaseTime: "00:30",
      weekdays: [5], // 금요일
      episodeCount: 1,
      startEpisodeNumber: 10,
      titleTemplate: "외전 {n}화",
    });
    expect(plan.slots[0]).toMatchObject({
      episodeId: "episode-10",
      title: "외전 10화",
      releaseDateKst: "2027-01-01",
      releaseTimeKst: "00:30",
      releaseAt: "2026-12-31T15:30:00.000Z",
    });
    expect(toKstDateKey("2026-12-31T15:30:00.000Z")).toBe("2027-01-01");
  });

  it("기존 회차 ID·화수·같은 KST 날짜는 건너뜀으로 표시한다", () => {
    const plan = planCadenceEpisodeSchedule({
      startDate: "2026-12-28",
      weekdays: [1, 3, 5],
      episodeCount: 4,
      startEpisodeNumber: 5,
      existingEpisodeIds: ["episode-5"],
      existingEpisodeNumbers: [6],
      existingReleaseDates: ["2027-01-01T13:00:00.000Z"],
    });
    expect(plan.slots.map((slot) => [slot.episodeNumber, slot.skipped, slot.skipReason])).toEqual([
      [5, true, "existing-episode"],
      [6, true, "existing-episode"],
      [7, true, "existing-release-date"],
      [8, false, null],
    ]);
    expect(plan.createCount).toBe(1);
    expect(plan.skippedCount).toBe(3);
    expect(plan.createSlots.map((slot) => slot.episodeId)).toEqual(["episode-8"]);
  });

  it("잘못된 요일, 1~52 범위 밖 개수, 존재하지 않는 날짜를 거절한다", () => {
    expect(() => planCadenceEpisodeSchedule({
      startDate: "2026-12-28",
      weekdays: [],
      episodeCount: 1,
      startEpisodeNumber: 1,
    })).toThrow("요일");
    expect(() => planCadenceEpisodeSchedule({
      startDate: "2026-12-28",
      weekdays: [1],
      episodeCount: 53,
      startEpisodeNumber: 1,
    })).toThrow("1~52");
    expect(() => planCadenceEpisodeSchedule({
      startDate: "2026-02-30",
      weekdays: [1],
      episodeCount: 1,
      startEpisodeNumber: 1,
    })).toThrow("날짜");
    expect(() => planCadenceEpisodeSchedule({
      startDate: "2026-12-28",
      releaseTime: "24:00",
      weekdays: [1],
      episodeCount: 1,
      startEpisodeNumber: 1,
    })).toThrow("시각");
  });

  it("웹소설 검수 단계 키를 올바른 부서로 추론한다", () => {
    const baseTask = (processKey: string): ProductionTask => ({
      id: `t-${processKey}`,
      projectId: "p1",
      scope: episodeScope("p1", "episode-1"),
      processKey,
      title: processKey,
      status: "draft",
      assignmentIds: [],
      reviewerAssignmentIds: [],
      inputRevisionRefs: [],
      outputDeliverableIds: [],
      dependencyTaskIds: [],
      dueAt: null,
      estimateHours: null,
      completionCriteria: [],
      sourceAgreementMilestoneId: null,
    });
    expect(inferProductionTaskDepartment(baseTask("manuscript-intake"), [])).toBe("story");
    expect(inferProductionTaskDepartment(baseTask("proofread-polish"), [])).toBe("editorial");
    expect(inferProductionTaskDepartment(baseTask("continuity-check"), [])).toBe("editorial");
    expect(inferProductionTaskDepartment(baseTask("editorial-approval"), [])).toBe("editorial");
  });
});
