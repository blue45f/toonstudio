import { Headphones, Radio, SlidersHorizontal, Square } from "lucide-react";
import { useState, type ReactElement } from "react";

import { findStudioAudiovisualArtwork } from "@/shared/audio/studio-audiovisual-packs";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { SpaceAtmosphere } from "./hud/SpaceAtmosphereSettings";

export interface VirtualSpaceAmbientLoungeStripProps {
  readonly atmosphere: SpaceAtmosphere;
  readonly onChangeAtmosphere: (next: SpaceAtmosphere) => void;
  readonly onOpenAudioSettings?: () => void;
  readonly compact?: boolean;
  readonly hideAtmosphereControls?: boolean;
}

const EMPTY_VTT_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const RADIO_PREVIEWS = [
  {
    id: "rain-piano",
    src: "/audio/flow-radio/storyboard-rain-piano.mp3",
    ko: "빗소리 피아노",
    en: "Rain Piano",
  },
  {
    id: "lineart-lofi",
    src: "/audio/flow-radio/ink-lineart-lofi.mp3",
    ko: "선화 로파이",
    en: "Lineart Lo-Fi",
  },
] as const;

const ATMOSPHERE_OPTIONS: readonly {
  readonly id: SpaceAtmosphere;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "balanced", ko: "일상", en: "Balanced" },
  { id: "focus", ko: "집중", en: "Focus" },
  { id: "lively", ko: "활기", en: "Lively" },
];

/**
 * 버추얼 작업실 공간 음향 · 집중 라디오 라운지 시각 프리뷰 스트립.
 * - 100dvh 2D/3D 스테이지 캔버스를 가리지 않도록 좌상단 접이식 드로어 또는 설정 패널 안에만 마운트한다.
 * - 초기 마운트에는 audio 요소를 생성하지 않으며 클릭 시 preload="none"으로 마운트한다.
 */
export function VirtualSpaceAmbientLoungeStrip({
  atmosphere,
  onChangeAtmosphere,
  onOpenAudioSettings,
  compact = false,
  hideAtmosphereControls = false,
}: VirtualSpaceAmbientLoungeStripProps): ReactElement {
  const bt = useBilingual("VirtualSpaceAmbientLoungeStrip");
  const [activeRadioId, setActiveRadioId] = useState<string | null>(null);
  const loungeArt = findStudioAudiovisualArtwork("av-spatial-lounge");
  const activeRadio = RADIO_PREVIEWS.find((item) => item.id === activeRadioId) ?? null;

  return (
    <section
      data-testid={compact ? "virtual-space-drawer-lounge-strip" : "virtual-space-ambient-lounge-strip"}
      aria-label={bt("공간 음향 · 집중 라디오 라운지", "Spatial ambience & focus radio lounge")}
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          <img
            src="/brand/atelier-page-heroes/hero-virtual-space.webp"
            alt={bt("함께 머무는 버추얼 작업실 전경", "Collaborative virtual studio overview")}
            width={960}
            height={540}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              const target = event.currentTarget;
              if (!target.dataset.fallbackApplied) {
                target.dataset.fallbackApplied = "1";
                target.src = "/brand/gemini-veo-studies/study-atelier-tilt.webp";
              } else {
                target.style.display = "none";
              }
            }}
            className="aspect-video w-full object-cover"
          />
        </div>
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          <img
            src={loungeArt.src}
            alt={bt(loungeArt.titleKo, loungeArt.titleEn)}
            width={loungeArt.width}
            height={loungeArt.height}
            loading="lazy"
            decoding="async"
            onError={(event) => {
              const target = event.currentTarget;
              if (!target.dataset.fallbackApplied) {
                target.dataset.fallbackApplied = "1";
                target.src = "/assets/atelier/rhythm-foley/foley-rainy-atelier-lamp.webp";
              } else {
                target.style.display = "none";
              }
            }}
            className="aspect-video w-full object-cover"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <Radio size={14} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("함께 머무는 공간 음향 라운지", "Spatial Ambience & Focus Radio")}</span>
        </span>
        <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">
          {bt("최대 25% · -9 dB 더킹", "25% cap · -9 dB duck")}
        </span>
      </div>

      {!hideAtmosphereControls ? (
        <div
          role="group"
          aria-label={bt("작업실 분위기 전환", "Room atmosphere preset")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {ATMOSPHERE_OPTIONS.map((option) => {
            const selected = atmosphere === option.id;
            return (
              <button
                key={option.id}
                type="button"
                data-testid={`space-lounge-atmosphere-${option.id}`}
                aria-pressed={selected}
                onClick={() => onChangeAtmosphere(option.id)}
                className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  selected
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                {bt(option.ko, option.en)}
              </button>
            );
          })}

          {onOpenAudioSettings ? (
            <button
              type="button"
              data-testid="space-lounge-open-settings"
              onClick={onOpenAudioSettings}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-accent hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>{bt("전체 오디오 설정", "Audio Settings")}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      <div
        role="group"
        aria-label={bt("집중 라디오 미리 듣기", "Focus radio quick audition")}
        className="flex flex-wrap items-center gap-1.5"
      >
        {RADIO_PREVIEWS.map((track) => {
          const open = activeRadioId === track.id;
          return (
            <button
              key={track.id}
              type="button"
              data-testid={`space-lounge-radio-${track.id}`}
              aria-pressed={open}
              onClick={() => setActiveRadioId(open ? null : track.id)}
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                open
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
              }`}
            >
              {open ? (
                <Square size={13} aria-hidden="true" />
              ) : (
                <Headphones size={13} aria-hidden="true" />
              )}
              <span>{bt(track.ko, track.en)}</span>
            </button>
          );
        })}
      </div>

      {activeRadio ? (
        <audio
          data-testid="space-lounge-radio-audio"
          src={activeRadio.src}
          controls
          preload="none"
          className="w-full"
          aria-label={bt(activeRadio.ko, activeRadio.en)}
        >
          <track
            kind="captions"
            src={EMPTY_VTT_URI}
            srcLang={bt("ko", "en") === "en" ? "en" : "ko"}
            label={bt(activeRadio.ko, activeRadio.en)}
          />
        </audio>
      ) : null}

      <details className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
        <summary className="cursor-pointer select-none text-xs font-medium text-fg-2">
          {bt("공간 음향 안내", "Spatial audio notes")}
        </summary>
        <p className="mt-1.5 text-xs leading-relaxed text-fg-2">
          {bt(
            "2D 작업실을 거닐며 필요할 때만 집중 라디오와 근접 음성을 켜요. 허들 대화 중에는 배경 음량을 자동으로 낮춰요.",
            "Turn on focus radio and proximity voice only when needed while walking the 2D studio. Background gain ducks automatically during voice huddles.",
          )}
        </p>
      </details>
    </section>
  );
}
