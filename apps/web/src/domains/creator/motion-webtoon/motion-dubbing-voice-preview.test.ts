// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { VoiceCandidate } from "@/shared/voice/voice-guide";

import {
  DUBBING_TONE_SPEECH_TUNING,
  MAX_PREVIEW_CACHE_ENTRIES,
  MAX_PREVIEW_CHARS,
  MAX_PREVIEW_SECONDS,
  UNSUPPORTED_SPEECH_FALLBACK_EN,
  UNSUPPORTED_SPEECH_FALLBACK_KO,
  buildDubbingPreviewCacheKey,
  buildFreePoolTtsPreviewRequest,
  buildSheetFreePoolTtsRequests,
  clampDubbingPreviewText,
  createDubbingVoicePreviewController,
  estimateDubbingPreviewSeconds,
  isSpeechSynthesisAvailable,
  pickLocaleSpeechVoice,
  resolveDubbingToneSpeechParams,
  type DubbingSpeechRuntimeDeps,
  type DubbingSpeechUtteranceLike,
} from "./motion-dubbing-voice-preview";
import { buildMultilingualDubbingPack, type DubbingCueEntry } from "./motion-interactive-director";
import { defaultCutBgmCue, defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";

function makeCue(overrides?: Partial<DubbingCueEntry>): DubbingCueEntry {
  return {
    cueId: "cut-1:d1",
    cutIndex: 0,
    cutId: "cut-1",
    dialogueId: "d1",
    characterId: "char-1",
    speakerName: "주인공",
    sourceText: "두근거려… 빗소리 너머로 종소리가 들려.",
    localizedScript: "두근거려… 빗소리 너머로 종소리가 들려.",
    emotion: "romance",
    voiceToneId: "warm-narrator",
    voiceToneLabel: "차분한 내레이션",
    speakingRate: 0.96,
    pitchSemitones: 0,
    startSeconds: 0.5,
    endSeconds: 6,
    durationSeconds: 5.5,
    estimatedCharacters: 24,
    ...overrides,
  };
}

function makeTestDeps(options?: { readonly voices?: readonly VoiceCandidate[]; readonly throwOnSpeak?: boolean }) {
  const spoken: DubbingSpeechUtteranceLike[] = [];
  const cancelSpy = vi.fn();
  const timers = new Map<number, () => void>();
  let nextTimerId = 1;
  let now = 1_000;

  const deps: DubbingSpeechRuntimeDeps = {
    synth: {
      speak: (utterance) => {
        if (options?.throwOnSpeak) throw new Error("synth error");
        spoken.push(utterance);
      },
      cancel: cancelSpy,
      getVoices: () => options?.voices ?? [],
    },
    createUtterance: (text) => ({
      text,
      lang: "",
      rate: 1,
      pitch: 1,
      voice: null,
      onend: null,
      onerror: null,
    }),
    setTimeoutFn: (callback, ms) => {
      const id = nextTimerId++;
      timers.set(id, callback);
      lastTimeoutMs = ms;
      return id;
    },
    clearTimeoutFn: (id) => {
      timers.delete(id);
    },
    nowFn: () => {
      now += 100;
      return now;
    },
  };
  let lastTimeoutMs = 0;

  return {
    deps,
    spoken,
    cancelSpy,
    getLastTimeoutMs: () => lastTimeoutMs,
    getActiveTimerCount: () => timers.size,
    fireAllTimers: () => {
      for (const [id, fn] of Array.from(timers.entries())) {
        timers.delete(id);
        fn();
      }
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("motion-dubbing-voice-preview 하드 가드 및 파라미터 계산", () => {
  it("15초·220자 하드 가드와 ₩0 과금 차단을 강제한다", () => {
    expect(MAX_PREVIEW_SECONDS).toBe(15);
    expect(MAX_PREVIEW_CHARS).toBe(220);

    const longText = `[신비]${"가".repeat(260)}[/신비]`;
    const clamped = clampDubbingPreviewText(longText);
    expect(clamped.truncated).toBe(true);
    expect(clamped.charCount).toBe(220);
    expect(clamped.originalCharCount).toBe(260);
    expect(clamped.clippedText).not.toContain("[신비]");

    expect(estimateDubbingPreviewSeconds(500, "ko", 0.6)).toBe(15);
    expect(estimateDubbingPreviewSeconds(0, "ko", 1.0)).toBe(0);
  });

  it("보이스 톤 6종의 pitch·rate 매핑과 KO/EN/JA 언어별 음성 선택을 정확히 계산한다", () => {
    const tones = Object.keys(DUBBING_TONE_SPEECH_TUNING) as (keyof typeof DUBBING_TONE_SPEECH_TUNING)[];
    for (const toneId of tones) {
      const koParams = resolveDubbingToneSpeechParams({ toneId, locale: "ko", rateMultiplier: 1.0 });
      const jaParams = resolveDubbingToneSpeechParams({ toneId, locale: "ja", rateMultiplier: 1.5 });
      expect(koParams.bcp47Lang).toBe("ko-KR");
      expect(jaParams.bcp47Lang).toBe("ja-JP");
      expect(koParams.rate).toBeGreaterThanOrEqual(0.6);
      expect(jaParams.rate).toBeLessThanOrEqual(1.6);
      expect(koParams.pitch).toBeGreaterThanOrEqual(0.5);
      expect(koParams.pitch).toBeLessThanOrEqual(1.6);
    }

    const voices: VoiceCandidate[] = [
      { lang: "en-US", name: "Google US English", default: false },
      { lang: "ko-KR", name: "Google 한국의", default: true },
      { lang: "ja-JP", name: "Kyoko Natural", default: false },
    ];
    expect(pickLocaleSpeechVoice(voices, "ko")?.lang).toBe("ko-KR");
    expect(pickLocaleSpeechVoice(voices, "en")?.lang).toBe("en-US");
    expect(pickLocaleSpeechVoice(voices, "ja")?.lang).toBe("ja-JP");
  });

  it("locale|tone|rate|text 캐시 키와 무료 풀(gemini-tts·deepgram Aura-2/Flux) 요청 JSON을 외부 호출 없이 빌드한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const episode: MotionEpisode = {
      id: "ep-tts-json",
      titleKo: "테스트",
      titleEn: "Test",
      characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "passionate" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "/cut.webp",
          altKo: "장면",
          altEn: "Scene",
          direction: { ...defaultCutDirection(), durationSeconds: 6 },
          transitionIn: "fade",
          bgm: { ...defaultCutBgmCue(), sceneMood: "battle" },
          dialogues: [
            { id: "d1", characterId: "char-1", startOffsetSeconds: 0.4, text: "조심해!" },
          ],
        },
      ],
    };

    const pack = buildMultilingualDubbingPack(episode, { voiceToneOverride: "heroic-action" });
    const enBundle = buildSheetFreePoolTtsRequests(pack.sheets.en, pack.providerHandoffs.en);
    const koReq = buildFreePoolTtsPreviewRequest({
      cue: pack.sheets.ko.cues[0],
      locale: "ko",
      providerHandoffs: pack.providerHandoffs.ko,
    });
    const jaReq = buildFreePoolTtsPreviewRequest({
      cue: pack.sheets.ja.cues[0],
      locale: "ja",
      providerHandoffs: pack.providerHandoffs.ja,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(enBundle.paidOverageBlocked).toBe(true);
    expect(enBundle.additionalBillingKrw).toBe(0);
    expect(enBundle.liveApiCallExecuted).toBe(false);
    expect(enBundle.requests[0].deepgram.engineFamily).toBe("aura-2");
    expect(enBundle.requests[0].deepgram.endpointPath).toBe("/v1/speak");
    expect(enBundle.requests[0].deepgram.model).toBe("aura-2-en");
    expect(enBundle.requests[0].geminiTts.providerId).toBe("gemini-tts");

    expect(koReq.cacheKey).toBe(
      buildDubbingPreviewCacheKey({
        locale: "ko",
        toneId: koReq.voiceToneId,
        rate: koReq.rate,
        text: koReq.text,
      }),
    );
    expect(koReq.deepgram.engineFamily).toBe("flux");
    expect(koReq.deepgram.endpointPath).toBe("/v2/speak");
    expect(jaReq.deepgram.engineFamily).toBe("flux");
    expect(jaReq.geminiTts.requestPayload.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Fenrir");
  });
});

describe("createDubbingVoicePreviewController 재생·정지·캐시·fallback", () => {
  it("speechSynthesis 미지원 환경에서도 예외 없이 정직한 fallback 상태를 반환한다", () => {
    expect(isSpeechSynthesisAvailable({ synth: null })).toBe(false);
    const controller = createDubbingVoicePreviewController({ synth: null });
    const result = controller.playCue({ cue: makeCue(), locale: "ko", isKo: true });

    expect(result.ok).toBe(false);
    expect(result.supported).toBe(false);
    expect(result.status).toBe("unsupported");
    expect(result.paidOverageBlocked).toBe(true);
    expect(result.additionalBillingKrw).toBe(0);
    expect(result.fallbackMessage).toBe(UNSUPPORTED_SPEECH_FALLBACK_KO);
    expect(controller.getSnapshot().status).toBe("unsupported");
    expect(controller.getSnapshot().cacheStats.entryCount).toBe(0);

    const enResult = controller.playCue({ cue: makeCue(), locale: "en", isKo: false });
    expect(enResult.fallbackMessage).toBe(UNSUPPORTED_SPEECH_FALLBACK_EN);
  });

  it("동일 (locale|tone|rate|text) 재요청 시 메모리 캐시 적중·hitCount를 누적하고 상한 초과 시 LRU 제거한다", () => {
    const runtime = makeTestDeps({
      voices: [{ lang: "ko-KR", name: "Google 한국의", default: true }],
    });
    const controller = createDubbingVoicePreviewController(runtime.deps);
    const cue = makeCue({ voiceToneId: "heroic-action", speakingRate: 1.12 });

    const first = controller.playCue({ cue, locale: "ko" });
    expect(first.ok).toBe(true);
    expect(first.cacheHit).toBe(false);
    expect(runtime.spoken).toHaveLength(1);
    expect(runtime.spoken[0].lang).toBe("ko-KR");
    expect(runtime.spoken[0].pitch).toBe(DUBBING_TONE_SPEECH_TUNING["heroic-action"].pitch);
    expect(runtime.spoken[0].rate).toBe(1.12);
    expect(runtime.getLastTimeoutMs()).toBe(15_000);

    // 동일 대사·톤·언어·속도로 두 번째 재생 -> 캐시 히트
    const second = controller.playCue({ cue, locale: "ko" });
    expect(second.cacheHit).toBe(true);
    expect(controller.getSnapshot().cacheStats).toEqual({
      entryCount: 1,
      hitCount: 1,
      missCount: 1,
      lastCacheKey: first.cacheKey,
      lastCacheHit: true,
    });
    expect(controller.getCacheEntry(first.cacheKey)?.hitCount).toBe(1);

    // 속도가 달라지면 새 캐시 엔트리 생성
    const differentRate = controller.playCue({
      cue: makeCue({ voiceToneId: "heroic-action", speakingRate: 1.25 }),
      locale: "ko",
    });
    expect(differentRate.cacheHit).toBe(false);
    expect(controller.getSnapshot().cacheStats.entryCount).toBe(2);

    // MAX_PREVIEW_CACHE_ENTRIES(60) 초과 시 가장 오래된 엔트리 제거
    for (let idx = 0; idx < MAX_PREVIEW_CACHE_ENTRIES; idx += 1) {
      controller.playCue({
        cue: makeCue({ cueId: `cut-${idx}:d1`, dialogueId: `d-${idx}`, localizedScript: `대사 ${idx}` }),
        locale: "ko",
      });
    }
    expect(controller.getSnapshot().cacheStats.entryCount).toBe(MAX_PREVIEW_CACHE_ENTRIES);
    expect(controller.getCacheEntry(first.cacheKey)).toBeUndefined();
  });

  it("정지 핸들·15초 타이머 만료·onend 완료·synth 예외를 안전하게 처리한다", () => {
    const runtime = makeTestDeps();
    const controller = createDubbingVoicePreviewController(runtime.deps);
    const cue = makeCue();

    const playing = controller.playCue({ cue, locale: "ko" });
    expect(controller.getSnapshot().status).toBe("playing");
    expect(runtime.getActiveTimerCount()).toBe(1);

    // 정지 취소 핸들 호출
    playing.stop();
    expect(runtime.cancelSpy).toHaveBeenCalled();
    expect(controller.getSnapshot().status).toBe("stopped");
    expect(controller.getSnapshot().activeCueId).toBeNull();
    expect(runtime.getActiveTimerCount()).toBe(0);

    // 15초 타이머 만료 시 자동 중지
    controller.playCue({ cue, locale: "ko" });
    expect(controller.getSnapshot().status).toBe("playing");
    runtime.fireAllTimers();
    expect(controller.getSnapshot().status).toBe("stopped");

    // onend 콜백 시 completed 전환
    controller.playCue({ cue, locale: "ko" });
    runtime.spoken.at(-1)?.onend?.();
    expect(controller.getSnapshot().status).toBe("completed");

    // synth.speak 예외 시 throw 없이 error + fallback 반환
    const brokenRuntime = makeTestDeps({ throwOnSpeak: true });
    const brokenController = createDubbingVoicePreviewController(brokenRuntime.deps);
    const failed = brokenController.playCue({ cue, locale: "ko", isKo: true });
    expect(failed.ok).toBe(false);
    expect(failed.status).toBe("error");
    expect(failed.fallbackMessage).toBe(UNSUPPORTED_SPEECH_FALLBACK_KO);
  });
});
