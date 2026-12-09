import { describe, expect, it } from "vitest";
import { parseMotionEpisode } from "./motion-episode-validation";
import type { MotionEpisode } from "./motion-webtoon-model";
import { parseMotionSeasonArchive, serializeMotionSeasonArchive } from "./motion-webtoon-series-manager";

function episode(): MotionEpisode {
  const provenance = {
    templateId: "sdxl-base" as const, seed: 2 ** 32, checkpointName: "model-".repeat(30),
    controlNetName: " controlnet ".repeat(16), imageContentHash: `sha256:${"A".repeat(64)}`, commercialRightsVerified: false,
  };
  return {
    id: "episode", titleKo: "시즌 원고", titleEn: "Season draft", baselineProvenance: provenance,
    characters: [{ id: "narrator", nameKo: "해설", nameEn: "Narrator", presetId: "narrator" }],
    cuts: [{ id: "cut", imageUrl: "", altKo: "그림", altEn: "Image",
      direction: { cameraMove: "zoom-in", durationSeconds: 3, intensity: 0.4 },
      transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: 0.2 }, dialogues: [], provenance,
      balloonSafeZone: { layout: "top-right-lead", boxes: [{ xNorm: 0.6, yNorm: 0, widthNorm: 0.4, heightNorm: 0.3, roleKo: " 대사 ".repeat(40) }], subjectFocus: { x: 0.25, y: 0.6 } },
    }],
  };
}

describe("시즌 아카이브와 기기 저장의 생성 메타데이터 계약", () => {
  it("유효한 큰 seed·긴 이름·해시와 회차 기준·안전영역을 자르거나 정규화하지 않는다", () => {
    const source = parseMotionEpisode(episode());
    const json = serializeMotionSeasonArchive({ episodes: [source], activeEpisodeId: source.id,
      aspectRatio: "9:16", scrollRig: "camera-shake-haptic", syncPacing: "reduced-motion-safe" });
    const parsed = parseMotionSeasonArchive(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.messageKo);
    const restored = parsed.archive.episodes[0];
    expect(restored?.baselineProvenance).toEqual(source.baselineProvenance);
    expect(restored?.cuts[0]?.provenance).toEqual(source.cuts[0]?.provenance);
    expect(restored?.cuts[0]?.balloonSafeZone).toEqual(source.cuts[0]?.balloonSafeZone);
    expect(parseMotionEpisode(restored)).toEqual(restored);
  });

  it("손상된 메타데이터를 제거하거나 일부 회차만 남겨 성공으로 반환하지 않는다", () => {
    const source = episode(); const cut = source.cuts[0]; if (!cut) throw new Error("fixture 누락");
    const damaged = [
      { ...source, baselineProvenance: { ...source.baselineProvenance, seed: -1 } },
      { ...source, baselineProvenance: { ...source.baselineProvenance, checkpointName: "x".repeat(201) } },
      { ...source, cuts: [{ ...cut, provenance: { ...cut.provenance, commercialRightsVerified: "true" } }] },
      { ...source, cuts: [{ ...cut, provenance: { ...cut.provenance, templateId: "unknown" } }] },
      { ...source, cuts: [{ ...cut, balloonSafeZone: { ...cut.balloonSafeZone, layout: "top-band" } }] },
      { ...source, cuts: [{ ...cut, balloonSafeZone: { ...cut.balloonSafeZone, subjectFocus: { x: 1.1, y: 0.5 } } }] },
    ];
    for (const value of damaged) {
      expect(parseMotionSeasonArchive(JSON.stringify({ episodes: [source, value] }))).toMatchObject({ ok: false });
    }
  });
});
