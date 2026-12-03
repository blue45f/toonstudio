import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";

import {
  auditVoiceCastingRights,
  buildVoiceDirectorTimeline,
  defaultVoiceCastFor,
  extractKoreanVisemeTrack,
  parseInlineVoiceTags,
  predictKoreanDialogueDurationMs,
  rippleDeleteDialogueClip,
  rippleUpdateDialogueClipText,
  type CharacterVoiceCast,
} from "./studio-neural-voice-lipsync-timeline";

const CASTING_SHEET: readonly CharacterVoiceCast[] = [
  {
    characterId: "hana",
    characterName: "한하나",
    voiceId: "supertonic-ko-female-01",
    voiceLabelKo: "온디바이스 여성 맑은 톤",
    engineKind: "local-onnx",
    defaultEmotion: "neutral",
    emotionIntensity: 1.0,
    speakingRate: 1.0,
    pitchSemitones: 0,
    rightsConsentVerified: true,
  },
  {
    characterId: "minsu",
    characterName: "박민수",
    voiceId: "typecast-ssfm-male-04",
    voiceLabelKo: "외부 성우 중저음",
    engineKind: "typecast-byok",
    defaultEmotion: "angry",
    emotionIntensity: 1.4,
    speakingRate: 1.1,
    pitchSemitones: -1,
    rightsConsentVerified: false,
  },
];

