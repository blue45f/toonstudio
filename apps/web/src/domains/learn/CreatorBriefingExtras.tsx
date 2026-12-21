import { ChevronDown, Download, Layers, Play, PlayCircle, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_PROCESS_STEPS_5,
  NOTEBOOKLM_VIDEO_GUIDES_6,
} from "@/shared/audio/google-ultra-media-packs";

export interface CreatorBriefingExtrasProps {
  readonly ko: boolean;
  readonly focusClass: string;
  readonly actionBtnClass: string;
  readonly downloadLinkClass: string;
  readonly buildCaptionVtt: (title: string, note: string) => string;
}

export function CreatorBriefingExtras({
  ko,
  focusClass,
  actionBtnClass,
  downloadLinkClass,
  buildCaptionVtt,
}: CreatorBriefingExtrasProps) {
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [activeNbVideoId, setActiveNbVideoId] = useState<string | null>(null);

  return (
    <>
      <details data-testid="notebooklm-video-guides-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <PlayCircle size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("핵심 동영상 브리핑 6편", "6 Short Video Briefings")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {NOTEBOOKLM_VIDEO_GUIDES_6.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
          {NOTEBOOKLM_VIDEO_GUIDES_6.map((vg) => {
            const vgTitle = ko ? vg.titleKo : vg.titleEn;
            const isOpen = activeNbVideoId === vg.id;
            return (
              <article key={vg.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <div className="aspect-video w-full overflow-hidden border-b border-line bg-canvas">
                  {isOpen ? (
                    <video
                      key={vg.id}
                      controls
                      preload="none"
                      playsInline
                      poster={vg.posterSrc}
                      src={vg.videoSrc}
                      aria-label={vgTitle}
                      className="h-full w-full object-cover"
                    >
                      <track kind="captions" src={buildCaptionVtt(vgTitle, vg.durationLabel)} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
                    </video>
                  ) : (
                    <img src={vg.posterSrc} alt={vgTitle} loading="lazy" decoding="async" width={768} height={432} className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="m-0 text-xs font-semibold leading-snug text-fg [word-break:keep-all]">{vgTitle}</h4>
                    <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2 tabular-nums">{vg.durationLabel}</span>
                  </div>
                  <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      aria-pressed={isOpen}
                      onClick={() => setActiveNbVideoId((prev) => (prev === vg.id ? null : vg.id))}
                      className={`${actionBtnClass} ${isOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                    >
                      {isOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                      <span className="truncate">{isOpen ? t("닫기", "Close") : t("재생", "Play")}</span>
                    </button>
                    <a href={vg.videoSrc} download={`${vg.id}.mp4`} className={downloadLinkClass}>
                      <Download size={14} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">MP4</span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </details>

      <details data-testid="gemini-process-steps-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <Layers size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("웹툰 제작 공정 일러스트 5컷", "5-Step Webtoon Craft Gallery")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {GEMINI_ULTRA_PROCESS_STEPS_5.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-5">
          {GEMINI_ULTRA_PROCESS_STEPS_5.map((step, index) => {
            const label = ko ? step.titleKo : step.titleEn;
            return (
              <figure key={step.id} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <img src={step.src} alt={label} loading="lazy" decoding="async" width={960} height={540} className="aspect-video w-full object-cover" />
                <figcaption className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-fg [word-break:keep-all]">
                  <span className="font-mono text-accent tabular-nums">{index + 1}</span>
                  <span className="truncate">{label}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </details>
    </>
  );
}
