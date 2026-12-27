import { X } from "lucide-react";
import { useEffect, useRef } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { useStudioColorWorkspace } from "../color/StudioColorWorkspaceContext";
import { rememberSharedStudioRecentColor } from "../workspace/recent-colors-bridge";

export type StudioFocusQuickPaletteSection = "ink" | "bubble";
export type StudioFocusQuickBubbleVariant = "speech" | "thought" | "shout";

interface WarmInkSwatch {
  readonly hex: string;
  readonly labelKo: string;
  readonly labelEn: string;
}

interface QuickBrushStrokePreset {
  readonly width: number;
  readonly chipLabelKo: string;
  readonly chipAriaLabel: string;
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
    chipAriaLabel: "브러시 크기 XS 2픽셀",
    labelKo: "가는 펜",
    labelEn: "Fine pen",
    svgPath: "M8 21C22 10 42 26 60 14C69 8 76 11 82 14",
  },
  {
    width: 6,
    chipLabelKo: "6px",
    chipAriaLabel: "브러시 크기 S 6픽셀",
    labelKo: "표준 펜",
    labelEn: "Standard pen",
    svgPath: "M8 21C21 9 41 25 59 13C68 8 76 11 82 14",
  },
  {
    width: 12,
    chipLabelKo: "12px",
    chipAriaLabel: "브러시 크기 M 12픽셀",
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

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (descriptor?.set) descriptor.set.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function applyStudioInkColor(hex: string): void {
  if (typeof document === "undefined") return;
  const target = hex.toLowerCase();
  const recentButtons = document.querySelectorAll<HTMLButtonElement>('button[data-studio-recent-color="true"]');
  for (const button of recentButtons) {
    if (button.disabled) continue;
    if ((button.getAttribute("aria-label") ?? "").toLowerCase().includes(target)) {
      button.click();
      return;
    }
  }
  const hexInput = document.querySelector<HTMLInputElement>("[data-studio-color-hex]");
  if (hexInput && !hexInput.disabled) {
    setNativeInputValue(hexInput, hex);
  }
}

function applyStudioStrokeWidth(preset: QuickBrushStrokePreset): void {
  if (typeof document === "undefined") return;
  const chipButton = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${preset.chipAriaLabel}"]`,
  );
  if (chipButton && !chipButton.disabled) {
    chipButton.click();
    return;
  }
  const rangeInput = document.querySelector<HTMLInputElement>(
    '[data-studio-draw-primary-control="size"] input[type="range"]',
  );
  if (rangeInput && !rangeInput.disabled) {
    setNativeInputValue(rangeInput, String(preset.width));
  }
}

function clickMountedBubbleVariant(variant: StudioFocusQuickBubbleVariant): boolean {
  if (typeof document === "undefined") return false;
  const variantButton = document.querySelector<HTMLButtonElement>(
    `button[data-studio-bubble-variant="${variant}"]`,
  );
  if (variantButton && !variantButton.disabled) {
    variantButton.click();
    return true;
  }
  return false;
}

function scheduleBubbleVariantClick(variant: StudioFocusQuickBubbleVariant, remainingFrames = 4): void {
  if (typeof requestAnimationFrame !== "function" || remainingFrames <= 0) return;
  requestAnimationFrame(() => {
    if (clickMountedBubbleVariant(variant)) return;
    scheduleBubbleVariantClick(variant, remainingFrames - 1);
  });
}

