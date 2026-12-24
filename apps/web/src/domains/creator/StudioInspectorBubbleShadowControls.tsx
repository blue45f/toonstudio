import { useEffect, useRef } from "react";

import { StudioColorField } from "./color/StudioColorField";
import { readStudioBubbleShadow, STUDIO_BUBBLE_SHADOW } from "./lettering/studio-bubble-shadow";

import type { BubbleEl } from "./studio-element-model";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type BubbleShadowPatch = Partial<
  Pick<
    BubbleEl,
    | "shadowColor"
    | "shadowBlur"
    | "shadowOffsetX"
    | "shadowOffsetY"
    | "shadowOpacity"
  >
>;

export interface StudioInspectorBubbleShadowControlsProps {
  readonly selected: BubbleEl;
  readonly recentColors: readonly string[];
  readonly documentColors: readonly string[];
  readonly onEnsureRecentColorsLoaded: () => void;
  readonly onPatch: (patch: BubbleShadowPatch) => void;
  readonly onPreviewPatch: (patch: BubbleShadowPatch, key: string) => void;
  readonly onFinishColorPreview?: () => void;
  readonly onRequestColorSample?: (applyColor: (color: string) => void) => void;
  readonly onRememberColor: (color: string) => void;
}

export function StudioInspectorBubbleShadowControls({
  selected,
  recentColors,
  documentColors,
  onEnsureRecentColorsLoaded,
  onPatch,
  onPreviewPatch,
  onFinishColorPreview,
  onRequestColorSample,
  onRememberColor,
}: StudioInspectorBubbleShadowControlsProps) {
  const bt = useBilingual("studio.balloonShadow");
  const shadow = readStudioBubbleShadow(selected);
  /** 껐다가 다시 켜면 끄기 전의 모습으로 돌아간다. */
  const lastShadowRef = useRef(shadow ?? STUDIO_BUBBLE_SHADOW);
  useEffect(() => {
    if (shadow) lastShadowRef.current = shadow;
  });

  return (
    <div className="mt-2.5 space-y-2.5 border-t border-line/40 pt-2.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">
        {bt("말풍선 그림자 (Shadow)", "Balloon shadow")}
      </p>

      <div className="flex items-center justify-between gap-2 text-sm text-fg-2">
        {bt("그림자 사용", "Use shadow")}
        <input
          type="checkbox"
          checked={shadow !== null}
          aria-label={bt("말풍선 그림자 사용", "Use shadow on the balloon")}
          onChange={(event) => {
            const next = event.currentTarget.checked ? lastShadowRef.current : null;
            onPatch({
              shadowColor: next?.color,
              shadowBlur: next?.blur,
              shadowOffsetX: next?.offsetX,
              shadowOffsetY: next?.offsetY,
              shadowOpacity: next?.opacity,
            });
          }}
          className="size-4 cursor-pointer accent-accent"
        />
      </div>

      {shadow ? (
        <>
          <StudioColorField
            label={bt("그림자 색상", "Shadow color")}
            value={shadow.color}
            fallbackColor={STUDIO_BUBBLE_SHADOW.color}
            purpose="shadow"
            recentColors={recentColors}
            documentColors={documentColors}
            onChange={(color) => onPatch({ shadowColor: color ?? undefined })}
            onPreview={(color) => onPreviewPatch({ shadowColor: color }, "shadow")}
            onUseColor={onRememberColor}
            onLoadRecentColors={onEnsureRecentColorsLoaded}
            onInteractionEnd={onFinishColorPreview}
            onRequestCanvasEyedropper={
              onRequestColorSample
                ? () =>
                    onRequestColorSample((color) => {
                      onPatch({ shadowColor: color });
                      onRememberColor(color);
                    })
                : undefined
            }
          />

          <ShadowRange
            label={bt("흐림 정도 (Blur)", "Blur")}
            min={0}
            max={24}
            step={1}
            value={shadow.blur}
            readout={`${shadow.blur}px`}
            onChange={(value) => onPatch({ shadowBlur: value })}
          />
          <ShadowRange
            label={bt("가로 오프셋 (X)", "Offset X")}
            min={-15}
            max={15}
            step={1}
            value={shadow.offsetX}
            readout={`${shadow.offsetX}px`}
            onChange={(value) => onPatch({ shadowOffsetX: value })}
          />
          <ShadowRange
            label={bt("세로 오프셋 (Y)", "Offset Y")}
            min={-15}
            max={15}
            step={1}
            value={shadow.offsetY}
            readout={`${shadow.offsetY}px`}
            onChange={(value) => onPatch({ shadowOffsetY: value })}
          />
          <ShadowRange
            label={bt("불투명도", "Opacity")}
            min={0.05}
            max={1}
            step={0.05}
            value={shadow.opacity}
            readout={`${Math.round(shadow.opacity * 100)}%`}
            onChange={(value) => onPatch({ shadowOpacity: value })}
          />
        </>
      ) : null}
    </div>
  );
}

function ShadowRange({
  label,
  min,
  max,
  step,
  value,
  readout,
  onChange,
}: {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly readout: string;
  readonly onChange: (value: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm text-fg-2">
      {label}
      <span className="flex items-center gap-2">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
          className="h-2 w-24 cursor-pointer accent-accent sm:w-28"
        />
        <span className="w-8 text-right text-xs tabular-nums text-fg-3">
          {readout}
        </span>
      </span>
    </label>
  );
}
