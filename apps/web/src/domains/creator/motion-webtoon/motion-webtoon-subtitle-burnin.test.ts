import { describe, expect, it, vi } from "vitest";

import { buildCaptionTrack } from "./motion-webtoon-captions";
import { defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";
import {
  computeSubtitleBurnInLayout,
  drawSubtitleBurnInOverlay,
  findActiveCaptionCueAtTime,
  wrapSubtitleKeepAllLines,
} from "./motion-webtoon-subtitle-burnin";

const SAMPLE_EPISODE: MotionEpisode = {
  id: "ep-burnin",
  titleKo: "자막 번인 회차",
  titleEn: "Burn-in Episode",
  characters: [{ id: "c1", nameKo: "서고지기", nameEn: "Archivist", presetId: "narrator" }],
  cuts: [
    {
      id: "cut-1",
      imageUrl: "https://example.test/1.png",
      altKo: "컷 1",
      altEn: "Cut 1",
      direction: { ...defaultCutDirection(), durationSeconds: 4 },
      transitionIn: "fade",
      bgm: { sceneMood: "mystery", crossfadeSeconds: 1 },
      dialogues: [
        {
          id: "dlg-1",
          text: "[강조]봉인된 등불이 방금 다시 켜졌어요![/강조]",
          characterId: "c1",
          startOffsetSeconds: 0.5,
        },
      ],
    },
  ],
};

describe("motion-webtoon-subtitle-burnin", () => {
  it("어절 경계(keep-all)를 유지하며 최대 3줄 이내로 줄바꿈한다", () => {
    const lines = wrapSubtitleKeepAllLines(
      "서고지기: 봉인된 등불이 방금 다시 켜졌어요 지금 당장 확인해야 합니다",
      16,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines[0]).toContain("서고지기:");
  });

  it("활성 시간 구간에서만 자막 큐를 반환하고 top/bottom 위치에 맞춰 번인 드로우를 수행한다", () => {
    const track = buildCaptionTrack(SAMPLE_EPISODE);
    expect(findActiveCaptionCueAtTime(track, 0.2)).toBeNull();
    const active = findActiveCaptionCueAtTime(track, 1.2);
    expect(active?.text).toBe("봉인된 등불이 방금 다시 켜졌어요!");

    const topLayout = computeSubtitleBurnInLayout(
      active!,
      { position: "top", size: "large" },
      720,
      960,
      "ko",
    );
    const bottomLayout = computeSubtitleBurnInLayout(
      active!,
      { position: "bottom", size: "small" },
      720,
      960,
      "ko",
    );
    expect(topLayout!.boxY).toBeLessThan(bottomLayout!.boxY);
    expect(topLayout!.fontSizePx).toBeGreaterThan(bottomLayout!.fontSizePx);

    const fillText = vi.fn();
    const fillRect = vi.fn();
    const mockCtx = {
      fillStyle: "",
      globalAlpha: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
      save: vi.fn(),
      restore: vi.fn(),
      fillRect,
      fillText,
    } as unknown as CanvasRenderingContext2D;

    const drew = drawSubtitleBurnInOverlay(
      mockCtx,
      active,
      { position: "bottom", size: "medium" },
      720,
      960,
      "ko",
    );
    expect(drew).toBe(true);
    expect(fillRect).toHaveBeenCalledTimes(1);
    expect(fillText).toHaveBeenCalled();
    expect(String(fillText.mock.calls[0]?.[0])).toContain("서고지기:");
  });
});
