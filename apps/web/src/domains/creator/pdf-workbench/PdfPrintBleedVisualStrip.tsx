import { Headphones, Square } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

export interface PdfPrintBleedVisualStripProps {
  readonly trimLabel: string;
  readonly inkLabel: string;
  readonly pageCount: number;
}

const PRINT_BLEED_CRAFT = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-cmyk-print-bleed",
)!;

const PRINT_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (item) => item.id === "guide-mcp-print-preflight",
)!;

const PRINT_AV_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (item) => item.id === "preset-mcp-print-guide",
)!;

/**
 * PDF 워크벤치 단행본 도련·CMYK 검수 시각 히어로 및 클릭 마운트 오디오 가이드 스트립.
 * - 라우터 없이 단독 렌더링되는 테스트 계약을 지키기 위해 react-router-dom 훅과 Link를 일절 사용하지 않는다.
 * - 초기 렌더에는 audio 요소와 role="status"를 마운트하지 않는다.
 */
export function PdfPrintBleedVisualStrip({
  trimLabel,
  inkLabel,
  pageCount,
}: PdfPrintBleedVisualStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  return (
    <div data-testid="pdf-print-bleed-visual-strip" className="[word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-pdf-workbench"
        imageSrc="/brand/atelier-page-heroes/pdf-workbench-desk-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/publish.webp"
        imageAlt={pick(
          "단행본 PDF 페이지 순서와 3mm 도련·CMYK 색 교정을 점검하는 인쇄 워크벤치 일러스트",
          "Print workbench illustration showing book PDF page ordering, 3mm trim bleed, and CMYK proofing",
        )}
        eyebrow={pick("단행본 인쇄 검수 · 3mm 도련", "Print Book Proofing · 3mm Bleed")}
        title={pick(
          "병합·분할과 3mm 도련·CMYK 규격을 기기 안에서 끝내요",
          "Merge, split, and verify 3mm bleed and CMYK specs locally",
        )}
        subtitle={pick(
          "페이지 순서·회전·문서 속성을 정리하고 300 DPI 인쇄 출고 규격을 서버 업로드 없이 점검해요.",
          "Arrange pages, rotation, and metadata while checking 300 DPI press bleed rules without uploading files.",
        )}
        chips={[
          { label: pick("재단 규격", "Trim"), value: trimLabel },
          { label: pick("잉크 프로파일", "Ink"), value: inkLabel },
          {
            label: pick("정리 페이지", "Pages"),
            value: ko ? `${pageCount}쪽` : `${pageCount}p`,
          },
        ]}
        disclosureLabel={pick(
          "3mm 도련·K100 먹 검수 원화 및 오디오 브리핑",
          "3mm Bleed & K100 Ink Craft Proof with Audio Briefing",
        )}
        disclosureCount={3}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={PRINT_BLEED_CRAFT.src}
                alt={pick(PRINT_BLEED_CRAFT.titleKo, PRINT_BLEED_CRAFT.titleEn)}
                width={PRINT_BLEED_CRAFT.width}
                height={PRINT_BLEED_CRAFT.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(PRINT_BLEED_CRAFT.titleKo, PRINT_BLEED_CRAFT.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {pick(PRINT_BLEED_CRAFT.tagKo, PRINT_BLEED_CRAFT.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(PRINT_BLEED_CRAFT.captionKo, PRINT_BLEED_CRAFT.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(PRINT_AUDIO_GUIDE.titleKo, PRINT_AUDIO_GUIDE.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(PRINT_AV_PRESET.badgeKo, PRINT_AV_PRESET.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "단행본 재단선, 3mm 도련, 총잉크 300% 제한과 PDF/X-4 출고 점검 항목을 2분 음성 브리핑으로 정리했어요.",
                  "Review trim lines, 3mm bleed, 300% TAC limits, and PDF/X-4 press checks in a two-minute briefing.",
                )}
              </p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                data-testid="pdf-print-audio-briefing-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className={
                  audioOpen
                    ? "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    : "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                }
              >
                {audioOpen ? (
                  <Square size={14} aria-hidden="true" />
                ) : (
                  <Headphones size={14} aria-hidden="true" />
                )}
                <span>
                  {audioOpen
                    ? pick("인쇄 브리핑 닫기", "Close print briefing")
                    : pick(PRINT_AV_PRESET.audioLabelKo, PRINT_AV_PRESET.audioLabelEn)}
                </span>
              </button>

              {audioOpen ? (
                <audio
                  data-testid="pdf-print-audio-briefing-player"
                  src={PRINT_AUDIO_GUIDE.src}
                  controls
                  preload="none"
                  className="w-full"
                  aria-label={pick(PRINT_AUDIO_GUIDE.titleKo, PRINT_AUDIO_GUIDE.titleEn)}
                >
                  <track
                    kind="captions"
                    src={PRINT_AUDIO_GUIDE.captionsSrc}
                    srcLang={ko ? "ko" : "en"}
                    label={pick(PRINT_AUDIO_GUIDE.titleKo, PRINT_AUDIO_GUIDE.titleEn)}
                  />
                </audio>
              ) : null}
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="pdf-workbench-desk" ko={ko} />
      </AtelierPageVisualHero>
    </div>
  );
}
