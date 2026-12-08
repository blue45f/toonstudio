import {
  Aperture,
  Brush,
  Columns2,
  Compass,
  Eye,
  Layers,
  PenTool,
  Redo2,
  RotateCcw,
  Spline,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { StudioSplitWipeOverlay } from "../studio-cuttoon-editor/StudioSplitWipeOverlay";

import {
  buildFilterComparisonCandidates,
  compositeFilterSplitComparison,
  compositePresetComparisonGrid,
  FILTER_COMPARISON_MODE_OPTIONS,
  type FilterComparisonMode,
} from "./studio-filter-comparison-view";
import {
  DEFAULT_INSTANT_IMAGE_FILTERS,
  INSTANT_IMAGE_FILTER_SPECS,
  applyInstantImageFiltersCached,
  buildInstantCssFilterString,
  normalizeInstantImageFilterValues,
  type InstantImageFilterValues,
} from "./studio-instant-image-filters";
import { STUDIO_FILTER_EDIT_HISTORY_I18N_KO } from "./studio-filter-edit-history-i18n";
import { STUDIO_FILTER_LABELS, type StudioFilterDraft, type StudioFilterKind } from "./studio-filter-menu";
import {
  applyStudioFilterDraftToRgba,
  loadStudioFilterSourceOrSwatchRgba,
  renderStudioFilterSplitPreviewCanvases,
  type StudioFilterRgbaBuffer,
} from "./studio-filter-split-preview";

import type { OpticalFilterKind, OpticalFilterLayer } from "./studio-advanced-optical-filters";
import type { AdjustmentBrushPresetId } from "./studio-adjustment-brush-session";
import type { StudioFilterDraftHistoryControls } from "./useStudioFilterDraftHistory";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export interface StudioFilterCompareAndQuickBarProps {
  readonly activeKind: StudioFilterKind;
  readonly draft: StudioFilterDraft;
  /** 초안 되돌리기·다시 하기. 없으면 버튼을 그리지 않는다. */
  readonly draftHistory?: StudioFilterDraftHistoryControls;
  readonly imageSrc?: string | null;
  readonly applying: boolean;
  readonly previewEnabled: boolean;
  readonly comparingOriginal: boolean;
  readonly onResetDraft: () => void;
  readonly onStartCompareOriginal: () => void;
  readonly onPreviewEnabledChange: (enabled: boolean) => void;
  readonly onSelectQuickFilter: (kind: StudioFilterKind) => void;
  readonly onExtractedVectorPath?: (pathData: string) => void;
}

const QUICK_CORE_FILTERS: readonly {
  readonly kind: StudioFilterKind;
  readonly label: string;
  readonly hint: string;
  readonly toneClass: string;
}[] = [
  {
    kind: "lens-blur",
    label: "렌즈 블러",
    hint: "보케 · 심도",
    toneClass:
      "border-cool/45 bg-[color-mix(in_oklch,var(--color-cool)_16%,var(--color-card))] text-fg",
  },
  {
    kind: "difference-of-gaussians",
    label: "이미지→선화 추출",
    hint: "윤곽선 변환",
    toneClass:
      "border-accent/45 bg-[color-mix(in_oklch,var(--color-accent)_16%,var(--color-card))] text-fg",
  },
  {
    kind: "line-cleanup",
    label: "스케치 선화 정리",
    hint: "먹선 보정",
    toneClass:
      "border-accent-2/45 bg-[color-mix(in_oklch,var(--color-accent-2)_16%,var(--color-card))] text-fg",
  },
];

const OPTICAL_QUICK_KINDS: readonly { readonly kind: OpticalFilterKind; readonly shortLabel: string }[] = [
  { kind: "relief-hq", shortLabel: "Relief HQ" },
  { kind: "oil-paint-hq", shortLabel: "유화 질감" },
  { kind: "directional-relight", shortLabel: "방향성 재조명" },
  { kind: "bloom-halation-glow", shortLabel: "광채·할레이션" },
  { kind: "crystallize", shortLabel: "결정화" },
  { kind: "inflate", shortLabel: "팽창" },
  { kind: "gradient-map", shortLabel: "그라디언트 맵" },
];

const ADJUSTMENT_BRUSH_QUICK_PRESETS: readonly { readonly id: AdjustmentBrushPresetId | "pencil-bloom" | "pencil-chromatic"; readonly label: string }[] = [
  { id: "exposure-brighten", label: "부분 밝히기" },
  { id: "contrast-punch", label: "명암 강조" },
  { id: "vibrance-boost", label: "채도 강조" },
  { id: "temperature-warm", label: "따뜻한 색온도" },
  { id: "pencil-bloom", label: "광채 브러시" },
  { id: "pencil-chromatic", label: "색수차 브러시" },
];

function paintRgbaSafe(canvas: HTMLCanvasElement | null, buf: StudioFilterRgbaBuffer): void {
  if (!canvas) return;
  canvas.width = buf.width;
  canvas.height = buf.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const imgData = ctx.createImageData(buf.width, buf.height);
  imgData.data.set(buf.data);
  ctx.putImageData(imgData, 0, 0);
}

function sampleInkContourPoints(buf: StudioFilterRgbaBuffer): { readonly x: number; readonly y: number }[] {
  const pts: { readonly x: number; readonly y: number }[] = [];
  const step = Math.max(2, Math.floor(Math.min(buf.width, buf.height) / 32));
  for (let y = 1; y < buf.height - 1; y += step) {
    for (let x = 1; x < buf.width - 1; x += step) {
      const off = (y * buf.width + x) * 4;
      const lum = 0.2126 * (buf.data[off] ?? 255) + 0.7152 * (buf.data[off + 1] ?? 255) + 0.0722 * (buf.data[off + 2] ?? 255);
      if ((buf.data[off + 3] ?? 0) > 64 && lum < 145) {
        pts.push({ x, y });
        if (pts.length >= 160) return pts;
      }
    }
  }
  if (pts.length < 3) {
    return [
      { x: buf.width * 0.2, y: buf.height * 0.3 },
      { x: buf.width * 0.5, y: buf.height * 0.2 },
      { x: buf.width * 0.8, y: buf.height * 0.5 },
      { x: buf.width * 0.4, y: buf.height * 0.8 },
    ];
  }
  return pts;
}

/**
 * 필터 다이얼로그 하단 제어 막대 + 실제 픽셀 커널 분할 비교(`studio-filter-comparison-view`) +
 * 부분 조정 브러시(`studio-adjustment-brush-session` / `studio-procreate-adjustments-engine`) +
 * 선화 벡터 추출(`studio-lineart-vectorizer`) + 신규 광학 필터 6종 비파괴 스택 UI.
 */
export function StudioFilterCompareAndQuickBar({
  activeKind,
  draft,
  draftHistory,
  imageSrc,
  applying,
  previewEnabled,
  comparingOriginal,
  onResetDraft,
  onStartCompareOriginal,
  onPreviewEnabledChange,
  onSelectQuickFilter,
  onExtractedVectorPath,
}: StudioFilterCompareAndQuickBarProps): ReactElement {
  const [splitCompareOpen, setSplitCompareOpen] = useState(false);
  const [comparisonMode, setComparisonMode] = useState<FilterComparisonMode>("split-horizontal");
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [kernelStats, setKernelStats] = useState<{
    readonly filterCount: number;
    readonly usedSourceImage: boolean;
  } | null>(null);
  const [selectedBrushPreset, setSelectedBrushPreset] = useState<AdjustmentBrushPresetId | "pencil-bloom" | "pencil-chromatic">("exposure-brighten");
  const [brushStatus, setBrushStatus] = useState<string | null>(null);
  const [vectorPreview, setVectorPreview] = useState<{ readonly pathData: string; readonly width: number; readonly height: number } | null>(null);
  const [opticalLayers, setOpticalLayers] = useState<readonly OpticalFilterLayer[]>([]);
  const [opticalStatus, setOpticalStatus] = useState<string | null>(null);
  const [instantFilters, setInstantFilters] = useState<InstantImageFilterValues>(
    DEFAULT_INSTANT_IMAGE_FILTERS,
  );
  const [instantCacheMessage, setInstantCacheMessage] = useState<string | null>(null);
  const [proActionBusy, setProActionBusy] = useState(false);

  const instantCssFilter = buildInstantCssFilterString(instantFilters);

  const handleApplyInstantFilterCachePreview = () => {
    const sample = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < sample.length; i += 4) {
      sample[i] = 178;
      sample[i + 1] = 132;
      sample[i + 2] = 96;
      sample[i + 3] = 255;
    }
    const result = applyInstantImageFiltersCached({
      layerKey: `quick-${activeKind}`,
      width: 16,
      height: 16,
      rgba: sample,
      values: instantFilters,
    });
    setInstantCacheMessage(
      `즉시 필터 적용 · 캐시 적재 완료 (${result.byteLength}B · ${instantCssFilter === "none" ? "원본" : instantCssFilter})`,
    );
  };

  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const comparisonCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeTitle = STUDIO_FILTER_LABELS[activeKind];
  const t = useT();
  const undoLabel = t("studio.filterHistory.undo", STUDIO_FILTER_EDIT_HISTORY_I18N_KO["studio.filterHistory.undo"]);
  const redoLabel = t("studio.filterHistory.redo", STUDIO_FILTER_EDIT_HISTORY_I18N_KO["studio.filterHistory.redo"]);
  const undoButtonRef = useRef<HTMLButtonElement>(null);
  const redoButtonRef = useRef<HTMLButtonElement>(null);
  const historyStep = draftHistory?.step ?? 0;

  useEffect(() => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLButtonElement) || !focused.disabled) return;
    if (focused === undoButtonRef.current) redoButtonRef.current?.focus();
    else if (focused === redoButtonRef.current) undoButtonRef.current?.focus();
  }, [historyStep]);

  useEffect(() => {
    if (!splitCompareOpen || !previewEnabled) return;
    const beforeCanvas = beforeCanvasRef.current;
    const afterCanvas = afterCanvasRef.current;
    if (!beforeCanvas || !afterCanvas) return;

    let cancelled = false;
    void renderStudioFilterSplitPreviewCanvases(
      beforeCanvas,
      afterCanvas,
      imageSrc,
      draft,
    ).then((stats) => {
      if (cancelled) return;
      setKernelStats(stats);
      const compCanvas = comparisonCanvasRef.current;
      const bCtx = beforeCanvas.getContext("2d");
      const aCtx = afterCanvas.getContext("2d");
      if (compCanvas && bCtx && aCtx && beforeCanvas.width > 0 && beforeCanvas.height > 0) {
        const w = beforeCanvas.width;
        const h = beforeCanvas.height;
        const origData = bCtx.getImageData(0, 0, w, h).data;
        const filtData = aCtx.getImageData(0, 0, w, h).data;
        const outBytes =
          comparisonMode === "preset-grid"
            ? compositePresetComparisonGrid(buildFilterComparisonCandidates(origData, filtData), w, h)
            : compositeFilterSplitComparison(origData, filtData, w, h, {
                mode: comparisonMode,
                splitRatio,
                showSeparatorLine: true,
                separatorColorHex: "#ffffff",
              });
        paintRgbaSafe(compCanvas, { width: w, height: h, data: outBytes });
      }
    }).catch(() => {
      if (!cancelled) {
        setKernelStats(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [splitCompareOpen, previewEnabled, imageSrc, draft, comparisonMode, splitRatio]);

  const handleRunAdjustmentBrushStroke = async () => {
    setProActionBusy(true);
    try {
      const { buffer: base } = await loadStudioFilterSourceOrSwatchRgba(imageSrc, 160, 108);
      if (selectedBrushPreset === "pencil-bloom" || selectedBrushPreset === "pencil-chromatic") {
        const pencilMod = await import("../drawing/studio-procreate-adjustments-engine");
        const session = new pencilMod.ProcreatePencilFilterSession(
          base.width,
          base.height,
          selectedBrushPreset === "pencil-bloom" ? "bloom" : "chromatic-aberration",
        );
        session.paintFilterMaskDab({ x: base.width * 0.35, y: base.height * 0.5, radiusPx: 28, pressure01: 0.9, softness01: 0.6 });
        session.paintFilterMaskDab({ x: base.width * 0.58, y: base.height * 0.48, radiusPx: 30, pressure01: 0.95, softness01: 0.6 });
        const filtered =
          selectedBrushPreset === "pencil-bloom"
            ? pencilMod.applyProcreateBloomFilter(base.data, { width: base.width, height: base.height, amount01: 0.85, threshold01: 0.5 })
            : pencilMod.applyProcreateChromaticAberrationFilter(base.data, { width: base.width, height: base.height, mode: "transverse", amount01: 0.8 });
        const composited = session.compositeWithFilteredBuffer(base.data, filtered);
        paintRgbaSafe(brushPreviewCanvasRef.current, { width: base.width, height: base.height, data: composited });
        setBrushStatus(`공간 조정 브러시(${selectedBrushPreset === "pencil-bloom" ? "광채" : "색수차"}) 마스크 합성을 미리보기에 반영했어요.`);
      } else {
        const adjMod = await import("./studio-adjustment-brush-session");
        let session = adjMod.beginAdjustmentBrushStroke({
          presetId: selectedBrushPreset,
          canvasWidth: base.width,
          canvasHeight: base.height,
          startPoint: { x: base.width * 0.3, y: base.height * 0.5, pressure01: 0.85 },
          tip: { radiusPx: 26, hardness01: 0.5, flow01: 0.9 },
        });
        session = adjMod.moveAdjustmentBrushStroke(session, { x: base.width * 0.65, y: base.height * 0.5, pressure01: 0.95 });
        session = adjMod.commitAdjustmentBrushStroke(session);
        const evaluated = adjMod.evaluateAdjustmentBrushPreview(base, session);
        paintRgbaSafe(brushPreviewCanvasRef.current, evaluated.imageData);
        setBrushStatus(`${session.adjustmentElement.name} · 댑 ${session.dabCount}회 비파괴 부분 조정 적용 완료`);
      }
    } catch {
      setBrushStatus("부분 조정 브러시 미리보기를 생성하지 못했어요. 이미지와 프리셋 상태를 확인해 주세요.");
    } finally {
      setProActionBusy(false);
    }
  };

  const handleExtractVectorLineart = async () => {
    setProActionBusy(true);
    try {
      const { buffer: base } = await loadStudioFilterSourceOrSwatchRgba(imageSrc, 160, 108);
      const filtered = await applyStudioFilterDraftToRgba(base, draft);
      const contour = sampleInkContourPoints(filtered);
      const vectorizer = await import("../drawing/studio-lineart-vectorizer");
      const cleaned = vectorizer.sanitizeLineartPoints(contour, { minStepPx: 2 });
      const vectorized = await vectorizer.vectorizeLineartStroke(cleaned, {
        smoothing: 0.6,
        simplifyTolerance: 1.5,
        closeLoopThresholdPx: 8,
      });
      const pathData = vectorized.ok && vectorized.pathData
        ? vectorized.pathData
        : vectorizer.pointsToPolylinePathData(cleaned, { closed: true });
      setVectorPreview({ pathData, width: filtered.width, height: filtered.height });
      onExtractedVectorPath?.(pathData);
      setOpticalStatus(`선화 벡터 패스 추출 완료 (${cleaned.length}점 · 길이 ${pathData.length}자)`);
    } catch {
      setOpticalStatus("선화 벡터 패스를 추출하지 못했어요. 캔버스 이미지 상태를 확인해 주세요.");
    } finally {
      setProActionBusy(false);
    }
  };

  const handleToggleOpticalKind = async (kind: OpticalFilterKind) => {
    setProActionBusy(true);
    try {
      const optical = await import("./studio-advanced-optical-filters");
      const exists = opticalLayers.some((layer) => layer.kind === kind);
      const nextLayers = exists
        ? opticalLayers.filter((layer) => layer.kind !== kind)
        : [...opticalLayers, optical.createDefaultOpticalFilterLayer(kind, `${kind}-${opticalLayers.length + 1}`)];
      setOpticalLayers(nextLayers);
      const { buffer: base } = await loadStudioFilterSourceOrSwatchRgba(imageSrc, 140, 96);
      const stack = optical.createOpticalFilterStack(nextLayers);
      const evaluated = optical.evaluateOpticalFilterStack(base, stack);
      paintRgbaSafe(brushPreviewCanvasRef.current, evaluated.imageData);
      setOpticalStatus(
        evaluated.appliedLayerIds.length > 0
          ? `광학 스택 ${evaluated.appliedLayerIds.length}단(${nextLayers.map((l) => l.labelKo).join(" → ")}) 미리보기 반영 완료`
          : "광학 필터 스택이 비어 있어요.",
      );
    } catch {
      setOpticalStatus("광학 필터 스택 미리보기를 갱신하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setProActionBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-3 border-t border-line/70 pt-3 break-keep">
      <div
        role="group"
        aria-label="자주 쓰는 핵심 필터 빠른 전환"
        data-studio-filter-quick-shortcuts="true"
        className="flex flex-wrap items-center gap-1.5"
      >
        {QUICK_CORE_FILTERS.map((item) => {
          const active = activeKind === item.kind;
          return (
            <button
              key={item.kind}
              type="button"
              disabled={applying}
              aria-pressed={active}
              data-studio-filter-quick-kind={item.kind}
              onClick={() => onSelectQuickFilter(item.kind)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none",
                active
                  ? "border-accent bg-[linear-gradient(120deg,color-mix(in_oklch,var(--color-accent)_26%,var(--color-card)),color-mix(in_oklch,var(--color-accent-2)_18%,var(--color-card)))] text-fg ring-1 ring-accent/45"
                  : cn(item.toneClass, "hover:border-line-strong"),
              )}
            >
              {item.kind === "lens-blur" ? (
                <Aperture size={14} className="shrink-0 text-cool" aria-hidden="true" />
              ) : item.kind === "difference-of-gaussians" ? (
                <PenTool size={14} className="shrink-0 text-accent" aria-hidden="true" />
              ) : (
                <Compass size={14} className="shrink-0 text-accent-2" aria-hidden="true" />
              )}
              <span>{item.label}</span>
              <span className="text-xs font-normal text-fg-3">{item.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={applying}
            onClick={onResetDraft}
            className={buttonClass({
              size: "sm",
              variant: "quiet",
              className: "min-h-11 pointer-coarse:min-h-11 active:scale-[0.97] motion-reduce:transform-none",
            })}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            기본값
          </button>
          {draftHistory ? (
            <>
              <button
                ref={undoButtonRef}
                type="button"
                disabled={!draftHistory.canUndo}
                aria-label={undoLabel}
                aria-keyshortcuts="Control+Z Meta+Z"
                title={`${undoLabel} (Ctrl+Z)`}
                onClick={draftHistory.undo}
                className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 px-0 pointer-coarse:min-h-11" })}
              >
                <Undo2 className="size-3.5" aria-hidden />
              </button>
              <button
                ref={redoButtonRef}
                type="button"
                disabled={!draftHistory.canRedo}
                aria-label={redoLabel}
                aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                title={`${redoLabel} (Ctrl+Shift+Z)`}
                onClick={draftHistory.redo}
                className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 px-0 pointer-coarse:min-h-11" })}
              >
                <Redo2 className="size-3.5" aria-hidden />
              </button>
              <p aria-live="polite" aria-atomic="true" className="sr-only">{draftHistory.announcement}</p>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={applying || !previewEnabled}
            aria-pressed={comparingOriginal}
            title="누르고 있는 동안 원본을 보여줘요"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              onStartCompareOriginal();
            }}
            onKeyDown={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              onStartCompareOriginal();
            }}
            className={buttonClass({
              size: "sm",
              variant: comparingOriginal ? "outline" : "quiet",
              className: "min-h-11 pointer-coarse:min-h-11 select-none active:scale-[0.97] motion-reduce:transform-none",
            })}
          >
            <Eye className="size-3.5" aria-hidden />
            원본 비교
          </button>

          <button
            type="button"
            disabled={applying || !previewEnabled}
            aria-pressed={splitCompareOpen}
            data-studio-filter-split-compare-toggle="true"
            onClick={() => setSplitCompareOpen((open) => !open)}
            className={cn(
              "inline-flex min-h-11 pointer-coarse:min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-[transform,background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none",
              splitCompareOpen
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Columns2 size={14} aria-hidden="true" />
            <span>분할 비교</span>
          </button>
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 text-xs font-semibold text-fg-2 hover:bg-raised">
          <input
            type="checkbox"
            checked={previewEnabled}
            onChange={(event) => onPreviewEnabledChange(event.target.checked)}
            className="size-4 accent-accent"
          />
          캔버스 미리보기
        </label>
      </div>

      {splitCompareOpen && previewEnabled ? (
        <div
          data-studio-filter-split-compare-stage="true"
          data-studio-filter-real-kernel="true"
          data-studio-filter-kernel-count={kernelStats?.filterCount ?? 0}
          className="space-y-2 rounded-2xl border border-accent/35 bg-card/70 p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
            <span className="font-semibold text-fg">실시간 픽셀 분할 비교 · {activeTitle}</span>
            <div role="group" aria-label="분할 비교 방식" className="flex flex-wrap items-center gap-1">
              {FILTER_COMPARISON_MODE_OPTIONS.map((modeOpt) => (
                <button
                  key={modeOpt.id}
                  type="button"
                  aria-pressed={comparisonMode === modeOpt.id}
                  data-studio-filter-comparison-mode={modeOpt.id}
                  onClick={() => setComparisonMode(modeOpt.id)}
                  className={cn(
                    "min-h-11 rounded-lg border px-2.5 text-xs font-semibold",
                    comparisonMode === modeOpt.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                  )}
                >
                  {modeOpt.labelKo}
                </button>
              ))}
            </div>
            <span className="tabular-nums text-fg-3">
              원본 {Math.round(splitRatio * 100)}% / 적용 후 {100 - Math.round(splitRatio * 100)}%
            </span>
          </div>

          <StudioSplitWipeOverlay
            ratio={splitRatio}
            onRatioChange={setSplitRatio}
            leftLabel="원본"
            rightLabel="적용 후"
            ariaLabel={`${activeTitle} 원본과 적용 후 분할 비교 슬라이더`}
            className={comparisonMode === "split-horizontal" ? "h-44 w-full" : "sr-only"}
            leftContent={
              <canvas
                ref={beforeCanvasRef}
                data-studio-filter-pixel-canvas="before"
                aria-label="필터 적용 전 원본 픽셀 미리보기"
                className="size-full bg-canvas object-contain"
              />
            }
            rightContent={
              <canvas
                ref={afterCanvasRef}
                data-studio-filter-pixel-canvas="after"
                aria-label={`${activeTitle} 실제 필터 커널 적용 후 픽셀 미리보기`}
                className="size-full bg-canvas object-contain"
              />
            }
          />
          {comparisonMode !== "split-horizontal" ? (
            <canvas
              ref={comparisonCanvasRef}
              data-studio-filter-comparison-composite={comparisonMode}
              aria-label={`${activeTitle} ${comparisonMode === "split-vertical" ? "상하 분할" : "4분할 비교"} 미리보기`}
              className="h-44 w-full rounded-xl border border-line bg-canvas object-contain"
            />
          ) : (
            <canvas ref={comparisonCanvasRef} className="sr-only" aria-hidden="true" />
          )}
          <p className="text-xs text-fg-3">
            가운데 핸들을 좌우로 끌거나 방향키로 움직여 실제 필터 픽셀 차이를 확인하세요 (더블클릭 시 50% 복원)
          </p>
        </div>
      ) : null}

      <details
        data-studio-filter-pro-tools="true"
        className="rounded-xl border border-line/75 bg-card/55 p-2 text-xs text-fg"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 font-semibold text-fg hover:bg-raised/60">
          <span className="inline-flex items-center gap-1.5">
            <Layers size={14} aria-hidden="true" />
            <span>부분 조정 브러시 · 선화 벡터 추출 · 광학 스택</span>
          </span>
          <span className="tabular-nums text-fg-3">
            {opticalLayers.length > 0 ? `스택 ${opticalLayers.length}단` : "확장 도구"}
          </span>
        </summary>

        <div className="mt-2 space-y-2.5 border-t border-line/60 px-1 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ADJUSTMENT_BRUSH_QUICK_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={proActionBusy || applying}
                aria-pressed={selectedBrushPreset === preset.id}
                onClick={() => setSelectedBrushPreset(preset.id)}
                className={cn(
                  "min-h-11 rounded-lg border px-2.5 text-xs font-semibold",
                  selectedBrushPreset === preset.id
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-2 hover:bg-raised",
                )}
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              disabled={proActionBusy || applying}
              data-studio-filter-adjustment-brush-run="true"
              onClick={() => void handleRunAdjustmentBrushStroke()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/55 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent-soft/80"
            >
              <Brush size={13} aria-hidden="true" />
              <span>부분 브러시 칠하기</span>
            </button>
            <button
              type="button"
              disabled={proActionBusy || applying}
              data-studio-filter-vectorize-btn="true"
              onClick={() => void handleExtractVectorLineart()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised"
            >
              <Spline size={13} aria-hidden="true" />
              <span>선화 벡터 추출</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {OPTICAL_QUICK_KINDS.map((item) => {
              const active = opticalLayers.some((layer) => layer.kind === item.kind);
              return (
                <button
                  key={item.kind}
                  type="button"
                  disabled={proActionBusy || applying}
                  aria-pressed={active}
                  data-studio-optical-filter-toggle={item.kind}
                  onClick={() => void handleToggleOpticalKind(item.kind)}
                  className={cn(
                    "min-h-11 rounded-lg border px-2.5 text-xs font-semibold",
                    active
                      ? "border-cool bg-cool/15 text-cool"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                  )}
                >
                  {item.shortLabel}
                </button>
              );
            })}
            {opticalLayers.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setOpticalLayers([]);
                  setOpticalStatus("광학 스택을 비웠어요.");
                }}
                aria-label="광학 스택 초기화"
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-3 hover:text-bad"
              >
                <Trash2 size={13} aria-hidden="true" />
                비우기
              </button>
            ) : null}
          </div>

          <canvas
            ref={brushPreviewCanvasRef}
            data-studio-filter-pro-preview-canvas="true"
            aria-label="부분 조정 브러시 및 광학 스택 결과 미리보기"
            className={cn(
              "h-28 w-full rounded-lg border border-line bg-canvas object-contain",
              !brushStatus && opticalLayers.length === 0 && "hidden",
            )}
          />

          {vectorPreview ? (
            <div data-studio-filter-vector-preview="true" className="rounded-lg border border-line bg-panel p-2">
              <svg
                viewBox={`0 0 ${vectorPreview.width} ${vectorPreview.height}`}
                className="h-20 w-full rounded bg-canvas"
                aria-label="추출된 선화 벡터 미리보기"
              >
                <path d={vectorPreview.pathData} fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </div>
          ) : null}

          {brushStatus ? (
            <p role="status" aria-live="polite" className="text-xs text-fg-2">
              {brushStatus}
            </p>
          ) : null}
          {opticalStatus ? (
            <p role="status" aria-live="polite" className="text-xs text-fg-2">
              {opticalStatus}
            </p>
          ) : null}

          <div
            data-studio-instant-image-filters="true"
            className="space-y-2 rounded-lg border border-line/70 bg-canvas/55 p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg [word-break:keep-all]">
                즉시 5축 보정 (Blur · 밝기 · 대비 · 채도 · 색조)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setInstantFilters(DEFAULT_INSTANT_IMAGE_FILTERS);
                    setInstantCacheMessage(null);
                  }}
                  className="min-h-11 rounded border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:text-fg"
                >
                  5축 초기화
                </button>
                <button
                  type="button"
                  onClick={handleApplyInstantFilterCachePreview}
                  className="min-h-11 rounded border border-accent/55 bg-accent-soft px-2.5 text-xs font-semibold text-accent"
                >
                  즉시 필터 캐시 반영
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {INSTANT_IMAGE_FILTER_SPECS.map((spec) => {
                const inputId = `studio-instant-filter-${spec.key}`;
                return (
                  <div key={spec.key} className="flex flex-col gap-1 text-xs">
                    <label
                      htmlFor={inputId}
                      className="flex items-center justify-between text-fg-2 [word-break:keep-all]"
                    >
                      <span>{spec.labelKo}</span>
                      <span className="font-mono tabular-nums text-fg">
                        {instantFilters[spec.key]}
                        {spec.unit}
                      </span>
                    </label>
                    <input
                      id={inputId}
                      type="range"
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      value={instantFilters[spec.key]}
                      aria-label={spec.labelKo}
                      onChange={(e) => {
                        const nextVal = Number(e.target.value);
                        setInstantFilters((prev) =>
                          normalizeInstantImageFilterValues({ ...prev, [spec.key]: nextVal }),
                        );
                      }}
                      className="min-h-11 accent-[var(--color-accent)]"
                    />
                  </div>
                );
              })}
            </div>
            {instantCacheMessage ? (
              <p role="status" aria-live="polite" className="text-xs text-fg-2 [word-break:keep-all]">
                {instantCacheMessage}
              </p>
            ) : null}
          </div>
        </div>
      </details>
    </div>
  );
}
