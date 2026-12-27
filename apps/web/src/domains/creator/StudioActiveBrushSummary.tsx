import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useEffect, useState, type FocusEvent, type ReactElement, type ReactNode } from "react";

import { brushSummaryWord } from "./brush/brush-summary-words";
import { resolveStudioBrushBehaviorPresentation } from "./brush/studio-brush-behavior-ui";
import {
  studioCoreBrushCatalogItemById,
  studioBrushCatalogKindLabel,
} from "./brush/studio-brush-catalog-core";
import { loadStudioBrushCatalogItemById } from "./brush/studio-brush-catalog-loader";
import { studioBrushDisplayName } from "./brush/studio-brush-discovery";
import { isStudioBrushPackCatalogId } from "./brush/studio-brush-pack-id";
import { describeStudioBrushRuntimeSemantics } from "./brush/studio-brush-semantic-quality";
import { STUDIO_STABILIZER_MODES } from "./brush/studio-stroke-stabilizer";
import { isStudioV6BrushCatalogId } from "./brush/studio-brush-id";
import { StudioBrushPresetIcon } from "./brush/StudioBrushPresetIcon";
import { StudioBrushReferenceInspection } from "./brush/StudioBrushReferenceSample";
import { studioBrushReferenceSample } from "./brush/studio-brush-reference-sample";
import { StudioEmptyCutGuideSnap } from "./canvas/StudioEmptyCutGuideSnap";
import { useActiveEmptyCutGuide } from "./canvas/studio-empty-cut-guide-state";
import { StudioLiveGhostPreviewOverlay } from "./canvas/StudioLiveGhostPreviewOverlay";

import type { StudioBrushCatalogItem } from "./brush/studio-brush-catalog-core";
import type { StudioStabilizerMode } from "./brush/studio-stroke-stabilizer";
import type { StudioBrushTrayItem } from "./workspace/creative-ux";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

function studioBrushTipLabel(item: StudioBrushTrayItem | null): string {
  switch (item?.previewStyle) {
    case "calligraphy":
      return "납작 촉";
    case "soft":
      return "부드러운 촉";
    case "texture":
      return "질감 촉";
    case "dots":
    case "glitter":
      return "입자 촉";
    case "tone":
      return "톤 촉";
    case "oil":
      return "유화 촉";
    case "neon":
    case "glow":
      return "발광 촉";
    case "dashed":
      return "건식 촉";
    default:
      return "원형 촉";
  }
}

function studioBrushRuntimeId(
  item: StudioBrushTrayItem | null,
  fallbackBrushId: string,
): string {
  const candidate = (item as { runtimeBrushId?: unknown } | null)?.runtimeBrushId;
  return typeof candidate === "string" && candidate.trim().length > 0
    ? candidate
    : fallbackBrushId;
}

function studioStabilizerSummary(
  mode: StudioStabilizerMode,
  stabilizer: number,
  bt: (ko: string, en: string) => string,
): string {
  const label =
    STUDIO_STABILIZER_MODES.find((candidate) => candidate.id === mode)?.label
    ?? mode;
  return stabilizer <= 0 ? bt("보정 끔", "Smoothing off") : `${brushSummaryWord(bt, label)} ${Math.round(stabilizer)}`;
}

export interface StudioActiveBrushSummaryProps {
  brushId: string;
  brushName: string;
  brushCatalogItems?: readonly StudioBrushTrayItem[];
  color: string;
  opacity: number;
  stabilizer: number;
  stabilizerMode: StudioStabilizerMode;
  strokeWidth: number;
  tipAngle?: number;
  tipRoundness?: number;
  trailing?: ReactNode;
  className?: string;
  label?: string;
  /** 기본 조작 옆에서는 정확한 렌더 특징을 접어 둔다. */
  compact?: boolean;
  detailActions?: ReactNode;
  detailsLabel?: string;
}

/**
 * One compact, shared reading of the currently active brush.
 *
 * It mirrors the familiar paint-app hierarchy: tool identity first, then the
 * handful of properties that materially change the next stroke. Detailed
 * dynamics remain in Brush Studio instead of making every picker scroll.
 */
