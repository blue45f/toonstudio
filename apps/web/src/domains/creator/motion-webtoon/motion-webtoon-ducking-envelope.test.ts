import { describe, expect, it } from "vitest";

import {
  buildEpisodeAudioAutomationCurve,
  clampDuckingDb,
  computeTransitionOverlayState,
  dbToLinearGain,
  formatCutSfxCueSummary,
  resolveCutDuckHoldMs,
  sampleAudioGainAtTime,
} from "./motion-webtoon-ducking-envelope";
import { defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";

describe("motion-webtoon-ducking-envelope", () => {
  it("clampDuckingDb와 dbToLinearGain이 표준 dB 감쇠 비율을 정확히 계산한다", () => {
    expect(clampDuckingDb(undefined)).toBe(0);
    expect(clampDuckingDb(5)).toBe(0);
    expect(clampDuckingDb(-30)).toBe(-24);
    expect(clampDuckingDb(-6)).toBe(-6);

    expect(dbToLinearGain(0)).toBe(1);
    expect(dbToLinearGain(-3)).toBeCloseTo(0.7079, 3);
    expect(dbToLinearGain(-6)).toBeCloseTo(0.5012, 3);
    expect(dbToLinearGain(-9)).toBeCloseTo(0.3548, 3);
  });

  it("회차 오토메이션 커브가 어택·홀드·릴리즈 구간을 거쳐 1.0 게인으로 복원된다", () => {
    const episode: MotionEpisode = {
      id: "ep-duck",
      titleKo: "덕킹 테스트",
      titleEn: "Ducking Test",
      characters: [{ id: "c1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "https://example.test/1.png",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { ...defaultCutDirection(), durationSeconds: 4 },
          transitionIn: "flash",
          bgm: { sceneMood: "tension", crossfadeSeconds: 0.5, duckingDb: -6 },
          dialogues: [{ id: "d1", text: "지금이야!", characterId: "c1", startOffsetSeconds: 0.2 }],
          sfxCues: [
            { kind: "impact", atSeconds: 0.05 },
            { kind: "heartbeat", atSeconds: 0.4 },
          ],
        },
        {
          id: "cut-2",
          imageUrl: "https://example.test/2.png",
          altKo: "컷 2",
          altEn: "Cut 2",
          direction: { ...defaultCutDirection(), durationSeconds: 3 },
          transitionIn: "cut",
          bgm: { sceneMood: "daily", crossfadeSeconds: 1 },
          dialogues: [],
        },
      ],
    };

    expect(resolveCutDuckHoldMs(episode.cuts[0]!)).toBeGreaterThanOrEqual(900);
    expect(formatCutSfxCueSummary(episode.cuts[0]!)).toBe("impact@0.05s|heartbeat@0.40s");
    expect(formatCutSfxCueSummary(episode.cuts[1]!)).toBe("none");

    const curve = buildEpisodeAudioAutomationCurve(episode);
    expect(sampleAudioGainAtTime(curve, 0).gain).toBe(1);

    const midDuck = sampleAudioGainAtTime(curve, 0.5);
    expect(midDuck.gain).toBeCloseTo(0.5012, 3);
    expect(midDuck.activeDuckingDb).toBeCloseTo(-6, 1);

    const recovered = sampleAudioGainAtTime(curve, 3.8);
    expect(recovered.gain).toBe(1);
    expect(recovered.activeDuckingDb).toBe(0);
  });

  it("전환 오버레이 상태가 fade·flash·wipe·blur 지속시간에 맞춰 감쇠한다", () => {
    const flashStart = computeTransitionOverlayState("flash", 0);
    expect(flashStart.active).toBe(true);
    expect(flashStart.overlayColor).toBe("#ffffff");
    expect(flashStart.overlayAlpha).toBeCloseTo(0.9, 2);
    expect(computeTransitionOverlayState("flash", 0.45).active).toBe(false);

    const fadeMid = computeTransitionOverlayState("fade", 0.3);
    expect(fadeMid.active).toBe(true);
    expect(fadeMid.overlayAlpha).toBeGreaterThan(0);
    expect(fadeMid.overlayAlpha).toBeLessThan(1);

    const wipeRight = computeTransitionOverlayState("wipe-right", 0.25);
    expect(wipeRight.active).toBe(true);
    expect(wipeRight.wipeOffsetRatio).toBeGreaterThan(0);

    const blurStart = computeTransitionOverlayState("blur", 0.05);
    expect(blurStart.active).toBe(true);
    expect(blurStart.blurPx).toBeGreaterThan(10);
  });
});
