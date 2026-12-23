import { MessageSquare } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";

import { recipePreviewData } from "../models/market-preview";

import { MarketResourceCover } from "./MarketResourceCover";

import { resolveStudioMarketplaceAssetPreview } from "@/domains/creator/public/marketplace-asset-access";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type ManuscriptBackdrop = "paper" | "dark" | "grid";
type ManuscriptZoom = 100 | 175 | 250;
interface AssetManuscriptPreviewEntry {
  readonly name: string;
  readonly src: string;
  readonly caption: string;
}
export interface Market2dManuscriptPreviewProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly compact?: boolean;
}

const BACKDROP_OPTIONS: readonly { readonly id: ManuscriptBackdrop; readonly ko: string; readonly en: string }[] = [
  { id: "paper", ko: "밝은 원고", en: "Light paper" },
  { id: "dark", ko: "어두운 연출 컷", en: "Dark cut" },
  { id: "grid", ko: "투명 격자", en: "Transparent grid" },
];

const ZOOM_LEVELS: readonly ManuscriptZoom[] = [100, 175, 250];

const BACKDROP_STYLE: Readonly<Record<ManuscriptBackdrop, CSSProperties>> = {
  paper: { backgroundColor: "oklch(0.979 0.008 86)" },
  dark: { backgroundColor: "oklch(0.205 0.016 263)" },
  grid: {
    backgroundColor: "oklch(0.96 0.004 85)",
    backgroundImage: "repeating-conic-gradient(oklch(0.89 0.004 85) 0% 25%, oklch(0.96 0.004 85) 0% 50%)",
    backgroundSize: "20px 20px",
  },
};
const TOOL_BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80";

/** 2D 소재 레코드의 검증된 원본 미리보기 항목 목록을 꺼낸다. */
function resolveAssetManuscriptPreviews(record: CreatorMarketplaceResourceRecord): readonly AssetManuscriptPreviewEntry[] {
  if (record.kind !== "asset") return [];
  const items: AssetManuscriptPreviewEntry[] = [];
  for (const recipe of recipePreviewData(record) ?? []) {
    const preview = resolveStudioMarketplaceAssetPreview(recipe.runtimeRef ?? recipe.recipeId);
    if (preview) items.push({ name: recipe.name || preview.name, src: preview.src, caption: preview.caption });
  }
  return items;
}