export function StudioActiveBrushSummary({
  brushId,
  brushName,
  brushCatalogItems,
  color,
  opacity,
  stabilizer,
  stabilizerMode,
  strokeWidth,
  tipAngle = 0,
  tipRoundness = 1,
  trailing,
  className,
  label,
  compact = false,
  detailActions,
  detailsLabel,
}: StudioActiveBrushSummaryProps): ReactElement {
  const bt = useBilingual("StudioActiveBrushSummary");
  const activeCutGuide = useActiveEmptyCutGuide();
  const [ghostAnchor, setGhostAnchor] = useState<{
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  } | null>(null);
  const [deferredMetadata, setDeferredMetadata] = useState<{
    brushId: string;
    item: StudioBrushCatalogItem | null;
    status: "loaded" | "error";
  } | null>(null);
  const injectedCatalogItem =
    brushCatalogItems?.find((item) => item.id === brushId) ?? null;
  const coreCatalogItem = studioCoreBrushCatalogItemById(brushId);
  const needsProMetadata =
    !injectedCatalogItem
    && !coreCatalogItem
    && (isStudioBrushPackCatalogId(brushId) || isStudioV6BrushCatalogId(brushId));
  const deferredCatalogItem =
    deferredMetadata?.brushId === brushId && deferredMetadata.status === "loaded"
      ? deferredMetadata.item
      : null;
  const catalogItem = injectedCatalogItem ?? coreCatalogItem ?? deferredCatalogItem;
  const displayBrushName = studioBrushDisplayName(
    brushId,
    (!brushName.trim() || brushName === brushId) && catalogItem?.name
      ? catalogItem.name
      : brushName,
    bt,
  ) ?? brushName;
  const metadataFailed =
    needsProMetadata
    && deferredMetadata?.brushId === brushId
    && deferredMetadata.status === "error";
  const mediaLabel = catalogItem
    ? brushSummaryWord(bt, studioBrushCatalogKindLabel(catalogItem))
    : needsProMetadata
      ? bt("프로 브러시", "Pro brush")
      : bt("사용자", "Custom");
  const runtimeBrushId = studioBrushRuntimeId(catalogItem, brushId);
  const runtimeSemantics = describeStudioBrushRuntimeSemantics(brushId, runtimeBrushId);
  const tipLabelKo = runtimeSemantics?.tipLabelKo
    ?? (catalogItem
      ? studioBrushTipLabel(catalogItem)
      : needsProMetadata
        ? metadataFailed
          ? bt("세부 정보 지연", "Details delayed")
          : r3c07StatusText("studio.panelStatus.r3c07.activeBrushSummary.infoLoading", "정보 불러오는 중")
        : studioBrushTipLabel(null));
  const tipLabel = brushSummaryWord(bt, tipLabelKo);
  const behavior = resolveStudioBrushBehaviorPresentation(brushId);
  const calligraphy = catalogItem?.previewStyle === "calligraphy";
  const referenceSample = studioBrushReferenceSample(brushId);
  const hint = brushSummaryWord(bt, behavior.hintKo);
  const semanticWords = runtimeSemantics
    ? [runtimeSemantics.tipLabelKo, runtimeSemantics.textureLabelKo, runtimeSemantics.dynamicsLabelKo].map((word) => brushSummaryWord(bt, word))
    : [];
  const summaryTitle = runtimeSemantics
    ? `${hint} ${bt("프리셋의 렌더 방식", "Preset rendering behavior")} · ${semanticWords.join(" · ")}.`
    : hint;

  const featureReadout = <>
    <span className="rounded-md bg-raised px-1.5 py-1 font-semibold text-fg-2">
      {mediaLabel} · {tipLabel}
    </span>
    {runtimeSemantics ? (
      <span className="rounded-md bg-raised px-1.5 py-1 font-semibold text-fg-2" data-studio-brush-runtime-chip="true">
        {semanticWords.slice(1).join(" · ")}
      </span>
    ) : null}
    <span className="rounded-md bg-raised px-1.5 py-1">
      {studioStabilizerSummary(stabilizerMode, stabilizer, bt)}
    </span>
    {calligraphy ? (
      <span className="rounded-md bg-raised px-1.5 py-1 tabular-nums">
        {formatI18nTemplate(bt("촉 {angle}° · 원형도 {round}%", "Tip {angle}° · roundness {round}%"), { angle: Math.round(tipAngle), round: Math.round(tipRoundness * 100) })}
      </span>
    ) : null}
  </>;

  useEffect(() => {
    if (!needsProMetadata) return;
    let live = true;
    void loadStudioBrushCatalogItemById(brushId)
      .then((item) => {
        if (live) setDeferredMetadata({ brushId, item, status: "loaded" });
      })
      .catch(() => {
        if (live) setDeferredMetadata({ brushId, item: null, status: "error" });
      });
    return () => {
      live = false;
    };
  }, [brushId, needsProMetadata]);

  const openGhostPreview = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setGhostAnchor({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
  };
  const closeGhostPreview = () => {
    setGhostAnchor(null);
  };
  useEffect(() => {
    if (ghostAnchor === null) return;
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setGhostAnchor(null);
      }
    };
    const handleWindowClick = () => {
      setGhostAnchor(null);
    };
    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("click", handleWindowClick);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
      window.removeEventListener("click", handleWindowClick);
    };
  }, [ghostAnchor]);

  const handleSummaryBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      closeGhostPreview();
    }
  };

  return (
    <div
      data-studio-active-brush-summary="true"
      data-studio-brush-behavior={behavior.kind}
      data-studio-brush-metadata-state={
        needsProMetadata ? (metadataFailed ? "error" : catalogItem ? "loaded" : "loading") : "ready"
      }
      data-studio-brush-runtime-id={runtimeSemantics?.runtimeBrushId}
      data-studio-brush-runtime-engine={runtimeSemantics?.engine}
      data-studio-brush-runtime-tip={runtimeSemantics?.tip}
      data-studio-brush-runtime-texture={runtimeSemantics?.texture}
      data-studio-brush-runtime-dynamics={runtimeSemantics?.dynamics}
      data-studio-brush-semantic-source={
        runtimeSemantics ? "runtime-contract" : "preview-fallback"
      }
      aria-busy={needsProMetadata && !metadataFailed && !catalogItem ? true : undefined}
      title={summaryTitle}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border border-line/70 bg-card/75 p-2",
        className,
      )}
    >
      <div
        className="flex min-w-0 items-center gap-2"
        onMouseEnter={(event) => openGhostPreview(event.currentTarget)}
        onMouseLeave={closeGhostPreview}
        onFocus={(event) => openGhostPreview(event.currentTarget)}
        onBlur={handleSummaryBlur}
      >
        {referenceSample ? (
          <StudioBrushReferenceInspection key={referenceSample} source={referenceSample} brushName={displayBrushName} />
        ) : (
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-line/70 bg-raised text-fg shadow-inner"
          >
            <StudioBrushPresetIcon brushId={brushId} size={19} strokeWidth={1.85} />
          </span>
        )}

        <div className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-fg-3">
              {label ?? bt("현재 브러시", "Current brush")}
            </span>
            <span aria-live="polite" className="truncate text-xs font-bold text-fg">
              {displayBrushName}
            </span>
          </span>
          <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs leading-none text-fg-3">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full border border-line-strong" style={{ backgroundColor: color }} />
            <span className="rounded-md bg-raised px-1.5 py-1 font-semibold tabular-nums text-fg">
              {Math.round(strokeWidth * 10) / 10}px
            </span>
            <span className="rounded-md bg-raised px-1.5 py-1 font-semibold tabular-nums text-fg">
              {formatI18nTemplate(bt("농도 {percent}%", "Opacity {percent}%"), { percent: Math.round(opacity * 100) })}
            </span>
            <span
              className={cn(
                "rounded-md px-1.5 py-1 font-semibold",
                behavior.kind === "wash"
                  ? "bg-accent-soft text-accent"
                  : "bg-raised text-fg-2",
              )}
              data-studio-brush-behavior-chip={behavior.kind}
            >
              {brushSummaryWord(bt, behavior.labelKo)}
            </span>
            {compact ? null : featureReadout}
          </span>
          {compact ? <details data-studio-brush-features="true" className="mt-1 [word-break:keep-all]">
            <summary className="list-item min-h-11 cursor-pointer py-3 text-xs font-medium text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
              {detailsLabel ?? bt("브러시 특징", "Brush details")}
            </summary>
            <div className="flex flex-wrap gap-1 pb-1 text-xs text-fg-3">{featureReadout}</div>
            {detailActions}
          </details> : null}
          {compact && needsProMetadata && !catalogItem ? <p role="status" className="mt-1 text-xs text-fg-3">
            {metadataFailed ? bt("브러시 세부 정보를 불러오지 못했어요", "Brush details could not be loaded")
              : r3c07StatusText("studio.panelStatus.r3c07.activeBrushSummary.infoLoading", "정보 불러오는 중")}
          </p> : null}
        </div>

        {trailing ? <span className="shrink-0">{trailing}</span> : null}
      </div>

      <StudioEmptyCutGuideSnap />

      <StudioLiveGhostPreviewOverlay
        previewWidth={ghostAnchor ? strokeWidth : null}
        color={color}
        opacity={opacity}
        presetLabel={displayBrushName}
        cutGuide={activeCutGuide}
        anchorRect={ghostAnchor}
      />
    </div>
  );
}
