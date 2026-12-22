import { Camera, Film, Play, Square, Sun } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  STUDIO_AUDIOVISUAL_PRESETS_6,
  findStudioAudiovisualArtwork,
} from "@/shared/audio/studio-audiovisual-packs";

import type { CinemaFocalLengthMm } from "./cinematography-camera-engine";

export interface CinematographyVisualStudyStripProps {
  readonly locale: "ko" | "en";
  readonly activeFocalMm: CinemaFocalLengthMm;
  readonly onApplyFocal: (focalMm: CinemaFocalLengthMm) => void;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const EMPTY_VTT_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const STUDY_CARDS = [
  {
    id: "dolly",
    artworkId: "av-camera-dolly" as const,
    presetId: "preset-camera-dolly",
    recommendedMm: 24 as CinemaFocalLengthMm,
    fallbackPoster: "/brand/gemini-veo-studies/study-hanok-dolly.webp",
    lensLabelKo: "24mm 광각 적용",
    lensLabelEn: "Apply 24mm Wide",
  },
  {
    id: "lighting",
    artworkId: "av-lighting-shift" as const,
    presetId: "preset-lighting-dusk",
    recommendedMm: 85 as CinemaFocalLengthMm,
    fallbackPoster: "/brand/gemini-veo-studies/study-dusk-lighting.webp",
    lensLabelKo: "85mm 인물 적용",
    lensLabelEn: "Apply 85mm Portrait",
  },
] as const;

/**
 * 시네마토그래피 카메라 달리·황혼 광원 전환 16:9 Veo 레퍼런스 스터디 스트립.
 * 초기 마운트 시 video 요소를 생성하지 않으며 클릭 시 preload="none" playsInline으로 마운트한다.
 */
export function CinematographyVisualStudyStrip(
  props: CinematographyVisualStudyStripProps,
): ReactElement {
  const isEn = props.locale === "en";
  const pick = (ko: string, en: string): string => (isEn ? en : ko);
  const [openClipId, setOpenClipId] = useState<string | null>(null);

  return (
    <div
      data-testid="cinematography-visual-study-strip"
      className="space-y-2.5 rounded-lg border border-line bg-card p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
          <Film className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>
            {pick(
              "16:9 카메라 달리 · 광원 전환 Veo 스터디",
              "16:9 Camera Dolly & Lighting Shift Veo Studies",
            )}
          </span>
        </div>
        <span className="rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
          {pick(`현재 렌즈 ${props.activeFocalMm}mm`, `Active ${props.activeFocalMm}mm`)}
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {STUDY_CARDS.map((card) => {
          const artwork = findStudioAudiovisualArtwork(card.artworkId);
          const preset = STUDIO_AUDIOVISUAL_PRESETS_6.find((item) => item.id === card.presetId);
          const clipOpen = openClipId === card.id;
          const isLensSelected = props.activeFocalMm === card.recommendedMm;

          return (
            <article
              key={card.id}
              data-testid={`cinema-study-card-${card.id}`}
              className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5"
            >
              <div className="overflow-hidden rounded-md border border-line bg-canvas">
                {clipOpen && preset?.videoSrc ? (
                  <video
                    data-testid={`cinema-veo-video-${card.id}`}
                    src={preset.videoSrc}
                    poster={preset.videoPoster ?? card.fallbackPoster}
                    controls
                    preload="none"
                    playsInline
                    className="aspect-video w-full object-cover"
                  >
                    <track
                      kind="captions"
                      src={EMPTY_VTT_URI}
                      srcLang={isEn ? "en" : "ko"}
                      label={pick(artwork.titleKo, artwork.titleEn)}
                    />
                  </video>
                ) : (
                  <img
                    src={artwork.src}
                    alt={pick(artwork.titleKo, artwork.titleEn)}
                    width={artwork.width}
                    height={artwork.height}
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                      const img = event.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = "1";
                        img.src = card.fallbackPoster;
                      } else {
                        img.style.display = "none";
                      }
                    }}
                    className="aspect-video w-full object-cover"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                    {card.id === "dolly" ? (
                      <Camera className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                    ) : (
                      <Sun className="h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
                    )}
                    <span>{pick(artwork.titleKo, artwork.titleEn)}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-fg-3 tabular-nums">
                    {pick(preset?.badgeKo ?? artwork.tagKo, preset?.badgeEn ?? artwork.tagEn)}
                  </div>
                </div>
              </div>

              <div
                role="group"
                aria-label={pick(artwork.titleKo, artwork.titleEn)}
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  data-testid={`cinema-study-apply-${card.id}`}
                  aria-pressed={isLensSelected}
                  onClick={() => props.onApplyFocal(card.recommendedMm)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                    isLensSelected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                  }`}
                >
                  <span>{pick(card.lensLabelKo, card.lensLabelEn)}</span>
                </button>

                <button
                  type="button"
                  data-testid={`cinema-veo-play-${card.id}`}
                  aria-pressed={clipOpen}
                  onClick={() => setOpenClipId(clipOpen ? null : card.id)}
                  className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                    clipOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised"
                  }`}
                >
                  {clipOpen ? (
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {clipOpen
                      ? pick("클립 닫기", "Close Clip")
                      : pick("16:9 Veo 재생", "Play 16:9 Veo")}
                  </span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
