import { describe, expect, it } from "vitest";

import {
  DIALOGUE_EMOTION_BEATS,
  EFFECT_LINE_PRESET_CATALOG,
  KOREAN_SFX_STAMP_CATALOG,
  KOREAN_SFX_STAMP_TEXTS,
  analyzeDialogueEmotionCue,
  createPlacementSessionState,
  exportLayoutProposalJson,
  getCutPreset,
  proposeBalloonSfxLayoutsTop3,
  recommendCutSfxAndBgm,
  type DialogueEmotionBeat,
  type KoreanSfxStampText,
  type PromoSoundtrackStyle,
  type StudioMusicMoodId,
} from "./index";

const VALID_STUDIO_MUSIC_MOODS = new Set<StudioMusicMoodId>([
  "romance", "action", "fantasy", "thriller", "healing", "sad",
  "comedy", "epic", "noir", "youth", "royal", "regression",
  "hunter", "martial", "horror", "school", "office", "mystery",
]);

const VALID_PROMO_SOUNDTRACK_STYLES = new Set<PromoSoundtrackStyle>(["ambient", "pulse", "suspense"]);

function assertNoVioletOklch(color: string): void {
  const match = /oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/u.exec(color);
  expect(match).not.toBeNull();
  const hue = Number(match?.[1]);
  expect(Number.isFinite(hue)).toBe(true);
  expect(hue < 270 || hue > 320).toBe(true);
}

describe("1. 한국어·영어 대사 감정·호흡 분석 (analyzeDialogueEmotionCue)", () => {
  const koCases: readonly [DialogueEmotionBeat, string][] = [
    ["flutter", "심장이 너무 빨라… 손이 조금 떨리고 있어."],
    ["shock", "설마… 진짜 네가 그 사람이었다고?!"],
    ["anger", "도망칠 생각 마! 이번엔 끝장낸다!!"],
    ["comic", "ㅋㅋㅋ 진지한 척하더니 도시락을 엎었어?"],
    ["tension", "발소리가 점점 가까워져… 지금 들키면 끝이야."],
    ["calm-warmth", "괜찮아, 천천히 걸어도 돼. 오늘 정말 고마웠어."],
  ];

  for (const [expectedBeat, dialogue] of koCases) {
    it(`한국어 대사를 '${expectedBeat}' 감정 비트로 분류한다`, () => {
      const cue = analyzeDialogueEmotionCue(dialogue);
      expect(cue.beat).toBe(expectedBeat);
      expect(cue.confidence).toBeGreaterThanOrEqual(0.55);
      expect(cue.intensity).toBeGreaterThan(0);
      expect(cue.intensity).toBeLessThanOrEqual(1);
      expect(cue.matchedKeywords.length).toBeGreaterThan(0);
      expect(cue.labelKo.length).toBeGreaterThan(0);
      expect(cue.labelEn.length).toBeGreaterThan(0);
    });
  }

  const enCases: readonly [DialogueEmotionBeat, string][] = [
    ["flutter", "My heart is pounding... I think I am blushing."],
    ["shock", "Wait—WHAT?! No way, that is impossible!"],
    ["anger", "How dare you! Shut up and face me RIGHT NOW!!"],
    ["comic", "Haha seriously?! Oops, my master plan just failed."],
    ["tension", "Shh... footsteps behind us. Do not move a muscle."],
    ["calm-warmth", "It's okay, take a breath. Thank you for staying with me."],
  ];

  for (const [expectedBeat, dialogue] of enCases) {
    it(`영어 대사를 '${expectedBeat}' 감정 비트로 분류한다`, () => {
      const cue = analyzeDialogueEmotionCue({ text: dialogue });
      expect(cue.beat).toBe(expectedBeat);
      expect(cue.confidence).toBeGreaterThanOrEqual(0.55);
      expect(cue.matchedKeywords.length).toBeGreaterThan(0);
    });
  }

  it("문장부호·길이·힌트·내레이션 옵션에 따라 호흡과 추천 말풍선 형태를 정확히 결정한다", () => {
    const staccato = analyzeDialogueEmotionCue("뭐라고?!");
    expect(staccato.pacing).toBe("staccato");

    const lingering = analyzeDialogueEmotionCue("그날 들었던 목소리가 아직도 귓가에 맴돌고 있어…");
    expect(lingering.pacing).toBe("lingering");

    const narration = analyzeDialogueEmotionCue({ text: "그렇게 긴 여름이 끝났다.", isNarration: true });
    expect(narration.recommendedBalloonKind).toBe("narration");

    const hinted = analyzeDialogueEmotionCue({ text: "지금 출발하자.", emotionHint: "whisper" });
    expect(hinted.recommendedBalloonKind).toBe("whisper");
    expect(hinted.recommendedEmotionTone).toBe("whisper");
  });

  it("빈 문자열이나 중립 텍스트도 안전하게 calm-warmth로 폴백하고 과대 입력은 거부한다", () => {
    const empty = analyzeDialogueEmotionCue("   ");
    expect(empty.beat).toBe("calm-warmth");
    expect(empty.confidence).toBeLessThan(0.5);
    expect(empty.matchedKeywords).toEqual([]);

    expect(() => analyzeDialogueEmotionCue("가".repeat(9000))).toThrow(RangeError);
  });
});

