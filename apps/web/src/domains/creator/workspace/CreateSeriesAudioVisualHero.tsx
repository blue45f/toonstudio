import { Film, Headphones, Play, X } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";

import {
  findStudioAudiovisualArtwork,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn, formatCount } from "@/shared/lib/utils";

export interface CreateSeriesAudioVisualHeroProps {
  readonly seriesTitle: string;
  readonly episodeCount: number;
  readonly views: number;
  readonly likes: number;
  readonly disclosureCount: number;
  readonly disclosureBody?: ReactNode;
}

const SERIES_PRESET_IDS = [
  "preset-camera-dolly",
  "preset-lighting-dusk",
  "preset-spatial-radio",
] as const;

const SERIES_PRESETS: readonly StudioAudiovisualPreset[] = SERIES_PRESET_IDS
  .map((id) => STUDIO_AUDIOVISUAL_PRESETS_6.find((preset) => preset.id === id))
  .filter((preset): preset is StudioAudiovisualPreset => Boolean(preset));

const PILL_BTN =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function buildSeriesCaptionVtt(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} - ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

export function CreateSeriesAudioVisualHero({
  seriesTitle,
  episodeCount,
  views,
  likes,
  disclosureCount,
  disclosureBody,
}: CreateSeriesAudioVisualHeroProps) {
  const t = useBilingual("CreateSeriesPage");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const [selectedId, setSelectedId] = useState<string>(
    SERIES_PRESETS[0]?.id ?? "preset-camera-dolly",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);

  const activePreset =
    SERIES_PRESETS.find((item) => item.id === selectedId) ?? SERIES_PRESETS[0]!;
  const activeArtwork = findStudioAudiovisualArtwork(activePreset.artworkId);
  const presetTitle = isKo ? activePreset.titleKo : activePreset.titleEn;
  const presetBadge = isKo ? activePreset.badgeKo : activePreset.badgeEn;
  const presetAudioLabel = isKo ? activePreset.audioLabelKo : activePreset.audioLabelEn;
  const artworkTag = isKo ? activeArtwork.tagKo : activeArtwork.tagEn;
  const artworkCaption = isKo ? activeArtwork.captionKo : activeArtwork.captionEn;

  const handleSelectPreset = (id: string) => {
    setSelectedId(id);
    setAudioOpen(false);
    setVideoOpen(false);
  };

  return (
    <div data-testid="series-audiovisual-hero" className="mt-5 space-y-3">
      <AtelierPageVisualHero
        testId="hero-create-series"
        imageSrc="/brand/atelier-page-heroes/hero-create-series.webp"
        imageAlt={t(
          `${seriesTitle} 시리즈 무대와 사운드 아틀리에 일러스트`,
          `${seriesTitle} series stage and soundtrack atelier illustration`,
        )}
        eyebrow={t("시리즈 무대 · 사운드", "Series stage & sound")}
        title={t("시리즈 무대와 회차 흐름", "Series stage & episode flow")}
        subtitle={t(
          "회차 목록과 어울리는 배경 사운드를 바로 들어봐요.",
          "Audition ambient soundtracks that match your episode flow.",
        )}
        chips={[
          { label: t("회차", "Episodes"), value: `${episodeCount}` },
          { label: t("조회", "Views"), value: formatCount(views) },
          { label: t("좋아요", "Likes"), value: formatCount(likes) },
        ]}
        disclosureLabel={disclosureBody ? t("시리즈 소개·태그·갱신 정보", "Series synopsis, tags & stats") : undefined}
        disclosureCount={disclosureBody ? disclosureCount : undefined}
      >
        {disclosureBody}
      </AtelierPageVisualHero>

      <PageExtra>
        <section
          data-testid="series-sound-audition-strip"
          aria-label={t("시리즈 사운드 무드 및 연출 스터디 미리듣기", "Series sound mood and motion study audition")}
          className="rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="text-xs font-bold text-fg">
                {t("연재 사운드 무드 오디션", "Series mood soundtrack audition")}
              </span>
              <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                {artworkTag} · {presetBadge}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AudioSpectrumMeter
                active={audioOpen || videoOpen}
                mode="ost"
                size="compact"
                bars={6}
                bpm={112}
              />
              <button
                type="button"
                data-testid="series-audition-audio-btn"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className={cn(
                  PILL_BTN,
                  audioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                )}
              >
                {audioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                {audioOpen ? t("오디오 닫기", "Close audio") : t("배경음 미리듣기", "Audition BGM")}
              </button>
              {activePreset.videoSrc ? (
                <button
                  type="button"
                  data-testid="series-audition-video-btn"
                  aria-pressed={videoOpen}
                  onClick={() => setVideoOpen((prev) => !prev)}
                  className={cn(
                    PILL_BTN,
                    videoOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                  )}
                >
                  {videoOpen ? <X size={13} aria-hidden="true" /> : <Film size={13} aria-hidden="true" />}
                  {videoOpen ? t("영상 닫기", "Close study") : t("무드 영상 보기", "Watch mood study")}
                </button>
              ) : null}
            </div>
          </div>

          <div
            role="group"
            aria-label={t("시리즈 배경음 분위기 선택", "Select series soundtrack mood")}
            className="mt-2.5 flex flex-wrap gap-2"
          >
            {SERIES_PRESETS.map((preset) => {
              const active = preset.id === activePreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`series-mood-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={cn(
                    PILL_BTN,
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
                  )}
                >
                  {isKo ? preset.titleKo : preset.titleEn}
                </button>
              );
            })}
          </div>

          {audioOpen ? (
            <div data-testid="series-audition-audio-slot" className="mt-3 rounded-xl border border-accent/40 bg-panel p-3">
              <span className="mb-2 block text-xs font-semibold text-fg">
                {presetAudioLabel} · {activePreset.loudnessLufs} LUFS
              </span>
              <audio
                key={activePreset.id}
                data-testid="series-audition-audio"
                controls
                preload="none"
                src={activePreset.audioSrc}
                aria-label={presetAudioLabel}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={buildSeriesCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={t("자막", "Captions")}
                  default
                />
              </audio>
            </div>
          ) : null}

          {videoOpen && activePreset.videoSrc ? (
            <div data-testid="series-audition-video-slot" className="mt-3 overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
              <video
                key={activePreset.id}
                data-testid="series-audition-video"
                controls
                preload="none"
                playsInline
                poster={activePreset.videoPoster}
                src={activePreset.videoSrc}
                aria-label={`${presetTitle} ${t("무드 스터디 영상", "mood study video")}`}
                className="aspect-video w-full rounded-lg object-cover"
              >
                <track
                  kind="captions"
                  src={buildSeriesCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={t("자막", "Captions")}
                  default
                />
              </video>
            </div>
          ) : null}
        </section>
      </PageExtra>
    </div>
  );
}
