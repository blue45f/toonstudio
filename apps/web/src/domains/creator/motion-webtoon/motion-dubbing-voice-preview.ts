/**
 * 모션 웹툰 무과금 15초 다국어 더빙 미리듣기 · 메모리 캐시 · 무료 TTS 요청 빌더.
 *
 * - 브라우저 `window.speechSynthesis` 기반 KO/EN/JA 즉시 오프라인 미리듣기.
 * - 하드 가드: 최대 15초(`MAX_PREVIEW_SECONDS`), 최대 220자(`MAX_PREVIEW_CHARS`),
 *   추가 유료 과금 ₩0(`paidOverageBlocked: true`, `additionalBillingKrw: 0`).
 * - 메모리 캐시 키(`locale|tone|rate|text`)로 캐시 적중과 재사용 메타를 관리한다.
 * - `gemini-tts` · `deepgram` Aura-2/Flux 무료 풀용 요청 JSON만 조립한다(실호출 0건).
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";
import type { VoiceCandidate } from "@/shared/voice/voice-guide";
import { pickBestVoice } from "@/shared/voice/voice-quality";

import { DUBBING_VOICE_TONE_PRESETS, LOCALE_RATE_SCALE, type DubbingLocale, type DubbingVoiceToneId } from "./motion-interactive-catalog";
import type { DubbingCueEntry, MultilingualDubbingSheet, TtsProviderHandoffProfile } from "./motion-interactive-director";

export const MAX_PREVIEW_SECONDS = 15;
export const MAX_PREVIEW_CHARS = 220;
export const MAX_PREVIEW_CACHE_ENTRIES = 60;
export const PREVIEW_PAID_OVERAGE_BLOCKED = true as const;
export const PREVIEW_ADDITIONAL_BILLING_KRW = 0 as const;

export const UNSUPPORTED_SPEECH_FALLBACK_KO = "브라우저 음성 합성을 지원하지 않는 환경이에요 — 큐시트 JSON으로 외부 무료 TTS에 넘길 수 있어요";
export const UNSUPPORTED_SPEECH_FALLBACK_EN = "Browser speech synthesis is unavailable in this environment — export the cue sheet JSON to a free external TTS pool.";

export const DUBBING_LOCALE_BCP47: Readonly<Record<DubbingLocale, string>> = { ko: "ko-KR", en: "en-US", ja: "ja-JP" };
export const DUBBING_TONE_SPEECH_TUNING: Readonly<Record<DubbingVoiceToneId, { readonly pitch: number; readonly baseRate: number }>> = {
  "warm-narrator": { pitch: 1.0, baseRate: 0.96 },
  "bright-lead": { pitch: 1.12, baseRate: 1.05 },
  "tense-whisper": { pitch: 0.88, baseRate: 1.08 },
  "heroic-action": { pitch: 1.06, baseRate: 1.12 },
  "melancholic-soft": { pitch: 0.94, baseRate: 0.88 },
  "mysterious-calm": { pitch: 0.82, baseRate: 0.86 },
};

export type DubbingPreviewPlaybackStatus = "idle" | "playing" | "stopped" | "completed" | "unsupported" | "error";
export interface DubbingSpeechUtteranceLike {
  text: string; lang: string; rate: number; pitch: number; voice: unknown; onend: (() => void) | null; onerror: (() => void) | null;
}
export interface DubbingSpeechSynthPort {
  speak(utterance: DubbingSpeechUtteranceLike): void; cancel(): void; getVoices(): readonly VoiceCandidate[];
}
export interface DubbingSpeechRuntimeDeps {
  readonly synth?: DubbingSpeechSynthPort | null; readonly createUtterance?: (text: string) => DubbingSpeechUtteranceLike;
  readonly setTimeoutFn?: (callback: () => void, ms: number) => number; readonly clearTimeoutFn?: (id: number) => void; readonly nowFn?: () => number;
}

export interface DubbingPreviewCacheStats {
  readonly entryCount: number; readonly hitCount: number; readonly missCount: number;
  readonly lastCacheKey: string | null; readonly lastCacheHit: boolean;
}

export interface DubbingPreviewControllerSnapshot {
  readonly supported: boolean; readonly status: DubbingPreviewPlaybackStatus;
  readonly activeCueId: string | null; readonly activeDialogueId: string | null; readonly activeLocale: DubbingLocale | null;
  readonly lastCacheKey: string | null; readonly lastCacheHit: boolean; readonly lastTruncated: boolean;
  readonly fallbackMessage: string | null; readonly cacheStats: DubbingPreviewCacheStats;
}

export interface PlayDubbingCueInput {
  readonly cue: DubbingCueEntry; readonly locale: DubbingLocale;
  readonly providerHandoffs?: readonly TtsProviderHandoffProfile[]; readonly isKo?: boolean;
}

/** 보이스 톤·언어·배속을 Web Speech API 안전 범위(rate 0.6~1.6, pitch 0.5~1.6)로 계산한다. */
export function resolveDubbingToneSpeechParams(options: {
  readonly toneId: DubbingVoiceToneId; readonly locale: DubbingLocale; readonly rateMultiplier?: number; readonly overrideRate?: number;
}) {
  const tuning = DUBBING_TONE_SPEECH_TUNING[options.toneId] ?? DUBBING_TONE_SPEECH_TUNING["warm-narrator"];
  const mult = options.rateMultiplier && Number.isFinite(options.rateMultiplier) ? options.rateMultiplier : 1;
  const rawRate = options.overrideRate && Number.isFinite(options.overrideRate) && options.overrideRate > 0
    ? options.overrideRate : tuning.baseRate * LOCALE_RATE_SCALE[options.locale] * mult;
  return {
    toneId: options.toneId, locale: options.locale, bcp47Lang: DUBBING_LOCALE_BCP47[options.locale],
    rate: Math.round(Math.min(1.6, Math.max(0.6, rawRate)) * 100) / 100,
    pitch: Math.round(Math.min(1.6, Math.max(0.5, tuning.pitch)) * 100) / 100,
  };
}

