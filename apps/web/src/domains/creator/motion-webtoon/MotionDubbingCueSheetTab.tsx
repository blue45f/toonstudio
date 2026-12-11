/**
 * 다국어 더빙 큐시트 탭 (KO / EN / JA + 보이스 톤 + 무과금 15초 미리듣기 + TTS 라우팅 핸드오프).
 */

import { Copy, Download, Square, Volume2 } from "lucide-react";
import type { JSX } from "react";

import {
  MAX_PREVIEW_CHARS,
  MAX_PREVIEW_SECONDS,
  UNSUPPORTED_SPEECH_FALLBACK_EN,
  UNSUPPORTED_SPEECH_FALLBACK_KO,
  buildSheetFreePoolTtsRequests,
  type DubbingPreviewControllerSnapshot,
} from "./motion-dubbing-voice-preview";
import {
  DUBBING_VOICE_TONE_PRESETS,
  type DubbingCueEntry,
  type DubbingLocale,
  type DubbingVoiceToneId,
  type MultilingualDubbingPack,
} from "./motion-interactive-director";
import { MotionDubbingTranslation, type MotionDubbingTranslationProps } from "./MotionDubbingTranslation";
import { serializeDubbingCuesToSubRipSrt } from "./scenario-node-to-motion-bridge";

export interface MotionDubbingCueSheetTabProps {
  readonly isKo: boolean;
  readonly episodeId: string;
  readonly dubbingLocale: DubbingLocale;
  readonly voiceToneOverride: DubbingVoiceToneId | "auto";
  readonly rateMultiplier: number;
  readonly dubbingPack: MultilingualDubbingPack;
  readonly previewSnapshot: DubbingPreviewControllerSnapshot;
  readonly btnClass: string;
  readonly onTranslate: MotionDubbingTranslationProps["onTranslate"];
  readonly onChangeLocale: (locale: DubbingLocale) => void;
  readonly onChangeVoiceTone: (tone: DubbingVoiceToneId | "auto") => void;
  readonly onChangeRate: (rate: number) => void;
  readonly onPreviewCue: (cue: DubbingCueEntry) => void;
  readonly onStopPreview: () => void;
  readonly onCopyJson: (payload: unknown, ko: string, en: string) => Promise<void>;
  readonly onDownloadFile: (content: string, fileName: string, mimeType: string, ko: string, en: string) => void;
}

const RATE_PRESETS: readonly { readonly value: number; readonly label: string }[] = [
  { value: 0.85, label: "0.85x" },
  { value: 1.0, label: "1.00x" },
  { value: 1.15, label: "1.15x" },
];

