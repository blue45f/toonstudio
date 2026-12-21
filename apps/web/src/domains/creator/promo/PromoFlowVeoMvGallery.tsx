import { useState } from "react";
import { Download, Film, Play, X } from "lucide-react";

import { FLOW_VEO_MUSIC_VIDEOS_8 } from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface PromoFlowVeoMvGalleryProps {
  readonly disabled?: boolean;
}

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

const TOGGLE_BTN_BASE =
  "inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const DOWNLOAD_LINK_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-colors duration-150 hover:border-accent/60 hover:bg-raised motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * Flow Music Veo 16:9 OST 뮤직비디오 8편 포스터 시어터.
 * 클릭 전에는 `<video>`를 마운트하지 않고 정적 16:9 WebP 포스터만 표시한다.
 */
export function PromoFlowVeoMvGallery({ disabled = false }: PromoFlowVeoMvGalleryProps) {
  const bt = useBilingual("PromoFlowVeoMvGallery");
  const isKo = useI18n((state) => state.lang.startsWith("ko"));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [failedPosters, setFailedPosters] = useState<Readonly<Record<string, true>>>({});

  return (
    <section
      data-testid="promo-flow-veo-mv-gallery"
      aria-label={bt("Flow Music Veo 16:9 OST 뮤직비디오 시어터", "Flow Music Veo 16:9 OST Music Video Theater")}
      className="grid gap-3 border-t border-line pt-3.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent">
          <Film size={14} aria-hidden="true" />
          <span>{bt("OST 뮤직비디오 시어터 · Veo 16:9", "OST Music Video Theater · Veo 16:9")}</span>
        </h3>
        <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-2 tabular-nums">
          {bt(
            `${FLOW_VEO_MUSIC_VIDEOS_8.length}편 · 클릭 시 로드`,
            `${FLOW_VEO_MUSIC_VIDEOS_8.length} reels · loads on click`,
          )}
        </span>
      </div>

      <ul
        data-testid="promo-flow-veo-mv-grid"
        aria-label={bt("Veo 16:9 OST 뮤직비디오 목록", "Veo 16:9 OST music video list")}
        className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4"
      >
        {FLOW_VEO_MUSIC_VIDEOS_8.map((mv) => {
          const isActive = activeId === mv.id;
          const label = bt(mv.labelKo, mv.labelEn);
          const genre = bt(mv.genreKo, mv.genreEn);
          const posterFailed = failedPosters[mv.id] === true;

          return (
            <li
              key={mv.id}
              data-testid={`promo-flow-veo-mv-card-${mv.id}`}
              className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-2.5 transition-colors duration-150 motion-reduce:transition-none ${
                isActive ? "border-accent bg-panel" : "border-line bg-card"
              }`}
            >
              <div className="space-y-2">
                <div className="aspect-video w-full overflow-hidden rounded-lg border border-line bg-raised">
                  {isActive ? (
                    <video
                      key={mv.id}
                      data-testid={`promo-flow-veo-mv-video-${mv.id}`}
                      controls
                      preload="none"
                      poster={mv.posterSrc}
                      src={mv.videoSrc}
                      playsInline
                      aria-label={bt(
                        `${mv.labelKo} Veo 16:9 뮤직비디오`,
                        `${mv.labelEn} Veo 16:9 music video`,
                      )}
                      className="block h-full w-full bg-canvas object-cover"
                    >
                      <track
                        kind="captions"
                        src={EMPTY_CAPTIONS_VTT}
                        srcLang={isKo ? "ko" : "en"}
                        label={bt("자막", "Captions")}
                      />
                    </video>
                  ) : posterFailed ? (
                    <div
                      data-testid={`promo-flow-veo-mv-fallback-${mv.id}`}
                      className="flex h-full w-full flex-col items-center justify-center gap-1 bg-raised px-2 text-center text-fg-2"
                    >
                      <Film size={20} aria-hidden="true" className="text-accent" />
                      <span className="text-[11px] font-semibold tabular-nums">
                        {`Veo 16:9 · ${mv.durationSec}s`}
                      </span>
                    </div>
                  ) : (
                    <img
                      src={mv.posterSrc}
                      alt={bt(`${mv.labelKo} 16:9 포스터`, `${mv.labelEn} 16:9 poster`)}
                      width={640}
                      height={360}
                      loading="lazy"
                      decoding="async"
                      onError={() =>
                        setFailedPosters((prev) => (prev[mv.id] ? prev : { ...prev, [mv.id]: true }))
                      }
                      className="block h-full w-full object-cover"
                    />
                  )}
                </div>

                <div className="space-y-1 px-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[11px] font-bold text-accent tabular-nums">
                      {`Veo 16:9 · ${mv.durationSec}s`}
                    </span>
                    <span className="text-[11px] font-medium text-fg-2">{genre}</span>
                  </div>
                  <strong className="block text-xs font-bold leading-snug text-fg">{label}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={isActive}
                  aria-label={
                    isActive
                      ? bt(`${mv.labelKo} 뮤직비디오 닫기`, `Close ${mv.labelEn} music video`)
                      : bt(`${mv.labelKo} 뮤직비디오 재생`, `Play ${mv.labelEn} music video`)
                  }
                  data-testid={`promo-flow-veo-mv-toggle-${mv.id}`}
                  onClick={() => setActiveId((prev) => (prev === mv.id ? null : mv.id))}
                  className={`${TOGGLE_BTN_BASE} ${
                    isActive
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised"
                  }`}
                >
                  {isActive ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                  <span>{isActive ? bt("닫기", "Close") : bt("재생", "Play")}</span>
                </button>
                <a
                  href={mv.videoSrc}
                  download={`${mv.id}.mp4`}
                  aria-label={bt(`${mv.labelKo} MP4 저장`, `Download ${mv.labelEn} MP4`)}
                  data-testid={`promo-flow-veo-mv-download-${mv.id}`}
                  className={DOWNLOAD_LINK_CLASS}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>MP4</span>
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