/** 대사 마크업을 제거하고 최대 220자 하드 가드를 적용한다. */
export function clampDubbingPreviewText(rawText: string) {
  const clean = stripEmotionMarkup(rawText).trim();
  const truncated = clean.length > MAX_PREVIEW_CHARS;
  const clippedText = truncated ? clean.slice(0, MAX_PREVIEW_CHARS) : clean;
  return { clippedText, charCount: clippedText.length, originalCharCount: clean.length, truncated };
}

/** 글자 수·언어·속도로 예상 미리듣기 길이를 계산하고 15초 상한으로 고정한다. */
export function estimateDubbingPreviewSeconds(charCount: number, locale: DubbingLocale, rate: number): number {
  if (charCount <= 0) return 0;
  const charsPerSecond = locale === "en" ? 13 : 5.5;
  const safeRate = rate > 0 && Number.isFinite(rate) ? rate : 1;
  return Math.min(MAX_PREVIEW_SECONDS, Math.max(0.4, Math.round((charCount / (charsPerSecond * safeRate)) * 10) / 10));
}

/** 메모리 캐시 키(`locale|tone|rate|text`)를 생성한다. */
export function buildDubbingPreviewCacheKey(input: {
  readonly locale: DubbingLocale; readonly toneId: DubbingVoiceToneId; readonly rate: number; readonly text: string;
}): string {
  const normalizedRate = Number.isFinite(input.rate) ? input.rate.toFixed(2) : "1.00";
  return `${input.locale}|${input.toneId}|${normalizedRate}|${input.text}`;
}