const DUBBING_LOCALES: readonly { readonly id: DubbingLocale; readonly label: string }[] = [
  { id: "ko", label: "한국어" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
];

function formatSec(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const rem = (safe - mins * 60).toFixed(1).padStart(4, "0");
  return `${mins}:${rem}`;
}

export function MotionDubbingCueSheetTab(props: MotionDubbingCueSheetTabProps): JSX.Element {
  const {
    isKo,
    episodeId,
    dubbingLocale,
    voiceToneOverride,
    rateMultiplier,
    dubbingPack,
    previewSnapshot,
    btnClass,
  } = props;
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const activeSheet = dubbingPack.sheets[dubbingLocale];
  const activeProviders = dubbingPack.providerHandoffs[dubbingLocale];
  const freeTtsRequests = buildSheetFreePoolTtsRequests(activeSheet, activeProviders);
  const showFallbackNotice =
    previewSnapshot.status === "unsupported"
    || previewSnapshot.status === "error"
    || Boolean(previewSnapshot.fallbackMessage);

  return (
    <div
      role="tabpanel"
      id="director-tabpanel-dubbing"
      aria-labelledby="director-tab-dubbing"
      data-testid="director-tabpanel-dubbing"
      className="min-w-0 space-y-3"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={pick("더빙 언어 선택", "Dubbing language")} className="fx-swipe-snap-rail min-w-0 max-w-full items-center gap-1.5 pr-6">
          {DUBBING_LOCALES.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`dubbing-locale-${item.id}`}
              aria-pressed={dubbingLocale === item.id}
              onClick={() => props.onChangeLocale(item.id)}
              className={
                dubbingLocale === item.id
                  ? `${btnClass} bg-accent text-on-accent`
                  : `${btnClass} border border-line bg-panel text-fg-2 hover:text-fg`
              }
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-fg-2">
            <span className="shrink-0 [word-break:keep-all]">{pick("보이스 톤", "Voice Tone")}</span>
            <select
              data-testid="dubbing-voice-tone-select"
              value={voiceToneOverride}
              onChange={(event) => props.onChangeVoiceTone(event.target.value as DubbingVoiceToneId | "auto")}
              className="min-h-11 max-w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <option value="auto">{pick("감정 자동 매칭", "Auto by emotion")}</option>
              {DUBBING_VOICE_TONE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {isKo ? preset.labelKo : preset.labelEn}
                </option>
              ))}
            </select>
          </label>

          <div role="group" aria-label={pick("말하기 속도", "Speaking rate")} className="flex flex-wrap gap-1">
            {RATE_PRESETS.map((rate) => (
              <button
                key={rate.value}
                type="button"
                aria-pressed={rateMultiplier === rate.value}
                onClick={() => props.onChangeRate(rate.value)}
                className={
                  rateMultiplier === rate.value
                    ? `${btnClass} bg-raised font-mono text-fg ring-1 ring-inset ring-accent`
                    : `${btnClass} border border-line bg-panel font-mono text-fg-2`
                }
              >
                {rate.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {dubbingLocale !== "ko" && (
        <MotionDubbingTranslation key={dubbingLocale} locale={dubbingLocale} isKo={isKo}
          btnClass={btnClass} dubbingPack={dubbingPack} onTranslate={props.onTranslate} />
      )}

      <div className="grid min-w-0 gap-2 sm:grid-cols-3" data-ink-stagger="panel">
        {activeProviders.map((provider) => (
          <div
            key={provider.providerId}
            data-testid={`dubbing-provider-${provider.providerId}`}
            className="atelier-surface-card ink-frame min-w-0 rounded-xl border border-line bg-card p-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg">{provider.displayName}</span>
              <span className="rounded bg-good-soft px-1.5 py-0.5 font-mono text-[11px] text-good tabular-nums">
                {provider.withinFreeBudget ? pick("무료 한도 내", "Within free cap") : pick("분할 권장", "Split batch")}
              </span>
            </div>
            <p className="mt-1 break-words font-mono text-[11px] text-fg-2 tabular-nums">
              {provider.defaultVoiceId} · {provider.estimatedCharacters}/{provider.maxFreeCharactersPerBatch} chars
            </p>
          </div>
        ))}
      </div>

      <div className="atelier-surface-card ink-frame min-w-0 rounded-xl border border-line bg-card p-3.5">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
              {pick(`동기화 더빙 큐 (${activeSheet.localeLabel})`, `Synchronized Cue Sheet (${activeSheet.localeLabel})`)}
            </h3>
            <span
              data-testid="dubbing-preview-limit-badge"
              className="rounded-lg border border-good/30 bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good tabular-nums [word-break:keep-all]"
            >
              {pick(
                `${MAX_PREVIEW_SECONDS}초 무료 미리듣기 · ${MAX_PREVIEW_CHARS}자 · ₩0`,
                `${MAX_PREVIEW_SECONDS}s Free Preview · ${MAX_PREVIEW_CHARS} chars · ₩0`,
              )}
            </span>
            <span
              data-testid="dubbing-cache-hit-badge"
              className="rounded-lg border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums [word-break:keep-all]"
            >
              {pick(
                `로컬 캐시 적중 ${previewSnapshot.cacheStats.hitCount}회`,
                `Local Cache Hits ${previewSnapshot.cacheStats.hitCount}`,
              )}
            </span>
          </div>
          <span className="font-mono text-xs text-fg-2 tabular-nums">
            {activeSheet.cues.length} cues · {activeSheet.totalCharacters} chars
          </span>
        </div>

        {showFallbackNotice && (
          <p
            role="status"
            data-testid="dubbing-preview-fallback-notice"
            className="mt-2.5 rounded-lg border border-warn/35 bg-warning-soft px-3 py-2 text-xs font-medium text-warn [word-break:keep-all]"
          >
            {pick(UNSUPPORTED_SPEECH_FALLBACK_KO, UNSUPPORTED_SPEECH_FALLBACK_EN)}
          </p>
        )}

        <ul className="mt-2.5 min-w-0 space-y-2">
          {activeSheet.cues.map((cue) => {
            const isPlayingThisCue =
              previewSnapshot.status === "playing" && previewSnapshot.activeCueId === cue.cueId;
            return (
              <li key={cue.cueId} className="ink-frame min-w-0 rounded-lg border border-line bg-panel p-2.5 text-xs">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-fg-2 tabular-nums">
                      <span className="font-sans font-semibold text-fg [word-break:keep-all]">{cue.speakerName}</span>
                      <span className="break-words [word-break:keep-all]">
                        {formatSec(cue.startSeconds)} → {formatSec(cue.endSeconds)} · {cue.voiceToneLabel} · {cue.speakingRate.toFixed(2)}x
                      </span>
                    </div>
                    <p
                      data-testid={`dubbing-cue-text-${cue.dialogueId}`}
                      className="mt-1 min-w-0 break-words text-fg [word-break:keep-all]"
                    >
                      {cue.localizedScript}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid={`dubbing-cue-preview-${cue.dialogueId}`}
                    aria-pressed={isPlayingThisCue}
                    aria-label={
                      isPlayingThisCue
                        ? pick(`${cue.speakerName} 대사 미리듣기 정지`, `Stop preview for ${cue.speakerName}`)
                        : pick(`${cue.speakerName} 대사 15초 무료 미리듣기`, `Preview 15s free dubbing for ${cue.speakerName}`)
                    }
                    onClick={() => (isPlayingThisCue ? props.onStopPreview() : props.onPreviewCue(cue))}
                    className={
                      isPlayingThisCue
                        ? `${btnClass} shrink-0 border border-accent bg-accent text-on-accent [word-break:keep-all]`
                        : `${btnClass} shrink-0 border border-line bg-card text-fg hover:border-accent/50 [word-break:keep-all]`
                    }
                  >
                    {isPlayingThisCue ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                    <span>{isPlayingThisCue ? pick("정지", "Stop") : pick("미리듣기", "Preview")}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <pre
          data-testid="dubbing-webvtt-preview"
          className="mt-3 max-h-36 max-w-full overflow-auto overscroll-contain rounded-lg border border-line bg-panel p-2.5 font-mono text-[11px] text-fg-2"
        >
          {activeSheet.webvtt}
        </pre>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="dubbing-copy-json"
          onClick={() => {
            void props.onCopyJson(
              {
                episodeId: dubbingPack.episodeId,
                locale: dubbingLocale,
                routingPolicy: dubbingPack.routingPolicy,
                providerHandoffs: activeProviders,
                sheet: activeSheet,
                freePoolTtsRequests: freeTtsRequests,
              },
              "다국어 더빙 큐시트 JSON을 복사했어요.",
              "Copied dubbing cue sheet JSON.",
            );
          }}
          className={`${btnClass} border border-line bg-panel text-fg hover:border-accent/50 [word-break:keep-all]`}
        >
          <Copy size={14} aria-hidden="true" />
          {pick("큐시트 JSON 복사", "Copy Cue Sheet JSON")}
        </button>
        <button
          type="button"
          data-testid="dubbing-copy-free-tts-json"
          onClick={() => {
            void props.onCopyJson(
              freeTtsRequests,
              "무료 풀(Gemini · Deepgram) TTS 요청 JSON을 복사했어요.",
              "Copied free-pool (Gemini · Deepgram) TTS request JSON.",
            );
          }}
          className={`${btnClass} border border-line bg-panel text-fg hover:border-accent/50 [word-break:keep-all]`}
        >
          <Copy size={14} aria-hidden="true" />
          {pick("무료 TTS 요청 JSON 복사", "Copy Free TTS Request JSON")}
        </button>
        <button
          type="button"
          data-testid="dubbing-download-json"
          onClick={() =>
            props.onDownloadFile(
              JSON.stringify(dubbingPack, null, 2),
              `motion-dubbing-pack-${episodeId}.json`,
              "application/json;charset=utf-8",
              "한/영/일 더빙 핸드오프 JSON을 내려받았어요.",
              "Downloaded multilingual dubbing JSON.",
            )
          }
          className={`${btnClass} border border-line bg-panel text-fg hover:border-accent/50 [word-break:keep-all]`}
        >
          <Download size={14} aria-hidden="true" />
          {pick("통합 JSON 내려받기", "Download Pack JSON")}
        </button>
        <button
          type="button"
          data-testid="dubbing-download-vtt"
          onClick={() =>
            props.onDownloadFile(
              activeSheet.webvtt,
              `motion-dubbing-${dubbingLocale}-${episodeId}.vtt`,
              "text/vtt;charset=utf-8",
              `${activeSheet.localeLabel} WebVTT를 내려받았어요.`,
              `Downloaded ${activeSheet.localeLabel} WebVTT.`,
            )
          }
          className={`${btnClass} border border-line bg-panel text-fg-2 hover:text-fg [word-break:keep-all]`}
        >
          <Download size={14} aria-hidden="true" />
          {pick("WebVTT 내려받기", "Download WebVTT")}
        </button>
        <button
          type="button"
          data-testid="dubbing-download-srt"
          onClick={() =>
            props.onDownloadFile(
              serializeDubbingCuesToSubRipSrt(activeSheet.cues),
              `motion-dubbing-${dubbingLocale}-${episodeId}.srt`,
              "application/x-subrip;charset=utf-8",
              `${activeSheet.localeLabel} SubRip(.srt) 자막을 내려받았어요.`,
              `Downloaded ${activeSheet.localeLabel} SubRip (.srt).`,
            )
          }
          className={`${btnClass} border border-line bg-panel text-fg-2 hover:text-fg [word-break:keep-all]`}
        >
          <Download size={14} aria-hidden="true" />
          {pick("SubRip (.srt) 내려받기", "Download SubRip (.srt)")}
        </button>
      </div>
    </div>
  );
}
