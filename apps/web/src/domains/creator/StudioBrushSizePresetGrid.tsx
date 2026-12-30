import { Pin } from "lucide-react";
import { useEffect, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";

import { adjustStudioBrushSize } from "./brush/studio-draw-ux";
import { canPinBrushSize } from "./brush/studio-pinned-brush-sizes";
import { useActiveEmptyCutGuide } from "./canvas/studio-empty-cut-guide-state";
import { StudioLiveGhostPreviewOverlay } from "./canvas/StudioLiveGhostPreviewOverlay";
import { triggerTactileTick } from "./studio-shell/studio-tactile-feedback";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 허용 범위에 맞춘 뒤 중복된 크기는 하나로 합친다. */
const STUDIO_BRUSH_SIZE_PRESETS = [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 80, 100] as const;

/** 그리드에 노출하는 "최근 크기" 최대 개수. */
const STUDIO_BRUSH_SIZE_RECENT_LIMIT = 4;
const PRIMARY_BRUSH_SIZES = [1, 5, 15, 50] as const;

interface PreviewTarget {
  readonly size: number;
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
  };
}

function captureRect(element: HTMLElement): PreviewTarget["rect"] {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * 고정한 굵기를 앞에 놓되 첫 줄의 네 칸과 기존 적용 경로를 유지한다.
 * 밀려난 기본 굵기와 앞줄에 들어가지 못한 고정값은 더 보기에서 고를 수 있다.
 */
export function StudioBrushSizePresetGrid({
  activeSize,
  recentSizes,
  pinnedSizes = [],
  onCommit,
  color,
  opacity,
}: {
  activeSize: number;
  recentSizes: readonly number[];
  pinnedSizes?: readonly number[];
  onCommit: (size: number) => void;
  color?: string;
  opacity?: number;
}) {
  const bt = useBilingual("studio.brushSizePresets");
  const activeCutGuide = useActiveEmptyCutGuide();
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  useEffect(() => () => {
    setPreview(null);
  }, []);

  const showPreview = (size: number, element: HTMLElement) => {
    setPreview({ size, rect: captureRect(element) });
  };
  const clearPreview = () => {
    setPreview(null);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && preview !== null) {
      setPreview(null);
    }
  };
  const handleBlur = (event: FocusEvent<HTMLButtonElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      clearPreview();
    }
  };
  const handleMouseEnter = (size: number, event: MouseEvent<HTMLButtonElement>) => {
    showPreview(size, event.currentTarget);
  };

  const presetSizes = [
    ...new Set(STUDIO_BRUSH_SIZE_PRESETS.map((size) => adjustStudioBrushSize(size, 0))),
  ];
  const pinned = new Set(pinnedSizes.filter(canPinBrushSize));
  const primarySizes = [...new Set([...pinned, ...PRIMARY_BRUSH_SIZES])].slice(0, PRIMARY_BRUSH_SIZES.length);
  const extraSizes = [...new Set([...pinned, ...presetSizes])].filter((size) => !primarySizes.includes(size));
  const recentOnly = [
    ...new Set(recentSizes.map((size) => adjustStudioBrushSize(size, 0))),
  ]
    .filter((size) => !pinned.has(size) && !presetSizes.includes(size))
    .slice(0, STUDIO_BRUSH_SIZE_RECENT_LIMIT);
  const sizeButtonClass = (active: boolean) =>
    cn(
      "flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-1.5 text-xs tabular-nums transition-[background-color,border-color,color,scale] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
      active
        ? "border-accent/60 bg-accent-soft/50 font-semibold text-accent"
        : "border-line bg-card text-fg-2 hover:bg-raised"
    );
  const sizeButton = (size: number, recent = false) => {
    const isPinned = pinned.has(size);
    const label = isPinned
      ? bt(`고정한 브러시 크기 ${size}px`, `Pinned brush size ${size}px`)
      : recent
        ? bt(`최근 브러시 크기 ${size}px`, `Recent brush size ${size}px`)
        : bt(`브러시 크기 ${size}px`, `Brush size ${size}px`);
    return (
      <button key={size} type="button" aria-pressed={activeSize === size}
        aria-label={label} title={label}
        onClick={(event) => {
          if (event.currentTarget.matches(":disabled")) return;
          triggerTactileTick();
          onCommit(size);
        }}
        onMouseEnter={(event) => handleMouseEnter(size, event)}
        onMouseLeave={clearPreview}
        onFocus={(event) => showPreview(size, event.currentTarget)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={cn("relative", sizeButtonClass(activeSize === size))}>
        {isPinned && <Pin size={11} aria-hidden="true" className="absolute end-0.5 top-0.5 fill-warn text-fg" />}
        {/* 굵기의 차이를 보여 주는 기호이며 실제 브러시 획 견본을 대신하지 않는다. */}
        <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
          <span className="block rounded-full bg-current" style={{ width: Math.min(22, Math.max(2, Math.sqrt(size) * 2)), height: Math.min(22, Math.max(2, Math.sqrt(size) * 2)) }} />
        </span>
        <span className="tabular-nums">{size}</span>
      </button>
    );
  };
  return (
    <div className="space-y-1.5 [word-break:keep-all]" role="group" aria-label={bt("브러시 크기 프리셋", "Brush size presets")}>
      <div className="grid grid-cols-4 gap-1.5" data-studio-brush-primary-sizes="true">
        {primarySizes.map((size) => sizeButton(size))}
      </div>
      {recentOnly.length > 0 && (
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-fg-3">{bt("최근", "Recent")}</span>
          <span className="flex min-w-0 flex-wrap gap-1.5">
            {recentOnly.map((size) => sizeButton(size, true))}
          </span>
        </div>
      )}
      {extraSizes.length > 0 ? <details
        data-studio-brush-more-sizes="true"
        onToggle={(event) => {
          if (!event.currentTarget.open) clearPreview();
        }}
      >
        <summary className="list-item min-h-11 cursor-pointer py-3 text-xs font-medium text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {bt("더 많은 크기", "More sizes")}
        </summary>
        <div className="grid grid-cols-4 gap-1.5 pb-1.5">{extraSizes.map((size) => sizeButton(size))}</div>
      </details> : null}
      <StudioLiveGhostPreviewOverlay
        previewWidth={preview?.size ?? null}
        activeWidth={activeSize}
        color={color}
        opacity={opacity}
        cutGuide={activeCutGuide}
        anchorRect={preview?.rect ?? null}
      />
    </div>
  );
}
