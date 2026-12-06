/**
 * 다국어 더빙 큐시트 탭 (KO / EN / JA + 보이스 톤 + 무과금 TTS 라우팅 핸드오프).
 */

import { Copy, Download } from "lucide-react";
import type { JSX } from "react";

import {
  DUBBING_VOICE_TONE_PRESETS,
  type DubbingLocale,
  type DubbingVoiceToneId,
  type MultilingualDubbingPack,
} from "./motion-interactive-director";

export interface MotionDubbingCueSheetTabProps {
  readonly isKo: boolean;
  readonly episodeId: string;
  readonly dubbingLocale: DubbingLocale;
  readonly voiceToneOverride: DubbingVoiceToneId | "auto";
  readonly rateMultiplier: number;
  readonly dubbingPack: MultilingualDubbingPack;
  readonly btnClass: string;
  readonly onChangeLocale: (locale: DubbingLocale) => void;
  readonly onChangeVoiceTone: (tone: DubbingVoiceToneId | "auto") => void;
  readonly onChangeRate: (rate: number) => void;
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
    btnClass,
  } = props;
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const activeSheet = dubbingPack.sheets[dubbingLocale];
  const activeProviders = dubbingPack.providerHandoffs[dubbingLocale];

  return (
    <div
      role="tabpanel"
      id="director-tabpanel-dubbing"
      aria-labelledby="director-tab-dubbing"
      data-testid="director-tabpanel-dubbing"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={pick("더빙 언어 선택", "Dubbing language")} className="fx-swipe-snap-rail max-w-full items-center gap-1.5 pr-6">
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

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-fg-2">
            <span>{pick("보이스 톤", "Voice Tone")}</span>
            <select
              data-testid="dubbing-voice-tone-select"
              value={voiceToneOverride}
              onChange={(event) => props.onChangeVoiceTone(event.target.value as DubbingVoiceToneId | "auto")}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <option value="auto">{pick("감정 자동 매칭", "Auto by emotion")}</option>
              {DUBBING_VOICE_TONE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {isKo ? preset.labelKo : preset.labelEn}
                </option>
              ))}
            </select>
          </label>

          <div role="group" aria-label={pick("말하기 속도", "Speaking rate")} className="flex gap-1">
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

      <div className="grid gap-2 sm:grid-cols-3" data-ink-stagger="panel">
        {activeProviders.map((provider) => (
          <div
            key={provider.providerId}
            data-testid={`dubbing-provider-${provider.providerId}`}
            className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-fg">{provider.displayName}</span>
              <span className="rounded bg-good-soft px-1.5 py-0.5 font-mono text-[11px] text-good tabular-nums">
                {provider.withinFreeBudget ? pick("무료 한도 내", "Within free cap") : pick("분할 권장", "Split batch")}
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-fg-2 tabular-nums">
              {provider.defaultVoiceId} · {provider.estimatedCharacters}/{provider.maxFreeCharactersPerBatch} chars
            </p>
          </div>
        ))}
      </div>

      <div className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
            {pick(`동기화 더빙 큐 (${activeSheet.localeLabel})`, `Synchronized Cue Sheet (${activeSheet.localeLabel})`)}
          </h3>
          <span className="font-mono text-xs text-fg-2 tabular-nums">
            {activeSheet.cues.length} cues · {activeSheet.totalCharacters} chars
          </span>
        </div>
        <ul className="mt-2.5 space-y-2">
          {activeSheet.cues.map((cue) => (
            <li key={cue.cueId} className="ink-frame rounded-lg border border-line bg-panel p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-fg-2 tabular-nums">
                <span className="font-sans font-semibold text-fg">{cue.speakerName}</span>
                <span>
                  {formatSec(cue.startSeconds)} → {formatSec(cue.endSeconds)} · {cue.voiceToneLabel} · {cue.speakingRate.toFixed(2)}x
                </span>
              </div>
              <p data-testid={`dubbing-cue-text-${cue.dialogueId}`} className="mt-1 text-fg [word-break:keep-all]">
                {cue.localizedScript}
              </p>
            </li>
          ))}
        </ul>
        <pre
          data-testid="dubbing-webvtt-preview"
          className="mt-3 max-h-36 overflow-auto overscroll-contain rounded-lg border border-line bg-panel p-2.5 font-mono text-[11px] text-fg-2"
        >
          {activeSheet.webvtt}
        </pre>
      </div>

      <div className="flex flex-wrap items-center gap-2">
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
              },
              "다국어 더빙 큐시트 JSON을 복사했어요.",
              "Copied dubbing cue sheet JSON.",
            );
          }}
          className={`${btnClass} border border-line bg-panel text-fg hover:border-accent/50`}
        >
          <Copy size={14} aria-hidden="true" />
          {pick("큐시트 JSON 복사", "Copy Cue Sheet JSON")}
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
          className={`${btnClass} border border-line bg-panel text-fg hover:border-accent/50`}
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
          className={`${btnClass} border border-line bg-panel text-fg-2 hover:text-fg`}
        >
          <Download size={14} aria-hidden="true" />
          {pick("WebVTT 내려받기", "Download WebVTT")}
        </button>
      </div>
    </div>
  );
}
