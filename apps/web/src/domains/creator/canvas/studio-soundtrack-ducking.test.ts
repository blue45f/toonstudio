import { describe, expect, it } from "vitest";

import type { CelFrameSoundtrackBeatPlan } from "../editorial-remix/storyboard/motion-timeline-bridge";
import { sampleSoundtrackBeatDucking } from "./studio-soundtrack-ducking";

const SAMPLE_PLAN: CelFrameSoundtrackBeatPlan = {
  packetId: "pkt-cel-1",
  sourceTitleKo: "셀 박자 덕킹 테스트",
  lensIndexTag: "L1",
  lensAngleKo: "역발상",
  soundtrackDurationMs: 2000,
  frameCount: 4,
  recommendedFrameDurationsMs: [500, 500, 500, 500],
  averageHoldMs: 500,
  summaryKo: "L1 2컷 리듬 · 4셀",
  beatMarkers: [
    {
      cutNumber: 1,
      beatRoleKo: "오프닝",
      cameraShotCode: "ECU",
      frameIndex: 0,
      atMs: 0,
      holdMs: 1000,
      gutterTransitionPresetId: "flash-white",
      bgmDuckingDb: -6,
      sfxKind: "impact",
    },
    {
      cutNumber: 2,
      beatRoleKo: "클리프행어",
      cameraShotCode: "WS",
      frameIndex: 2,
      atMs: 1000,
      holdMs: 1000,
    },
  ],
};

describe("sampleSoundtrackBeatDucking", () => {
  it("마커 진입 시 스팅어 키를 생성하고 홀드 구간에서 목표 dB 볼륨으로 감쇠한다", () => {
    const entry = sampleSoundtrackBeatDucking(SAMPLE_PLAN, 20, true);
    expect(entry.activeCutNumber).toBe(1);
    expect(entry.sfxKind).toBe("impact");
    expect(entry.triggerSfxKey).toBe("pkt-cel-1:cut-1:cycle-0");

    const midHold = sampleSoundtrackBeatDucking(SAMPLE_PLAN, 300, true);
    expect(midHold.volume).toBeCloseTo(0.5012, 3);
    expect(midHold.activeDuckingDb).toBeCloseTo(-6, 1);
    expect(midHold.triggerSfxKey).toBeNull();

    const cut2 = sampleSoundtrackBeatDucking(SAMPLE_PLAN, 1200, true);
    expect(cut2.activeCutNumber).toBe(2);
    expect(cut2.volume).toBe(1);
    expect(cut2.activeDuckingDb).toBe(0);
  });

  it("루프 재생 시 두 번째 사이클에서 새로운 스팅어 트리거 키를 발급한다", () => {
    const secondLoop = sampleSoundtrackBeatDucking(SAMPLE_PLAN, 2040, true);
    expect(secondLoop.activeCutNumber).toBe(1);
    expect(secondLoop.triggerSfxKey).toBe("pkt-cel-1:cut-1:cycle-1");
  });
});