/** 무료 풀(`gemini-tts` · `deepgram` Aura-2/Flux)용 요청 JSON을 외부 호출 없이 조립한다. */
export function buildFreePoolTtsPreviewRequest(input: {
  readonly cue: DubbingCueEntry; readonly locale: DubbingLocale; readonly providerHandoffs?: readonly TtsProviderHandoffProfile[];
}) {
  const { cue, locale, providerHandoffs = [] } = input;
  const speechParams = resolveDubbingToneSpeechParams({ toneId: cue.voiceToneId, locale, overrideRate: cue.speakingRate });
  const clamped = clampDubbingPreviewText(cue.localizedScript);
  const cacheKey = buildDubbingPreviewCacheKey({ locale, toneId: cue.voiceToneId, rate: speechParams.rate, text: clamped.clippedText });
  const estimatedSeconds = estimateDubbingPreviewSeconds(clamped.charCount, locale, speechParams.rate);
  const preset = DUBBING_VOICE_TONE_PRESETS.find((item) => item.id === cue.voiceToneId) ?? DUBBING_VOICE_TONE_PRESETS[0];
  const geminiProfile = providerHandoffs.find((p) => p.providerId === "gemini-tts");
  const deepgramProfile = providerHandoffs.find((p) => p.providerId === "deepgram");
  const geminiModel = geminiProfile?.modelHint ?? "gemini-tts-flash-preview";
  const geminiVoice = preset.providerVoices[locale].geminiTts || geminiProfile?.defaultVoiceId || "Kore";
  const geminiMax = geminiProfile?.maxFreeCharactersPerBatch ?? 12000;
  const deepgramModel = deepgramProfile?.modelHint ?? (locale === "en" ? "aura-2-en" : `flux-tts-${locale}`);
  const deepgramVoice = preset.providerVoices[locale].deepgram || deepgramProfile?.defaultVoiceId || "aura-2-thalia-en";
  const deepgramMax = deepgramProfile?.maxFreeCharactersPerBatch ?? 10000;
  const engineFamily = (locale === "en" ? "aura-2" : "flux") as "aura-2" | "flux";

  return {
    cueId: cue.cueId, dialogueId: cue.dialogueId, speakerName: cue.speakerName, locale,
    bcp47Lang: speechParams.bcp47Lang, voiceToneId: cue.voiceToneId, rate: speechParams.rate, pitch: speechParams.pitch,
    text: clamped.clippedText, charCount: clamped.charCount, truncated: clamped.truncated, estimatedSeconds, cacheKey,
    maxPreviewSeconds: MAX_PREVIEW_SECONDS, maxPreviewChars: MAX_PREVIEW_CHARS,
    paidOverageBlocked: PREVIEW_PAID_OVERAGE_BLOCKED, additionalBillingKrw: PREVIEW_ADDITIONAL_BILLING_KRW, liveApiCallExecuted: false as const,
    geminiTts: {
      providerId: "gemini-tts" as const, model: geminiModel, voiceId: geminiVoice, billingMode: "free-tier-or-byok-cap" as const,
      paidOverageBlocked: true as const, maxFreeCharactersPerBatch: geminiMax, withinFreeBudget: clamped.charCount <= geminiMax,
      requestPayload: {
        model: geminiModel, contents: [{ parts: [{ text: clamped.clippedText }] }] as const,
        generationConfig: { responseModalities: ["AUDIO"] as const, speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: geminiVoice } } } },
      },
    },
    deepgram: {
      providerId: "deepgram" as const, engineFamily, endpointPath: (engineFamily === "aura-2" ? "/v1/speak" : "/v2/speak") as "/v1/speak" | "/v2/speak",
      model: deepgramModel, voiceId: deepgramVoice, billingMode: "free-tier-or-byok-cap" as const,
      paidOverageBlocked: true as const, maxFreeCharactersPerBatch: deepgramMax, withinFreeBudget: clamped.charCount <= deepgramMax,
      requestPayload: { query: { model: engineFamily === "aura-2" ? deepgramVoice : deepgramModel, encoding: "mp3" as const }, body: { text: clamped.clippedText } },
    },
  };
}

export type FreePoolTtsCueRequest = ReturnType<typeof buildFreePoolTtsPreviewRequest>;

/** 활성 로케일 큐시트 전체의 무료 풀 TTS 요청 번들을 생성한다. */
export function buildSheetFreePoolTtsRequests(sheet: MultilingualDubbingSheet, providerHandoffs: readonly TtsProviderHandoffProfile[] = []) {
  return {
    locale: sheet.locale, maxPreviewSeconds: MAX_PREVIEW_SECONDS, maxPreviewChars: MAX_PREVIEW_CHARS,
    paidOverageBlocked: PREVIEW_PAID_OVERAGE_BLOCKED, additionalBillingKrw: PREVIEW_ADDITIONAL_BILLING_KRW, liveApiCallExecuted: false as const,
    requests: sheet.cues.map((cue) => buildFreePoolTtsPreviewRequest({ cue, locale: sheet.locale, providerHandoffs })),
  };
}

export interface DubbingPreviewCacheEntry {
  readonly cacheKey: string; hitCount: number; readonly cachedAtMs: number; lastUsedAtMs: number; readonly freePoolRequest: FreePoolTtsCueRequest;
}

