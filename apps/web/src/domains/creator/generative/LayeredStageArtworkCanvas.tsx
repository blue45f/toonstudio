import { useEffect, useMemo, useRef, type CanvasHTMLAttributes, type RefObject } from "react";

import { clampRegion, type RegionRectBounds, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { renderWorkbenchCompositeRgba } from "./layered-stage-storage-and-psd";

import "./layered-stage-artwork-canvas.css";

type PointerHandlers = Pick<CanvasHTMLAttributes<HTMLCanvasElement>,
  "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture">;

interface Props extends PointerHandlers {
  readonly document: Pick<WorkbenchDocumentState, "canvasWidth" | "canvasHeight" | "layers">;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly label: string;
  readonly compare: boolean;
  readonly compareSplit: number;
  readonly selection: RegionRectBounds;
  readonly onError: (message: string) => void;
}

/** 원고 픽셀, 비교 클립, 선택 테두리는 서로의 갱신으로 다시 합성하지 않는다. */
export function LayeredStageArtworkCanvas({
  document: { canvasWidth, canvasHeight, layers }, canvasRef, label,
  compare, compareSplit, selection, onError, ...handlers
}: Props) {
  const artwork = useMemo(() => ({ canvasWidth, canvasHeight, layers }), [canvasWidth, canvasHeight, layers]);
  const sketchRef = useRef<HTMLCanvasElement | null>(null);
  const sketchArtwork = useRef<typeof artwork | null>(null);
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    try {
      context.putImageData(new ImageData(new Uint8ClampedArray(renderWorkbenchCompositeRgba(artwork)),
        artwork.canvasWidth, artwork.canvasHeight), 0, 0);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "캔버스를 표시하지 못했어요.");
    }
  }, [artwork, canvasRef, onError]);
  useEffect(() => {
    if (!compare || sketchArtwork.current === artwork) return;
    const context = sketchRef.current?.getContext("2d");
    if (!context) return;
    try {
      context.putImageData(new ImageData(new Uint8ClampedArray(renderWorkbenchCompositeRgba(artwork, { beforeSketchOnly: true })),
        artwork.canvasWidth, artwork.canvasHeight), 0, 0);
      sketchArtwork.current = artwork;
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "캔버스를 표시하지 못했어요.");
    }
  }, [artwork, compare, onError]);
  const region = clampRegion(selection, canvasWidth, canvasHeight);
  return <>
    <canvas ref={canvasRef} width={canvasWidth} height={canvasHeight} aria-label={label}
      {...handlers} className="block size-full touch-none select-none cursor-crosshair" />
    <canvas ref={sketchRef} width={canvasWidth} height={canvasHeight} aria-hidden="true"
      data-layered-sketch-preview="true" hidden={!compare}
      style={{ clipPath: "inset(0 " + (100 - compareSplit) + "% 0 0)" }}
      className="pointer-events-none absolute inset-0 size-full" />
    <svg aria-hidden="true" data-layered-selection="true" viewBox={"0 0 " + canvasWidth + " " + canvasHeight}
      className="pointer-events-none absolute inset-0 size-full" preserveAspectRatio="none">
      <rect x={region.x + 0.5} y={region.y + 0.5} width={region.width} height={region.height}
        fill="none" stroke="var(--color-layered-selection)" strokeWidth={1} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
    </svg>
  </>;
}
