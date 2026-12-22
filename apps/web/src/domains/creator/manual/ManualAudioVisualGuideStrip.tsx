import { Download, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import { NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6 } from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const FEATURED_GUIDE =
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find((guide) => guide.id === "guide-3d-poser-lift3d") ??
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6[0];

export interface ManualAudioVisualGuideStripProps {
  readonly className?: string;
}

/**
 * `/studio/manual` 홈(`sceneMode` 및 `?view=guide`) 전용 시청각 매뉴얼 히어로 및
 * 6편 심층 오디오 브리핑 덱. 모든 `<audio>`는 클릭 후 `preload="none"`으로 마운트된다.
 */
export function ManualAudioVisualGuideStrip({ className }: ManualAudioVisualGuideStripProps) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [quickAudioOpen, setQuickAudioOpen] = useState(false);
  const [activeGuideId, setActiveGuideId] = useState<string | null>(null);

  const featuredTitle = FEATURED_GUIDE
    ? ko
      ? FEATURED_GUIDE.titleKo
      : FEATURED_GUIDE.titleEn
    : t("3D 포저 5렌즈·Lift3D·공간 리더 연출", "3D Poser 5-Lens, Lift3D & Spatial Reader");

  return (
    <div className={className}>
      <AtelierPageVisualHero
        testId="manual-audiovisual-guide-strip"
        imageSrc="/brand/atelier-page-heroes/hero-studio-manual.webp"
        imageAlt={t(
          "스튜디오 작업 도구와 오디오 브리핑 카드를 함께 정리한 사용자 매뉴얼 원화",
          "Studio user manual illustration presenting creative tools alongside audio briefing guides",
        )}
        eyebrow={t("시청각 매뉴얼 · 6편 오디오 브리핑", "Audio-Visual Manual · 6 Audio Briefings")}
        title={t(
          "글로 읽기 전에 눈과 귀로 먼저 익히는 스튜디오 핵심 가이드",
          "Preview core studio workflows visually and by ear",
        )}
        subtitle={t(
          "3D 포저·Lift3D, MCP·단행본 인쇄, 소재 핏·협업, 폴리 더킹, 모션 카메라, 브러시 공간까지 2분 오디오로 바로 들어요.",
          "Listen to 2-minute briefings covering 3D Poser & Lift3D, MCP & print, market fit, foley ducking, motion camera, and brush space.",
        )}
        chips={[
          { label: t("오디오 가이드", "Audio Guides"), value: t("6편 · 2분", "6 guides · 2m") },
          { label: t("음량 기준", "Loudness"), value: "-16 LUFS" },
          { label: t("재생 방식", "Playback"), value: t("클릭 후 마운트", "Click to mount") },
        ]}
        actions={
          FEATURED_GUIDE ? (
            <div className="flex w-full flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="manual-quick-audio-toggle"
                aria-pressed={quickAudioOpen}
                onClick={() => {
                  setQuickAudioOpen((prev) => {
                    const next = !prev;
                    if (next) setActiveGuideId(null);
                    return next;
                  });
                }}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING} ${
                  quickAudioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {quickAudioOpen ? (
                  <X size={14} aria-hidden="true" className="shrink-0" />
                ) : (
                  <Play size={14} aria-hidden="true" className="shrink-0" />
                )}
                <span>
                  {quickAudioOpen
                    ? t("대표 브리핑 닫기", "Close featured briefing")
                    : t("대표 3D·Lift3D 브리핑 듣기 (2:00)", "Listen to 3D & Lift3D briefing (2:00)")}
                </span>
              </button>

              {quickAudioOpen ? (
                <div
                  data-testid="manual-quick-audio-player"
                  className="basis-full rounded-xl border border-accent bg-panel p-2.5"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                      <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                      <span className="truncate">{featuredTitle}</span>
                    </span>
                    <span className="shrink-0 font-mono text-fg-3 tabular-nums">
                      {FEATURED_GUIDE.lufsTarget} LUFS
                    </span>
                  </div>
                  <audio
                    controls
                    preload="none"
                    src={FEATURED_GUIDE.src}
                    aria-label={featuredTitle}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={FEATURED_GUIDE.captionsSrc}
                      srcLang="ko"
                      label={t("한국어 자막", "Korean captions")}
                      default
                    />
                  </audio>
                </div>
              ) : null}
            </div>
          ) : null
        }
        disclosureLabel={t(
          "스튜디오 심층 오디오 브리핑 6편 전체 보기",
          "Browse all 6 studio deep audio briefings",
        )}
        disclosureCount={NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.length}
      >
        <div
          data-testid="manual-audio-briefing-deck"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.map((guide) => {
            const title = ko ? guide.titleKo : guide.titleEn;
            const badge = ko ? guide.badgeKo : guide.badgeEn;
            const isOpen = activeGuideId === guide.id;
            return (
              <article
                key={guide.id}
                data-testid={`manual-audio-card-${guide.id}`}
                className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card"
              >
                <div className="aspect-video w-full overflow-hidden border-b border-line bg-canvas">
                  <img
                    src={guide.cover}
                    alt={title}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-2 p-2.5 [word-break:keep-all]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                      {badge}
                    </span>
                    <span className="font-mono text-xs text-fg-2 tabular-nums">2:00</span>
                  </div>
                  <h3 className="m-0 text-xs font-semibold leading-snug text-fg">{title}</h3>
                  <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      data-testid={`manual-audio-guide-play-${guide.id}`}
                      aria-pressed={isOpen}
                      onClick={() => {
                        setQuickAudioOpen(false);
                        setActiveGuideId((prev) => (prev === guide.id ? null : guide.id));
                      }}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING} ${
                        isOpen
                          ? "border-accent bg-accent text-on-accent"
                          : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                      }`}
                    >
                      {isOpen ? (
                        <X size={14} aria-hidden="true" className="shrink-0" />
                      ) : (
                        <Play size={14} aria-hidden="true" className="shrink-0" />
                      )}
                      <span className="truncate">{isOpen ? t("닫기", "Close") : t("청음", "Listen")}</span>
                    </button>
                    <a
                      href={guide.src}
                      download={`${guide.id}.mp3`}
                      aria-label={`${title} ${t("MP3 다운로드", "Download MP3")}`}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
                    >
                      <Download size={14} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">MP3</span>
                    </a>
                  </div>
                  {isOpen ? (
                    <audio
                      controls
                      preload="none"
                      src={guide.src}
                      aria-label={title}
                      className="w-full"
                    >
                      <track
                        kind="captions"
                        src={guide.captionsSrc}
                        srcLang="ko"
                        label={t("한국어 자막", "Korean captions")}
                        default
                      />
                    </audio>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </AtelierPageVisualHero>
    </div>
  );
}
