import { Download, Grid2x2, Square } from "lucide-react";
import { useMemo, useState } from "react";

import {
  ATELIER_SCREENTONE_SWATCHES_8,
  type AtelierScreentoneSwatchItem,
} from "@/shared/audio/google-ultra-media-packs";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type SwatchGroupId = "all" | "screentone" | "line-fx" | "paper-ink" | "shader";

const SWATCH_GROUPS: readonly {
  readonly id: SwatchGroupId;
  readonly ko: string;
  readonly en: string;
  readonly match: (item: AtelierScreentoneSwatchItem) => boolean;
}[] = [
  { id: "all", ko: "전체", en: "All", match: () => true },
  { id: "screentone", ko: "망점 톤", en: "Halftone", match: (i) => i.categoryEn === "Screentone" },
  { id: "line-fx", ko: "해칭·효과선", en: "Lines & FX", match: (i) => i.categoryEn === "Hatching" || i.categoryEn === "Speedlines" },
  { id: "paper-ink", ko: "한지·수묵", en: "Paper & Ink", match: (i) => i.categoryEn === "Paper Grain" || i.categoryEn === "Grain Tone" || i.categoryEn === "Ink Wash" },
  { id: "shader", ko: "3D 셰이더", en: "3D Matcap", match: (i) => i.categoryEn === "3D Matcap" },
];

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const MOTION_BTN = `transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const MOTION_LINK = `transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const TILE_OUTLINE = "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10";
const toneClass = (active: boolean, idleBg = "bg-panel") =>
  active
    ? "border-accent bg-accent-soft font-semibold text-accent"
    : `border-line ${idleBg} font-medium text-fg-2 hover:border-accent hover:text-fg`;

