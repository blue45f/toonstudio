import { ChevronDown, Film, Headphones, Volume1, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";

import {
  findStudioAudiovisualArtwork,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";

import type { ShortformAspectPreset, ShortformFps } from "./timelapse-stage-types";

const FULL_GAIN_VOLUME = 1.0;
const DUCKED_GAIN_VOLUME = 0.35;
const SILENT_CAPTION_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

const SHORTFORM_PRESET_IDS: readonly string[] = [
  "preset-shortform-hook",
  "preset-lighting-dusk",
  "preset-camera-dolly",
];

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export interface ShortformBeatAuditionStripProps {
  readonly aspectPreset: ShortformAspectPreset;
  readonly fps: ShortformFps;
  readonly targetDurationSec: number;
  readonly isEn: boolean;
}

/**
 * 숏폼 타임랩스 플래너 상단 비트·영상 레퍼런스 연출 스트립(av-shortform-beat).
 * 클릭 전까지 <audio>/<video>를 마운트하지 않으며 preload="none" · playsInline을 유지한다.
 */
export function ShortformBeatAuditionStrip({
  aspectPreset,
  fps,
  targetDurationSec,
  isEn,
}: ShortformBeatAuditionStripProps): ReactElement {
  const pick = (ko: string, en: string): string => (isEn ? en : ko);
  const artwork = findStudioAudiovisualArtwork("av-shortform-beat");

  const presets = useMemo<readonly StudioAudiovisualPreset[]>(
    () =>
      STUDIO_AUDIOVISUAL_PRESETS_6.filter((item) => SHORTFORM_PRESET_IDS.includes(item.id)),
    [],
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => presets[0]?.id ?? "preset-shortform-hook",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [ducked, setDucked] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activePreset =
    presets.find((item) => item.id === selectedPresetId) ??
    presets[0] ??
    STUDIO_AUDIOVISUAL_PRESETS_6[0]!;
  const liveVolume = ducked ? DUCKED_GAIN_VOLUME : FULL_GAIN_VOLUME;

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = liveVolume;
    }
  }, [audioOpen, liveVolume, activePreset.id]);

  return (
    <div
      data-testid="shortform-beat-visual-strip"
      className="grid gap-3 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all] sm:grid-cols-[180px_minmax(0,1fr)]"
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

      <div className="flex min-w-0 flex-col justify-between gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <AudioSpectrumMeter
              mode="ost"
              size="compact"
              bars={10}
              bpm={fps === 60 ? 132 : 120}
              active={audioOpen || videoOpen}
            />
            <span className="truncate font-bold text-fg">
              {pick(artwork.titleKo, artwork.titleEn)}
            </span>
          </div>
          <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
            {`${aspectPreset} · ${fps}fps · ${targetDurationSec}s`}
          </span>
        </div>

        <div
          role="group"
          aria-label={pick("숏폼 비트 프리셋 선택", "Shortform beat presets")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {presets.map((preset) => {
            const active = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`shortform-av-preset-${preset.id}`}
                aria-pressed={active}
                onClick={() => setSelectedPresetId(preset.id)}
                className={`min-h-11 cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-canvas text-fg-2 hover:bg-raised"
                }`}
              >
                {pick(preset.badgeKo, preset.badgeEn)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="shortform-av-audio-toggle"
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
                ? pick("비트 청음 닫기", "Hide beat audio")
                : pick(activePreset.audioLabelKo, activePreset.audioLabelEn)}
            </span>
          </button>

          <button
            type="button"
            data-testid="shortform-av-duck-toggle"
            aria-pressed={ducked}
            onClick={() => setDucked((prev) => !prev)}
            className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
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
            <span>{ducked ? pick("-9 dB 더킹", "-9 dB Duck") : pick("0 dB 원음", "0 dB Full")}</span>
          </button>

          {activePreset.videoSrc ? (
            <button
              type="button"
              data-testid="shortform-av-video-toggle"
              aria-expanded={videoOpen}
              onClick={() => setVideoOpen((open) => !open)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                videoOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-canvas text-fg hover:bg-raised"
              }`}
            >
              <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{videoOpen ? pick("훅 영상 닫기", "Hide hook clip") : pick("훅 영상 미리보기", "Preview hook clip")}</span>
            </button>
          ) : null}
        </div>

        {audioOpen ? (
          <div
            data-testid="shortform-av-audio-player"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas p-2"
          >
            <audio
              key={activePreset.id}
              ref={audioRef}
              data-testid="shortform-av-audio"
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
                srcLang={isEn ? "en" : "ko"}
                label={pick("자막", "Captions")}
              />
            </audio>
            <span className="font-mono text-xs font-semibold text-fg-2 tabular-nums">
              {`${Math.round(liveVolume * 100)}% · ${activePreset.loudnessLufs} LUFS`}
            </span>
          </div>
        ) : null}

        {videoOpen && activePreset.videoSrc ? (
          <div
            data-testid="shortform-av-video-player"
            className="overflow-hidden rounded-lg border border-line bg-canvas"
          >
            <video
              key={activePreset.videoSrc}
              data-testid="shortform-av-video"
              controls
              preload="none"
              playsInline
              poster={activePreset.videoPoster}
              src={activePreset.videoSrc}
              aria-label={pick(activePreset.titleKo, activePreset.titleEn)}
              className="max-h-56 w-full object-contain bg-panel"
            >
              <track
                kind="captions"
                src={SILENT_CAPTION_VTT}
                srcLang={isEn ? "en" : "ko"}
                label={pick("자막", "Captions")}
              />
            </video>
          </div>
        ) : null}

        <details className="group rounded-lg border border-line bg-panel/60 px-2.5 py-0.5">
          <summary
            className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
          >
            <span>{pick("숏폼 비트·공정 타임랩스 설계 안내", "Shortform beat & stage planner guide")}</span>
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-1.5 border-t border-line/70 py-2 text-xs leading-relaxed text-fg-2">
            <p className="m-0">
              {pick(
                "콘티, 선화, 밑색, 명암, 식자 공정과 원고 컷 배열을 바탕으로 9:16·1:1 SNS 홍보용 카메라 팬, 줌, 공정 디졸브 타임라인과 자막 큐를 로컬에서 ₩0으로 설계해요.",
                "Design 9:16 and 1:1 promo pans, zooms, stage dissolves, and subtitle cues locally at zero server cost.",
              )}
            </p>
            <p className="m-0 text-fg-3">{pick(artwork.captionKo, artwork.captionEn)}</p>
          </div>
        </details>
      </div>
    </div>
  );
}
