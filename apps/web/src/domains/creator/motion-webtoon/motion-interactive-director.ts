/**
 * 모션 웹툰 인터랙티브 오디오·다국어 더빙·독자 분기 연출 엔진 (순수 모듈).
 *
 * 1. 씬 감정 오디오 무드·SFX 자동 매칭 (`matchCutAudioMood`, `matchEpisodeAudioMoods`)
 * 2. 한/영/일 다국어 더빙 큐시트·WebVTT·무과금 TTS 라우팅 핸드오프 (`buildMultilingualDubbingPack`)
 * 3. 독자 선택 분기 플롯 그래프·DAG 무결성 검증 (re-export from `motion-branching-plot.ts`)
 *
 * 모든 계산은 로컬에서 결정적으로 실행되며 유료 외부 API를 호출하지 않는다.
 */

import { stripEmotionMarkup } from "@/shared/voice/voice-emotion-markup";
import type { VoiceCharacterPresetId } from "@/shared/voice/voice-character-presets";

import {
  addCliffhangerChoice,
  bindCliffhangerCut,
  createDefaultBranchingPlot,
  removeCliffhangerChoice,
  updateCliffhangerChoice,
  validateBranchingPlotGraph,
  type BranchChoiceOption,
  type BranchNodeKind,
  type BranchPlotNode,
  type BranchingGraphIssue,
  type BranchingGraphIssueCode,
  type BranchingGraphValidation,
  type BranchingPlotGraph,
} from "./motion-branching-plot";
import {
  BGM_MOOD_PALETTES,
  DUBBING_VOICE_TONE_PRESETS,
  KNOWN_PHRASE_ADAPTATIONS,
  LOCALE_LABELS,
  LOCALE_RATE_SCALE,
  SFX_TRIGGER_RULES,
  createInteractivePreviewEpisode,
  type BgmMoodPalette,
  type DubbingLocale,
  type DubbingVoiceToneId,
  type DubbingVoiceTonePreset,
  type InteractiveSfxKind,
} from "./motion-interactive-catalog";
import {
  analyzeDialogueEmotion,
  dominantCutEmotion,
  emotionToSceneMood,
  type DetectedEmotion,
} from "./motion-webtoon-ai-director";
import { checkedDubbingLine, type DubbingTranslations } from "./motion-dubbing-translation";
import { formatCaptionTimestamp } from "./motion-webtoon-captions";
import {
  clampCutDuration,
  sceneMoodToBgmMood,
  type MotionCut,
  type MotionEpisode,
  type MotionSceneMood,
} from "./motion-webtoon-model";

export {
  BGM_MOOD_PALETTES,
  DUBBING_VOICE_TONE_PRESETS,
  SFX_TRIGGER_RULES,
  addCliffhangerChoice,
  bindCliffhangerCut,
  createDefaultBranchingPlot,
  createInteractivePreviewEpisode,
  removeCliffhangerChoice,
  updateCliffhangerChoice,
  validateBranchingPlotGraph,
  type BgmMoodPalette,
  type BranchChoiceOption,
  type BranchNodeKind,
  type BranchPlotNode,
  type BranchingGraphIssue,
  type BranchingGraphIssueCode,
  type BranchingGraphValidation,
  type BranchingPlotGraph,
  type DubbingLocale,
  type DubbingVoiceToneId,
  type DubbingVoiceTonePreset,
  type InteractiveSfxKind,
};

// ---------------------------------------------------------------------------
// A. 씬 감정 오디오 무드 & SFX 자동 매칭
// ---------------------------------------------------------------------------

export interface MatchedSfxCue {
  readonly id: string;
  readonly kind: InteractiveSfxKind;
  readonly triggerToken: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly atSeconds: number;
  readonly durationSeconds: number;
  readonly gainDb: number;
  readonly sourceDialogueId: string | null;
}

