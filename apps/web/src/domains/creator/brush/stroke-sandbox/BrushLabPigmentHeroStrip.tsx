import { Film, Pause, Play } from "lucide-react";
import { useState, type ReactNode } from "react";

import { findStudioAudiovisualArtwork } from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import type { FlagshipRecipeId } from "./BrushLabVisualPreviews";

interface MaterialSwatchItem {
  readonly id: string;
  readonly recipeId: FlagshipRecipeId;
  readonly iconSrc: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly specKo: string;
  readonly specEn: string;
  readonly toneKind: "ink" | "wash" | "grain" | "halftone";
}

const MATERIAL_SWATCHES: readonly MaterialSwatchItem[] = Object.freeze([
  {
    id: "sumi-gpen",
    recipeId: "csp-real-gpen-aa",
    iconSrc: "/assets/studio/vibrant-sprites/brush-ink.webp",
    labelKo: "먹물 · G펜 칼선",
    labelEn: "Sumi · G-Pen Ink",
    specKo: "선폭 0.8px · 서브픽셀 AA",
    specEn: "0.8px tip · Subpixel AA",
    toneKind: "ink",
  },
  {
    id: "paper-wash",
    recipeId: "rebelle-capillary-wash",
    iconSrc: "/assets/studio/vibrant-sprites/brush-watercolor.webp",
    labelKo: "수채 번짐 워시",
    labelEn: "Watercolor Wash",
    specKo: "모세관 확산 · 코튼지 결",
    specEn: "Capillary spread · Cotton grain",
    toneKind: "wash",
  },
  {
    id: "graphite-tooth",
    recipeId: "procreate-6b-tilt-graphite",
    iconSrc: "/assets/studio/vibrant-sprites/brush-pastel.webp",
    labelKo: "6B 흑연 · 종이결",
    labelEn: "6B Graphite Grain",
    specKo: "기울기 음영 · 판화지 요철",
    specEn: "Tilt shading · Paper tooth",
    toneKind: "grain",
  },
  {
    id: "screentone-dot",
    recipeId: "csp-dual-chalk-ink-liner",
    iconSrc: "/assets/studio/vibrant-sprites/brush-halftone.webp",
    labelKo: "스크린톤 · 망점",
    labelEn: "Screentone Dots",
    specKo: "60 LPI 망점 · 선화 대비",
    specEn: "60 LPI dots · Crisp contrast",
    toneKind: "halftone",
  },
]);

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:10.000\n${title} — ${note}\n`)}`;
}