describe("2. 컷 단위 한글 SFX 스탬프·효과선 프리셋·BGM 무드 추천 (recommendCutSfxAndBgm)", () => {
  it("6종 감정 비트가 모두 대표 한글 SFX(두근·콰앙!·번쩍·덜덜·스윽·탁!)와 효과선·BGM에 매핑된다", () => {
    const expectedSfxByBeat: Readonly<Record<DialogueEmotionBeat, KoreanSfxStampText>> = {
      flutter: "두근",
      shock: "번쩍",
      anger: "콰앙!",
      comic: "탁!",
      tension: "덜덜",
      "calm-warmth": "스윽",
    };

    const observedStamps = new Set<string>();
    for (const beat of DIALOGUE_EMOTION_BEATS) {
      const rec = recommendCutSfxAndBgm({ dialogues: [{ text: "테스트" }], overrideBeat: beat });
      expect(rec.dominantBeat).toBe(beat);
      expect(rec.primarySfx.text).toBe(expectedSfxByBeat[beat]);
      observedStamps.add(rec.primarySfx.text);

      expect(rec.alternateSfxStamps).toHaveLength(2);
      expect(rec.effectLinePreset.beat).toBe(beat);
      expect(rec.effectLinePreset.lineCount).toBeGreaterThanOrEqual(8);
      expect(rec.effectLinePreset.innerRadiusRatio).toBeGreaterThan(0);
      expect(rec.effectLinePreset.innerRadiusRatio).toBeLessThan(1);
      expect(rec.effectLinePreset.opacity).toBeGreaterThan(0);
      expect(rec.effectLinePreset.opacity).toBeLessThanOrEqual(1);

      expect(VALID_STUDIO_MUSIC_MOODS.has(rec.bgm.studioMusicMoodId)).toBe(true);
      expect(VALID_PROMO_SOUNDTRACK_STYLES.has(rec.bgm.promoSoundtrackStyle)).toBe(true);
      expect(rec.bgm.recommendedBpm).toBeGreaterThanOrEqual(60);
      expect(rec.bgm.recommendedBpm).toBeLessThanOrEqual(180);
      expect(rec.bgm.moodTags.length).toBeGreaterThanOrEqual(2);
      expect(rec.bgm.studioMusicBriefPatch.mood).toBe(rec.bgm.studioMusicMoodId);
      expect(rec.bgm.studioMusicBriefPatch.bpm).toBe(rec.bgm.recommendedBpm);
      for (const altMood of rec.bgm.alternateStudioMusicMoodIds) {
        expect(VALID_STUDIO_MUSIC_MOODS.has(altMood)).toBe(true);
      }

      assertNoVioletOklch(rec.primarySfx.colorOklch);
      assertNoVioletOklch(rec.primarySfx.strokeOklch);
      assertNoVioletOklch(rec.effectLinePreset.colorOklch);
    }

    for (const stamp of KOREAN_SFX_STAMP_TEXTS) {
      expect(observedStamps.has(stamp)).toBe(true);
    }
    expect(Object.keys(KOREAN_SFX_STAMP_CATALOG)).toHaveLength(6);
    expect(Object.keys(EFFECT_LINE_PRESET_CATALOG)).toHaveLength(6);
  });

  it("컷 안에서 평온→충격으로 감정이 전환되면 hasEmotionalShift와 BGM twist 아크를 활성화한다", () => {
    const rec = recommendCutSfxAndBgm({
      dialogues: [
        { id: "d1", text: "괜찮아, 오늘은 평화롭네." },
        { id: "d2", text: "설마… 말도 안 돼! 진짜 범인이 너였다고?!" },
      ],
    });

    expect(rec.hasEmotionalShift).toBe(true);
    expect(rec.beatTrajectory).toEqual(["calm-warmth", "shock"]);
    expect(rec.dominantBeat).toBe("shock");
    expect(rec.primarySfx.text).toBe("번쩍");
    expect(rec.bgm.arc).toBe("twist");
    expect(rec.bgm.studioMusicMoodId).toBe("mystery");
    expect(rec.bgm.promoSoundtrackStyle).toBe("suspense");
  });

  it("intensityBoost가 높을수록 효과선 밀도와 SFX 폰트 크기가 비례해 커지고 동일 입력에 결정론적이다", () => {
    const baseInput = { dialogues: [{ text: "도망칠 생각 마! 이번엔 끝장낸다!!" }] };
    const calmBoost = recommendCutSfxAndBgm({ ...baseInput, intensityBoost: -0.35 });
    const highBoost = recommendCutSfxAndBgm({ ...baseInput, intensityBoost: 0.25 });
    const repeat = recommendCutSfxAndBgm({ ...baseInput, intensityBoost: 0.25 });

    expect(highBoost).toEqual(repeat);
    expect(highBoost.effectLinePreset.lineCount).toBeGreaterThan(calmBoost.effectLinePreset.lineCount);
    expect(highBoost.primarySfx.fontSize).toBeGreaterThanOrEqual(calmBoost.primarySfx.fontSize);
  });

  it("빈 대사 배열을 안전하게 처리하고 범위 밖 입력은 RangeError로 차단한다", () => {
    const empty = recommendCutSfxAndBgm({ dialogues: [] });
    expect(empty.dominantBeat).toBe("calm-warmth");
    expect(empty.primarySfx.text).toBe("스윽");
    expect(empty.bgm.studioMusicMoodId).toBe("healing");
    expect(empty.bgm.promoSoundtrackStyle).toBe("ambient");

    const tooMany = Array.from({ length: 65 }, (_, i) => ({ id: `d-${i}`, text: "대사" }));
    expect(() => recommendCutSfxAndBgm({ dialogues: tooMany })).toThrow(RangeError);
    expect(() => recommendCutSfxAndBgm({ dialogues: [], intensityBoost: Number.NaN })).toThrow(RangeError);
    expect(() => recommendCutSfxAndBgm({ dialogues: [], intensityBoost: 2 })).toThrow(RangeError);
  });
});

