import { describe, expect, it } from "vitest";

import type { MotionEpisode } from "./motion-webtoon-model";
import {
  cloneEpisodeForVariant,
  createNextEpisodeFromTemplate,
  incrementEpisodeTitle,
  parseMotionSeasonArchive,
  serializeMotionSeasonArchive,
} from "./motion-webtoon-series-manager";

function makeEpisode1(): MotionEpisode {
  return {
    id: "ep-s1-1",
    titleKo: "새벽의 성문 1화",
    titleEn: "Dawn Gate Ep.1",
    characters: [
      { id: "char-arin", nameKo: "아린", nameEn: "Arin", presetId: "narrator" },
      { id: "char-doyun", nameKo: "도윤", nameEn: "Doyun", presetId: "narrator" },
    ],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,AAA",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: {
          cameraMove: "pan-up",
          durationSeconds: 5,
          intensity: 0.6,
          easing: "ease-in-out",
          focusStart: { x: 0.3, y: 0.25 },
          focusEnd: { x: 0.7, y: 0.75 },
        },
        transitionIn: "fade",
        bgm: { sceneMood: "mystery", crossfadeSeconds: 2, duckingDb: -6 },
        dialogues: [
          { id: "dlg-1", text: "성문이 보인다.", characterId: "char-arin", startOffsetSeconds: 1 },
        ],
        sfxCues: [{ kind: "soft", atSeconds: 0.2 }],
      },
    ],
  };
}

describe("motion-webtoon-series-manager", () => {
  it("한글·영문 회차 제목의 회차 번호를 자연스럽게 증가시킨다", () => {
    expect(incrementEpisodeTitle("새벽의 성문 1화", "ko")).toBe("새벽의 성문 2화");
    expect(incrementEpisodeTitle("왕궁 비록 12화 (완)", "ko")).toBe("왕궁 비록 13화 (완)");
    expect(incrementEpisodeTitle("프롤로그", "ko")).toBe("프롤로그 2화");
    expect(incrementEpisodeTitle("Dawn Gate Ep.1", "en")).toBe("Dawn Gate Ep.2");
    expect(incrementEpisodeTitle("Dawn Gate Episode 9", "en")).toBe("Dawn Gate Episode 10");
  });

  it("다음 화 이어쓰기 템플릿은 캐릭터·보이스 프리셋을 승계하고 빈 컷으로 시작한다", () => {
    const ep1 = makeEpisode1();
    const ep2 = createNextEpisodeFromTemplate(ep1, (p) => `${p}-next`);
    expect(ep2.id).toBe("episode-next");
    expect(ep2.titleKo).toBe("새벽의 성문 2화");
    expect(ep2.titleEn).toBe("Dawn Gate Ep.2");
    expect(ep2.characters).toEqual(ep1.characters);
    expect(ep2.cuts).toEqual([]);
  });

  it("회차 통째 복제는 캐릭터·컷·대사 ID를 새로 발급하고 참조 무결성을 유지한다", () => {
    const ep1 = makeEpisode1();
    let seq = 0;
    const cloned = cloneEpisodeForVariant(ep1, (p) => `${p}-c${++seq}`);
    expect(cloned.id).not.toBe(ep1.id);
    expect(cloned.titleKo).toContain("디렉터스 컷");
    expect(cloned.cuts).toHaveLength(1);
    const newArinId = cloned.characters[0]!.id;
    expect(newArinId).not.toBe("char-arin");
    expect(cloned.cuts[0]!.dialogues[0]!.characterId).toBe(newArinId);
  });

  it("다회차 시즌 JSON 아카이브 직렬화·검증 파싱을 무손실 라운드트립한다", () => {
    const ep1 = makeEpisode1();
    const ep2 = createNextEpisodeFromTemplate(ep1, (p) => `${p}-2`);

    const json = serializeMotionSeasonArchive({
      episodes: [ep1, ep2],
      activeEpisodeId: ep2.id,
      aspectRatio: "9:16",
      scrollRig: "camera-shake-haptic",
      syncPacing: "reduced-motion-safe",
      exportedAt: "2026-12-07T04:00:00.000Z",
    });

    const parsed = parseMotionSeasonArchive(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.archive.episodes).toHaveLength(2);
    expect(parsed.archive.activeEpisodeId).toBe(ep2.id);
    expect(parsed.archive.aspectRatio).toBe("9:16");
    expect(parsed.archive.scrollRig).toBe("camera-shake-haptic");
    expect(parsed.archive.syncPacing).toBe("reduced-motion-safe");
    expect(parsed.archive.episodes[0]!.cuts[0]!.direction.focusStart).toEqual({
      x: 0.3,
      y: 0.25,
    });

    expect(parseMotionSeasonArchive("{not-json")).toMatchObject({ ok: false });
    expect(parseMotionSeasonArchive(JSON.stringify({ episodes: [] }))).toMatchObject({
      ok: false,
    });
  });

  it("긴 반복 문자열 회차 제목에서도 선형 시간에 종료하고 안전 폴백 제목을 반환한다", () => {
    const longDigits = `${"1".repeat(20_000)}!`;
    const longEpTokens = `${"ep ".repeat(10_000)}!`;

    const startedAt = performance.now();
    const koResult = incrementEpisodeTitle(longDigits, "ko");
    const enResult = incrementEpisodeTitle(longEpTokens, "en");
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeLessThan(50);
    expect(koResult).toBe(`${longDigits} 2화`);
    expect(enResult).toBe(`${longEpTokens} Ep.2`);
  });
});
