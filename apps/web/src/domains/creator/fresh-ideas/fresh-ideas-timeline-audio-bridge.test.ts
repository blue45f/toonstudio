// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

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

    const storage = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("Storage unavailable");
    });
    try {
      stagePendingMotionTimelineSeed(packet3);
      expect(peekPendingMotionTimelineSeed()?.packetId).toBe(packet3.packetId);
      expect(consumePendingMotionTimelineSeed()?.packetId).toBe(packet3.packetId);
      expect(peekPendingMotionTimelineSeed()).toBeNull();
    } finally {
      storage.mockRestore();
    }
  });

  it("maps slant presets, gutter pacing (140/340px), and transition bridges into camera moves, CutTransition, BGM ducking, SFX cues, and synchronized SRT captions", () => {
    const packet4 = createSamplePacket(4);
    const built = buildMotionEpisodeFromStoryboardPacket(packet4, {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
      slantPresetByCut: { 1: "action-slash", 2: "dutch-right" },
      gutterTransitionByCut: { 1: "flash-white", 2: "flashback-mist", 4: "fade-black" },
    });

    expect(built.transitionBridgeCount).toBeGreaterThanOrEqual(3);
    expect(built.sfxCueCount).toBeGreaterThanOrEqual(3);
    expect(built.episode.cuts[0]?.direction.cameraMove).toBe("shake");
    expect(built.episode.cuts[1]?.direction.cameraMove).toBe("pan-right");
    // Cut 1 flash-white bridge -> Cut 2 enters with 'flash', -3dB ducking, and 'impact' SFX cue
    expect(built.episode.cuts[1]?.transitionIn).toBe("flash");
    expect(built.episode.cuts[1]?.bgm.duckingDb).toBe(-3);
    expect(built.episode.cuts[1]?.sfxCues?.some((c) => c.kind === "impact")).toBe(true);
    // Cut 2 flashback-mist bridge -> Cut 3 enters with 'blur' and -6dB ducking
    expect(built.episode.cuts[2]?.transitionIn).toBe("blur");
    expect(built.episode.cuts[2]?.bgm.duckingDb).toBe(-6);
    // Final Cut 4 fade-black cliffhanger bridge -> -9dB ducking + tail 'dark' stinger
    expect(built.episode.cuts[3]?.bgm.duckingDb).toBe(-9);
    expect(built.episode.cuts[3]?.sfxCues?.some((c) => c.kind === "dark")).toBe(true);

    const staged = stagePendingMotionTimelineSeed(packet4, "2026-12-06T07:45:00.000Z", {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
      gutterTransitionByCut: { 1: "flash-white", 4: "fade-black" },
    });
    const celPlan = buildCelFrameBeatPlanFromMotionSeed(staged, 2000, 4);
    expect(celPlan.recommendedFrameDurationsMs.reduce((a, b) => a + b, 0)).toBe(2000);
    expect(celPlan.transitionCueSummaryKo).toContain("백색 플래시(-3dB·impact)");
    expect(celPlan.transitionCueSummaryKo).toContain("암전 페이드(-9dB·dark)");
  });
});
