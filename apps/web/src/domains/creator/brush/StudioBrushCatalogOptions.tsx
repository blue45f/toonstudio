import { Grid2X2, Rows3, SlidersHorizontal, Waves } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBrushCatalogViewMode } from "./StudioBrushLibrarySheet";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const MODES = [
  { id: "stroke", label: "획", title: "획 미리보기", Icon: Waves },
  { id: "tile", label: "타일", title: "작은 타일", Icon: Grid2X2 },
  { id: "text", label: "목록", title: "이름 목록", Icon: Rows3 },
] as const;

interface StudioBrushCatalogOptionsProps {
  readonly viewMode: StudioBrushCatalogViewMode;
  readonly onViewMode: (mode: StudioBrushCatalogViewMode) => void;
  readonly filtered: boolean;
  readonly compact: boolean;
  readonly workbench: boolean;
  readonly children: ReactNode;
}

export function StudioBrushCatalogOptions({ viewMode, onViewMode, filtered, compact, workbench, children }: StudioBrushCatalogOptionsProps) {
  const bt = useBilingual("studio.brushCatalogOptions");
  const trigger = useRef<HTMLElement>(null);
  const views = (
    <div role="group" aria-label={bt("브러시 표시 방식", "Brush display")}
      className={cn("grid min-w-0 grid-cols-3 rounded-xl border border-line bg-card p-0.5", workbench && "w-[8.5rem] flex-none")}>
      {MODES.map(({ id, label, title, Icon }) => (
        <button type="button" key={id} title={title} aria-label={title}
          aria-pressed={viewMode === id} data-studio-brush-view-option={id}
          onClick={() => onViewMode(id)}
          className={cn("flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-xs font-bold",
            STUDIO_FOCUS_RING, viewMode === id ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
          <Icon size={15} aria-hidden />
          <span className={cn((workbench || compact) && "sr-only", "[@media(max-height:32rem)]:sr-only")}>{label}</span>
        </button>
      ))}
    </div>
  );
  if (workbench) return views;

  return (
    <details
      className="group/options shrink-0"
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || !event.currentTarget.open) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.open = false;
        trigger.current?.focus();
      }}
    >
      <summary ref={trigger} aria-label={bt("브러시 필터와 표시 방식", "Brush filters and display")}
        className={cn("flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center gap-1 rounded-xl border border-line px-2 text-xs font-semibold text-fg hover:bg-raised group-open/options:bg-raised [&::-webkit-details-marker]:hidden",
          filtered && "border-accent bg-accent-soft text-accent", STUDIO_FOCUS_RING)}>
        <SlidersHorizontal size={16} aria-hidden />
        <span className="[@media(max-height:32rem)]:sr-only">{filtered ? bt("필터 켜짐", "Filtered") : bt("필터", "Filters")}</span>
      </summary>
      <div className="absolute inset-x-1 top-full z-20 grid max-h-[min(15rem,48dvh)] gap-2 overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-2 shadow-lg">
        {views}
        {children}
      </div>
    </details>
  );
}
