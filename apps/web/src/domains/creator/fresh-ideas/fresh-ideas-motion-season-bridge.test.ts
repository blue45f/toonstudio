// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { hasCustomCameraFocus } from "../motion-webtoon/motion-webtoon-camera-focus";
import { validateMotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import { parseMotionSeasonArchive } from "../motion-webtoon/motion-webtoon-series-manager";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import {
  buildMotionSeasonFromArcBiblePack,
  clearPendingMotionSeasonArcSeed,
  consumePendingMotionSeasonArcSeed,
  peekPendingMotionSeasonArcSeed,
  resolveShotCameraFocusAndEasing,
  stagePendingMotionSeasonArcSeed,
} from "./fresh-ideas-motion-season-bridge";
import { runFreshIdeasModeCWorkflow } from "./fresh-ideas-quality-ecosystem";
import { buildSerializedArcBiblePack } from "./fresh-ideas-series-arc-and-sharpen";

function buildSampleArcPack(partCount: 3 | 4 | 5 = 4) {
  const bundle = ingestFreshIdeasSources([
    {
      id: "arc-src-1",
      title: "별빛 성채",
      kind: "article",
      content:
        "주간 70컷 연재 마감에서 1화부터 4화까지 엔딩 견인력과 화자 보이스 일관성을 동시에 잠그면 이탈률이 줄어든다.",
    },
  ]);
  const thesis = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, thesis);
  const modeC = runFreshIdeasModeCWorkflow({
    lenses,
    sourceTitle: "별빛 성채",
    targetPersonaKo: "주간 웹툰 연재 PD 및 메인 연출가",
    seriesPartCount: partCount,
  });
  return buildSerializedArcBiblePack({
    modeC,
    lenses,
    sourceTitle: "별빛 성채",
    cutCountOption: 3,
  });
}

describe("fresh-ideas-motion-season-bridge", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearPendingMotionSeasonArcSeed();
  });

  it("샷 코드와 사선 분할 프리셋을 비중앙 카메라 포커스(A→B) 및 이징으로 매핑한다", () => {
    const low = resolveShotCameraFocusAndEasing("LOW");
    expect(low.focusStart.y).toBeGreaterThan(low.focusEnd.y);
    expect(low.easing).toBe("ease-out-cubic");

    const slash = resolveShotCameraFocusAndEasing("CU", "action-slash");
    expect(slash.easing).toBe("ease-out-back");
    expect(slash.focusStart).toEqual({ x: 0.26, y: 0.68 });
    expect(slash.focusEnd).toEqual({ x: 0.74, y: 0.32 });
  });

  it("4부작 연재 아크를 단일 통합 캐스트·샷 포커스 안무·9:16 시즌 JSON으로 무손실 변환한다", () => {
    const arc4 = buildSampleArcPack(4);
    const built = buildMotionSeasonFromArcBiblePack(arc4, {
      exportedAtIso: "2026-12-07T10:45:00.000Z",
    });

    expect(built.partCount).toBe(4);
    expect(built.totalCuts).toBe(12);
    expect(built.aspectRatio).toBe("9:16");
    expect(built.averagePullScore).toBeGreaterThanOrEqual(82);
    expect(built.episodes).toHaveLength(4);

    // 전 회차가 동일한 통합 캐릭터 테이블을 공유하고 데이터 무결성을 만족한다
    const castIdsEp1 = built.episodes[0]!.characters.map((c) => c.id);
    for (const ep of built.episodes) {
      expect(ep.characters.map((c) => c.id)).toEqual(castIdsEp1);
      expect(validateMotionEpisode(ep)).toEqual([]);
      expect(ep.cuts.every((cut) => hasCustomCameraFocus(cut.direction))).toBe(true);
    }

    const parsedArchive = parseMotionSeasonArchive(built.seasonArchiveJson);
    expect(parsedArchive.ok).toBe(true);
    if (parsedArchive.ok) {
      expect(parsedArchive.archive.episodes).toHaveLength(4);
      expect(parsedArchive.archive.aspectRatio).toBe("9:16");
    }
  });

  it("세션 대기열에 연재 아크 모션 시즌을 예약·조회·소비한다", () => {
    const arc3 = buildSampleArcPack(3);
    const staged = stagePendingMotionSeasonArcSeed(arc3);
    expect(staged.partCount).toBe(3);
    expect(peekPendingMotionSeasonArcSeed()?.seedId).toBe(staged.seedId);

    const consumed = consumePendingMotionSeasonArcSeed();
    expect(consumed?.episodes).toHaveLength(3);
    expect(peekPendingMotionSeasonArcSeed()).toBeNull();
  });
});
