import { describe, expect, it } from "vitest";

import {
  appendCutClips,
  buildCutVideoConversionPlan,
  buildCutVideoTimeline,
  createCutClip,
  cutClipStartTimes,
  moveCutClip,
  planCutFrameExtraction,
  splitCutClip,
} from "./studio-cut-video";

const clip = (id: string, durationSec: number) =>
  createCutClip({ id, cutId: `cut-${id}`, labelKo: `컷 ${id}`, durationSec });

describe("컷 영상 타임라인", () => {
  it("총 길이와 시작 시각을 계산한다", () => {
    const timeline = buildCutVideoTimeline([clip("a", 2), clip("b", 3.5)]);
    expect(timeline.totalDurationSec).toBe(5.5);
    expect(cutClipStartTimes(timeline)).toEqual([0, 2]);
  });

  it("이어 붙이기와 순서 바꾸기를 한다", () => {
    const timeline = appendCutClips(buildCutVideoTimeline([clip("a", 1)]), [clip("b", 1), clip("c", 1)]);
    expect(moveCutClip(timeline, "c", 0).clips.map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(() => appendCutClips(timeline, [clip("a", 1)])).toThrow("두 번");
  });

  it("클립을 나누면 원본 지점이 이어진다", () => {
    const timeline = buildCutVideoTimeline([clip("a", 4), clip("b", 2)]);
    const split = splitCutClip(timeline, "a", 1.5, (item) => `${item.id}-tail`);
    expect(split.clips.map((item) => item.id)).toEqual(["a", "a-tail", "b"]);
    expect(split.clips[1]!.durationSec).toBe(2.5);
    expect(split.clips[1]!.sourceStartSec).toBe(1.5);
    expect(split.totalDurationSec).toBe(6);
    expect(splitCutClip(timeline, "a", 0, () => "x")).toBe(timeline);
    expect(splitCutClip(timeline, "a", 4, () => "x")).toBe(timeline);
  });

  it("프레임 추출 지점을 클립과 원본 시각으로 정한다", () => {
    const timeline = splitCutClip(
      buildCutVideoTimeline([clip("a", 4), clip("b", 2)]),
      "a", 1.5, () => "a-tail",
    );
    const frame = planCutFrameExtraction(timeline, 2);
    expect(frame.clipId).toBe("a-tail");
    expect(frame.sourceSec).toBe(2);
    expect(planCutFrameExtraction(timeline, 99).clipId).toBe("b");
    expect(() => planCutFrameExtraction(buildCutVideoTimeline([]), 0)).toThrow("클립이 없어요");
  });

  it("잘못된 클립은 거부한다", () => {
    expect(() => clip("a", 0)).toThrow("0보다 큰 길이");
  });
});

describe("컷 영상 변환 계획", () => {
  it("단가가 없으면 견적을 지어내지 않는다", () => {
    const plan = buildCutVideoConversionPlan(buildCutVideoTimeline([clip("a", 3)]));
    expect(plan.estimatedCredits).toBeNull();
    expect(plan.requiresApproval).toBe(true);
    expect(plan.summaryKo).toContain("승인 전에는 실행하지 않아요");
  });

  it("단가가 있으면 길이로 견적을 낸다", () => {
    const plan = buildCutVideoConversionPlan(
      buildCutVideoTimeline([clip("a", 3), clip("b", 2)]),
      4,
    );
    expect(plan.estimatedCredits).toBe(20);
    expect(plan.clipCount).toBe(2);
  });
});
