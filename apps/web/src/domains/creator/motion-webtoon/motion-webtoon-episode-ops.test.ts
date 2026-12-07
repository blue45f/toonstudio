import { describe, expect, it } from "vitest";

import {
  applyEpisodeBatchPreset,
  auditEpisodePreflightQa,
  autoFixEpisodePreflightQa,
  duplicateEpisodeCut,
  moveEpisodeCut,
  syncSelectedCutStyleAcrossEpisode,
} from "./motion-webtoon-episode-ops";
import { validateMotionEpisode, type MotionEpisode } from "./motion-webtoon-model";

function makeSampleEpisode(): MotionEpisode {
  return {
    id: "ep-ops-1",
    titleKo: "성문 돌파 1화",
    titleEn: "Gate Breakthrough Ep.1",
    characters: [
      { id: "char-1", nameKo: "아린", nameEn: "Arin", presetId: "narrator" },
    ],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,AAA1",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: {
          cameraMove: "zoom-in",
          durationSeconds: 6,
          intensity: 0.5,
          easing: "ease-out-back",
          focusStart: { x: 0.25, y: 0.3 },
          focusEnd: { x: 0.75, y: 0.7 },
        },
        transitionIn: "flash",
        bgm: { sceneMood: "tension", crossfadeSeconds: 2, duckingDb: -9 },
        dialogues: [
          { id: "dlg-1", text: "신호를 확인해!", characterId: "char-1", startOffsetSeconds: 1.2 },
        ],
        sfxCues: [{ kind: "heartbeat", atSeconds: 0.1 }],
      },
      {
        id: "cut-2",
        imageUrl: "data:image/png;base64,AAA2",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: { cameraMove: "pan-right", durationSeconds: 5, intensity: 0.4 },
        transitionIn: "cut",
        bgm: { sceneMood: "battle", crossfadeSeconds: 1 },
        dialogues: [
          // 범위 밖(>=5s) + 미등록 캐릭터 + 0dB 덕킹 + 빈 대사 줄
          { id: "dlg-2", text: "지금 돌입한다!", characterId: "unknown-char", startOffsetSeconds: 7.5 },
          { id: "dlg-blank", text: "   ", characterId: "char-1", startOffsetSeconds: 0.5 },
        ],
      },
    ],
  };
}

describe("motion-webtoon-episode-ops", () => {
  it("컷 위/아래 순서 이동과 깊은 복제(새 컷·대사 ID 및 포커스·효과음 독립 보존)를 수행한다", () => {
    const ep = makeSampleEpisode();
    const movedDown = moveEpisodeCut(ep, "cut-1", 1);
    expect(movedDown.cuts.map((c) => c.id)).toEqual(["cut-2", "cut-1"]);
    expect(moveEpisodeCut(movedDown, "cut-1", 1).cuts.map((c) => c.id)).toEqual([
      "cut-2",
      "cut-1",
    ]);

    let seq = 0;
    const dup = duplicateEpisodeCut(ep, "cut-1", (prefix) => `${prefix}-dup-${++seq}`);
    expect(dup.duplicatedCutId).toBe("cut-dup-1");
    expect(dup.episode.cuts.map((c) => c.id)).toEqual(["cut-1", "cut-dup-1", "cut-2"]);

    const cloned = dup.episode.cuts[1]!;
    expect(cloned.direction.focusStart).toEqual({ x: 0.25, y: 0.3 });
    expect(cloned.direction.focusStart).not.toBe(ep.cuts[0]!.direction.focusStart);
    expect(cloned.dialogues[0]?.id).toBe("dlg-dup-2");
    expect(cloned.sfxCues).toEqual([{ kind: "heartbeat", atSeconds: 0.1 }]);
  });

  it("일괄 프리셋(shorts-snappy, action-climax)과 선택 컷 스타일 전체 동기화를 반영한다", () => {
    const ep = makeSampleEpisode();
    const snappy = applyEpisodeBatchPreset(ep, "shorts-snappy");
    expect(snappy.cuts.every((c) => c.direction.durationSeconds === 3.5)).toBe(true);
    expect(snappy.cuts.every((c) => c.direction.easing === "ease-out-cubic")).toBe(true);
    expect(snappy.cuts[1]!.bgm.duckingDb).toBe(-6);
    expect(snappy.cuts[1]!.dialogues[0]!.startOffsetSeconds).toBeLessThan(3.5);

    const climax = applyEpisodeBatchPreset(ep, "action-climax");
    expect(climax.cuts[1]!.transitionIn).toBe("flash");
    expect(climax.cuts[1]!.bgm.duckingDb).toBe(-9);
    expect((climax.cuts[1]!.sfxCues ?? []).length).toBeGreaterThan(0);

    const synced = syncSelectedCutStyleAcrossEpisode(ep, "cut-1");
    expect(synced.cuts[1]!.direction.easing).toBe("ease-out-back");
    expect(synced.cuts[1]!.transitionIn).toBe("flash");
    expect(synced.cuts[1]!.bgm.duckingDb).toBe(-9);
  });

  it("프리플라이트 QA가 출고 전 이슈를 진단하고 1클릭 자동 보정으로 해결한다", () => {
    const ep = makeSampleEpisode();
    const reportBefore = auditEpisodePreflightQa(ep);
    expect(reportBefore.totalDurationSeconds).toBe(11);
    expect(reportBefore.budgetStatus).toBe("all-platforms-ok");
    expect(reportBefore.autoFixableCount).toBe(4);
    expect(reportBefore.readinessScore).toBe(60);

    const fixed = autoFixEpisodePreflightQa(ep);
    expect(fixed.fixedCount).toBe(4);
    expect(validateMotionEpisode(fixed.episode)).toEqual([]);

    const reportAfter = auditEpisodePreflightQa(fixed.episode);
    expect(reportAfter.issues).toEqual([]);
    expect(reportAfter.readinessScore).toBe(100);
    expect(fixed.episode.cuts[1]!.bgm.duckingDb).toBe(-6);
    expect(fixed.episode.cuts[1]!.dialogues).toHaveLength(1);
    expect(fixed.episode.cuts[1]!.dialogues[0]!.startOffsetSeconds).toBe(4.5);
    expect(fixed.episode.cuts[1]!.dialogues[0]!.characterId).toBe("char-1");
  });
});
