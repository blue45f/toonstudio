import { BookOpen, Film, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import type {
  FlowShowcaseReel,
  GeminiStudioVignette,
  NotebookLmAtlasAudioGuide,
  NotebookLmAtlasInfographic,
  NotebookLmAtlasSlideOrComic,
  NotebookLmAtlasVideo,
} from "@/shared/audio/atelier-ultra-media-packs";

export interface AtelierDockedMediaDeckProps {
  readonly ko: boolean;
  readonly heroPreview?: { readonly src: string; readonly alt: string };
  readonly reel?: FlowShowcaseReel;
  readonly overviewVideo?: NotebookLmAtlasVideo;
  readonly audioGuide?: NotebookLmAtlasAudioGuide;
  readonly visualCard?: NotebookLmAtlasInfographic | NotebookLmAtlasSlideOrComic | GeminiStudioVignette;
  readonly testIdPrefix?: string;
}

const EMPTY_VIDEO_VTT =
  "data:text/vtt;charset=utf-8,WEBVTT%0A%0A00:00.000%20-->%2000:08.000%0AAtelier%20motion%20study";

const MEDIA_BTN_BASE =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

/**
 * PageExtra / AtelierPageVisualHero 내부 도킹 전용 클릭 후 마운트(preload="none") 시청각 덱.
 * 초기 뷰포트에서는 DOM에 <video>/<audio>를 마운트하지 않으며, 클릭 시에만 재생기를 연다.
 */
export function AtelierDockedMediaDeck({
  ko,
  heroPreview,
  reel,
  overviewVideo,
  audioGuide,
  visualCard,
  testIdPrefix = "atelier-docked-media",
}: AtelierDockedMediaDeckProps) {
  const [openKey, setOpenKey] = useState<"reel" | "overview" | "audio" | "visual" | null>(null);
  const toggle = (key: "reel" | "overview" | "audio" | "visual") =>
    setOpenKey((prev) => (prev === key ? null : key));

  const btnCls = (active: boolean) =>
    `${MEDIA_BTN_BASE} ${
      active
        ? "border-accent bg-accent text-on-accent"
        : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
    }`;

  return (
    <div className="grid min-w-0 gap-2.5 pt-1" data-testid={`${testIdPrefix}-deck`}>
      {heroPreview ? (
        <div className="overflow-hidden rounded-xl border border-line bg-canvas">
          <img
            src={heroPreview.src}
            alt={heroPreview.alt}
            width={960}
            height={540}
            loading="lazy"
            decoding="async"
            className="aspect-video w-full object-cover"
          />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {reel ? (
          <button
            type="button"
            data-testid={`${testIdPrefix}-reel-btn`}
            aria-pressed={openKey === "reel"}
            onClick={() => toggle("reel")}
            className={btnCls(openKey === "reel")}
          >
            {openKey === "reel" ? <X size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
            <span>
              {ko
                ? `${reel.titleKo} (${reel.durationLabel})`
                : `${reel.titleEn} (${reel.durationLabel})`}
            </span>
          </button>
        ) : null}

        {overviewVideo ? (
          <button
            type="button"
            data-testid={`${testIdPrefix}-overview-btn`}
            aria-pressed={openKey === "overview"}
            onClick={() => toggle("overview")}
            className={btnCls(openKey === "overview")}
          >
            {openKey === "overview" ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            <span>
              {ko
                ? `${overviewVideo.titleKo} (${overviewVideo.durationLabel})`
                : `${overviewVideo.titleEn} (${overviewVideo.durationLabel})`}
            </span>
          </button>
        ) : null}

        {audioGuide ? (
          <button
            type="button"
            data-testid={`${testIdPrefix}-audio-btn`}
            aria-pressed={openKey === "audio"}
            onClick={() => toggle("audio")}
            className={btnCls(openKey === "audio")}
          >
            {openKey === "audio" ? <X size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
            <span>
              {ko ? `${audioGuide.titleKo} (2:00)` : `${audioGuide.titleEn} (2:00)`}
            </span>
          </button>
        ) : null}

        {visualCard ? (
          <button
            type="button"
            data-testid={`${testIdPrefix}-visual-btn`}
            aria-pressed={openKey === "visual"}
            onClick={() => toggle("visual")}
            className={btnCls(openKey === "visual")}
          >
            {openKey === "visual" ? <X size={14} aria-hidden="true" /> : <BookOpen size={14} aria-hidden="true" />}
            <span>{ko ? visualCard.titleKo : visualCard.titleEn}</span>
          </button>
        ) : null}
      </div>

      {openKey === "reel" && reel ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            {ko ? `${reel.titleKo} · ${reel.badgeKo}` : `${reel.titleEn} · ${reel.badgeEn}`}
          </p>
          <video
            controls
            muted
            playsInline
            preload="none"
            poster={reel.posterSrc}
            src={reel.videoSrc}
            aria-label={ko ? reel.titleKo : reel.titleEn}
            className="aspect-video w-full rounded-lg bg-panel object-cover"
          >
            <track kind="captions" src={EMPTY_VIDEO_VTT} srcLang={ko ? "ko" : "en"} label={ko ? "자막" : "Captions"} />
          </video>
        </div>
      ) : null}

      {openKey === "overview" && overviewVideo ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            {ko
              ? `${overviewVideo.titleKo} · ${overviewVideo.badgeKo}`
              : `${overviewVideo.titleEn} · ${overviewVideo.badgeEn}`}
          </p>
          <video
            controls
            playsInline
            preload="none"
            poster={overviewVideo.posterSrc}
            src={overviewVideo.videoSrc}
            aria-label={ko ? overviewVideo.titleKo : overviewVideo.titleEn}
            className="aspect-video w-full rounded-lg bg-panel object-cover"
          >
            <track kind="captions" src={EMPTY_VIDEO_VTT} srcLang={ko ? "ko" : "en"} label={ko ? "자막" : "Captions"} />
          </video>
        </div>
      ) : null}

      {openKey === "audio" && audioGuide ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <p className="m-0 mb-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
            {ko ? `${audioGuide.titleKo} · ${audioGuide.badgeKo}` : `${audioGuide.titleEn} · ${audioGuide.badgeEn}`}
          </p>
          <audio controls preload="none" src={audioGuide.src} aria-label={ko ? audioGuide.titleKo : audioGuide.titleEn} className="w-full">
            <track kind="captions" src={audioGuide.captionsSrc} srcLang="ko" label={ko ? "한국어 자막" : "Korean captions"} default />
          </audio>
        </div>
      ) : null}

      {openKey === "visual" && visualCard ? (
        <figure className="m-0 overflow-hidden rounded-xl border border-line bg-card">
          <img
            src={visualCard.src}
            alt={ko ? visualCard.titleKo : visualCard.titleEn}
            width={visualCard.width}
            height={visualCard.height}
            loading="lazy"
            decoding="async"
            className="aspect-video w-full object-cover"
          />
          <figcaption className="px-2.5 py-2 text-xs font-semibold text-fg [word-break:keep-all]">
            {ko ? visualCard.titleKo : visualCard.titleEn}
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
}
