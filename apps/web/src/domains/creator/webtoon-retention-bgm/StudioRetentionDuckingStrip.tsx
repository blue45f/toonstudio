import { ChevronDown, Headphones, Volume1, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import {
  findStudioAudiovisualArtwork,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";

const FULL_GAIN_VOLUME = 1.0;
const DUCKED_GAIN_VOLUME = 0.35;
const SILENT_CAPTION_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

const DUCKING_STRIP_PRESET_IDS: readonly string[] = [
  "preset-ducking-guide",
  "preset-foley-turn",
];

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export interface StudioRetentionDuckingStripProps {
  readonly isKo: boolean;
  readonly scrollY: number;
  readonly focalY: number;
  readonly crossfadeActive: boolean;
  readonly averageRetentionScore: number;
  readonly paidWallReadinessScore: number;
}

/**
 * 연재 리듬·스크롤 BGM 패널 상단 시각 연출 스트립(av-ducking-stage).
 * 클릭 전 <audio>를 마운트하지 않으며 preload="none"과 -9 dB 더킹 미리듣기를 제공한다.
 */
export function StudioRetentionDuckingStrip({
  isKo,
  scrollY,
  focalY,
  crossfadeActive,
  averageRetentionScore,
  paidWallReadinessScore,
}: StudioRetentionDuckingStripProps): ReactElement {
  const pick = (ko: string, en: string): string => (isKo ? ko : en);
  const artwork = findStudioAudiovisualArtwork("av-ducking-stage");

  const presets = useMemo<readonly StudioAudiovisualPreset[]>(
    () =>
      STUDIO_AUDIOVISUAL_PRESETS_6.filter((item) => DUCKING_STRIP_PRESET_IDS.includes(item.id)),
    [],
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => presets[0]?.id ?? "preset-ducking-guide",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [ducked, setDucked] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activePreset =
    presets.find((item) => item.id === selectedPresetId) ??
    presets[0] ??
    STUDIO_AUDIOVISUAL_PRESETS_6[0]!;
  const liveVolume = ducked ? DUCKED_GAIN_VOLUME : FULL_GAIN_VOLUME;
  const scrollPct = Math.max(0, Math.min(100, Math.round((scrollY / 11200) * 100)));

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = liveVolume;
    }
  }, [audioOpen, liveVolume, activePreset.id]);

  return (
    <div
      data-testid="retention-ducking-visual-strip"
      className="grid gap-3 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all] md:grid-cols-[200px_minmax(0,1fr)]"
    >
      <div className="overflow-hidden rounded-lg border border-line bg-canvas">
        <img
          src={artwork.src}
          alt={pick(artwork.titleKo, artwork.titleEn)}
          width={artwork.width}
          height={artwork.height}
          loading="lazy"
          decoding="async"
          className="aspect-video h-full w-full object-cover"
        />
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-accent bg-accent-soft px-2 py-0.5 font-semibold text-accent">
              {pick(artwork.tagKo, artwork.tagEn)}
            </span>
            <span className="font-bold text-fg">
              {pick(artwork.titleKo, artwork.titleEn)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-fg-2">
              {pick(`초점 Y=${focalY}px (${scrollPct}%)`, `Focal Y=${focalY}px (${scrollPct}%)`)}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-semibold ${
                crossfadeActive ? "bg-accent-soft text-accent" : "bg-raised text-fg-2"
              }`}
            >
              {crossfadeActive ? pick("전환 겹침", "Overlap") : pick("단일 트랙", "Single")}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {presets.map((preset) => {
            const active = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`retention-av-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => setSelectedPresetId(preset.id)}
                className={`min-h-11 cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-canvas text-fg-2 hover:bg-raised"
                }`}
              >
                {pick(preset.titleKo, preset.titleEn)}
              </button>
            );
          })}

          <button
            type="button"
            data-testid="retention-av-audition-toggle"
            aria-expanded={audioOpen}
            onClick={() => setAudioOpen((open) => !open)}
            className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
              audioOpen
                ? "border-accent bg-accent text-on-accent"
                : "border-accent bg-accent-soft text-accent hover:bg-accent/15"
            }`}
          >
            <Headphones className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {audioOpen
                ? pick("청음 닫기", "Hide audio")
                : pick(activePreset.audioLabelKo, activePreset.audioLabelEn)}
            </span>
          </button>

          <button
            type="button"
            data-testid="retention-av-duck-toggle"
            aria-pressed={ducked}
            onClick={() => setDucked((prev) => !prev)}
            className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
              ducked
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-canvas text-fg hover:bg-raised"
            }`}
          >
            {ducked ? (
              <Volume1 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {ducked ? pick("-9 dB 더킹 켜짐", "-9 dB Duck ON") : pick("0 dB 원음", "0 dB Full")}
            </span>
          </button>
        </div>

        {audioOpen ? (
          <div
            data-testid="retention-av-audio-player"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas p-2"
          >
            <audio
              key={activePreset.id}
              ref={audioRef}
              data-testid="retention-av-audition-audio"
              data-volume={liveVolume.toFixed(2)}
              controls
              preload="none"
              src={activePreset.audioSrc}
              aria-label={pick(activePreset.audioLabelKo, activePreset.audioLabelEn)}
              className="h-11 min-w-0 flex-1"
            >
              <track
                kind="captions"
                src={SILENT_CAPTION_VTT}
                srcLang={isKo ? "ko" : "en"}
                label={pick("자막", "Captions")}
              />
            </audio>
            <span
              data-testid="retention-av-volume-readout"
              className="font-mono text-xs font-semibold text-fg-2 tabular-nums"
            >
              {`${Math.round(liveVolume * 100)}% · ${activePreset.loudnessLufs} LUFS`}
            </span>
          </div>
        ) : null}

        <details className="group rounded-lg border border-line bg-panel/60 px-2.5 py-0.5">
          <summary
            className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
          >
            <span>
              {pick(
                `스튜디오 안내 · 평균 ${averageRetentionScore}점 · 유료 준비도 ${paidWallReadinessScore}점`,
                `Studio guide · Avg ${averageRetentionScore} · Paywall ${paidWallReadinessScore}`,
              )}
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-1.5 border-t border-line/70 py-2 text-xs leading-relaxed text-fg-2">
            <p className="m-0">
              {pick(
                "무료 1~5화 리듬 병목을 진단하고, 스크롤 연동 BGM·SFX 큐시트, 크래시 마지막 1획 복원, 붉은펜 첨삭 카드를 한곳에서 다뤄요.",
                "Diagnose EP.1-5 pacing dips, author scroll-synced BGM/SFX cue sheets, verify OPFS last-stroke WAL recovery, and package redpen critique cards.",
              )}
            </p>
            <p className="m-0 text-fg-3">{pick(artwork.captionKo, artwork.captionEn)}</p>
          </div>
        </details>
      </div>
    </div>
  );
}
