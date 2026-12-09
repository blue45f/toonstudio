import { ChevronDown } from "lucide-react";

import type { MarketResourceFamily } from "../models/market-resource-taxonomy";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface ProcessPresetFilter {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly kind: string | null;
  readonly tag: string | null;
  readonly license: string | null;
}

const PROCESS_PRESET_FILTERS: readonly ProcessPresetFilter[] = [
  { id: "all", labelKo: "전체 공정", labelEn: "All stages", kind: null, tag: null, license: null },
  { id: "3d-bg", labelKo: "3D 배경·소품", labelEn: "3D backgrounds & props", kind: "3d-asset", tag: null, license: null },
  { id: "line-brush", labelKo: "선화·펜 브러시", labelEn: "Line-art & pen brushes", kind: "brush", tag: null, license: null },
  { id: "pose-char", labelKo: "3D 배경·연출 프리셋", labelEn: "3D backgrounds & staging presets", kind: "3d-preset", tag: null, license: null },
  { id: "color-tone", labelKo: "채색·톤·텍스처", labelEn: "Color, tone & textures", kind: "palette", tag: null, license: null },
  { id: "lettering", labelKo: "식자·말풍선", labelEn: "Lettering & balloons", kind: "template", tag: null, license: null },
  { id: "free-cc0", labelKo: "무료/즉시 사용", labelEn: "Free / CC0 ready", kind: null, tag: null, license: "cc0-1.0" },
] as const;

export function MarketBrowseSubcategorySection({
  activeFamily,
  activeKind,
  activeTag,
  onPatchParams,
}: {
  readonly activeFamily: MarketResourceFamily;
  readonly activeKind?: string;
  readonly activeTag?: string;
  readonly onPatchParams: (patch: Record<string, string | null>) => void;
}) {
  const t = useBilingual("MarketBrowsePage");
  return (
    <section
      aria-labelledby="market-subcategory-title"
      className="rounded-[10px] border border-line bg-card/70 p-3.5"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-line bg-panel text-accent">
          <activeFamily.icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 id="market-subcategory-title" className="text-sm font-semibold text-fg [word-break:keep-all]">
            {t(`${activeFamily.label} 세부 카테고리`, `${activeFamily.labelEn} subcategories`)}
          </h3>
          <p className="mt-0.5 text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {t(activeFamily.description, activeFamily.descriptionEn)}
          </p>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
        {activeFamily.subcategories.map((subcategory) => {
          const selected = activeKind === subcategory.kind && activeTag === subcategory.tag;
          return (
            <button
              key={subcategory.id}
              type="button"
              onClick={() => onPatchParams({ kind: subcategory.kind, tag: selected ? null : subcategory.tag ?? null })}
              aria-pressed={selected}
              className={cn(
                "min-h-14 rounded-[10px] border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                selected ? "border-accent/50 bg-accent-soft" : "border-line bg-panel hover:border-line-strong hover:bg-raised",
              )}
            >
              <strong className={cn("block text-xs font-medium [word-break:keep-all]", selected ? "text-accent" : "text-fg")}>
                {t(subcategory.label, subcategory.labelEn)}
              </strong>
              <span className="mt-0.5 block text-xs leading-5 text-fg-3 [word-break:keep-all]">
                {t(subcategory.description, subcategory.descriptionEn)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function MarketBrowseStagePresetsMenu({
  activeKind,
  activeTag,
  activeLicense,
  onPatchParams,
}: {
  readonly activeKind?: string;
  readonly activeTag?: string;
  readonly activeLicense?: string;
  readonly onPatchParams: (patch: Record<string, string | null>) => void;
}) {
  const t = useBilingual("MarketBrowsePage");
  return (
    <details className="market-browse-extra-menu" data-market-quick-filters="">
      <summary>{t("자주 쓰는 조건으로 찾기", "Find with common filters")} <ChevronDown size={16} aria-hidden="true" /></summary>
      <section
        aria-label={t("웹툰 제작 공정별 원클릭 프리셋", "Webtoon production stage presets")}
        className="market-browse-menu-body"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-fg-3">
            {t("공정별 프리셋:", "Stage presets:")}
          </span>
          {PROCESS_PRESET_FILTERS.map((preset) => {
            const selected =
              preset.id === "all"
                ? !activeKind && !activeTag && !activeLicense
                : preset.id === "free-cc0"
                  ? activeLicense === "cc0-1.0" && !activeKind
                  : activeKind === preset.kind && (preset.tag ? activeTag === preset.tag : !activeTag);
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                data-market-process-preset={preset.id}
                onClick={() =>
                  onPatchParams({
                    kind: preset.kind,
                    tag: preset.tag,
                    license: preset.license,
                  })
                }
                className={cn(
                  "min-h-12 rounded-[8px] border px-3 text-xs font-medium transition-colors duration-150 [word-break:keep-all]",
                  selected
                    ? "border-accent/60 bg-accent-soft text-fg"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {t(preset.labelKo, preset.labelEn)}
              </button>
            );
          })}
        </div>
      </section>
    </details>
  );
}
