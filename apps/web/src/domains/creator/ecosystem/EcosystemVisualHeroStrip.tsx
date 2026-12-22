import { Download, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useI18n } from "@/shared/lib/i18n";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const ECOSYSTEM_CRAFT_IDS = new Set([
  "craft-market-fit-atelier",
  "craft-spatial-depth-scroll",
]);

const ECOSYSTEM_CRAFT_ARTWORKS = GEMINI_ULTRA_STUDIO_CRAFT_8.filter((art) =>
  ECOSYSTEM_CRAFT_IDS.has(art.id),
);

const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (guide) => guide.id === "guide-market-fit-collab",
);

export interface EcosystemVisualHeroStripProps {
  readonly className?: string;
}

/**
 * `/studio/ecosystem` 상단 창작 생태계 시각 히어로 스트립.
 * 입력 요소(`<input>`/`<textarea>`)를 추가하지 않으며 `<audio>`는 클릭 후 마운트된다.
 */
export function EcosystemVisualHeroStrip({ className }: EcosystemVisualHeroStripProps) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const guideTitle = ECOSYSTEM_AUDIO_GUIDE
    ? ko
      ? ECOSYSTEM_AUDIO_GUIDE.titleKo
      : ECOSYSTEM_AUDIO_GUIDE.titleEn
    : t("소재 마켓 핏 랩·팀 분업·연출 트레이싱", "Market Fit Lab, Team Collab & Tracing");

  return (
    <div className={className}>
      <AtelierPageVisualHero
        testId="ecosystem-visual-hero-strip"
        imageSrc="/brand/atelier-page-heroes/hero-studio-manual.webp"
        imageAlt={t(
          "샘플 실습, 원고 검수, 권리 BOM과 독자 검토를 한 흐름으로 정리한 창작 생태계 원화",
          "Creator ecosystem illustration connecting starter practice, preflight checks, Rights BOM, and beta feedback",
        )}
        eyebrow={t("창작 생태계 · 품질·권리 작업대", "Creator Ecosystem · Quality & Rights Workbench")}
        title={t(
          "샘플 실습부터 원고 검수·번역·베타 독자 검증까지",
          "From starter practice to preflight, localization, and beta review",
        )}
        subtitle={t(
          "소재 핏 대조, 설정 연속성, 상업 권리 BOM을 브라우저 작업대 안에서 차근차근 점검해요.",
          "Check asset production fit, continuity, and commercial Rights BOM step by step inside your browser workspace.",
        )}
        chips={[
          { label: t("작업 구역", "Workbench Tabs"), value: t("11개", "11") },
          { label: t("권리 점검", "Rights Check"), value: "Rights BOM" },
          { label: t("브리핑", "Briefing"), value: "2:00 · -16 LUFS" },
        ]}
        actions={
          ECOSYSTEM_AUDIO_GUIDE ? (
            <div className="flex w-full flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ecosystem-audio-guide-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING} ${
                  audioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {audioOpen ? (
                  <X size={14} aria-hidden="true" className="shrink-0" />
                ) : (
                  <Play size={14} aria-hidden="true" className="shrink-0" />
                )}
                <span>
                  {audioOpen
                    ? t("생태계 브리핑 닫기", "Close ecosystem briefing")
                    : t("소재 핏·협업 오디오 듣기 (2:00)", "Listen to market fit & collab guide (2:00)")}
                </span>
              </button>

              <a
                href={ECOSYSTEM_AUDIO_GUIDE.src}
                download={`${ECOSYSTEM_AUDIO_GUIDE.id}.mp3`}
                aria-label={`${guideTitle} ${t("MP3 다운로드", "Download MP3")}`}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-accent hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
              >
                <Download size={14} aria-hidden="true" className="shrink-0" />
                <span>MP3</span>
              </a>

              {audioOpen ? (
                <div
                  data-testid="ecosystem-audio-guide-player"
                  className="basis-full rounded-xl border border-accent bg-panel p-2.5"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-fg-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                      <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                      <span className="truncate">{guideTitle}</span>
                    </span>
                    <span className="shrink-0 font-mono text-fg-3 tabular-nums">
                      {ECOSYSTEM_AUDIO_GUIDE.lufsTarget} LUFS
                    </span>
                  </div>
                  <audio
                    controls
                    preload="none"
                    src={ECOSYSTEM_AUDIO_GUIDE.src}
                    aria-label={guideTitle}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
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
          "소재 프로덕션 핏 · 공간 연출 레퍼런스 보기",
          "View asset production fit & spatial references",
        )}
        disclosureCount={ECOSYSTEM_CRAFT_ARTWORKS.length}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ECOSYSTEM_CRAFT_ARTWORKS.map((art) => {
            const title = ko ? art.titleKo : art.titleEn;
            const tag = ko ? art.tagKo : art.tagEn;
            const caption = ko ? art.captionKo : art.captionEn;
            return (
              <figure
                key={art.id}
                className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card"
              >
                <img
                  src={art.src}
                  alt={title}
                  width={art.width}
                  height={art.height}
                  loading="lazy"
                  decoding="async"
                  className="aspect-video w-full object-cover"
                />
                <figcaption className="flex flex-1 flex-col gap-1 p-2.5 [word-break:keep-all]">
                  <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                    {tag}
                  </span>
                  <strong className="text-xs font-semibold text-fg">{title}</strong>
                  <span className="text-xs leading-relaxed text-fg-2">{caption}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </AtelierPageVisualHero>
    </div>
  );
}