export function AtelierScreentoneSwatchStrip() {
  const t = useBilingual("AtelierScreentoneSwatchStrip");
  const [activeGroup, setActiveGroup] = useState<SwatchGroupId>("all");
  const [tiledIds, setTiledIds] = useState<ReadonlySet<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState("");

  const groupCounts = useMemo(
    () =>
      Object.fromEntries(
        SWATCH_GROUPS.map((group) => [group.id, ATELIER_SCREENTONE_SWATCHES_8.filter(group.match).length]),
      ) as Record<SwatchGroupId, number>,
    [],
  );

  const visibleSwatches = useMemo(() => {
    const group = SWATCH_GROUPS.find((entry) => entry.id === activeGroup) ?? SWATCH_GROUPS[0]!;
    return ATELIER_SCREENTONE_SWATCHES_8.filter(group.match);
  }, [activeGroup]);

  const allSingle = visibleSwatches.every((item) => !tiledIds.has(item.id));
  const allTiled = visibleSwatches.length > 0 && visibleSwatches.every((item) => tiledIds.has(item.id));

  const setGlobalTileMode = (tiled: boolean) => {
    setTiledIds(tiled ? new Set(ATELIER_SCREENTONE_SWATCHES_8.map((item) => item.id)) : new Set());
    setStatusMessage(
      tiled
        ? t("전체 스와치를 2x2 심리스 반복 보기로 바꿨어요.", "Switched all swatches to 2x2 seamless repeat view.")
        : t("전체 스와치를 1x 원본 보기로 바꿨어요.", "Switched all swatches to 1x single view."),
    );
  };

  const toggleCardTile = (swatch: AtelierScreentoneSwatchItem) => {
    const nextTiled = !tiledIds.has(swatch.id);
    setTiledIds((prev) => {
      const next = new Set(prev);
      if (nextTiled) next.add(swatch.id);
      else next.delete(swatch.id);
      return next;
    });
    const title = t(swatch.titleKo, swatch.titleEn);
    setStatusMessage(
      `${title}: ${nextTiled ? t("2x2 타일 미리보기 켜짐", "2x2 tile preview enabled") : t("1x 원본 미리보기 켜짐", "1x single preview enabled")}`,
    );
  };

  return (
    <section
      id="atelier-screentone-swatches"
      aria-labelledby="atelier-screentone-title"
      data-testid="atelier-screentone-swatch-strip"
      className="space-y-4 border-t border-line pt-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="atelier-screentone-title" className="text-lg font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all] sm:text-xl">
            {t("심리스 웹툰 스크린톤·질감 스와치 8선", "8 Seamless Webtoon Screentone & Texture Swatches")}
          </h2>
          <span className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-accent">
            512×512 WebP
          </span>
        </div>

        <div role="group" aria-label={t("전체 타일 반복 배율", "Global tile repeat scale")} className="inline-flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="screentone-scale-1x" aria-pressed={allSingle} onClick={() => setGlobalTileMode(false)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs [word-break:keep-all] ${MOTION_BTN} ${toneClass(allSingle)}`}>
            <Square size={14} aria-hidden="true" className="shrink-0" />
            <span className="tabular-nums">1x</span>
            <span>{t("원본", "Single")}</span>
          </button>
          <button type="button" data-testid="screentone-scale-2x" aria-pressed={allTiled} onClick={() => setGlobalTileMode(true)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs [word-break:keep-all] ${MOTION_BTN} ${toneClass(allTiled)}`}>
            <Grid2x2 size={14} aria-hidden="true" className="shrink-0" />
            <span className="tabular-nums">2x2</span>
            <span>{t("심리스 타일", "Seamless Tile")}</span>
          </button>
        </div>
      </div>

      <div role="group" aria-label={t("스크린톤 카테고리 필터", "Filter screentone categories")} className="flex flex-wrap gap-2">
        {SWATCH_GROUPS.map((group) => {
          const active = activeGroup === group.id;
          return (
            <button key={group.id} type="button" data-swatch-category={group.id} aria-pressed={active} onClick={() => setActiveGroup(group.id)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs [word-break:keep-all] ${MOTION_BTN} ${toneClass(active)}`}>
              <span>{t(group.ko, group.en)}</span>
              <span className="tabular-nums text-fg-2">{groupCounts[group.id]}</span>
            </button>
          );
        })}
      </div>

      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{statusMessage}</p>

      <div data-testid="atelier-screentone-grid" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {visibleSwatches.map((swatch) => {
          const title = t(swatch.titleKo, swatch.titleEn);
          const category = t(swatch.categoryKo, swatch.categoryEn);
          const isTiled = tiledIds.has(swatch.id);
          return (
            <article key={swatch.id} data-swatch-id={swatch.id} aria-labelledby={`screentone-title-${swatch.id}`} className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-line bg-panel p-3">
              <div className={`relative aspect-square w-full overflow-hidden rounded-lg bg-canvas ${TILE_OUTLINE}`}>
                {isTiled ? (
                  <div
                    data-testid={`screentone-swatch-tile-${swatch.id}`}
                    data-tile-mode="2x2"
                    aria-hidden="true"
                    className={`h-full w-full bg-canvas ${TILE_OUTLINE}`}
                    style={{ backgroundImage: `url("${swatch.src}")`, backgroundRepeat: "repeat", backgroundSize: "50% 50%", backgroundPosition: "0 0" }}
                  />
                ) : (
                  <img src={swatch.src} alt="" width={swatch.width} height={swatch.height} loading="lazy" decoding="async" data-testid={`screentone-swatch-img-${swatch.id}`} className="h-full w-full object-cover" />
                )}
                <span aria-hidden="true" className="pointer-events-none absolute right-2 top-2 rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg">
                  {isTiled ? "2x2" : "1x"}
                </span>
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex max-w-full items-center rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent [word-break:keep-all]">
                    <span className="truncate">{category}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-fg-2">{swatch.width}×{swatch.height}</span>
                </div>
                <h3 id={`screentone-title-${swatch.id}`} className="truncate text-sm font-semibold text-fg [word-break:keep-all]" title={title}>{title}</h3>
              </div>

              <div className="mt-auto grid grid-cols-2 gap-1.5 pt-1">
                <button type="button" data-testid={`screentone-tile-toggle-${swatch.id}`} aria-pressed={isTiled} aria-label={`${title} ${t("2x2 타일 미리보기", "2x2 tile preview")}`} onClick={() => toggleCardTile(swatch)} className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs [word-break:keep-all] ${MOTION_BTN} ${toneClass(isTiled, "bg-canvas")}`}>
                  <Grid2x2 size={14} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{t("2x2 타일", "2x2 Tile")}</span>
                </button>
                <a href={swatch.src} download={`${swatch.id}.webp`} data-testid={`screentone-download-${swatch.id}`} aria-label={`${title} ${t("WebP 저장", "Save WebP")}`} className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-line bg-canvas px-2 text-xs font-medium text-fg-2 no-underline [word-break:keep-all] hover:border-accent hover:text-fg ${MOTION_LINK}`}>
                  <Download size={14} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{t("WebP 저장", "Save WebP")}</span>
                </a>
              </div>
            </article>
          );
        })}
      </div>

      <details className="rounded-xl border border-line bg-card px-3.5 py-2">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>{t("스와치 활용 메모 · 심리스 반복 규격", "Swatch usage notes & seamless repeat specs")}</span>
          <span className="shrink-0 tabular-nums text-fg-2">
            {t(`512×512 WebP · ${visibleSwatches.length}종`, `512×512 WebP · ${visibleSwatches.length} tiles`)}
          </span>
        </summary>
        <ul className="mt-2 grid gap-x-6 gap-y-2 border-t border-line pt-3 text-xs text-fg-2 sm:grid-cols-2">
          {visibleSwatches.map((swatch) => (
            <li key={swatch.id} className="min-w-0 [word-break:keep-all]">
              <span className="font-semibold text-fg">{t(swatch.titleKo, swatch.titleEn)}</span>
              <span> — {t(swatch.usageKo, swatch.usageEn)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