/** 2D 웹툰 소재를 밝은 원고·어두운 연출 컷·투명 격자 위에 놓고 말풍선과 배율로 확인한다. */
export function Market2dManuscriptPreview({ record, compact = false }: Market2dManuscriptPreviewProps) {
  const t = useBilingual("Market2dManuscriptPreview");
  const [trackedRecordId, setTrackedRecordId] = useState(record.id);
  const [backdrop, setBackdrop] = useState<ManuscriptBackdrop>("paper");
  const [showOverlay, setShowOverlay] = useState(true);
  const [zoom, setZoom] = useState<ManuscriptZoom>(100);
  const [entryIndex, setEntryIndex] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (trackedRecordId !== record.id) {
    setTrackedRecordId(record.id);
    setEntryIndex(0);
    setFailedSrc(null);
  }

  const previews = useMemo(() => resolveAssetManuscriptPreviews(record), [record]);
  const safeIndex = Math.min(entryIndex, Math.max(0, previews.length - 1));
  const activePreview = previews[safeIndex] ?? null;
  const imageUnavailable = !activePreview || failedSrc === activePreview.src;
  const btnTone = (active: boolean) =>
    active
      ? "border-accent bg-accent text-on-accent"
      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg";
  const cutBorderColor = backdrop === "dark" ? "oklch(0.94 0.008 85 / 0.85)" : "oklch(0.2 0.012 250)";

  return (
    <div
      role="region"
      aria-label={t(`${record.name} 원고 컷 시험`, `${record.name} manuscript cut preview`)}
      data-testid="market-2d-manuscript-preview"
      data-backdrop={backdrop}
      data-zoom={zoom}
      className="overflow-hidden rounded-xl border border-line bg-card [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel/60 p-2.5">
        <div role="group" aria-label={t("원고 바탕 선택", "Choose manuscript backdrop")} className="flex flex-wrap items-center gap-1.5">
          {BACKDROP_OPTIONS.map((option) => (
            <button key={option.id} type="button" aria-pressed={backdrop === option.id}
              onClick={() => setBackdrop(option.id)} className={cn(TOOL_BTN_BASE, btnTone(backdrop === option.id))}>
              {t(option.ko, option.en)}
            </button>
          ))}
        </div>

        <button type="button" aria-pressed={showOverlay} onClick={() => setShowOverlay((prev) => !prev)}
          className={cn(TOOL_BTN_BASE, btnTone(showOverlay))}>
          <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("말풍선·컷 테두리", "Bubble & cut frame")}</span>
        </button>

        <div role="group" aria-label={t("배율 선택", "Choose zoom level")} className="flex flex-wrap items-center gap-1.5">
          {ZOOM_LEVELS.map((level) => (
            <button key={level} type="button" aria-pressed={zoom === level}
              onClick={() => setZoom(level)} className={cn(TOOL_BTN_BASE, "tabular-nums", btnTone(zoom === level))}>
              {`${level}%`}
            </button>
          ))}
        </div>
      </div>

      {previews.length > 1 ? (
        <div role="group" aria-label={t("소재 항목 선택", "Choose asset entry")}
          className="flex flex-wrap items-center gap-1.5 border-b border-line bg-panel/30 px-2.5 py-2">
          {previews.map((entry, idx) => (
            <button key={`${entry.name}-${idx}`} type="button" aria-pressed={safeIndex === idx}
              onClick={() => setEntryIndex(idx)} className={cn(TOOL_BTN_BASE, btnTone(safeIndex === idx))}>
              {entry.name}
            </button>
          ))}
        </div>
      ) : null}

      <div data-testid="manuscript-viewport" style={BACKDROP_STYLE[backdrop]}
        className={cn("relative min-h-[240px] overflow-auto overscroll-contain p-4", compact ? "max-h-[240px]" : "max-h-[380px]")}>
        <div style={{ width: `${zoom}%` }}
          className="relative mx-auto flex min-h-[208px] items-center justify-center transition-[width] duration-150 motion-reduce:transition-none">
          {imageUnavailable ? (
            <div data-testid="manuscript-cover-fallback" className="relative aspect-[16/10] w-full overflow-hidden rounded-lg">
              <MarketResourceCover record={record} />
            </div>
          ) : (
            <img src={activePreview.src} alt={t(`${activePreview.name} 원고 컷 미리보기`, `${activePreview.name} manuscript cut preview`)}
              decoding="async" onError={() => setFailedSrc(activePreview.src)}
              className={cn("mx-auto block w-full object-contain", zoom === 100 && (compact ? "max-h-[200px]" : "max-h-[320px]"))} />
          )}

          {showOverlay ? (
            <div data-testid="manuscript-cut-overlay" style={{ borderColor: cutBorderColor }}
              className="pointer-events-none absolute inset-1 flex flex-col items-end justify-start border-[2.5px] p-3">
              <div style={{ backgroundColor: "oklch(0.99 0.003 85)", borderColor: "oklch(0.18 0.012 250)", color: "oklch(0.18 0.012 250)" }}
                className="relative max-w-[13rem] rounded-full border-2 px-3.5 py-2 text-center text-xs font-bold leading-snug shadow-sm">
                <span>{t("여기가 바로 그 장면이야!", "This is the exact scene!")}</span>
                <svg aria-hidden="true" viewBox="0 0 14 10" className="absolute -bottom-2.5 left-6 h-2.5 w-3.5">
                  <path d="M1 0 L6 9 L13 0 Z" style={{ fill: "oklch(0.99 0.003 85)", stroke: "oklch(0.18 0.012 250)" }} strokeWidth="2" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <p className="border-t border-line bg-panel/30 px-3 py-2 text-xs leading-relaxed text-fg-3">
        {activePreview
          ? `${activePreview.caption} · ${t("원고 컷 명암과 가장자리를 확인하는 미리보기예요.", "Preview for checking contrast and transparent edges in a cut.")}`
          : t("원고 바탕과 말풍선 대비를 미리 확인해 보세요.", "Check contrast against manuscript backgrounds and dialogue bubbles.")}
      </p>
    </div>
  );
}
