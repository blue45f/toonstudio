import { SlidersHorizontal } from "lucide-react";
import type { RefObject, WheelEventHandler } from "react";

import {
  clampProcessCompareBlinkMs,
  clampProcessCompareOverlayOpacity,
  PROCESS_COMPARE_BLINK_MAX_MS,
  PROCESS_COMPARE_BLINK_MIN_MS,
  processCompareSliderClip,
  type ProcessCompareItem,
  type ProcessCompareMode,
} from "./process-compare-model";
import type { useProcessCompareSliderDrag } from "./use-process-compare-slider-drag";

export interface ProcessCompareDiffRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ProcessCompareStageCanvasProps {
  readonly mode: Exclude<ProcessCompareMode, "panes">;
  readonly compareA: ProcessCompareItem | null;
  readonly compareB: ProcessCompareItem | null;
  readonly artA: string | null;
  readonly artB: string | null;
  readonly imgARef: RefObject<HTMLImageElement | null>;
  readonly imgBRef: RefObject<HTMLImageElement | null>;
  readonly paneTransformCss: (index: number) => string;
  readonly diffOn: boolean;
  readonly diffRegions: readonly ProcessCompareDiffRegion[];
  readonly slider: ReturnType<typeof useProcessCompareSliderDrag>;
  readonly onWheel: WheelEventHandler<HTMLDivElement>;
  readonly blinkPhase: boolean;
  readonly blinkOn: boolean;
  readonly blinkMs: number;
  readonly onBlinkOnChange: (next: boolean) => void;
  readonly onToggleBlinkPhase: () => void;
  readonly onBlinkMsChange: (next: number) => void;
  readonly overlayOpacity: number;
  readonly onOverlayOpacityChange: (next: number) => void;
  readonly bt: (ko: string, en: string) => string;
}

