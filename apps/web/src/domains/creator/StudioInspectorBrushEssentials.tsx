import { useId } from "react";

import { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE } from "./brush/studio-draw-ux";
import { StudioBrushSizePresetGrid } from "./StudioBrushSizePresetGrid";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface StudioInspectorBrushEssentialsProps {
  readonly showSize: boolean;
  readonly strokeWidth: number;
  readonly opacity: number;
  readonly recentSizes: readonly number[];
  readonly onSizeChange: (size: number) => void;
  readonly onSizeInteractionEnd: (size: number) => void;
  readonly onPresetCommit: (size: number) => void;
  readonly onOpacityChange: (opacity: number) => void;
}

/** 현재 값과 실제 단위를 먼저 읽고 조절한다. 설정 값과 최근 크기 저장은 기존 부모가 소유한다. */
export function StudioInspectorBrushEssentials({
  showSize, strokeWidth, opacity, recentSizes,
  onSizeChange, onSizeInteractionEnd, onPresetCommit, onOpacityChange,
}: StudioInspectorBrushEssentialsProps) {
  const bt = useBilingual("studio.brushEssentials");
  const sizeId = useId(), opacityId = useId();
  const opacityPercent = Math.round(opacity * 100);
  const rangeClass = "min-h-11 w-full min-w-0 cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  return <section aria-label={bt("브러시 기본 설정", "Basic brush settings")} data-studio-brush-essentials="true"
    className="space-y-3 [word-break:keep-all]">
    {showSize ? <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={sizeId} className="text-sm font-semibold text-fg">{bt("크기", "Size")}</label>
        <output htmlFor={sizeId} className="text-sm font-semibold tabular-nums text-fg">{strokeWidth}px</output>
      </div>
      <input id={sizeId} type="range" aria-label={bt("브러시 크기", "Brush size")} aria-valuetext={`${strokeWidth}px`}
        min={STUDIO_BRUSH_SIZE_RANGE.min} max={STUDIO_BRUSH_SIZE_RANGE.max} value={strokeWidth}
        onChange={(event) => onSizeChange(Number(event.currentTarget.value))}
        onPointerUp={(event) => onSizeInteractionEnd(Number(event.currentTarget.value))}
        className={rangeClass} />
      <StudioBrushSizePresetGrid activeSize={strokeWidth} recentSizes={recentSizes} onCommit={onPresetCommit} />
    </div> : null}
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={opacityId} className="text-sm font-semibold text-fg">{bt("불투명도", "Opacity")}</label>
        <output htmlFor={opacityId} className="text-sm font-semibold tabular-nums text-fg">{opacityPercent}%</output>
      </div>
      <input id={opacityId} type="range" aria-label={bt("브러시 불투명도", "Brush opacity")} aria-valuetext={`${opacityPercent}%`}
        min={STUDIO_BRUSH_OPACITY_RANGE.min * 100} max={STUDIO_BRUSH_OPACITY_RANGE.max * 100}
        step={1} value={opacityPercent} onChange={(event) => onOpacityChange(Number(event.currentTarget.value) / 100)}
        className={rangeClass} />
    </div>
  </section>;
}
