import { useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";

import { StudioBrushSizeGhost } from "../brush/StudioBrushSizeGhost";
import { StudioBrushSizePin, StudioBrushSizePinNotice, StudioPinnedBrushSizeStrip } from "../brush/StudioBrushSizePin";
import { usePinnedBrushSizes } from "../brush/use-pinned-brush-sizes";
import { StudioPreciseNumberInput } from "../brush/StudioPreciseNumberInput";
import { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE } from "../brush/studio-brush-size-range";
import { StudioStrokeSwatchPreview } from "../brush/StudioStrokeSwatchPreview";

import { STUDIO_PIXEL_PENCIL_MAX_STROKE_WIDTH, STUDIO_PIXEL_PENCIL_MIN_STROKE_WIDTH } from "../workspace/pixel-pencil";
import type { DrawMode } from "../workspace/editor-tool-model";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const OPACITY_MIN = STUDIO_BRUSH_OPACITY_RANGE.min * 100;
const OPACITY_MAX = STUDIO_BRUSH_OPACITY_RANGE.max * 100;

function TuningRow({
  label, numberLabel, sliderLabel, value, min, max, suffix, onChange, onDragStart, onDragEnd,
}: {
  readonly label: string;
  readonly numberLabel: string;
  readonly sliderLabel: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly suffix: "px" | "%";
  readonly onChange: (next: number) => void;
  readonly onDragStart?: (event: ReactPointerEvent<HTMLInputElement>) => void;
  readonly onDragEnd?: () => void;
}) {
  const [preview, setPreview] = useState<number | null>(null);
  const width = suffix === "px";
  const id = width ? "mobile-brush-width" : "mobile-brush-opacity";
  const shown = preview ?? value;
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_4.25rem] items-center gap-2">
      <label htmlFor={id} className="flex min-h-11 cursor-text items-center text-xs font-medium text-fg-2 [word-break:keep-all]">
        {label}
      </label>
      <span className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden="true" className="grid w-4 shrink-0 place-items-center text-fg">
          <span className={width ? "size-1 rounded-full bg-current" : "size-3.5 rounded-full bg-current opacity-25"} />
        </span>
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={shown}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
          onPointerDown={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onDragStart?.(event);
          }}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          onBlur={onDragEnd}
          className="h-11 w-full min-w-11 accent-accent focus-visible:outline-2 focus-visible:outline-accent"
          aria-label={sliderLabel}
          aria-valuetext={`${shown}${suffix}`}
        />
        <span aria-hidden="true" className="grid w-4 shrink-0 place-items-center text-fg">
          <span className={width ? "size-4 rounded-full bg-current" : "size-3.5 rounded-full bg-current"} />
        </span>
      </span>
      <StudioPreciseNumberInput
        id={id}
        label={numberLabel}
        value={value}
        min={min}
        max={max}
        suffix={suffix}
        touch
        onPreview={setPreview}
        onChange={onChange}
      />
    </div>
  );
}

/** 폰 `펜` 창의 첫 화면: 지금 설정으로 그은 획, 굵기, 불투명도. 끄는 동안 원고 위에 실제 굵기를 비춘다. */
export function StudioMobileBrushTuning({ active = true, drawMode, color, strokeWidth, brushOpacity, viewScale = 1, opacityAvailable, onStrokeWidth, onOpacity }: {
  readonly active?: boolean;
  readonly drawMode: DrawMode;
  readonly color: string;
  readonly strokeWidth: number;
  readonly brushOpacity: number;
  /** 화면에 보이는 원고 배율(맞춤 배율 × 확대). */
  readonly viewScale?: number;
  readonly opacityAvailable: boolean;
  readonly onStrokeWidth: (next: number) => void;
  readonly onOpacity: (next: number) => void;
}): ReactElement {
  const bt = useBilingual("studio.brushTuning");
  const [ghostY, setGhostY] = useState<number | null>(null);
  const erase = drawMode === "eraser";
  const pixel = drawMode === "pixel";
  const showPins = active && (drawMode === "pen" || erase);
  const pins = usePinnedBrushSizes(showPins);
  const percent = Math.round(brushOpacity * 100);
  const shownOpacity = opacityAvailable ? brushOpacity : 1;
  const beginSizeDrag = (event: ReactPointerEvent<HTMLInputElement>) => {
    const sheet = event.currentTarget.closest('[data-studio-sheet-id="draw"]');
    const sheetTop = sheet ? sheet.getBoundingClientRect().top : window.innerHeight / 2;
    setGhostY(Math.max(96, (sheetTop + 56) / 2));
  };
  const endSizeDrag = () => setGhostY(null);
  return (
    <div className="mb-2.5 space-y-1.5" data-studio-mobile-brush-tuning="true">
      {drawMode !== "shape" && <div className="flex min-w-0 items-center gap-2">
        <StudioStrokeSwatchPreview className="min-w-0 flex-1" color={color} width={strokeWidth} opacity={shownOpacity} viewScale={viewScale} erase={erase} />
        {showPins && pins.sizes.length > 0 && <div key={pins.sizes[0]} className="max-w-[44%] shrink-0">
          <StudioPinnedBrushSizeStrip sizes={pins.sizes} strokeWidth={strokeWidth} onChoose={onStrokeWidth} />
        </div>}
        {showPins && <StudioBrushSizePin strokeWidth={strokeWidth} pins={pins} />}
      </div>}
      <TuningRow
        key={`${drawMode}-width`}
        label={erase ? bt("지우개 굵기", "Eraser size") : bt("굵기", "Size")}
        numberLabel={pixel ? bt("픽셀 펜 굵기 숫자", "Pixel pen size number") : erase ? bt("지우개 굵기 숫자", "Eraser size number") : bt("브러시 굵기 숫자", "Brush size number")}
        sliderLabel={pixel ? bt("픽셀 펜 굵기 슬라이더", "Pixel pen size slider") : erase ? bt("지우개 굵기 슬라이더", "Eraser size slider") : bt("브러시 굵기 슬라이더", "Brush size slider")}
        value={strokeWidth}
        min={pixel ? STUDIO_PIXEL_PENCIL_MIN_STROKE_WIDTH : STUDIO_BRUSH_SIZE_RANGE.min}
        max={pixel ? STUDIO_PIXEL_PENCIL_MAX_STROKE_WIDTH : STUDIO_BRUSH_SIZE_RANGE.max}
        suffix="px"
        onChange={onStrokeWidth}
        onDragStart={beginSizeDrag}
        onDragEnd={endSizeDrag}
      />
      {opacityAvailable ? (
        <TuningRow
          key={`${drawMode}-opacity`}
          label={erase ? bt("지우기 강도", "Eraser strength") : bt("불투명도", "Opacity")}
          numberLabel={erase ? bt("지우기 강도 숫자", "Eraser strength number") : bt("브러시 불투명도 숫자", "Brush opacity number")}
          sliderLabel={erase ? bt("지우기 강도 슬라이더", "Eraser strength slider") : bt("브러시 불투명도 슬라이더", "Brush opacity slider")}
          value={percent}
          min={OPACITY_MIN}
          max={OPACITY_MAX}
          suffix="%"
          onChange={(next) => onOpacity(next / 100)}
        />
      ) : null}
      {showPins && <StudioBrushSizePinNotice pins={pins} />}
      {ghostY !== null ? (
        <StudioBrushSizeGhost centerY={ghostY} diameter={strokeWidth * viewScale} color={color} opacity={shownOpacity} erase={erase} />
      ) : null}
    </div>
  );
}
