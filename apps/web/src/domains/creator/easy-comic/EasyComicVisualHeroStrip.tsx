import { Headphones, Square } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

import type { EasyComicFormatId, EasyComicGenreId } from "./easy-comic-catalog";

export interface EasyComicVisualHeroStripProps {
  readonly formatId: EasyComicFormatId;
  readonly genre: EasyComicGenreId;
  readonly panelCount: number;
  readonly maxPanels: number;
}

const EMPTY_VTT_DATA_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const FORMAT_COPY: Readonly<Record<EasyComicFormatId, { readonly ko: string; readonly en: string }>> = {
  "four-cut-grid": { ko: "4컷 만화", en: "4-Cut Grid" },
  "vertical-scroll": { ko: "세로 웹툰", en: "Vertical Scroll" },
  "insta-square": { ko: "인스타 정사각", en: "Square Comic" },
  "two-cut-dialogue": { ko: "2컷 대화", en: "2-Cut Dialogue" },
};

const GENRE_COPY: Readonly<Record<EasyComicGenreId, { readonly ko: string; readonly en: string }>> = {
  daily: { ko: "일상", en: "Slice of Life" },
  romance: { ko: "로맨스", en: "Romance" },
  comedy: { ko: "코미디", en: "Comedy" },
  fantasy: { ko: "판타지", en: "Fantasy" },
  thriller: { ko: "스릴러", en: "Thriller" },
};

const STORY_CRAFT_ARTWORK = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-local-ai-workbench",
)!;

const STORY_PACING_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (item) => item.id === "preset-story-pacing-cue",
)!;

/**
 * 쉬운 웹툰 제작실 시각 히어로 및 콘티 집중 사운드 · 제작 흐름 안내 스트립.
 * - 단일 h1 계약을 지키고, 초기 렌더에는 audio 요소나 role="status"를 마운트하지 않는다.
 */
export function EasyComicVisualHeroStrip({
  formatId,
  genre,
  panelCount,
  maxPanels,
}: EasyComicVisualHeroStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const formatMeta = FORMAT_COPY[formatId] ?? FORMAT_COPY["four-cut-grid"];
  const genreMeta = GENRE_COPY[genre] ?? GENRE_COPY.daily;

  return (
    <div data-testid="easy-comic-visual-hero-strip" className="[word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-easy-comic"
        imageSrc="/brand/atelier-page-heroes/easy-comic-studio-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/cuts.webp"
        imageAlt={pick(
          "한 줄 스토리로 4컷·세로 웹툰 콘티와 말풍선을 조립하는 쉬운 웹툰 제작실 일러스트",
          "Easy comic studio illustration showing one-line story panels, characters, and speech bubbles",
        )}
        eyebrow={pick("쉬운 웹툰 · 3분 콘티 보드", "Easy Comic · Quick Storyboard")}
        title={pick(
          "한 줄 이야기로 컷과 말풍선을 바로 조립해요",
          "Assemble comic panels and speech bubbles from one line",
        )}
        subtitle={pick(
          "포맷을 고르고 대사·표정·장면 효과를 눌러 조정한 뒤 PNG·PDF·모션 웹툰으로 이어가요.",
          "Pick a layout, adjust dialogue, expressions, and effects, then export to PNG, PDF, or motion.",
        )}
        chips={[
          { label: pick("포맷", "Format"), value: pick(formatMeta.ko, formatMeta.en) },
          { label: pick("장르", "Genre"), value: pick(genreMeta.ko, genreMeta.en) },
          {
            label: pick("컷 구성", "Panels"),
            value: ko ? `${panelCount} / ${maxPanels}컷` : `${panelCount} / ${maxPanels}`,
          },
        ]}
        disclosureLabel={pick(
          "콘티 작업 흐름 · 집중 피아노 사운드 열기",
          "Storyboard Craft Notes & Focus Piano Audio",
        )}
        disclosureCount={2}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={STORY_CRAFT_ARTWORK.src}
                alt={pick(STORY_CRAFT_ARTWORK.titleKo, STORY_CRAFT_ARTWORK.titleEn)}
                width={STORY_CRAFT_ARTWORK.width}
                height={STORY_CRAFT_ARTWORK.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(STORY_CRAFT_ARTWORK.titleKo, STORY_CRAFT_ARTWORK.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {pick(STORY_CRAFT_ARTWORK.tagKo, STORY_CRAFT_ARTWORK.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(STORY_CRAFT_ARTWORK.captionKo, STORY_CRAFT_ARTWORK.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(STORY_PACING_PRESET.titleKo, STORY_PACING_PRESET.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(STORY_PACING_PRESET.badgeKo, STORY_PACING_PRESET.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "대사 리듬과 컷 호흡을 다듬을 때 잔잔한 레인 피아노 배경음을 클릭해서 바로 들을 수 있어요.",
                  "Click to load calm rain piano ambience while refining panel pacing and dialogue rhythm.",
                )}
              </p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                data-testid="easy-comic-focus-audio-toggle"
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
                    ? pick("집중 사운드 닫기", "Close focus audio")
                    : pick(STORY_PACING_PRESET.audioLabelKo, STORY_PACING_PRESET.audioLabelEn)}
                </span>
              </button>

              {audioOpen ? (
                <audio
                  data-testid="easy-comic-focus-audio-player"
                  src={STORY_PACING_PRESET.audioSrc}
                  controls
                  preload="none"
                  className="w-full"
                  aria-label={pick(
                    STORY_PACING_PRESET.audioLabelKo,
                    STORY_PACING_PRESET.audioLabelEn,
                  )}
                >
                  <track
                    kind="captions"
                    src={EMPTY_VTT_DATA_URI}
                    srcLang={ko ? "ko" : "en"}
                    label={pick(
                      STORY_PACING_PRESET.audioLabelKo,
                      STORY_PACING_PRESET.audioLabelEn,
                    )}
                  />
                </audio>
              ) : null}
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="easy-comic-studio" ko={ko} />
      </AtelierPageVisualHero>
    </div>
  );
}
