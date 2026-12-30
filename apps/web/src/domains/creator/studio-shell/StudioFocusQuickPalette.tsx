import { Pin, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { useStudioColorWorkspace } from "../color/StudioColorWorkspaceContext";
import { StudioBrushSizePin, StudioBrushSizePinNotice, StudioPinnedBrushSizeStrip } from "../brush/StudioBrushSizePin";
import { STUDIO_BRUSH_SIZE_RANGE } from "../brush/studio-brush-size-range";
import { StudioPreciseNumberInput } from "../brush/StudioPreciseNumberInput";
import { usePinnedBrushSizes } from "../brush/use-pinned-brush-sizes";
import { VectorIntersectionEraserGlyph } from "../components/StudioVisualControlGlyphs";
import {
  getStudioFocusQuickControlsSnapshot,
  subscribeStudioFocusQuickControls,
  type StudioFocusQuickBubbleVariant,
  type StudioFocusQuickPaletteSection,
} from "./studio-focus-quick-controls-bridge";
import { rememberSharedStudioRecentColor } from "../workspace/recent-colors-bridge";

interface WarmInkSwatch {
  readonly hex: string;
  readonly labelKo: string;
  readonly labelEn: string;
}

interface QuickBrushStrokePreset {
  readonly width: number;
  readonly chipLabelKo: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly svgPath: string;
}

interface QuickBubbleSilhouette {
  readonly id: StudioFocusQuickBubbleVariant;
  readonly labelKo: string;
  readonly labelEn: string;
}

const WARM_INK_SWATCHES: readonly WarmInkSwatch[] = [
  { hex: "#16100c", labelKo: "먹빛", labelEn: "Sumi ink" },
  { hex: "#4a3728", labelKo: "세피아", labelEn: "Sepia ink" },
  { hex: "#7c4a2d", labelKo: "호두빛", labelEn: "Walnut ink" },
  { hex: "#26466d", labelKo: "쪽빛", labelEn: "Indigo ink" },
  { hex: "#9b3a2e", labelKo: "주사빛", labelEn: "Vermilion ink" },
  { hex: "#355440", labelKo: "솔빛", labelEn: "Pine ink" },
];

const QUICK_BRUSH_STROKES: readonly QuickBrushStrokePreset[] = [
  {
    width: 2,
    chipLabelKo: "2px",
    labelKo: "가는 펜",
    labelEn: "Fine pen",
    svgPath: "M8 21C22 10 42 26 60 14C69 8 76 11 82 14",
  },
  {
    width: 6,
    chipLabelKo: "6px",
    labelKo: "표준 펜",
    labelEn: "Standard pen",
    svgPath: "M8 21C21 9 41 25 59 13C68 8 76 11 82 14",
  },
  {
    width: 12,
    chipLabelKo: "12px",
    labelKo: "굵은 붓",
    labelEn: "Bold brush",
    svgPath: "M8 20C21 9 41 24 58 13C67 8 75 11 82 15",
  },
];

const QUICK_BUBBLE_SILHOUETTES: readonly QuickBubbleSilhouette[] = [
  { id: "speech", labelKo: "말하기", labelEn: "Speech" },
  { id: "thought", labelKo: "생각", labelEn: "Thought" },
  { id: "shout", labelKo: "외침", labelEn: "Shout" },
];

function BubbleSilhouetteSvg({ id }: { readonly id: StudioFocusQuickBubbleVariant }) {
  if (id === "thought") {
    return (
      <svg viewBox="0 0 96 64" className="h-7 w-11" aria-hidden="true" focusable="false">
        <ellipse cx="48" cy="27" rx="33" ry="19" className="fill-good" fillOpacity="0.26" />
        <ellipse cx="48" cy="27" rx="33" ry="19" fill="none" stroke="currentColor" strokeWidth="2.8" />
        <ellipse cx="30" cy="49" rx="6" ry="4.5" className="fill-good" fillOpacity="0.26" />
        <ellipse cx="30" cy="49" rx="6" ry="4.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="21" cy="57" r="2.8" fill="currentColor" />
      </svg>
    );
  }
  if (id === "shout") {
    return (
      <svg viewBox="0 0 96 64" className="h-7 w-11" aria-hidden="true" focusable="false">
        <path
          d="M48 4 56 14 69 7 70 20 85 20 75 31 87 40 72 45 74 58 59 52 48 61 38 51 24 58 25 44 9 41 21 31 12 20 27 20 29 7 41 14Z"
          className="fill-warn"
          fillOpacity="0.3"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 96 64" className="h-7 w-11" aria-hidden="true" focusable="false">
      <path
        d="M22 9H74A18 18 0 0 1 92 27V29A18 18 0 0 1 74 47H45L28 59L31 47H22A18 18 0 0 1 4 29V27A18 18 0 0 1 22 9Z"
        className="fill-accent"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface StudioFocusQuickPaletteProps {
  readonly id: string;
  readonly section: StudioFocusQuickPaletteSection;
  readonly activeColor: string;
  readonly activeStrokeWidth: number;
  readonly activeBubbleVariant: StudioFocusQuickBubbleVariant;
  readonly onEnsurePen: () => void;
  readonly onSelectColor?: (hex: string) => void;
  readonly onSelectStrokeWidth?: (width: number) => void;
  readonly onSelectBubbleVariant?: (variant: StudioFocusQuickBubbleVariant) => void;
  readonly onClose: () => void;
}

/**
 * 집중 캔버스 44px 상단 바 아래에 띄우는 비차단 잉크 · 획 · 말풍선 퀵 팔레트.
 * 편집기 브리지(StudioFocusQuickControlsOwner)를 통해 모바일 375px·Focus 모드에서도
 * 실제 브러시 주색·굵기·말풍선 삽입으로 곧바로 연결하며, 연결 전에는 disabled로 정직 안내한다.
 */
export function StudioFocusQuickPalette({
  id,
  section,
  activeColor,
  activeStrokeWidth,
  activeBubbleVariant,
  onEnsurePen,
  onSelectColor,
  onSelectStrokeWidth,
  onSelectBubbleVariant,
  onClose,
}: StudioFocusQuickPaletteProps) {
  const bt = useBilingual("studio.canvasFocus.quickPalette");
  const colorWorkspace = useStudioColorWorkspace();
  const owner = useSyncExternalStore(
    subscribeStudioFocusQuickControls,
    getStudioFocusQuickControlsSnapshot,
    () => null,
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInkRef = useRef<HTMLButtonElement>(null);
  const firstBubbleRef = useRef<HTMLButtonElement>(null);
  const selectedEraserRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const eraser = owner?.drawingTools?.eraser;
  const erasing = section === "eraser";
  const eraserDisabled = owner?.drawingTools?.blocked || owner?.drawingTools?.activeTool !== "eraser" || !eraser;

  const canChangeColor = Boolean(owner || colorWorkspace || onSelectColor);
  const canChangeStroke = Boolean(owner || onSelectStrokeWidth) && !owner?.drawingTools?.blocked;
  const showSizes = section === "ink" && canChangeStroke;
  const pins = usePinnedBrushSizes(showSizes);
  const otherSizes = pins.sizes.filter(size => !QUICK_BRUSH_STROKES.some(preset => preset.width === size));
  const canAddBubble = Boolean(owner || onSelectBubbleVariant);
  const missingAnyControl = !canChangeColor || !canChangeStroke || !canAddBubble;

  useLayoutEffect(() => {
    const panel = dialogRef.current;
    const bar = panel?.previousElementSibling;
    if (!panel || !bar?.hasAttribute("data-studio-canvas-focus-bar")) return;
    const place = () => {
      panel.style.setProperty("--palette-top", Math.max(48, bar.getBoundingClientRect().bottom + 4) + "px");
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (bar.parentElement) observer?.observe(bar.parentElement);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);

  useEffect(() => {
    if (erasing) {
      (selectedEraserRef.current ?? closeButtonRef.current)?.focus({ preventScroll: true });
      return;
    }
    const focusTarget =
      section === "bubble" && canAddBubble
        ? firstBubbleRef.current
        : canChangeColor
          ? firstInkRef.current
          : closeButtonRef.current;
    focusTarget?.focus({ preventScroll: true });
  }, [section, erasing, canAddBubble, canChangeColor]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (dialogRef.current?.contains(target)) return;
      if (target.closest('[data-studio-focus-action="pen"], [data-studio-focus-action="bubble"], [data-studio-focus-action="eraser"]')) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const handlePickInk = (swatch: WarmInkSwatch) => {
    if (!canChangeColor) return;
    onEnsurePen();
    onSelectColor?.(swatch.hex);
    rememberSharedStudioRecentColor(swatch.hex);
    if (owner) {
      owner.setColor(swatch.hex);
      return;
    }
    colorWorkspace?.onPrimaryChange(swatch.hex);
  };

  const handlePickStroke = (width: number) => {
    if (!canChangeStroke) return;
    onEnsurePen();
    onSelectStrokeWidth?.(width);
    owner?.setStrokeWidth(width);
  };

  const handlePickBubble = (variant: StudioFocusQuickBubbleVariant) => {
    if (!canAddBubble) return;
    onSelectBubbleVariant?.(variant);
    owner?.addBubble(variant);
    onClose();
  };

  const resolvedColor = (owner?.color ?? colorWorkspace?.primary ?? activeColor).toLowerCase();
  const resolvedStrokeWidth = owner?.strokeWidth ?? activeStrokeWidth;

  return (
    <div
      ref={dialogRef}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-label={erasing ? bt("지울 범위", "Eraser range") : bt("빠른 잉크 · 말풍선 팔레트", "Quick ink and bubble palette")}
      data-studio-focus-quick-palette="true"
      data-studio-focus-quick-section={section}
      className={cn(
        "fixed left-2 top-[var(--palette-top,48px)] z-[64] w-[min(19.5rem,calc(100vw-1rem))]",
        "max-h-[calc(100dvh-var(--palette-top,48px)-0.5rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain",
        "rounded-2xl border border-line bg-card p-3 text-fg shadow-[var(--elevation-3)]",
        "space-y-3 [word-break:keep-all] print:hidden",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold leading-snug text-fg">
            {erasing ? bt("지울 범위", "Eraser range") : bt("빠른 잉크 · 말풍선", "Quick ink & bubble")}
          </p>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label={bt("퀵 팔레트 닫기", "Close quick palette")}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-raised/70 text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {erasing ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map(intersection => {
              const selected = eraser?.intersection === intersection;
              const mode = intersection ? "intersection" : "touched";
              return (
                <button
                  key={mode} type="button" disabled={eraserDisabled}
                  data-studio-eraser-range={mode}
                  ref={selected ? selectedEraserRef : undefined}
                  aria-pressed={selected}
                  aria-describedby={intersection ? id + "-range-note" : undefined}
                  onClick={() => {
                    const tools = getStudioFocusQuickControlsSnapshot()?.drawingTools;
                    if (!tools?.eraser || tools.activeTool !== "eraser" || tools.blocked) return;
                    tools.eraser.setIntersection(intersection);
                    onClose();
                  }}
                  className={cn(
                    "flex min-h-11 min-w-0 flex-col items-center gap-1 rounded-xl border p-1.5 text-xs font-semibold",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    selected ? "border-accent bg-accent-soft text-accent" : "border-line hover:bg-raised",
                  )}
                >
                  <VectorIntersectionEraserGlyph mode={mode} />
                  {intersection ? bt("교점까지", "To intersection") : bt("닿은 부분만", "Touched area")}
                </button>
              );
            })}
          </div>
          <p id={id + "-range-note"} className="text-xs leading-relaxed text-fg-2">
            {bt("‘교점까지’로 지울 때 교차점이 없으면 한 획이 모두 지워져요.", "To intersection removes the entire stroke if it has no intersections.")}
          </p>
        </div>
      ) : (
        <>
          {missingAnyControl ? (
            <p role="status" data-studio-focus-quick-unavailable="true" className="rounded-lg bg-raised px-2.5 py-2 text-xs leading-snug text-fg-2">
              {bt("편집기가 준비되면 색·획·말풍선을 바로 적용할 수 있어요.", "Ready to apply ink, stroke, and bubble once the editor loads.")}
            </p>
          ) : null}

          <section aria-label={bt("잉크 색상", "Ink colors")} className="space-y-1.5">
            <p className="text-xs font-semibold text-fg-2">{bt("잉크 색", "Ink color")}</p>
            <div role="group" aria-label={bt("따뜻한 잉크 6색", "Six warm ink colors")} className="grid grid-cols-6 gap-0.5">
              {WARM_INK_SWATCHES.map((swatch, index) => {
                const active = resolvedColor === swatch.hex.toLowerCase();
                const label = bt(swatch.labelKo, swatch.labelEn);
                return (
                  <button
                    key={swatch.hex}
                    ref={index === 0 ? firstInkRef : undefined}
                    type="button"
                    disabled={!canChangeColor}
                    data-studio-focus-ink-swatch={swatch.hex}
                    aria-label={`${label} ${swatch.hex}`}
                    aria-pressed={active}
                    onClick={() => handlePickInk(swatch)}
                    className={cn(
                      "flex min-h-11 min-w-11 items-center justify-center rounded-xl transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none",
                      active ? "bg-accent-soft" : "bg-transparent",
                    )}
                  >
                    <span
                      className={cn(
                        "block h-7 w-7 rounded-full shadow-[var(--elevation-1)]",
                        active ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "",
                      )}
                      style={{ backgroundColor: swatch.hex }}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-label={bt("브러시 획 굵기", "Brush stroke weight")} className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="me-auto text-xs font-semibold text-fg-2">{bt("굵기", "Size")}</p>
              {showSizes && <>
                <StudioPreciseNumberInput touch className="w-[4.25rem]" suffix="px" value={resolvedStrokeWidth}
                  label={bt("브러시 굵기 숫자", "Brush size number")} {...STUDIO_BRUSH_SIZE_RANGE} onChange={handlePickStroke} />
                <StudioBrushSizePin pins={pins} strokeWidth={resolvedStrokeWidth} />
              </>}
            </div>
            <div role="group" aria-label={bt("브러시 획 3종", "Three brush strokes")} className="grid grid-cols-3 gap-1.5">
              {QUICK_BRUSH_STROKES.map((preset) => {
                const active = resolvedStrokeWidth === preset.width;
                const pinned = pins.sizes.includes(preset.width);
                const label = bt(preset.labelKo, preset.labelEn);
                return (
                  <button
                    key={preset.width}
                    type="button"
                    disabled={!canChangeStroke}
                    data-studio-focus-stroke-width={preset.width}
                    aria-label={`${label} ${preset.chipLabelKo}${pinned ? bt(" · 고정됨", " · Pinned") : ""}`}
                    aria-pressed={active}
                    onClick={() => handlePickStroke(preset.width)}
                    className={cn(
                      "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none",
                      active
                        ? "bg-accent-soft text-accent"
                        : "bg-raised/70 text-fg hover:bg-raised",
                    )}
                  >
                    <svg viewBox="0 0 90 28" className="h-5 w-full" aria-hidden="true" focusable="false">
                      <path
                        d={preset.svgPath}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={preset.width === 2 ? 2 : preset.width === 6 ? 4.8 : 8.8}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      {pinned && <Pin size={12} aria-hidden className="fill-warn text-fg" />}
                      {preset.chipLabelKo}
                    </span>
                  </button>
                );
              })}
            </div>
            {showSizes && <>
              <StudioPinnedBrushSizeStrip sizes={otherSizes} strokeWidth={resolvedStrokeWidth} onChoose={handlePickStroke} />
              <StudioBrushSizePinNotice pins={pins} />
            </>}
          </section>

          <section aria-label={bt("말풍선 모양", "Speech bubble shapes")} className="space-y-1.5">
            <p className="text-xs font-semibold text-fg-2">{bt("말풍선 실루엣", "Bubble shape")}</p>
            <div role="group" aria-label={bt("말풍선 실루엣 3종", "Three bubble shapes")} className="grid grid-cols-3 gap-1.5">
              {QUICK_BUBBLE_SILHOUETTES.map((bubble, index) => {
                const active = activeBubbleVariant === bubble.id;
                const label = bt(bubble.labelKo, bubble.labelEn);
                return (
                  <button
                    key={bubble.id}
                    ref={index === 0 ? firstBubbleRef : undefined}
                    type="button"
                    disabled={!canAddBubble}
                    data-studio-focus-bubble-variant={bubble.id}
                    aria-label={label}
                    aria-pressed={active}
                    onClick={() => handlePickBubble(bubble.id)}
                    className={cn(
                      "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none",
                      active
                        ? "bg-accent-soft text-accent"
                        : "bg-raised/70 text-fg hover:bg-raised",
                    )}
                  >
                    <BubbleSilhouetteSvg id={bubble.id} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