function SwatchTextureGlyph({ kind }: { readonly kind: MaterialSwatchItem["toneKind"] }) {
  if (kind === "ink") {
    return (
      <svg viewBox="0 0 120 28" width="120" height="28" aria-hidden="true" className="h-7 w-full">
        <path d="M4 21 C26 5, 58 6, 80 15 C95 21, 108 12, 116 7 C106 17, 92 24, 76 17 C54 9, 28 11, 4 21 Z" fill="var(--color-accent)" />
      </svg>
    );
  }
  if (kind === "wash") {
    return (
      <svg viewBox="0 0 120 28" width="120" height="28" aria-hidden="true" className="h-7 w-full">
        <path d="M8 15 C32 6, 72 22, 112 12" fill="none" stroke="var(--spectrum-pigment-3d, var(--color-accent))" strokeOpacity="0.28" strokeWidth="14" strokeLinecap="round" />
        <path d="M14 15 C38 8, 74 20, 106 12" fill="none" stroke="var(--spectrum-pigment-3d, var(--color-accent))" strokeOpacity="0.65" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "grain") {
    return (
      <svg viewBox="0 0 120 28" width="120" height="28" aria-hidden="true" className="h-7 w-full">
        <path d="M6 17 C36 7, 78 21, 114 10" fill="none" stroke="var(--color-fg-2)" strokeOpacity="0.35" strokeWidth="8" strokeDasharray="4 2" strokeLinecap="round" />
        <path d="M6 17 C36 7, 78 21, 114 10" fill="none" stroke="var(--color-fg)" strokeWidth="2.2" strokeDasharray="2.5 2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 28" width="120" height="28" aria-hidden="true" className="h-7 w-full">
      {[12, 26, 40, 54, 68, 82, 96, 108].map((cx, idx) => (
        <g key={cx}>
          <circle cx={cx} cy={9} r={idx % 2 === 0 ? 3.2 : 2.1} fill="var(--color-accent)" fillOpacity="0.78" />
          <circle cx={cx - 5} cy={19} r={idx % 2 === 0 ? 2.1 : 3.2} fill="var(--color-fg-2)" fillOpacity="0.58" />
        </g>
      ))}
    </svg>
  );
}

export function BrushLabPigmentHeroStrip({
  isKo,
  isRemixContext,
  selectedRecipeId,
  onSelectRecipe,
  disclosureContent,
}: {
  readonly isKo: boolean;
  readonly isRemixContext: boolean;
  readonly selectedRecipeId: FlagshipRecipeId;
  readonly onSelectRecipe: (recipeId: FlagshipRecipeId) => void;
  readonly disclosureContent: ReactNode;
}) {
  const [selectedSwatchId, setSelectedSwatchId] = useState<string>(MATERIAL_SWATCHES[0]!.id);
  const [videoOpen, setVideoOpen] = useState(false);
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const pigmentArt = findStudioAudiovisualArtwork("av-brush-pigment");
  const activeSwatch =
    MATERIAL_SWATCHES.find((item) => item.id === selectedSwatchId)
    ?? MATERIAL_SWATCHES.find((item) => item.recipeId === selectedRecipeId)
    ?? MATERIAL_SWATCHES[0]!;
  const videoCaption = buildCaptionDataUrl(
    pick("브러시 필압·질감 동작 미리보기", "Brush pressure and grain stroke preview"),
    pick("G펜 선화부터 수채 번짐까지 실시간 필압 반응을 보여 줘요.", "Demonstrates live pressure response from G-pen ink to watercolor wash."),
  );

  return (
    <div className="mt-4 grid gap-3 [word-break:keep-all]" data-testid="brush-lab-pigment-hero-strip">
      <AtelierPageVisualHero
        testId="hero-brush-lab"
        imageSrc="/brand/atelier-page-heroes/hero-brush-lab.webp"
        imageAlt={pick(
          "먹물과 G펜, 수채 팔레트와 한지가 놓인 브러시 아틀리에 원화 일러스트",
          "Brush atelier illustration featuring sumi ink, G-pen nibs, watercolor pigments, and textured drawing paper",
        )}
        eyebrow={pick(isRemixContext ? "리믹스 브러시 아틀리에" : "브러시 아틀리에", isRemixContext ? "Remix Brush Atelier" : "Brush Atelier")}
        title={pick("직접 그려 찾는 브러시", "Brushes shaped by live strokes")}
        subtitle={pick("고른 브러시를 바로 그려 보고 저장해요.", "Test a brush directly on paper and save it to your desk.")}
        chips={[
          { label: pick("대표 레시피", "Flagships"), value: pick("6종", "6") },
          { label: pick("질감·톤", "Textures"), value: pick("4종", "4") },
          { label: pick("입력 반응", "Input"), value: pick("실시간 필압", "Live pressure") },
        ]}
        disclosureLabel={pick("시작 방법과 전문가 설정 안내", "Getting started and advanced settings guide")}
        disclosureCount={4}
      >
        {disclosureContent}
      </AtelierPageVisualHero>

      <section
        aria-label={pick("재질·안료·스크린톤 시각 스와치", "Material, pigment, and screentone visual swatches")}
        className="grid gap-3 rounded-2xl border border-line bg-card p-3 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)] sm:p-4"
      >
        <div className="grid gap-2">
          <div className="overflow-hidden rounded-xl border border-line bg-panel">
            {videoOpen ? (
              <video
                data-testid="brush-lab-stroke-physics-video"
                controls
                preload="none"
                playsInline
                poster="/brand/promo-shorts/posters/shorts-9-brush.webp"
                src="/brand/promo-shorts/shorts-9-brush.mp4"
                aria-label={pick("브러시 필압·질감 동작 영상", "Brush pressure and texture clip")}
                className="aspect-video w-full object-cover"
              >
                <track
                  kind="captions"
                  src={videoCaption}
                  srcLang={isKo ? "ko" : "en"}
                  label={pick("동작 설명 자막", "Motion preview captions")}
                  default
                />
              </video>
            ) : (
              <img
                src={pigmentArt.src}
                alt={pick(pigmentArt.titleKo, pigmentArt.titleEn)}
                width={pigmentArt.width}
                height={pigmentArt.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg">
              {pick(pigmentArt.titleKo, pigmentArt.titleEn)}
            </span>
            <button
              type="button"
              data-testid="brush-lab-video-preview-toggle"
              aria-pressed={videoOpen}
              onClick={() => setVideoOpen((prev) => !prev)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent/60 hover:text-accent ${STUDIO_FOCUS_RING}`}
            >
              {videoOpen ? <Pause size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
              <span>
                {videoOpen
                  ? pick("팔레트 원화로 돌아가기", "Back to pigment plate")
                  : pick("필압 동작 클립 보기", "Watch stroke clip")}
              </span>
            </button>
          </div>
        </div>

        <div className="grid content-between gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-fg">
              {pick("안료·스크린톤 질감 스와치", "Pigment & screentone swatches")}
            </span>
            <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-xs text-accent tabular-nums">
              {pick(activeSwatch.specKo, activeSwatch.specEn)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {MATERIAL_SWATCHES.map((swatch) => {
              const active = swatch.id === activeSwatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  data-testid={`brush-material-swatch-${swatch.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedSwatchId(swatch.id);
                    onSelectRecipe(swatch.recipeId);
                  }}
                  className={`flex min-h-11 flex-col gap-1.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                    active
                      ? "border-accent bg-accent-soft/45 text-fg"
                      : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                  } ${STUDIO_FOCUS_RING}`}
                >
                  <span className="flex items-center gap-2">
                    <img
                      src={swatch.iconSrc}
                      alt=""
                      aria-hidden="true"
                      width={24}
                      height={24}
                      loading="lazy"
                      decoding="async"
                      className="size-6 shrink-0 rounded-md object-cover"
                    />
                    <span className="min-w-0 truncate text-xs font-bold text-fg">
                      {pick(swatch.labelKo, swatch.labelEn)}
                    </span>
                  </span>
                  <SwatchTextureGlyph kind={swatch.toneKind} />
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/75 bg-panel/70 px-3 py-2 text-xs text-fg-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
              <Play size={13} className="text-accent" aria-hidden="true" />
              {pick(activeSwatch.labelKo, activeSwatch.labelEn)}
            </span>
            <span className="text-fg-3">
              {pick("선택한 질감과 대표 레시피를 아래 시험 패드에 바로 연결해요.", "Links the selected grain and flagship recipe to the live test pad below.")}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
