import { useState, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from "react";

import { StudioBrushSizeGhost } from "../brush/StudioBrushSizeGhost";
import { STUDIO_BRUSH_OPACITY_RANGE, STUDIO_BRUSH_SIZE_RANGE } from "../brush/studio-brush-size-range";
import { StudioStrokeSwatchPreview } from "../brush/StudioStrokeSwatchPreview";

import type { DrawMode } from "../workspace/editor-tool-model";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const OPACITY_MIN = STUDIO_BRUSH_OPACITY_RANGE.min * 100;
const OPACITY_MAX = STUDIO_BRUSH_OPACITY_RANGE.max * 100;

function TuningRow({ label, low, high, children, number }: {
  readonly label: string;
  /** 눈금 양끝 그림. 글 대신 점의 크기·진하기로 방향을 알린다. */
  readonly low: ReactNode;
  readonly high: ReactNode;
  readonly children: ReactNode;
  readonly number: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_4rem] items-center gap-2">
      <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden="true" className="grid w-4 shrink-0 place-items-center text-fg">{low}</span>
        {children}
        <span aria-hidden="true" className="grid w-4 shrink-0 place-items-center text-fg">{high}</span>
      </span>
      {number}
    </div>
  );
}

const dot = (className: string) => <span className={`block rounded-full bg-current ${className}`} />;
const NUMBER_CLASS = "min-h-11 w-full rounded-lg border border-line bg-card px-1 text-center text-sm tabular-nums text-fg outline-none focus:border-accent";

/** 폰 `펜` 창의 첫 화면: 지금 설정으로 그은 획, 굵기, 불투명도. 끄는 동안 원고 위에 실제 굵기를 비춘다. */
export function StudioMobileBrushTuning({ drawMode, color, strokeWidth, brushOpacity, viewScale = 1, opacityAvailable, onStrokeWidth, onOpacity }: {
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
      {drawMode !== "shape" && (
        <StudioStrokeSwatchPreview color={color} width={drawMode === "pixel" ? 1 : strokeWidth} opacity={shownOpacity} viewScale={viewScale} erase={erase} />
      )}
      {drawMode !== "pixel" ? (
        <TuningRow
          label={erase ? bt("지우개 굵기", "Eraser size") : bt("굵기", "Size")}
          low={dot("size-1")}
          high={dot("size-4")}
          number={<>
            <label className="sr-only" htmlFor="mobile-brush-width">{bt("브러시 굵기 숫자", "Brush size number")}</label>
            <input
              id="mobile-brush-width"
              type="number"
              min={STUDIO_BRUSH_SIZE_RANGE.min}
              max={STUDIO_BRUSH_SIZE_RANGE.max}
              inputMode="numeric"
              value={strokeWidth}
              onChange={(event) => onStrokeWidth(Math.min(
                STUDIO_BRUSH_SIZE_RANGE.max,
                Math.max(STUDIO_BRUSH_SIZE_RANGE.min, Number(event.target.value) || STUDIO_BRUSH_SIZE_RANGE.min),
              ))}
              className={NUMBER_CLASS}
            />
          </>}
        >
          <input
            type="range"
            min={STUDIO_BRUSH_SIZE_RANGE.min}
            max={STUDIO_BRUSH_SIZE_RANGE.max}
            value={strokeWidth}
            onChange={(event) => onStrokeWidth(Number(event.target.value))}
            onPointerDown={beginSizeDrag}
            onPointerUp={endSizeDrag}
            onPointerCancel={endSizeDrag}
            onBlur={endSizeDrag}
            className="h-11 w-full min-w-0 accent-accent"
            aria-label={bt("브러시 굵기 슬라이더", "Brush size slider")}
            aria-valuetext={`${strokeWidth}px`}
          />
        </TuningRow>
      ) : null}
      {opacityAvailable ? (
        <TuningRow
          label={erase ? bt("지우기 강도", "Eraser strength") : bt("불투명도", "Opacity")}
          low={dot("size-3.5 opacity-25")}
          high={dot("size-3.5")}
          number={<>
            <label className="sr-only" htmlFor="mobile-brush-opacity">{erase ? bt("지우기 강도 숫자", "Eraser strength number") : bt("브러시 불투명도 숫자", "Brush opacity number")}</label>
            <input
              id="mobile-brush-opacity"
              type="number"
              min={OPACITY_MIN}
              max={OPACITY_MAX}
              step={1}
              inputMode="numeric"
              value={percent}
              onChange={(event) => onOpacity(Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Number(event.target.value) || OPACITY_MIN)) / 100)}
              className={NUMBER_CLASS}
            />
          </>}
        >
          <input
            type="range"
            min={OPACITY_MIN}
            max={OPACITY_MAX}
            step={1}
            value={percent}
            onChange={(event) => onOpacity(Number(event.target.value) / 100)}
            className="h-11 w-full min-w-0 accent-accent"
            aria-label={erase ? bt("지우기 강도 슬라이더", "Eraser strength slider") : bt("브러시 불투명도 슬라이더", "Brush opacity slider")}
            aria-valuetext={`${percent}%`}
          />
        </TuningRow>
      ) : null}
      {ghostY !== null ? (
        <StudioBrushSizeGhost centerY={ghostY} diameter={strokeWidth * viewScale} color={color} opacity={shownOpacity} erase={erase} />
      ) : null}
    </div>
  );
}