export function ProcessCompareStageCanvas({
  mode,
  compareA,
  compareB,
  artA,
  artB,
  imgARef,
  imgBRef,
  paneTransformCss,
  diffOn,
  diffRegions,
  slider,
  onWheel,
  blinkPhase,
  blinkOn,
  blinkMs,
  onBlinkOnChange,
  onToggleBlinkPhase,
  onBlinkMsChange,
  overlayOpacity,
  onOverlayOpacityChange,
  bt,
}: ProcessCompareStageCanvasProps) {
  const diffOverlays = diffOn && diffRegions.map((region, i) => (
    <div
      key={i}
      className="pcv-diff-region"
      data-testid="pcv-diff-region"
      style={{ left: `${region.x}%`, top: `${region.y}%`, width: `${region.width}%`, height: `${region.height}%` }}
    />
  ));

  if (mode === "slider") {
    return (
      <div
        className="pcv-slider-stage"
        ref={slider.stageRef}
        data-testid="pcv-slider-stage"
        onPointerDown={slider.onPointerDown}
        onPointerMove={slider.onPointerMove}
        onPointerUp={slider.onPointerUp}
        onPointerCancel={slider.onPointerUp}
        onWheel={onWheel}
      >
        <div className="pcv-slider-layer" data-testid="pcv-slider-after">
          {artB ? (
            <img ref={imgBRef} src={artB} alt={compareB ? `${compareB.processLabel} ${compareB.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(1) }} />
          ) : null}
          <span className="pcv-slider-tag" data-side="after">
            {compareB ? `${compareB.processLabel} · ${compareB.revisionLabel}` : bt("이후", "After")}
          </span>
        </div>
        <div
          className="pcv-slider-layer"
          ref={slider.beforeRef}
          data-testid="pcv-slider-before"
          style={{ clipPath: processCompareSliderClip(slider.position) }}
        >
          {artA ? (
            <img ref={imgARef} src={artA} alt={compareA ? `${compareA.processLabel} ${compareA.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(0) }} />
          ) : null}
          <span className="pcv-slider-tag" data-side="before">
            {compareA ? `${compareA.processLabel} · ${compareA.revisionLabel}` : bt("이전", "Before")}
          </span>
        </div>
        {diffOverlays}
        <div
          className="pcv-slider-handle"
          ref={slider.handleRef}
          data-testid="pcv-slider-handle"
          data-dragging={slider.isDragging}
          style={{ left: `${slider.position}%` }}
          role="slider"
          tabIndex={0}
          aria-label={bt("이전·이후 비교 슬라이더", "Before-after compare slider")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(slider.position)}
          aria-valuetext={`${Math.round(slider.position)}%`}
          onKeyDown={slider.onKeyDown}
        >
          <div className="pcv-slider-line" aria-hidden="true" />
          <div className="pcv-slider-knob" aria-hidden="true">
            <SlidersHorizontal size={18} />
          </div>
        </div>
      </div>
    );
  }

  if (mode === "blink") {
    return (
      <div className="pcv-blink-stage" data-testid="pcv-blink-stage">
        <div className="pcv-blink-layer" style={{ opacity: blinkPhase ? 0 : 1 }} data-testid="pcv-blink-a">
          {artA ? (
            <img ref={imgARef} src={artA} alt={compareA ? `${compareA.processLabel} ${compareA.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(0) }} />
          ) : null}
          <span className="pcv-slider-tag" data-side="before">
            {compareA ? `${compareA.processLabel} · ${compareA.revisionLabel}` : bt("이전", "Before")}
          </span>
        </div>
        <div className="pcv-blink-layer" style={{ opacity: blinkPhase ? 1 : 0 }} data-testid="pcv-blink-b">
          {artB ? (
            <img ref={imgBRef} src={artB} alt={compareB ? `${compareB.processLabel} ${compareB.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(1) }} />
          ) : null}
          <span className="pcv-slider-tag" data-side="after">
            {compareB ? `${compareB.processLabel} · ${compareB.revisionLabel}` : bt("이후", "After")}
          </span>
        </div>
        {diffOverlays}
        <div className="pcv-blink-controls">
          <label>
            <input
              type="checkbox"
              checked={blinkOn}
              onChange={(e) => onBlinkOnChange(e.target.checked)}
            />
            {bt("자동 전환", "Auto toggle")}
          </label>
          <button type="button" className="pcv-tool-btn" onClick={onToggleBlinkPhase}>
            {bt("수동 전환", "Toggle manually")}
          </button>
          <details className="pcv-advanced">
            <summary>{bt("고급 설정", "Advanced settings")}</summary>
            <label>
              {bt("주기", "Interval")}
              <input
                type="range"
                min={PROCESS_COMPARE_BLINK_MIN_MS}
                max={PROCESS_COMPARE_BLINK_MAX_MS}
                step={50}
                value={blinkMs}
                onChange={(e) => onBlinkMsChange(clampProcessCompareBlinkMs(Number(e.target.value)))}
                aria-label={bt("깜빡임 주기", "Blink interval")}
              />
              <span>{blinkMs}ms</span>
            </label>
          </details>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pcv-overlay-stage"
      data-testid="pcv-overlay-stage"
      onWheel={onWheel}
    >
      <div className="pcv-overlay-layer" data-testid="pcv-overlay-base">
        {artA ? (
          <img ref={imgARef} src={artA} alt={compareA ? `${compareA.processLabel} ${compareA.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(0) }} />
        ) : null}
        <span className="pcv-slider-tag" data-side="before">
          {compareA ? `${compareA.processLabel} · ${compareA.revisionLabel}` : bt("기준", "Base")}
        </span>
      </div>
      <div
        className="pcv-overlay-layer"
        data-testid="pcv-overlay-top"
        style={{ opacity: overlayOpacity }}
      >
        {artB ? (
          <img ref={imgBRef} src={artB} alt={compareB ? `${compareB.processLabel} ${compareB.revisionLabel}` : ""} draggable={false} crossOrigin="anonymous" style={{ transform: paneTransformCss(1) }} />
        ) : null}
        <span className="pcv-slider-tag" data-side="after">
          {compareB ? `${compareB.processLabel} · ${compareB.revisionLabel}` : bt("겹침", "Overlay")}
        </span>
      </div>
      {diffOverlays}
      <div className="pcv-overlay-controls">
        <label>
          {bt("겹친 이미지 투명도", "Overlay opacity")}
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(overlayOpacity * 100)}
            onChange={(e) => onOverlayOpacityChange(clampProcessCompareOverlayOpacity(Number(e.target.value) / 100))}
            aria-label={bt("오버레이 투명도", "Overlay opacity")}
            data-testid="pcv-overlay-opacity"
          />
          <span>{Math.round(overlayOpacity * 100)}%</span>
        </label>
      </div>
    </div>
  );
}
