import { describe, expect, it } from "vitest";

import { addDaysToIsoDate, planSerializationBuffer } from "./serialization-buffer-planner";

describe("연재 체력·마감 버퍼 플래너 (serialization-buffer-planner)", () => {
  it("2주 이상 비축 버퍼와 안정적 컷 속도·분업 진행 시 green 판정과 정상 연재 안내를 반환한다", () => {
    const plan = planSerializationBuffer({
      seriesTitle: "달빛 공방",
      nextEpisodeNumber: 28,
      cutsPerEpisode: 70,
      currentEpisodeCompletedCuts: 45,
      daysUntilDeadline: 5,
      publishCadenceDays: 7,
      stockpiledCompletedEpisodes: 2.5,
      recentVelocity: [
        { dateIso: "2026-11-18", completedCuts: 16, workHours: 7.5 },
        { dateIso: "2026-11-19", completedCuts: 18, workHours: 8 },
        { dateIso: "2026-11-20", completedCuts: 17, workHours: 7.5 },
      ],
      assistantTasks: [
        {
          id: "a-1",
          memberName: "지은",
          role: "base-color",
          assignedCuts: 70,
          completedCuts: 55,
          expectedFinishDays: 2,
        },
        {
          id: "a-2",
          memberName: "도윤",
          role: "background",
          assignedCuts: 40,
          completedCuts: 32,
          expectedFinishDays: 2.5,
        },
      ],
      referenceDateIso: "2026-11-22",
    });

    expect(plan.alertLevel).toBe("green");
    expect(plan.buffer.stockpiledBufferDays).toBe(17.5);
    expect(plan.buffer.twoWeekHorizonDeficitCuts).toBe(0);
    expect(plan.assistantBottlenecks).toHaveLength(0);
    expect(plan.velocity.fatigueWarning).toBe(false);
    expect(plan.noticeDraft.kind).toBe("none");
    expect(plan.noticeDraft.suggestedResumeDateIso).toBe("2026-11-27");
  });

  it("예비 원고 2주 미달 또는 어시스턴트 병목·과로 징후 시 2주 전 amber 조기 경보와 완충 공지 초안을 생성한다", () => {
    const plan = planSerializationBuffer({
      seriesTitle: "달빛 공방",
      nextEpisodeNumber: 29,
      cutsPerEpisode: 70,
      currentEpisodeCompletedCuts: 30,
      daysUntilDeadline: 6,
      publishCadenceDays: 7,
      stockpiledCompletedEpisodes: 1.2,
      recentVelocity: [
        { dateIso: "2026-11-18", completedCuts: 13, workHours: 10.5 },
        { dateIso: "2026-11-19", completedCuts: 12, workHours: 11 },
        { dateIso: "2026-11-20", completedCuts: 12, workHours: 10.5 },
      ],
      assistantTasks: [
        {
          id: "a-bg",
          memberName: "현우",
          role: "background",
          assignedCuts: 50,
          completedCuts: 18,
          expectedFinishDays: 6.5,
        },
      ],
      referenceDateIso: "2026-11-22",
    });

    expect(plan.alertLevel).toBe("amber");
    expect(plan.buffer.stockpiledBufferDays).toBe(8.4);
    expect(plan.velocity.fatigueWarning).toBe(true);
    expect(plan.assistantBottlenecks.length).toBe(1);
    expect(plan.assistantBottlenecks[0].role).toBe("background");
    expect(plan.noticeDraft.kind).toBe("buffer-pacing");
    expect(plan.noticeDraft.body).toContain("달빛 공방");
    expect(plan.recommendation.recommendedWorkDaysPerWeek).toBe(6);
    expect(plan.recommendation.stageAllocations.length).toBe(6);
  });

  it("마감 지연·예비 비축 고갈·어시스턴트 차단 시 red 경보와 복귀일 포함 1주 휴재 공지 초안을 생성한다", () => {
    const plan = planSerializationBuffer({
      seriesTitle: "별빛 기록관",
      nextEpisodeNumber: 42,
      cutsPerEpisode: 75,
      currentEpisodeCompletedCuts: 15,
      daysUntilDeadline: 3,
      publishCadenceDays: 7,
      stockpiledCompletedEpisodes: 0.2,
      recentVelocity: [
        { dateIso: "2026-11-19", completedCuts: 6, workHours: 11 },
        { dateIso: "2026-11-20", completedCuts: 5, workHours: 12 },
      ],
      assistantTasks: [
        {
          id: "a-line",
          memberName: "서하",
          role: "lineart",
          assignedCuts: 60,
          completedCuts: 12,
          expectedFinishDays: 4,
          blocked: true,
        },
      ],
      referenceDateIso: "2026-11-22",
    });

    expect(plan.alertLevel).toBe("red");
    expect(plan.buffer.stockpiledBufferDays).toBe(1.4);
    expect(plan.buffer.netBufferDaysAfterDeadline).toBeLessThan(3);
    expect(plan.noticeDraft.kind).toBe("short-hiatus");
    expect(plan.noticeDraft.suggestedResumeDateIso).toBe("2026-12-02");
    expect(plan.noticeDraft.title).toContain("42화");
    expect(plan.noticeDraft.body).toContain("2026-12-02");
    expect(plan.recommendation.suggestedEpisodeCutCap).not.toBeNull();
    expect(addDaysToIsoDate("2026-11-22", 10)).toBe("2026-12-02");
    expect(addDaysToIsoDate("invalid-date", 5)).toBeNull();
  });
});