describe("3. 기존 배치 추천 파이프라인(proposeBalloonSfxLayoutsTop3) 통합 검증", () => {
  it("proposeBalloonSfxLayoutsTop3 결과에 directingCue가 포함되며 JSON 내보내기 검증을 통과한다", () => {
    const romance = getCutPreset("romance-twoshot");
    const romanceBundle = proposeBalloonSfxLayoutsTop3({
      protectedZones: romance.protectedZones,
      dialogues: romance.dialogues,
    });
    expect(romanceBundle.directingCue).toBeDefined();
    expect(romanceBundle.directingCue?.dominantBeat).toBe("flutter");
    expect(romanceBundle.directingCue?.primarySfx.text).toBe("두근");
    expect(romanceBundle.directingCue?.bgm.studioMusicMoodId).toBe("romance");
    expect(romanceBundle.directingCue?.bgm.promoSoundtrackStyle).toBe("ambient");

    const json = exportLayoutProposalJson({
      presetId: romance.id,
      safeMargin: 36,
      protectedZones: romance.protectedZones,
      bundle: romanceBundle,
      session: createPlacementSessionState(),
    });
    expect(json.length).toBeGreaterThan(100);

    const action = getCutPreset("action-impact");
    const actionBundle = proposeBalloonSfxLayoutsTop3({
      protectedZones: action.protectedZones,
      dialogues: action.dialogues,
    });
    expect(actionBundle.directingCue?.dominantBeat).toBe("anger");
    expect(actionBundle.directingCue?.primarySfx.text).toBe("콰앙!");
    expect(actionBundle.directingCue?.bgm.studioMusicMoodId).toBe("action");
    expect(actionBundle.directingCue?.bgm.promoSoundtrackStyle).toBe("pulse");
  });
});