export interface CutAudioMoodMatch {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly sceneMood: MotionSceneMood;
  readonly bgmEngineMood: ReturnType<typeof sceneMoodToBgmMood>;
  readonly moodLabelKo: string;
  readonly moodLabelEn: string;
  readonly detectedEmotion: DetectedEmotion;
  readonly tempoBpm: number;
  readonly musicalKey: string;
  readonly instrumentPaletteKo: readonly string[];
  readonly instrumentPaletteEn: readonly string[];
  readonly crossfadeSeconds: number;
  readonly duckingDb: number;
  readonly sfxCues: readonly MatchedSfxCue[];
  readonly matchedKeywords: readonly string[];
  readonly confidence: number;
}

export interface EpisodeAudioMoodPlan {
  readonly episodeId: string;
  readonly generatedMode: "local-deterministic-matcher";
  readonly paidOverageBlocked: true;
  readonly totalDurationSeconds: number;
  readonly cuts: readonly CutAudioMoodMatch[];
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function resolveMoodTransitionCrossfade(
  palette: BgmMoodPalette,
  cut: MotionCut,
  previousMood?: MotionSceneMood,
): number {
  const duration = clampCutDuration(cut.direction.durationSeconds);
  let crossfade = palette.baseCrossfadeSeconds;
  if (cut.transitionIn === "flash" || cut.transitionIn === "cut") crossfade -= 0.2;
  else if (cut.transitionIn === "fade" || cut.transitionIn === "blur") crossfade += 0.3;
  if (previousMood && previousMood === palette.sceneMood) crossfade = Math.max(0.5, crossfade - 0.3);
  else if (previousMood && (palette.sceneMood === "battle" || palette.sceneMood === "horror")) {
    crossfade = Math.min(crossfade, 0.9);
  }
  const maxSafe = Math.max(0.4, roundTenth(duration * 0.45));
  return roundTenth(Math.min(maxSafe, Math.max(0.4, crossfade)));
}

/** 컷의 대사·지문·분위기를 분석해 BGM 무드·BPM·크로스페이드·타이밍 SFX 큐를 매칭한다. */
export function matchCutAudioMood(
  cut: MotionCut,
  options?: { readonly cutIndex?: number; readonly previousMood?: MotionSceneMood },
): CutAudioMoodMatch {
  const cutIndex = options?.cutIndex ?? 0;
  const duration = clampCutDuration(cut.direction.durationSeconds);
  const detectedEmotion = dominantCutEmotion(cut);
  const sfxCues: MatchedSfxCue[] = [];
  const matchedKeywords: string[] = [];
  let sfxMoodBias: MotionSceneMood | null = null;

  const beatSources = [
    ...cut.dialogues.map((line) => ({
      dialogueId: line.id as string | null,
      offset: Math.max(0, line.startOffsetSeconds),
      rawText: stripEmotionMarkup(line.text),
    })),
    { dialogueId: null as string | null, offset: 0, rawText: `${cut.altKo} ${cut.altEn}`.trim() },
  ];

  const seenKinds = new Set<InteractiveSfxKind>();
  for (const source of beatSources) {
    if (!source.rawText || source.offset >= duration) continue;
    const normalized = source.rawText.toLowerCase();
    for (const rule of SFX_TRIGGER_RULES) {
      if (seenKinds.has(rule.kind)) continue;
      const token = rule.tokens.find((candidate) => normalized.includes(candidate.toLowerCase()));
      if (!token) continue;
      seenKinds.add(rule.kind);

      const tokenPos = normalized.indexOf(token.toLowerCase());
      const ratio = source.rawText.length > 0 ? Math.min(0.85, tokenPos / source.rawText.length) : 0;
      const atSeconds = roundTenth(
        Math.min(Math.max(0, duration - 0.3), source.offset + (source.dialogueId ? ratio * 1.4 : 0)),
      );
      sfxCues.push({
        id: `${cut.id}-sfx-${rule.kind}-${sfxCues.length + 1}`,
        kind: rule.kind,
        triggerToken: token,
        labelKo: rule.labelKo,
        labelEn: rule.labelEn,
        atSeconds,
        durationSeconds: rule.durationSeconds,
        gainDb: rule.gainDb,
        sourceDialogueId: source.dialogueId,
      });
      if (!matchedKeywords.includes(token)) matchedKeywords.push(token);
      if (!sfxMoodBias && rule.moodBias) sfxMoodBias = rule.moodBias;
    }
  }

  let sceneMood: MotionSceneMood =
    detectedEmotion !== "neutral"
      ? emotionToSceneMood(detectedEmotion)
      : (sfxMoodBias ?? cut.bgm.sceneMood);
  if (detectedEmotion === "tension" && sfxCues.some((cue) => cue.kind === "heartbeat-pulse")) {
    sceneMood = "tension";
  }

  const palette = BGM_MOOD_PALETTES[sceneMood];
  const combinedText = beatSources.map((source) => source.rawText).join(" ");
  const exclamationCount = (combinedText.match(/[!?]/g) ?? []).length;
  const tempoDelta = Math.min(12, exclamationCount * 3) + Math.round((cut.direction.intensity - 0.5) * 10);
  const tempoBpm = Math.max(58, Math.min(168, palette.baseBpm + tempoDelta));
  const crossfadeSeconds = resolveMoodTransitionCrossfade(palette, cut, options?.previousMood);
  const confidence = Math.min(
    0.98,
    roundTenth(0.58 + (detectedEmotion !== "neutral" ? 0.22 : 0) + Math.min(0.18, sfxCues.length * 0.08)),
  );
  sfxCues.sort((a, b) => a.atSeconds - b.atSeconds);

  return {
    cutId: cut.id,
    cutIndex,
    sceneMood,
    bgmEngineMood: palette.bgmEngineMood,
    moodLabelKo: palette.labelKo,
    moodLabelEn: palette.labelEn,
    detectedEmotion,
    tempoBpm,
    musicalKey: palette.musicalKey,
    instrumentPaletteKo: palette.instrumentPaletteKo,
    instrumentPaletteEn: palette.instrumentPaletteEn,
    crossfadeSeconds,
    duckingDb: cut.dialogues.length > 0 ? -8 : -3,
    sfxCues,
    matchedKeywords,
    confidence,
  };
}

/** 회차 전체의 컷별 오디오 무드·SFX 매칭 플랜을 만든다. */
export function matchEpisodeAudioMoods(episode: MotionEpisode): EpisodeAudioMoodPlan {
  let previousMood: MotionSceneMood | undefined;
  let totalDurationSeconds = 0;
  const cuts = episode.cuts.map((cut, cutIndex) => {
    totalDurationSeconds += clampCutDuration(cut.direction.durationSeconds);
    const matched = matchCutAudioMood(cut, { cutIndex, previousMood });
    previousMood = matched.sceneMood;
    return matched;
  });
  return {
    episodeId: episode.id,
    generatedMode: "local-deterministic-matcher",
    paidOverageBlocked: true,
    totalDurationSeconds: roundTenth(totalDurationSeconds),
    cuts,
  };
}

/** 오디오 무드·SFX 플랜을 WebVTT 큐 트랙으로 직렬화한다. */
export function serializeAudioMoodCuesVtt(
  episode: MotionEpisode,
  plan: EpisodeAudioMoodPlan,
  locale: "ko" | "en" = "ko",
): string {
  const blocks: string[] = [];
  let cursor = 0;
  episode.cuts.forEach((cut, idx) => {
    const duration = clampCutDuration(cut.direction.durationSeconds);
    const match = plan.cuts[idx];
    if (match) {
      const moodLabel = locale === "ko" ? match.moodLabelKo : match.moodLabelEn;
      blocks.push(
        `${formatCaptionTimestamp(cursor, ".")} --> ${formatCaptionTimestamp(cursor + duration, ".")}\n`
        + `[BGM] ${moodLabel} · ${match.tempoBpm} BPM · ${match.musicalKey} (fade ${match.crossfadeSeconds}s)`,
      );
      for (const sfx of match.sfxCues) {
        const sfxStart = cursor + sfx.atSeconds;
        const sfxEnd = Math.min(cursor + duration, sfxStart + sfx.durationSeconds);
        const sfxLabel = locale === "ko" ? sfx.labelKo : sfx.labelEn;
        blocks.push(
          `${formatCaptionTimestamp(sfxStart, ".")} --> ${formatCaptionTimestamp(sfxEnd, ".")}\n`
          + `[SFX] ${sfxLabel} (${sfx.triggerToken}) ${sfx.gainDb}dB`,
        );
      }
    }
    cursor += duration;
  });
  return blocks.length > 0 ? `WEBVTT\n\n${blocks.join("\n\n")}\n` : "WEBVTT\n";
}

// ---------------------------------------------------------------------------
// B. 다국어 더빙 큐시트 빌더 (KO / EN / JA + 무과금 TTS 라우팅 핸드오프)
// ---------------------------------------------------------------------------

export interface DubbingCueEntry {
  readonly cueId: string;
  readonly cutIndex: number;
  readonly cutId: string;
  readonly dialogueId: string;
  readonly characterId: string;
  readonly speakerName: string;
  readonly sourceText: string;
  readonly localizedScript: string;
  readonly emotion: DetectedEmotion;
  readonly voiceToneId: DubbingVoiceToneId;
  readonly voiceToneLabel: string;
  readonly speakingRate: number;
  readonly pitchSemitones: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly durationSeconds: number;
  readonly estimatedCharacters: number;
}

export interface TtsProviderHandoffProfile {
  readonly providerId: "elevenlabs" | "deepgram" | "gemini-tts";
  readonly displayName: string;
  readonly billingMode: "free-tier-or-byok-cap";
  readonly paidOverageBlocked: true;
  readonly modelHint: string;
  readonly defaultVoiceId: string;
  readonly maxFreeCharactersPerBatch: number;
  readonly estimatedCharacters: number;
  readonly withinFreeBudget: boolean;
}

export interface MultilingualDubbingSheet {
  readonly translationMode?: "browser";
  readonly locale: DubbingLocale;
  readonly localeLabel: string;
  readonly cues: readonly DubbingCueEntry[];
  readonly webvtt: string;
  readonly totalCharacters: number;
  readonly totalDurationSeconds: number;
}

export interface MultilingualDubbingPack {
  readonly episodeId: string;
  readonly generatedAtMode: "offline-cue-sheet-handoff";
  readonly paidOverageBlocked: true;
  readonly liveApiCallExecuted: false;
  readonly routingPolicy: {
    readonly paidOverageBlocked: true;
    readonly liveApiCallExecuted: false;
    readonly fallbackChain: readonly ["browser-web-speech", "gemini-tts", "deepgram", "elevenlabs"];
    readonly freeQuotaCeilingCharacters: number;
    readonly totalEstimatedCharacters: number;
    readonly overageRiskDetected: boolean;
  };
  readonly providerHandoffs: Readonly<Record<DubbingLocale, readonly TtsProviderHandoffProfile[]>>;
  readonly sheets: Readonly<Record<DubbingLocale, MultilingualDubbingSheet>>;
}

function presetIdToVoiceTone(
  presetId: VoiceCharacterPresetId | undefined,
  emotion: DetectedEmotion,
): DubbingVoiceToneId {
  if (emotion === "anger") return "heroic-action";
  if (emotion === "fear" || emotion === "tension") return "tense-whisper";
  if (emotion === "sorrow" || emotion === "romance") return "melancholic-soft";
  if (emotion === "joy" || emotion === "surprise") return "bright-lead";
  if (presetId === "passionate") return "heroic-action";
  if (presetId === "dramatic") return "tense-whisper";
  if (presetId === "mystic") return "mysterious-calm";
  if (presetId === "friendly") return "bright-lead";
  return "warm-narrator";
}

function adaptDialogueForLocale(cleanText: string, locale: DubbingLocale): string {
  if (locale === "ko") return cleanText;
  const matched = KNOWN_PHRASE_ADAPTATIONS.find((item) => cleanText.includes(item.match));
  if (matched) return locale === "en" ? matched.en : matched.ja;
  if (!/[가-힣]/u.test(cleanText)) return cleanText;
  return locale === "en" ? `[EN dubbing cue] ${cleanText}` : `[JA吹替キュー] ${cleanText}`;
}

function localizedSpeakerName(nameKo: string, nameEn: string, locale: DubbingLocale): string {
  if (locale === "ko") return nameKo || nameEn || "화자";
  if (locale === "en") return nameEn || nameKo || "Speaker";
  if (nameKo === "주인공" || nameEn.toLowerCase() === "hero") return "主人公";
  if (nameKo === "내레이터" || nameEn.toLowerCase() === "narrator") return "ナレーター";
  return nameEn || nameKo || "話者";
}

function escapeVtt(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 회차 대사를 한/영/일 3개 언어 동기화 더빙 큐시트·WebVTT·무과금 TTS 라우팅 JSON으로 빌드한다. */
export function buildMultilingualDubbingPack(
  episode: MotionEpisode,
  options?: {
    readonly voiceToneOverride?: DubbingVoiceToneId | null;
    readonly rateMultiplier?: number;
    readonly translations?: DubbingTranslations;
  },
): MultilingualDubbingPack {
  const charactersById = new Map(episode.characters.map((character) => [character.id, character]));
  const toneMap = new Map(DUBBING_VOICE_TONE_PRESETS.map((preset) => [preset.id, preset]));
  const rateMultiplier =
    options?.rateMultiplier && Number.isFinite(options.rateMultiplier)
      ? Math.min(1.4, Math.max(0.7, options.rateMultiplier))
      : 1;

  const locales: readonly DubbingLocale[] = ["ko", "en", "ja"];
  const sheets = {} as Record<DubbingLocale, MultilingualDubbingSheet>;
  const providerHandoffs = {} as Record<DubbingLocale, readonly TtsProviderHandoffProfile[]>;
  let grandTotalChars = 0;

  for (const locale of locales) {
    const cues: DubbingCueEntry[] = [];
    const lines = locale === "ko" ? undefined : options?.translations?.[locale];
    let cursor = 0;
    episode.cuts.forEach((cut, cutIndex) => {
      const cutDuration = clampCutDuration(cut.direction.durationSeconds);
      const cutStart = cursor;
      const cutEnd = cursor + cutDuration;
      cursor = cutEnd;
      const placed = cut.dialogues
        .map((dialogue) => ({
          dialogue,
          offset: Math.max(0, dialogue.startOffsetSeconds),
          cleanText: stripEmotionMarkup(dialogue.text).trim(),
        }))
        .filter((entry) => entry.offset < cutDuration && entry.cleanText.length > 0)
        .sort((a, b) => a.offset - b.offset);

      placed.forEach((entry, index) => {
        const startSeconds = roundTenth(cutStart + entry.offset);
        const nextStart = placed[index + 1] ? cutStart + placed[index + 1].offset : null;
        const endSeconds = roundTenth(
          nextStart !== null && nextStart > startSeconds ? Math.min(nextStart, cutEnd) : cutEnd,
        );
        const emotion = analyzeDialogueEmotion(entry.cleanText);
        const character = charactersById.get(entry.dialogue.characterId);
        const toneId = options?.voiceToneOverride ?? presetIdToVoiceTone(character?.presetId, emotion);
        const preset = toneMap.get(toneId) ?? DUBBING_VOICE_TONE_PRESETS[0];
        const cueId = `${cut.id}:${entry.dialogue.id}`;
        const translated = lines?.[cues.length];
        if (lines && (!translated || translated.cueId !== cueId || translated.sourceText !== entry.cleanText)) {
          throw new Error("더빙 번역과 원본 대사의 순서 또는 내용이 달라요.");
        }
        const localizedScript = translated
          ? checkedDubbingLine(translated.text)
          : adaptDialogueForLocale(entry.cleanText, locale);
        const speakerName = localizedSpeakerName(character?.nameKo ?? "", character?.nameEn ?? "", locale);
        const speakingRate = Math.round(preset.baseRate * LOCALE_RATE_SCALE[locale] * rateMultiplier * 100) / 100;
        const voiceToneLabel = locale === "ko" ? preset.labelKo : locale === "en" ? preset.labelEn : preset.labelJa;

        cues.push({
          cueId,
          cutIndex,
          cutId: cut.id,
          dialogueId: entry.dialogue.id,
          characterId: entry.dialogue.characterId,
          speakerName,
          sourceText: entry.cleanText,
          localizedScript,
          emotion,
          voiceToneId: preset.id,
          voiceToneLabel,
          speakingRate,
          pitchSemitones: preset.pitchSemitones,
          startSeconds,
          endSeconds,
          durationSeconds: roundTenth(Math.max(0.2, endSeconds - startSeconds)),
          estimatedCharacters: localizedScript.length,
        });
      });
    });

    if (lines && lines.length !== cues.length) throw new Error("더빙 번역의 대사 수가 달라요.");
    const vttBlocks = cues.map((cue) =>
      `${formatCaptionTimestamp(cue.startSeconds, ".")} --> ${formatCaptionTimestamp(cue.endSeconds, ".")} line:90%\n`
      + `<v ${escapeVtt(cue.speakerName)}>${escapeVtt(cue.localizedScript)}</v>`,
    );
    const totalCharacters = cues.reduce((sum, cue) => sum + cue.estimatedCharacters, 0);
    grandTotalChars += totalCharacters;
    const leadTone = toneMap.get(cues[0]?.voiceToneId ?? options?.voiceToneOverride ?? "warm-narrator")
      ?? DUBBING_VOICE_TONE_PRESETS[0];
    const voices = leadTone.providerVoices[locale];

    sheets[locale] = {
      ...(lines ? { translationMode: "browser" as const } : {}),
      locale,
      localeLabel: LOCALE_LABELS[locale],
      cues,
      webvtt: vttBlocks.length > 0 ? `WEBVTT\n\n${vttBlocks.join("\n\n")}\n` : "WEBVTT\n",
      totalCharacters,
      totalDurationSeconds: roundTenth(cursor),
    };
    providerHandoffs[locale] = [
      {
        providerId: "gemini-tts",
        displayName: "Gemini TTS",
        billingMode: "free-tier-or-byok-cap",
        paidOverageBlocked: true,
        modelHint: "gemini-tts-flash-preview",
        defaultVoiceId: voices.geminiTts,
        maxFreeCharactersPerBatch: 12000,
        estimatedCharacters: totalCharacters,
        withinFreeBudget: totalCharacters <= 12000,
      },
      {
        providerId: "deepgram",
        displayName: "Deepgram TTS",
        billingMode: "free-tier-or-byok-cap",
        paidOverageBlocked: true,
        modelHint: locale === "en" ? "aura-2-en" : `flux-tts-${locale}`,
        defaultVoiceId: voices.deepgram,
        maxFreeCharactersPerBatch: 10000,
        estimatedCharacters: totalCharacters,
        withinFreeBudget: totalCharacters <= 10000,
      },
      {
        providerId: "elevenlabs",
        displayName: "ElevenLabs (BYOK)",
        billingMode: "free-tier-or-byok-cap",
        paidOverageBlocked: true,
        modelHint: "eleven-multilingual-turbo",
        defaultVoiceId: voices.elevenlabs,
        maxFreeCharactersPerBatch: 8000,
        estimatedCharacters: totalCharacters,
        withinFreeBudget: totalCharacters <= 8000,
      },
    ];
  }

  const freeQuotaCeilingCharacters = 24000;
  return {
    episodeId: episode.id,
    generatedAtMode: "offline-cue-sheet-handoff",
    paidOverageBlocked: true,
    liveApiCallExecuted: false,
    routingPolicy: {
      paidOverageBlocked: true,
      liveApiCallExecuted: false,
      fallbackChain: ["browser-web-speech", "gemini-tts", "deepgram", "elevenlabs"],
      freeQuotaCeilingCharacters,
      totalEstimatedCharacters: grandTotalChars,
      overageRiskDetected: grandTotalChars > freeQuotaCeilingCharacters,
    },
    providerHandoffs,
    sheets,
  };
}
