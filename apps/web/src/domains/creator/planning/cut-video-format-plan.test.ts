import { describe, expect, it } from "vitest";

import { buildCutVideoFormatPlan } from "./cut-video-format-plan";
import { buildCutVideoTimeline, createCutClip } from "./studio-cut-video";

const timeline = buildCutVideoTimeline([
  createCutClip({ id: "a", cutId: "cut-1", labelKo: "첫 컷", durationSec: 3 }),
  createCutClip({ id: "b", cutId: "cut-2", labelKo: "둘째 컷", durationSec: 2 }),
]);

describe("컷 영상 형식 변환 골격", () => {
  it("단가가 없으면 견적을 지어내지 않고 승인 항목을 남긴다", () => {
    const plan = buildCutVideoFormatPlan({ format: "short-form", timeline });
    expect(plan.estimatedCredits).toBeNull();
    expect(plan.totalDurationSec).toBe(5);
    expect(plan.checklist.find((item) => item.id === "approval")?.done).toBe(false);
    expect(plan.summaryKo).toContain("승인 뒤");
  });

  it("단가가 있으면 길이 기준으로 견적을 계산한다", () => {
    const plan = buildCutVideoFormatPlan({
      format: "animatic", timeline, hasCaptions: true, unitCreditPerSecond: 4,
    });
    expect(plan.estimatedCredits).toBe(20);
  });
});
