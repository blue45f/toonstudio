import { Frame, Image, LayoutTemplate, Paintbrush, Palette, Rotate3d, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { Suspense, useMemo, useState, type ReactNode } from "react";

import {
  brushPreviewData,
  filterPreviewData,
  palettePreviewData,
  recipePreviewData,
  templatePreviewData,
  type BrushPreviewData,
  type FilterPreviewData,
  type PalettePreviewData,
  type TemplatePreviewData,
} from "../models/market-preview";
import {
  resolveMarketTurntableSource,
  type MarketTurntableSource,
} from "../models/market-turntable-source";

import { Market2dManuscriptPreview } from "./Market2dManuscriptPreview";
import { MarketBrushPreview } from "./MarketBrushPreview";
import { MarketFilterPreview } from "./MarketFilterPreview";
import { MarketPalettePreview } from "./MarketPalettePreview";
import { MarketTemplatePreview } from "./MarketTemplatePreview";

import { resolveStudioMarketplaceAssetPreview } from "@/domains/creator/public/marketplace-asset-access";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const Market3dTurntablePreviewCard = lazyRetry(
  () => import("./Market3dTurntablePreviewCard"),
  "MarketInteractiveTurntablePreviewCard",
);

type PreviewMode = "cover" | "interactive";

type EntryInteractivePreviewSpec =
  | { readonly kind: "brush"; readonly entries: readonly BrushPreviewData[]; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon }
  | { readonly kind: "filter"; readonly entries: readonly FilterPreviewData[]; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon }
  | { readonly kind: "palette"; readonly entries: readonly PalettePreviewData[]; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon }
  | { readonly kind: "template"; readonly entries: readonly TemplatePreviewData[]; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon };

type InteractivePreviewSpec =
  | EntryInteractivePreviewSpec
  | { readonly kind: "asset"; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon }
  | { readonly kind: "turntable"; readonly source: MarketTurntableSource; readonly ctaKo: string; readonly ctaEn: string; readonly icon: LucideIcon };

const MODE_BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80";

function resolveInteractivePreview(
  record: CreatorMarketplaceResourceRecord,
  compact: boolean,
): InteractivePreviewSpec | null {
  const brushes = brushPreviewData(record);
  if (brushes?.length) return { kind: "brush", entries: brushes, ctaKo: "직접 그어보기", ctaEn: "Try drawing", icon: Paintbrush };
  const filters = filterPreviewData(record);
  if (filters?.length) return { kind: "filter", entries: filters, ctaKo: "전후 비교", ctaEn: "Before / after", icon: SlidersHorizontal };
  const palettes = palettePreviewData(record);
  if (palettes?.length) return { kind: "palette", entries: palettes, ctaKo: "색상 체험", ctaEn: "Try colors", icon: Palette };
  const templates = templatePreviewData(record);
  if (templates?.length) return { kind: "template", entries: templates, ctaKo: "컷 구성 보기", ctaEn: "View layout", icon: LayoutTemplate };
  if (record.kind === "asset") {
    const hasAssetPreview = (recipePreviewData(record) ?? []).some(
      (recipe) => resolveStudioMarketplaceAssetPreview(recipe.runtimeRef ?? recipe.recipeId) !== null,
    );
    if (hasAssetPreview) {
      return { kind: "asset", ctaKo: "원고 컷 시험", ctaEn: "Manuscript check", icon: Frame };
    }
  }
  if (compact && (record.kind === "3d-asset" || record.kind === "3d-preset")) {
    const turntable = resolveMarketTurntableSource(record);
    if (turntable) {
      return { kind: "turntable", source: turntable, ctaKo: "3D 회전 보기", ctaEn: "Inspect in 3D", icon: Rotate3d };
    }
  }
  return null;
}

function renderInteractiveEntry(
  preview: EntryInteractivePreviewSpec,
  recordId: string,
  index: number,
  buildStudioColorHref?: (hex: string) => string,
): ReactNode {
  if (preview.kind === "brush") {
    const entry = preview.entries[index];
    return entry ? <MarketBrushPreview key={`stage-brush-${recordId}-${index}`} brush={entry} /> : null;
  }
  if (preview.kind === "filter") {
    const entry = preview.entries[index];
    return entry ? <MarketFilterPreview key={`stage-filter-${recordId}-${index}`} filter={entry} /> : null;
  }
  if (preview.kind === "palette") {
    const entry = preview.entries[index];
    return entry ? (
      <MarketPalettePreview
        key={`stage-palette-${recordId}-${index}`}
        colors={entry.colors}
        paletteName={entry.name}
        buildStudioColorHref={buildStudioColorHref}
      />
    ) : null;
  }
  const entry = preview.entries[index];
  return entry ? <MarketTemplatePreview key={`stage-template-${recordId}-${index}`} template={entry} /> : null;
}

export interface MarketInteractivePreviewStageProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly cover: ReactNode;
  readonly compact?: boolean;
  readonly selectedEntryIndex?: number;
  readonly onSelectEntryIndex?: (index: number) => void;
  readonly buildStudioColorHref?: (hex: string) => string;
}