function BubbleSilhouetteSvg({ id }: { readonly id: StudioFocusQuickBubbleVariant }) {
  if (id === "thought") {
    return (
      <svg viewBox="0 0 96 64" className="h-7 w-11" aria-hidden="true" focusable="false">
        <ellipse cx="48" cy="27" rx="33" ry="19" fill="currentColor" opacity="0.1" />
        <ellipse cx="48" cy="27" rx="33" ry="19" fill="none" stroke="currentColor" strokeWidth="2.8" />
        <ellipse cx="30" cy="49" rx="6" ry="4.5" fill="currentColor" opacity="0.1" />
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
          fill="currentColor"
          opacity="0.1"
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
        fill="currentColor"
        opacity="0.1"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface StudioFocusQuickPaletteProps {
  readonly id: string;
  readonly section: StudioFocusQuickPaletteSection;
  readonly activeColor: string;
  readonly activeStrokeWidth: number;
  readonly activeBubbleVariant: StudioFocusQuickBubbleVariant;
  readonly onEnsurePen: () => void;
  readonly onRequestBubbleMenu: () => void;
  readonly onSelectColor: (hex: string) => void;
  readonly onSelectStrokeWidth: (width: number) => void;
  readonly onSelectBubbleVariant: (variant: StudioFocusQuickBubbleVariant) => void;
  readonly onClose: () => void;
}

/**
 * 집중 캔버스 44px 상단 바 아래에 띄우는 비차단 잉크 · 획 · 말풍선 퀵 팔레트.
 * 패널 전체를 열지 않고도 잉크 6색, SVG 브러시 획 3종, 말풍선 실루엣 3종을 바로 선택한다.
 */
export function StudioFocusQuickPalette({
  id,
  section,
  activeColor,
  activeStrokeWidth,
  activeBubbleVariant,
  onEnsurePen,
  onRequestBubbleMenu,
  onSelectColor,
  onSelectStrokeWidth,
  onSelectBubbleVariant,
  onClose,
}: StudioFocusQuickPaletteProps) {
  const bt = useBilingual("studio.canvasFocus.quickPalette");
  const colorWorkspace = useStudioColorWorkspace();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstInkRef = useRef<HTMLButtonElement>(null);
  const firstBubbleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const focusTarget = section === "bubble" ? firstBubbleRef.current : firstInkRef.current;
    focusTarget?.focus({ preventScroll: true });
  }, [section]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (dialogRef.current?.contains(target)) return;
      if (target.closest('[data-studio-focus-action="pen"], [data-studio-focus-action="bubble"]')) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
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
    onEnsurePen();
    onSelectColor(swatch.hex);
    rememberSharedStudioRecentColor(swatch.hex);
    if (colorWorkspace) {
      colorWorkspace.onPrimaryChange(swatch.hex);
      return;
    }
    applyStudioInkColor(swatch.hex);
  };

  const handlePickStroke = (preset: QuickBrushStrokePreset) => {
    onEnsurePen();
    onSelectStrokeWidth(preset.width);
    applyStudioStrokeWidth(preset);
  };

  const handlePickBubble = (variant: StudioFocusQuickBubbleVariant) => {
    onSelectBubbleVariant(variant);
    if (clickMountedBubbleVariant(variant)) {
      onClose();
      return;
    }
    onRequestBubbleMenu();
    scheduleBubbleVariantClick(variant);
    onClose();
  };

  const normalizedActiveColor = activeColor.toLowerCase();

  return (
    <div
      ref={dialogRef}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-label={bt("빠른 잉크 · 말풍선 팔레트", "Quick ink and bubble palette")}
      data-studio-focus-quick-palette="true"
      data-studio-focus-quick-section={section}
      className={cn(
        "fixed left-2 top-12 z-[64] w-[min(19.5rem,calc(100vw-1rem))]",
        "rounded-2xl border border-line bg-card p-3 text-fg shadow-[var(--elevation-3)]",
        "space-y-3 [word-break:keep-all] print:hidden",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold leading-snug text-fg">
            {bt("빠른 잉크 · 말풍선", "Quick ink & bubble")}
          </p>
          <p className="text-xs leading-snug text-fg-2">
            {bt("펜·말풍선을 다시 누르면 바로 열 수 있어요.", "Tap active Pen or Bubble again to reopen.")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={bt("퀵 팔레트 닫기", "Close quick palette")}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg bg-raised/70 text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <section aria-label={bt("잉크 색상", "Ink colors")} className="space-y-1.5">
        <p className="text-xs font-semibold text-fg-2">{bt("잉크 색", "Ink color")}</p>
        <div role="group" aria-label={bt("따뜻한 잉크 6색", "Six warm ink colors")} className="grid grid-cols-6 gap-1">
          {WARM_INK_SWATCHES.map((swatch, index) => {
            const active = normalizedActiveColor === swatch.hex.toLowerCase();
            const label = bt(swatch.labelKo, swatch.labelEn);
            return (
              <button
                key={swatch.hex}
                ref={index === 0 ? firstInkRef : undefined}
                type="button"
                data-studio-focus-ink-swatch={swatch.hex}
                aria-label={`${label} ${swatch.hex}`}
                aria-pressed={active}
                onClick={() => handlePickInk(swatch)}
                className={cn(
                  "flex min-h-11 min-w-11 items-center justify-center rounded-xl transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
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
        <p className="text-xs font-semibold text-fg-2">{bt("브러시 획", "Brush stroke")}</p>
        <div role="group" aria-label={bt("브러시 획 3종", "Three brush strokes")} className="grid grid-cols-3 gap-1.5">
          {QUICK_BRUSH_STROKES.map((preset) => {
            const active = activeStrokeWidth === preset.width;
            const label = bt(preset.labelKo, preset.labelEn);
            return (
              <button
                key={preset.width}
                type="button"
                data-studio-focus-stroke-width={preset.width}
                aria-label={`${label} ${preset.chipLabelKo}`}
                aria-pressed={active}
                onClick={() => handlePickStroke(preset)}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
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
                <span className="tabular-nums">{preset.chipLabelKo}</span>
              </button>
            );
          })}
        </div>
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
                data-studio-focus-bubble-variant={bubble.id}
                aria-label={label}
                aria-pressed={active}
                onClick={() => handlePickBubble(bubble.id)}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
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
    </div>
  );
}
