import { BookOpen, ChevronDown, Download, Headphones, Layers, LayoutGrid, Play, PlayCircle, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_COMMUNITY_4,
  GEMINI_ULTRA_PROCESS_STEPS_5,
  NOTEBOOKLM_COMICS_AND_SLIDES_7,
  NOTEBOOKLM_INFOGRAPHICS_6,
  NOTEBOOKLM_VIDEO_GUIDES_6,
} from "@/shared/audio/google-ultra-media-packs";
import {
  NOTEBOOKLM_COMIC_CRDT_COLLAB,
  NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3,
} from "@/shared/audio/studio-audiovisual-packs";
import {
  FLOW_CLARITY_BGM_7,
  FLOW_SIMPLICITY_VIDEO_CLIPS_10,
  GEMINI_CLARITY_QUICK_CARDS_8,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
  NOTEBOOKLM_CLARITY_INFOGRAPHICS_2,
  NOTEBOOKLM_CLARITY_SLIDES_4,
  NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-clarity-media-packs";
import {
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2,
  NOTEBOOKLM_ECOSYSTEM_SLIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import {
  ATELIER_HORIZON_SHOWCASE_8,
  FLOW_ATELIER_STORYCARDS_11,
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_INFOGRAPHICS_3,
  NOTEBOOKLM_HORIZON_SLIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-horizon-media-packs";
import {
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
  NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3,
  NOTEBOOKLM_DOMAIN_SLIDES_3,
  NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  NOTEBOOKLM_ATLAS_COMICS_4,
  NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  NOTEBOOKLM_ATLAS_SLIDES_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-ultra-media-packs";
import {
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  NOTEBOOKLM_WAVE8_INFOGRAPHICS_2,
  NOTEBOOKLM_WAVE8_SLIDES_3,
} from "@/shared/audio/studio-craft-visual-packs";
import { CreatorInteractiveQuizDeck } from "./CreatorInteractiveQuizDeck";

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
  const [activeDeepAudioId, setActiveDeepAudioId] = useState<string | null>(null);
  const [activeBgmId, setActiveBgmId] = useState<string | null>(null);
  const allDeepAudioGuides = [
    ...NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
    ...NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
    ...NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
    ...NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
    ...NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
    ...NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  ];
  const allVideoBriefings = [
    ...NOTEBOOKLM_VIDEO_GUIDES_6,
    ...NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3,
    ...NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
    ...NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
    ...NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4,
    ...NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
    ...FLOW_ATELIER_VIDEO_CLIPS_10.slice(0, 6),
    ...FLOW_SIMPLICITY_VIDEO_CLIPS_10.slice(0, 4),
    ...FLOW_ATELIER_SHOWCASE_REELS_10.slice(0, 6),
  ];
  const allAtelierBgm = [
    ...FLOW_ATELIER_BGM_6,
    ...FLOW_CLARITY_BGM_7,
  ];
  const allInfographics = [
    ...NOTEBOOKLM_INFOGRAPHICS_6,
    ...NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3,
    ...NOTEBOOKLM_WAVE8_INFOGRAPHICS_2,
    ...NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3,
    ...NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2,
    ...NOTEBOOKLM_HORIZON_INFOGRAPHICS_3,
    ...NOTEBOOKLM_CLARITY_INFOGRAPHICS_2,
    ...NOTEBOOKLM_ATLAS_INFOGRAPHICS_4,
  ];
  const allComicsAndSlides = [
    ...NOTEBOOKLM_COMICS_AND_SLIDES_7,
    NOTEBOOKLM_COMIC_CRDT_COLLAB,
    ...NOTEBOOKLM_WAVE8_SLIDES_3,
    ...NOTEBOOKLM_DOMAIN_SLIDES_3,
    ...NOTEBOOKLM_ECOSYSTEM_SLIDES_4,
    ...NOTEBOOKLM_HORIZON_SLIDES_4,
    ...NOTEBOOKLM_CLARITY_SLIDES_4,
    ...NOTEBOOKLM_ATLAS_SLIDES_4,
    ...NOTEBOOKLM_ATLAS_COMICS_4,
  ];
  const allAtelierGallery = [
    ...GEMINI_ULTRA_COMMUNITY_4,
    ...ATELIER_ECOSYSTEM_SHOWCASE_8,
    ...ATELIER_HORIZON_SHOWCASE_8,
    ...FLOW_ATELIER_STORYCARDS_11,
    ...GEMINI_CLARITY_QUICK_CARDS_8,
    ...GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  ];

  return (
    <>
      <details data-testid="notebooklm-studio-audio-guides-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <Headphones size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("스튜디오·마켓·커리어 심층 오디오 브리핑", "Studio, Market & Career Deep Audio Briefings")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {allDeepAudioGuides.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
          {allDeepAudioGuides.map((guide) => {
            const title = ko ? guide.titleKo : guide.titleEn;
            const badge = ko ? guide.badgeKo : guide.badgeEn;
            const isOpen = activeDeepAudioId === guide.id;
            return (
              <article key={guide.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <div className="aspect-video w-full overflow-hidden border-b border-line bg-canvas">
                  <img src={guide.cover} alt={title} loading="lazy" decoding="async" width={640} height={360} className="h-full w-full object-cover" />
                </div>
                <div className="flex flex-1 flex-col gap-2 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">{badge}</span>
                    <span className="font-mono text-xs text-fg-2 tabular-nums">2:00</span>
                  </div>
                  <h4 className="m-0 text-xs font-semibold leading-snug text-fg [word-break:keep-all]">{title}</h4>
                  <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      data-testid={`studio-deep-audio-play-${guide.id}`}
                      aria-pressed={isOpen}
                      onClick={() => setActiveDeepAudioId((prev) => (prev === guide.id ? null : guide.id))}
                      className={`${actionBtnClass} ${isOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                    >
                      {isOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                      <span className="truncate">{isOpen ? t("닫기", "Close") : t("청음", "Listen")}</span>
                    </button>
                    <a href={guide.src} download={`${guide.id}.mp3`} className={downloadLinkClass}>
                      <Download size={14} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">MP3</span>
                    </a>
                  </div>
                  {isOpen ? (
                    <audio controls preload="none" src={guide.src} aria-label={title} className="w-full">
                      <track kind="captions" src={guide.captionsSrc} srcLang="ko" label={t("한국어 자막", "Korean captions")} default />
                    </audio>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </details>

      <details data-testid="notebooklm-video-guides-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <PlayCircle size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("핵심 동영상 브리핑 · 스튜디오 모션 릴", "Video Briefings & Studio Motion Reels")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {allVideoBriefings.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
          {allVideoBriefings.map((vg) => {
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

      <details data-testid="flow-atelier-bgm-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <Headphones size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("작업실 집중 오리지널 BGM (-14 LUFS)", "Original Atelier Focus BGM (-14 LUFS)")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {allAtelierBgm.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-2.5 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3">
          {allAtelierBgm.map((track) => {
            const title = ko ? track.titleKo : track.titleEn;
            const mood = ko ? track.moodKo : track.moodEn;
            const isOpen = activeBgmId === track.id;
            return (
              <article key={track.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">{mood}</span>
                  <span className="font-mono text-xs text-fg-2 tabular-nums">{track.durationLabel}</span>
                </div>
                <h4 className="m-0 text-xs font-semibold leading-snug text-fg [word-break:keep-all]">{title}</h4>
                <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    data-testid={`atelier-bgm-play-${track.id}`}
                    aria-pressed={isOpen}
                    onClick={() => setActiveBgmId((prev) => (prev === track.id ? null : track.id))}
                    className={`${actionBtnClass} ${isOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                  >
                    {isOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                    <span className="truncate">{isOpen ? t("닫기", "Close") : t("청음", "Listen")}</span>
                  </button>
                  <a href={track.src} download={`${track.id}.mp3`} className={downloadLinkClass}>
                    <Download size={14} aria-hidden="true" className="shrink-0" />
                    <span className="truncate">MP3</span>
                  </a>
                </div>
                {isOpen ? (
                  <audio controls preload="none" src={track.src} aria-label={title} className="w-full">
                    <track kind="captions" src={buildCaptionVtt(title, mood)} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
                  </audio>
                ) : null}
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

      <details data-testid="notebooklm-infographics-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <LayoutGrid size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("제작·시청각 가이드 한눈에 보기 인포그래픽", "Visual Craft & Audio-Visual Infographics")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {allInfographics.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-3 border-t border-line p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {allInfographics.map((sheet) => {
              const title = ko ? sheet.titleKo : sheet.titleEn;
              return (
                <figure key={sheet.id} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                  <img src={sheet.src} alt={title} loading="lazy" decoding="async" width={sheet.width} height={sheet.height} className="aspect-video w-full object-cover" />
                  <figcaption className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg [word-break:keep-all]">
                    <span className="truncate">{title}</span>
                    <a href={sheet.src} download={`${sheet.id}.webp`} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-fg hover:border-accent hover:text-accent" aria-label={`${title} ${t("저장", "save")}`}>
                      <Download size={14} aria-hidden="true" />
                    </a>
                  </figcaption>
                </figure>
              );
            })}
          </div>
          <p className="m-0 text-xs text-fg-2 [word-break:keep-all]">
            {t("AI 요약으로 생성된 참고 시각 자료예요. 출고 규격과 수치는 공식 안내와 최신 문서를 기준으로 확인해요.", "AI-generated visual study summaries. Always check official platform guidelines for exact specs.")}
          </p>
        </div>
      </details>

      <details data-testid="notebooklm-comics-slides-disclosure" className="group rounded-2xl border border-line bg-panel">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden [word-break:keep-all] ${focusClass}`}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <BookOpen size={15} aria-hidden="true" className="shrink-0 text-accent" />
            <span>{t("학습 만화·슬라이드·작업실 화보", "Study Comics, Slides & Atelier Art")}</span>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent tabular-nums">
              {allComicsAndSlides.length + allAtelierGallery.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-4">
          {allComicsAndSlides.map((item) => {
            const title = ko ? item.titleKo : item.titleEn;
            const badge = ko ? item.badgeKo : item.badgeEn;
            return (
              <figure key={item.id} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <img src={item.src} alt={title} loading="lazy" decoding="async" width={item.width} height={item.height} className="aspect-video w-full object-cover" />
                <figcaption className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-fg [word-break:keep-all]">
                  <span className="truncate font-semibold">{title}</span>
                  <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent">{badge}</span>
                </figcaption>
              </figure>
            );
          })}
          {allAtelierGallery.map((art) => {
            const title = ko ? art.titleKo : art.titleEn;
            return (
              <figure key={art.id} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
                <img src={art.src} alt={title} loading="lazy" decoding="async" width={960} height={540} className="aspect-video w-full object-cover" />
                <figcaption className="truncate px-2.5 py-2 text-xs font-semibold text-fg [word-break:keep-all]">{title}</figcaption>
              </figure>
            );
          })}
        </div>
      </details>

      <CreatorInteractiveQuizDeck defaultOpen={false} />
    </>
  );
}