describe("studio-neural-voice-lipsync-timeline", () => {
  it("인라인 오디오 태그 파싱 · 사전 발화 길이 예측 · 한글 자모 Viseme 립싱크를 정확히 생성한다", () => {
    const parsed = parseInlineVoiceTags("[분노 1.7] 잠깐! [한숨] 거기 멈춰 서!", "neutral", 1.0);
    expect(parsed.resolvedEmotion).toBe("angry");
    expect(parsed.resolvedIntensity).toBe(1.7);
    expect(parsed.cleanText).toBe("잠깐! 거기 멈춰 서!");
    expect(parsed.inlineTags).toHaveLength(2);

    const localPred = predictKoreanDialogueDurationMs(parsed.cleanText, parsed.inlineTags, {
      speakingRate: 1.0,
      engineKind: "local-onnx",
    });
    expect(localPred.hangulSyllableCount).toBe(7);
    expect(localPred.predictedDurationMs).toBeGreaterThan(1000);
    expect(localPred.estimatedCredits).toBe(0);

    const byokPred = predictKoreanDialogueDurationMs(parsed.cleanText, parsed.inlineTags, {
      speakingRate: 1.0,
      engineKind: "typecast-byok",
    });
    expect(byokPred.estimatedCredits).toBeGreaterThan(0);

    // 한글 자모 분해: "바보" -> ㅂ(양순 폐쇄) + ㅏ(aa) + ㅂ(양순 폐쇄) + ㅗ(oh)
    const visemes = extractKoreanVisemeTrack("바보", 0, 600);
    const visemeTypes = visemes.map((k) => k.viseme);
    expect(visemeTypes).toContain("closed");
    expect(visemeTypes).toContain("aa");
    expect(visemeTypes).toContain("oh");
  });

  it("다중 트랙 타임라인 구축 후 대사 수정·삭제 시 후속 클립과 SFX가 탄성 리플 동기화된다", () => {
    const timeline = buildVoiceDirectorTimeline(
      [
        { id: "c1", cutId: "cut-01", characterId: "hana", rawText: "두근두근 심장이 뛰어!" },
        { id: "c2", cutId: "cut-02", characterId: "minsu", rawText: "[속삭임 1.2] 쾅 소리가 났어." },
        { id: "c3", cutId: "cut-03", characterId: "hana", rawText: "어둠 속에서 누군가 온다." },
      ],
      CASTING_SHEET,
      { gapMs: 300 },
    );

    expect(timeline.clips).toHaveLength(3);
    expect(timeline.clips[1]!.startMs).toBe(timeline.clips[0]!.endMs + 300);
    expect(timeline.sfxTracks.some((s) => s.kind === "heartbeat" && s.clipId === "c1")).toBe(true);
    expect(timeline.sfxTracks.some((s) => s.kind === "impact" && s.clipId === "c2")).toBe(true);

    // 1번 대사를 훨씬 길게 수정 → 2번·3번 클립과 SFX가 정확히 deltaMs만큼 밀린다
    const oldClip2Start = timeline.clips[1]!.startMs;
    const oldClip1Dur = timeline.clips[0]!.durationMs;
    const expanded = rippleUpdateDialogueClipText(
      timeline,
      "c1",
      "두근두근 심장이 너무 빠르게 뛰어서 숨을 고르기조차 어려워!",
      CASTING_SHEET,
    );
    const delta = expanded.clips[0]!.durationMs - oldClip1Dur;
    expect(delta).toBeGreaterThan(500);
    expect(expanded.clips[1]!.startMs).toBe(oldClip2Start + delta);

    // 2번 클립 삭제 → 3번 클립이 1번 클립 뒤로 정확히 당겨진다
    const afterDelete = rippleDeleteDialogueClip(expanded, "c2");
    expect(afterDelete.clips.map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(afterDelete.clips[1]!.startMs).toBe(afterDelete.clips[0]!.endMs + 300);
    expect(afterDelete.sfxTracks.some((s) => s.clipId === "c2")).toBe(false);

    // Rights BOM 동의 감사
    const audit = auditVoiceCastingRights(CASTING_SHEET, timeline.clips);
    expect(audit.ok).toBe(false);
    expect(audit.unverifiedCharacterIds).toEqual(["minsu"]);
  });

  it("시트에 없는 캐릭터는 기본 캐스트(권리 확인 전)로 읽히고, 출고 전 점검이 대사·시간표를 보고 그 캐릭터를 알린다(REA 14회차)", () => {
    const narratorDefault = defaultVoiceCastFor("narrator");
    expect(narratorDefault.rightsConsentVerified).toBe(false);

    // 모두 확인된 시트 + 시트에 없는 내레이터 대사
    const verifiedSheet = CASTING_SHEET.filter((cast) => cast.rightsConsentVerified);
    const lines = [
      { id: "h1", cutId: "cut-01", characterId: "hana", rawText: "오늘은 꼭 말할 거야." },
      { id: "n1", cutId: "cut-01", characterId: "narrator", rawText: "그날 밤은 유난히 조용했다." },
      { id: "n2", cutId: "cut-02", characterId: "narrator", rawText: "그리고 아무도 돌아오지 않았다." },
    ];
    const timeline = buildVoiceDirectorTimeline(lines, verifiedSheet);
    // 내레이터 대사는 시트 밖의 기본 캐스트 목소리로 읽힌다.
    expect(timeline.clips[1]).toMatchObject({ characterId: "narrator", voiceId: narratorDefault.voiceId });

    // 대사 줄이든 시간표 클립이든, 시트에 없이 말하는 내레이터를 한 번만 확인 필요로 알린다.
    for (const speakers of [lines, timeline.clips]) {
      expect(auditVoiceCastingRights(verifiedSheet, speakers)).toEqual({
        ok: false,
        unverifiedCharacterIds: ["narrator"],
        warningKo: "성우 라이선스·동의 확인이 필요한 캐릭터가 1명 있어요.",
      });
    }
    // 리플 수정으로 다시 만든 클립도 기본 캐스트로 읽히고, 점검은 여전히 잡는다.
    const edited = rippleUpdateDialogueClipText(timeline, "n1", "그날 밤은 이상하리만치 조용했다.", verifiedSheet);
    expect(auditVoiceCastingRights(verifiedSheet, edited.clips).unverifiedCharacterIds).toEqual(["narrator"]);
    // 시트의 확인 전 캐릭터가 먼저, 시트 밖 캐릭터가 대사 순서로 뒤에 온다.
    expect(auditVoiceCastingRights(CASTING_SHEET, lines).unverifiedCharacterIds).toEqual(["minsu", "narrator"]);
    // 시트에 있고 확인된 캐릭터만 말하면 통과한다.
    expect(auditVoiceCastingRights(verifiedSheet, lines.slice(0, 1))).toEqual({ ok: true, unverifiedCharacterIds: [], warningKo: null });
  });

  it("머리말은 소리를 만들지 않고 외부 음성 서비스를 부르지 않는다고 밝히고, 그런 호출 코드도 없다", () => {
    const src = readFileSync(new URL("./studio-neural-voice-lipsync-timeline.ts", import.meta.url), "utf8");
    const header = src.slice(0, src.indexOf("*/"));
    expect(header).toContain("소리를 만들거나 재생하지 않고");
    expect(header).toContain("외부 음성 합성 서비스(유료 키 포함)도 부르지 않는다");
    expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|speechSynthesis|new Audio\(|AudioContext/u);
  });
});