function resolveRuntimeDeps(deps?: DubbingSpeechRuntimeDeps) {
  const setTimeoutFn = deps?.setTimeoutFn ?? ((cb, ms) => globalThis.setTimeout(cb, ms) as unknown as number);
  const clearTimeoutFn = deps?.clearTimeoutFn ?? ((id) => globalThis.clearTimeout(id));
  const nowFn = deps?.nowFn ?? (() => Date.now());
  const nativeSynth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  const nativeCtor = typeof window !== "undefined" ? window.SpeechSynthesisUtterance : undefined;
  if (deps && "synth" in deps) {
    const createUtterance = deps.createUtterance ?? (typeof nativeCtor === "function"
      ? (text: string) => new nativeCtor(text) as unknown as DubbingSpeechUtteranceLike : null);
    return { synth: deps.synth ?? null, createUtterance, setTimeoutFn, clearTimeoutFn, nowFn };
  }
  if (!nativeSynth || typeof nativeSynth.speak !== "function" || typeof nativeSynth.cancel !== "function" || typeof nativeCtor !== "function") {
    return { synth: null, createUtterance: null, setTimeoutFn, clearTimeoutFn, nowFn };
  }
  return {
    synth: {
      speak: (u: DubbingSpeechUtteranceLike) => nativeSynth.speak(u as SpeechSynthesisUtterance),
      cancel: () => nativeSynth.cancel(),
      getVoices: () => (typeof nativeSynth.getVoices === "function" ? nativeSynth.getVoices() : []),
    },
    createUtterance: (text: string) => new nativeCtor(text) as unknown as DubbingSpeechUtteranceLike,
    setTimeoutFn, clearTimeoutFn, nowFn,
  };
}

/** 현재 실행 환경에서 `speechSynthesis` 미리듣기가 가능한지 확인한다. */
export function isSpeechSynthesisAvailable(deps?: DubbingSpeechRuntimeDeps): boolean {
  const runtime = resolveRuntimeDeps(deps);
  return runtime.synth !== null && runtime.createUtterance !== null;
}

/** KO/EN/JA 로케일에 맞는 최적의 브라우저 음성을 선택한다. */
export function pickLocaleSpeechVoice<T extends VoiceCandidate>(voices: readonly T[], locale: DubbingLocale): T | null {
  const best = pickBestVoice(voices, DUBBING_LOCALE_BCP47[locale]);
  if (best || locale !== "ja") return best;
  return voices.find((v) => /japanese|日本語|일본/iu.test(v.name)) ?? null;
}

