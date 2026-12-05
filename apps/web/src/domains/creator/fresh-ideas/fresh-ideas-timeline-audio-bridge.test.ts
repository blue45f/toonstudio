// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { validateMotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { buildThreeCutStoryboardSeedPacket } from "./fresh-ideas-storyboard-seed-packet";
import {
  STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY,
  buildCelFrameBeatPlanFromMotionSeed,
  buildCelFrameSoundtrackBeatPlan,
  buildMotionEpisodeFromStoryboardPacket,
  clearPendingMotionTimelineSeed,
  consumePendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
  stagePendingMotionTimelineSeed,
} from "./fresh-ideas-timeline-audio-bridge";

function createSamplePacket(cutCountOption: 3 | 4 = 3) {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-1",
      title: "옥상 등불 1화",
      kind: "article",
      content:
        "조심해! 마감 직전 70컷 현장에서 1.35px 선굵기와 말풍선 안전 영역을 먼저 잠그면 반려율이 급감한다.",
    },
  ]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
  return buildThreeCutStoryboardSeedPacket({
    lens: lenses[0]!,
    sourceTitle: "옥상 등불 1화",
    register: "haeyo",
    cutCountOption,
  });
}

describe("fresh-ideas-timeline-audio-bridge", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearPendingMotionTimelineSeed();
  });

  it("builds a Cel Frame soundtrack beat plan summing to soundtrackDurationMs with cut beat markers", () => {
    const packet4 = createSamplePacket(4);
    const plan = buildCelFrameSoundtrackBeatPlan(packet4, 2400, 6);

    expect(plan.packetId).toBe(packet4.packetId);
    expect(plan.frameCount).toBe(6);
    expect(plan.recommendedFrameDurationsMs).toHaveLength(6);
    expect(plan.recommendedFrameDurationsMs.reduce((sum, ms) => sum + ms, 0)).toBe(2400);
    expect(plan.recommendedFrameDurationsMs.every((ms) => ms >= 40)).toBe(true);
    expect(plan.beatMarkers).toHaveLength(4);
    expect(plan.beatMarkers[0]?.atMs).toBe(0);
    expect(plan.beatMarkers[3]?.cutNumber).toBe(4);
    expect(plan.summaryKo).toContain("4컷 리듬");
    expect(plan.summaryKo).toContain("6셀");
  });

  it("falls back safely when soundtrackDurationMs is non-finite or zero", () => {
    const packet3 = createSamplePacket(3);
    const plan = buildCelFrameSoundtrackBeatPlan(packet3, Number.NaN, 3);
    expect(plan.soundtrackDurationMs).toBeGreaterThanOrEqual(400);
    expect(plan.recommendedFrameDurationsMs).toHaveLength(3);
    expect(plan.recommendedFrameDurationsMs.reduce((a, b) => a + b, 0)).toBe(plan.soundtrackDurationMs);
  });

  it("converts a 3/4-cut storyboard packet into a valid playable MotionEpisode with camera moves, BGM mood, dialogues, and SRT captions", () => {
    const packet4 = createSamplePacket(4);
    const built = buildMotionEpisodeFromStoryboardPacket(packet4);

    expect(built.episode.cuts).toHaveLength(4);
    expect(built.episode.characters.length).toBeGreaterThanOrEqual(1);
    expect(validateMotionEpisode(built.episode)).toEqual([]);
    expect(built.episode.cuts[0]?.direction.cameraMove).toBe("zoom-out");
    expect(built.episode.cuts[1]?.direction.cameraMove).toBe("zoom-in");
    expect(built.episode.cuts[0]?.transitionIn).toBe("fade");
    expect(built.episode.cuts.every((cut) => cut.bgm.sceneMood !== "daily")).toBe(true);
    expect(built.srtCaptionsKo).toContain("-->");
    expect(built.srtCaptionsKo).toContain("00:00:00,500");
    expect(built.totalDurationSeconds).toBeGreaterThanOrEqual(8);
  });

  it("stages, peeks, derives cel beat plan, consumes, and falls back to memory when sessionStorage fails", () => {
    const packet3 = createSamplePacket(3);
    const staged = stagePendingMotionTimelineSeed(packet3);
    expect(peekPendingMotionTimelineSeed()?.packetId).toBe(packet3.packetId);

    const celPlan = buildCelFrameBeatPlanFromMotionSeed(staged, 1500, 3);
    expect(celPlan.recommendedFrameDurationsMs.reduce((sum, ms) => sum + ms, 0)).toBe(1500);

    const consumed = consumePendingMotionTimelineSeed();
    expect(consumed?.episode.cuts).toHaveLength(3);
    expect(peekPendingMotionTimelineSeed()).toBeNull();

    // Malformed storage JSON + quota throwing storage fallback
    window.sessionStorage.setItem(STUDIO_PENDING_MOTION_TIMELINE_SEED_KEY, "{broken");
    expect(peekPendingMotionTimelineSeed()).toBeNull();

    const throwingStorage = {
      getItem: () => {
        throw new Error("QuotaExceeded");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
      removeItem: () => {
        throw new Error("QuotaExceeded");
      },
      clear: () => {},
      key: () => null,
      length: 0,
    } satisfies Storage;

    stagePendingMotionTimelineSeed(packet3, throwingStorage);
    expect(peekPendingMotionTimelineSeed(throwingStorage)?.packetId).toBe(packet3.packetId);
    expect(consumePendingMotionTimelineSeed(throwingStorage)?.packetId).toBe(packet3.packetId);
    expect(peekPendingMotionTimelineSeed(throwingStorage)).toBeNull();
  });
});