/**
 * 마켓 상세 첫 화면과 빠른 미리보기 모달의 표지 영역을 실제 체험 스테이지로 전환한다.
 * 초기 상태는 항상 표지 보기(`cover`)를 유지해 기존 페이지·모달의 캔버스와 테스트 선택자를 중복시키지 않는다.
 */
export function MarketInteractivePreviewStage({
  record,
  cover,
  compact = false,
  selectedEntryIndex,
  onSelectEntryIndex,
  buildStudioColorHref,
}: MarketInteractivePreviewStageProps) {
  const t = useBilingual("MarketInteractivePreviewStage");
  const [trackedRecordId, setTrackedRecordId] = useState(record.id);
  const [mode, setMode] = useState<PreviewMode>("cover");
  const [localEntryIndex, setLocalEntryIndex] = useState(0);

  if (trackedRecordId !== record.id) {
    setTrackedRecordId(record.id);
    setMode("cover");
    setLocalEntryIndex(0);
  }

  const entryIndex = selectedEntryIndex ?? localEntryIndex;
  const selectEntry = (index: number) => {
    setLocalEntryIndex(index);
    onSelectEntryIndex?.(index);
  };

  const preview = useMemo(() => resolveInteractivePreview(record, compact), [record, compact]);
  if (!preview) return <>{cover}</>;

  const CtaIcon = preview.icon;
  const activeClass = "bg-accent text-on-accent shadow-sm";
  const idleClass = "bg-transparent text-fg-2 hover:bg-raised hover:text-fg";

  let interactivePanel: ReactNode;
  if (preview.kind === "asset") {
    interactivePanel = <Market2dManuscriptPreview key={`stage-asset-${record.id}`} record={record} compact={compact} />;
  } else if (preview.kind === "turntable") {
    interactivePanel = (
      <Suspense fallback={cover}>
        <Market3dTurntablePreviewCard
          key={`stage-3d-${record.id}`}
          name={record.name}
          source={preview.source}
          fallback={cover}
        />
      </Suspense>
    );
  } else {
    const safeIndex = Math.min(entryIndex, Math.max(0, preview.entries.length - 1));
    interactivePanel = (
      <div className="space-y-2.5 rounded-xl border border-line bg-panel p-3">
        {preview.entries.length > 1 ? (
          <div
            role="group"
            aria-label={t("체험 항목 선택", "Choose preview entry")}
            className="flex max-w-full flex-wrap items-center gap-1.5"
          >
            {preview.entries.map((entry, idx) => (
              <button
                key={`${entry.name}-${idx}`}
                type="button"
                aria-pressed={safeIndex === idx}
                onClick={() => selectEntry(idx)}
                className={cn(
                  MODE_BTN_BASE,
                  "border",
                  safeIndex === idx
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {entry.name}
              </button>
            ))}
          </div>
        ) : null}
        {renderInteractiveEntry(preview, record.id, safeIndex, buildStudioColorHref)}
      </div>
    );
  }

  return (
    <div
      data-testid="market-interactive-preview-stage"
      data-preview-mode={mode}
      className={cn(compact ? "w-full" : "space-y-2.5")}
    >
      <div className={cn("flex flex-wrap items-center justify-between gap-2", compact && "border-b border-line bg-panel px-4 py-2")}>
        <div
          role="group"
          aria-label={t("미리보기 전환", "Switch preview mode")}
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-line bg-panel p-1"
        >
          <button
            type="button"
            aria-pressed={mode === "cover"}
            onClick={() => setMode("cover")}
            className={cn(MODE_BTN_BASE, mode === "cover" ? activeClass : idleClass)}
          >
            <Image className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("표지 보기", "Cover view")}</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "interactive"}
            onClick={() => setMode("interactive")}
            className={cn(MODE_BTN_BASE, mode === "interactive" ? activeClass : idleClass)}
          >
            <CtaIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t(preview.ctaKo, preview.ctaEn)}</span>
          </button>
        </div>
      </div>

      {mode === "cover" ? (
        cover
      ) : compact ? (
        <div className="border-b border-line px-3 py-3 sm:px-4">{interactivePanel}</div>
      ) : (
        interactivePanel
      )}
    </div>
  );
}