/** 15초 무료 미리듣기 · 정지 취소 핸들 · 메모리 캐시를 관리하는 컨트롤러를 생성한다. */
export function createDubbingVoicePreviewController(deps?: DubbingSpeechRuntimeDeps) {
  const cache = new Map<string, DubbingPreviewCacheEntry>();
  const listeners = new Set<(snapshot: DubbingPreviewControllerSnapshot) => void>();
  let hitCount = 0; let missCount = 0; let lastCacheKey: string | null = null; let lastCacheHit = false; let lastTruncated = false;
  let status: DubbingPreviewPlaybackStatus = "idle";
  let activeCueId: string | null = null; let activeDialogueId: string | null = null; let activeLocale: DubbingLocale | null = null;
  let fallbackMessage: string | null = null; let activeTimerId: number | null = null; let playToken = 0;

  const getSnapshot = (): DubbingPreviewControllerSnapshot => ({
    supported: isSpeechSynthesisAvailable(deps), status, activeCueId, activeDialogueId, activeLocale,
    lastCacheKey, lastCacheHit, lastTruncated, fallbackMessage,
    cacheStats: { entryCount: cache.size, hitCount, missCount, lastCacheKey, lastCacheHit },
  });
  const emit = () => { const snap = getSnapshot(); for (const listener of listeners) listener(snap); };
  const clearTimer = (fn: (id: number) => void) => { if (activeTimerId !== null) { fn(activeTimerId); activeTimerId = null; } };
  const clearActiveIds = () => { activeCueId = null; activeDialogueId = null; activeLocale = null; };
  const stop = () => {
    const runtime = resolveRuntimeDeps(deps);
    playToken += 1; clearTimer(runtime.clearTimeoutFn);
    if (runtime.synth) { try { runtime.synth.cancel(); } catch { /* 정지 예외 무시 */ } }
    if (activeCueId !== null || status === "playing") status = "stopped";
    clearActiveIds(); emit();
  };

  const upsertCacheEntry = (req: FreePoolTtsCueRequest, nowMs: number) => {
    const existing = cache.get(req.cacheKey);
    if (existing) {
      existing.hitCount += 1; existing.lastUsedAtMs = nowMs; hitCount += 1;
      cache.delete(req.cacheKey); cache.set(req.cacheKey, existing);
      return { entry: existing, cacheHit: true };
    }
    missCount += 1;
    if (cache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    const entry: DubbingPreviewCacheEntry = { cacheKey: req.cacheKey, hitCount: 0, cachedAtMs: nowMs, lastUsedAtMs: nowMs, freePoolRequest: req };
    cache.set(req.cacheKey, entry);
    return { entry, cacheHit: false };
  };

  const makeResult = (req: FreePoolTtsCueRequest, ok: boolean, supported: boolean, nextStatus: DubbingPreviewPlaybackStatus, cacheHit: boolean, msg: string | null, stopFn = () => {}) => ({
    ok, supported, status: nextStatus, cueId: req.cueId, dialogueId: req.dialogueId, cacheKey: req.cacheKey, cacheHit,
    charCount: req.charCount, truncated: req.truncated, estimatedSeconds: req.estimatedSeconds,
    maxPreviewSeconds: MAX_PREVIEW_SECONDS, maxPreviewChars: MAX_PREVIEW_CHARS,
    paidOverageBlocked: PREVIEW_PAID_OVERAGE_BLOCKED, additionalBillingKrw: PREVIEW_ADDITIONAL_BILLING_KRW,
    fallbackMessage: msg, freePoolRequest: req, stop: stopFn,
  });

  const playCue = (input: PlayDubbingCueInput) => {
    const runtime = resolveRuntimeDeps(deps);
    const req = buildFreePoolTtsPreviewRequest({ cue: input.cue, locale: input.locale, providerHandoffs: input.providerHandoffs });
    const unsupportedMsg = (input.isKo ?? true) ? UNSUPPORTED_SPEECH_FALLBACK_KO : UNSUPPORTED_SPEECH_FALLBACK_EN;
    playToken += 1; const currentToken = playToken; clearTimer(runtime.clearTimeoutFn);

    if (!runtime.synth || !runtime.createUtterance) {
      status = "unsupported"; clearActiveIds(); fallbackMessage = unsupportedMsg; lastTruncated = req.truncated; emit();
      return makeResult(req, false, false, "unsupported", false, unsupportedMsg);
    }
    if (req.charCount === 0) {
      status = "idle"; clearActiveIds(); fallbackMessage = null; emit();
      return makeResult(req, false, true, "idle", false, null);
    }

    const { entry, cacheHit } = upsertCacheEntry(req, runtime.nowFn());
    const cachedReq = entry.freePoolRequest;
    lastCacheKey = entry.cacheKey; lastCacheHit = cacheHit; lastTruncated = cachedReq.truncated; fallbackMessage = null;
    try {
      runtime.synth.cancel();
      const voices = (() => { try { return runtime.synth.getVoices(); } catch { return []; } })();
      const utterance = runtime.createUtterance(cachedReq.text);
      utterance.lang = cachedReq.bcp47Lang; utterance.rate = cachedReq.rate; utterance.pitch = cachedReq.pitch;
      utterance.voice = pickLocaleSpeechVoice(voices, cachedReq.locale);
      const finish = (nextStatus: "completed" | "error", msg: string | null) => {
        if (currentToken !== playToken) return;
        clearTimer(runtime.clearTimeoutFn); status = nextStatus; clearActiveIds(); fallbackMessage = msg; emit();
      };
      utterance.onend = () => finish("completed", null);
      utterance.onerror = () => finish("error", unsupportedMsg);
      status = "playing"; activeCueId = input.cue.cueId; activeDialogueId = input.cue.dialogueId; activeLocale = input.locale;
      activeTimerId = runtime.setTimeoutFn(() => { if (currentToken === playToken) stop(); }, MAX_PREVIEW_SECONDS * 1000);
      emit(); runtime.synth.speak(utterance);
    } catch {
      clearTimer(runtime.clearTimeoutFn);
      status = "error"; clearActiveIds(); fallbackMessage = unsupportedMsg; emit();
      return makeResult(cachedReq, false, true, "error", cacheHit, unsupportedMsg);
    }
    const snap = getSnapshot();
    return makeResult(cachedReq, snap.status !== "error", true, snap.status, cacheHit, snap.fallbackMessage, () => {
      if (currentToken === playToken) stop();
    });
  };

  return {
    getSnapshot,
    subscribe: (listener: (snapshot: DubbingPreviewControllerSnapshot) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    playCue, stop,
    clearCache: () => { cache.clear(); hitCount = 0; missCount = 0; lastCacheKey = null; lastCacheHit = false; emit(); },
    getCacheEntry: (key: string) => cache.get(key),
    dispose: () => { stop(); listeners.clear(); },
  };
}

export type DubbingSpeechParams = ReturnType<typeof resolveDubbingToneSpeechParams>;
export type DubbingPreviewPlayResult = ReturnType<ReturnType<typeof createDubbingVoicePreviewController>["playCue"]>;
export type DubbingVoicePreviewController = ReturnType<typeof createDubbingVoicePreviewController>;
