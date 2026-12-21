import { ChevronDown, Download, Film, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_VEO_STUDIES_5,
  NOTEBOOKLM_AUDIO_GUIDES_6,
} from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";

import { CreatorBriefingExtras } from "./CreatorBriefingExtras";

const COMPACT_GUIDE_COUNT = 4;

const MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ACTION_BTN = `inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold [word-break:keep-all] ${MOTION} ${FOCUS}`;
const DOWNLOAD_LINK =
  `inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs font-semibold text-fg no-underline [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] hover:border-accent hover:bg-accent-soft hover:text-accent motion-reduce:transition-none motion-reduce:transform-none ${FOCUS}`;

function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function buildStudyCaptionVtt(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} — ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

export interface CreatorAudioGuideDeckProps {
  readonly compact?: boolean;
}

export function CreatorAudioGuideDeck({ compact = false }: CreatorAudioGuideDeckProps) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [showAllCompact, setShowAllCompact] = useState(false);
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);

  const visibleGuides = compact && !showAllCompact
    ? NOTEBOOKLM_AUDIO_GUIDES_6.slice(0, COMPACT_GUIDE_COUNT)
    : NOTEBOOKLM_AUDIO_GUIDES_6;

  return (
    <div data-testid="creator-audio-guide-deck" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Headphones size={16} aria-hidden="true" className="shrink-0 text-accent" />
          <h3 className="m-0 text-sm font-semibold text-fg [word-break:keep-all]">
            {t("창작자 오디오 브리핑", "Creator Audio Briefings")}
          </h3>
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent tabular-nums">
            {t(`${visibleGuides.length}/${NOTEBOOKLM_AUDIO_GUIDES_6.length}편`, `${visibleGuides.length}/${NOTEBOOKLM_AUDIO_GUIDES_6.length} guides`)}
          </span>
        </div>

        {compact && NOTEBOOKLM_AUDIO_GUIDES_6.length > COMPACT_GUIDE_COUNT && (
          <button
            type="button"
            data-testid="audio-guide-toggle-all"
            aria-expanded={showAllCompact}
            onClick={() => setShowAllCompact((prev) => !prev)}
            className={`${ACTION_BTN} border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent tabular-nums`}
          >
            {showAllCompact
              ? t("핵심 4편만 보기", "Show 4 core")
              : t(`전체 ${NOTEBOOKLM_AUDIO_GUIDES_6.length}편 보기`, `Show all ${NOTEBOOKLM_AUDIO_GUIDES_6.length}`)}
          </button>
        )}
      </div>

      <div
        data-testid="audio-guide-grid"
        className={`grid grid-cols-1 gap-3 ${compact ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}
      >
        {visibleGuides.map((guide) => {
          const title = ko ? guide.titleKo : guide.titleEn;
          const badge = ko ? guide.badgeKo : guide.badgeEn;
          const highlights = ko ? guide.highlightsKo : guide.highlightsEn;
          const isOpen = activeAudioId === guide.id;

          return (
            <article key={guide.id} data-guide-id={guide.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card">
              <div className="aspect-video w-full overflow-hidden border-b border-line bg-canvas">
                <img src={guide.cover} alt={title} loading="lazy" decoding="async" width={640} height={360} className="h-full w-full object-cover" />
              </div>

              <div className="flex flex-1 flex-col gap-2.5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">{badge}</span>
                  <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-xs font-medium text-fg-2 tabular-nums">
                    {formatDuration(guide.durationSec)}
                  </span>
                </div>

                <h4 className="m-0 text-sm font-semibold leading-snug text-fg [word-break:keep-all]">{title}</h4>

                <ul className="m-0 flex list-none flex-wrap gap-1 p-0" aria-label={t("핵심 점검 포인트", "Key checkpoints")}>
                  {highlights.slice(0, 3).map((chip) => (
                    <li key={chip} className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs text-fg-2 [word-break:keep-all] tabular-nums">
                      {chip}
                    </li>
                  ))}
                </ul>

                <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    data-testid={`audio-guide-play-${guide.id}`}
                    aria-pressed={isOpen}
                    aria-label={`${title} ${isOpen ? t("미리듣기 닫기", "Close preview") : t("미리듣기", "Listen")}`}
                    onClick={() => setActiveAudioId((prev) => (prev === guide.id ? null : guide.id))}
                    className={`${ACTION_BTN} ${isOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                  >
                    {isOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                    <span className="truncate">{isOpen ? t("닫기", "Close") : t("미리듣기", "Listen")}</span>
                  </button>

                  <a
                    href={guide.src}
                    download={`${guide.id}.mp3`}
                    data-testid={`audio-guide-download-${guide.id}`}
                    aria-label={`${title} ${t("MP3 다운로드", "Download MP3")}`}
                    className={DOWNLOAD_LINK}
                  >
                    <Download size={14} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">MP3</span>
                  </a>
                </div>

                {isOpen && (
                  <div data-testid={`audio-guide-player-${guide.id}`} className="rounded-xl border border-accent bg-panel p-2">
                    <audio
                      key={guide.id}
                      data-testid={`audio-guide-audio-${guide.id}`}
                      controls
                      preload="none"
                      src={guide.src}
                      aria-label={`${title} ${t("오디오 재생", "audio playback")}`}
                      className="w-full"
                    >
                      <track kind="captions" src={guide.captionsSrc} srcLang="ko" label={t("한국어 자막", "Korean captions")} default />
                    </audio>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <details data-testid="veo-direction-studies-disclosure" className="rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden ${FOCUS}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <Film size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span className="truncate">{t("16:9 카메라·조명 연출 스터디", "16:9 Camera & Lighting Motion Studies")}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-fg-2 tabular-nums">
            <span>{t(`${GEMINI_VEO_STUDIES_5.length}편`, `${GEMINI_VEO_STUDIES_5.length} clips`)}</span>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </summary>

        <div data-testid="veo-direction-studies-grid" className="grid grid-cols-1 gap-3 border-t border-line p-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {GEMINI_VEO_STUDIES_5.map((study) => {
            const studyTitle = ko ? study.titleKo : study.titleEn;
            const studyNote = ko ? study.noteKo : study.noteEn;
            const isVideoOpen = activeVideoId === study.id;

            return (
              <article key={study.id} data-study-id={study.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <div className="aspect-video w-full overflow-hidden border-b border-line bg-canvas">
                  {isVideoOpen ? (
                    <video
                      key={study.id}
                      data-testid={`veo-study-video-${study.id}`}
                      controls
                      preload="none"
                      playsInline
                      poster={study.poster}
                      src={study.src}
                      aria-label={`${studyTitle} ${t("연출 스터디 재생", "motion study video")}`}
                      className="h-full w-full object-cover"
                    >
                      <track kind="captions" src={buildStudyCaptionVtt(studyTitle, studyNote)} srcLang={ko ? "ko" : "en"} label={t("연출 설명 자막", "Direction captions")} />
                    </video>
                  ) : (
                    <img src={study.poster} alt={studyTitle} loading="lazy" decoding="async" width={640} height={360} className="h-full w-full object-cover" />
                  )}
                </div>

                <div className="flex flex-1 flex-col gap-2 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="m-0 text-xs font-semibold leading-snug text-fg [word-break:keep-all]">{studyTitle}</h4>
                    <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                      {study.durationSec}s
                    </span>
                  </div>

                  <p className="m-0 truncate text-xs text-fg-2 [word-break:keep-all]" title={studyNote}>{studyNote}</p>

                  <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      data-testid={`veo-study-play-${study.id}`}
                      aria-pressed={isVideoOpen}
                      aria-label={`${studyTitle} ${isVideoOpen ? t("영상 닫기", "Close video") : t("영상 재생", "Play video")}`}
                      onClick={() => setActiveVideoId((prev) => (prev === study.id ? null : study.id))}
                      className={`${ACTION_BTN} ${isVideoOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                    >
                      {isVideoOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                      <span className="truncate">{isVideoOpen ? t("닫기", "Close") : t("재생", "Play")}</span>
                    </button>

                    <a
                      href={study.src}
                      download={`${study.id}.mp4`}
                      data-testid={`veo-study-download-${study.id}`}
                      aria-label={`${studyTitle} ${t("MP4 다운로드", "Download MP4")}`}
                      className={DOWNLOAD_LINK}
                    >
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

      <CreatorBriefingExtras ko={ko} focusClass={FOCUS} actionBtnClass={ACTION_BTN} downloadLinkClass={DOWNLOAD_LINK} buildCaptionVtt={buildStudyCaptionVtt} />
    </div>
  );
}
