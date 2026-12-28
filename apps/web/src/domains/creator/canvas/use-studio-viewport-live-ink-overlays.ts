import { useLayoutEffect, useRef } from "react";

import { configureStudioTransientCanvas } from "./studio-transient-canvas";
import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";

export const STUDIO_LIVE_INK_OVERLAY_MOBILE_MAX_DPR = 2;
export const STUDIO_LIVE_INK_OVERLAY_DESKTOP_MAX_DPR = 4;

export interface StudioLiveInkOverlayDprEnvironment {
  readonly devicePixelRatio?: number;
  readonly coarsePointer?: boolean;
  readonly deviceMemoryGb?: number;
}

/**
 * Caps transient live-ink overlay backing DPR at 2.0 on coarse-pointer or memory-constrained
 * (`<= 4 GB`) devices to curb mobile GPU RAM and Jetsam pressure, while preserving up to 4.0 on
 * desktop workstations.
 */
export function resolveStudioLiveInkOverlayDpr(
  env?: StudioLiveInkOverlayDprEnvironment,
): number {
  const rawDpr = env?.devicePixelRatio ?? globalThis.devicePixelRatio ?? 1;
  const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
  const coarsePointer = env?.coarsePointer ?? (
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia("(pointer: coarse)").matches
      : false
  );
  const nav = globalThis.navigator as (Navigator & { readonly deviceMemory?: number }) | undefined;
  const deviceMemoryGb = env?.deviceMemoryGb ?? nav?.deviceMemory;
  const memoryConstrained =
    typeof deviceMemoryGb === "number"
    && Number.isFinite(deviceMemoryGb)
    && deviceMemoryGb > 0
    && deviceMemoryGb <= 4;
  const maxDpr = coarsePointer || memoryConstrained
    ? STUDIO_LIVE_INK_OVERLAY_MOBILE_MAX_DPR
    : STUDIO_LIVE_INK_OVERLAY_DESKTOP_MAX_DPR;
  return Math.max(1, Math.min(maxDpr, dpr));
}

export interface UseStudioViewportLiveInkOverlaysInput {
  readonly activePageId: string;
  readonly canvasFlipH: boolean;
  readonly canvasH: number;
  readonly canvasRotation: number;
  readonly canvasW: number;
  readonly effScale: number;
  readonly hokusaiSurfaceHeight: number | undefined;
  readonly hokusaiSurfaceLeft: number | undefined;
  readonly hokusaiSurfaceTop: number | undefined;
  readonly hokusaiSurfaceWidth: number | undefined;
  readonly setHokusaiLiveOverlaySurface: StudioCanvasViewportProps["stableHandlers"]["setHokusaiLiveOverlaySurface"];
  readonly setLivingInkOverlaySurface: StudioCanvasViewportProps["stableHandlers"]["setLivingInkOverlaySurface"];
}

export function useStudioViewportLiveInkOverlays({
  activePageId,
  canvasFlipH,
  canvasH,
  canvasRotation,
  canvasW,
  effScale,
  hokusaiSurfaceHeight,
  hokusaiSurfaceLeft,
  hokusaiSurfaceTop,
  hokusaiSurfaceWidth,
  setHokusaiLiveOverlaySurface,
  setLivingInkOverlaySurface,
}: UseStudioViewportLiveInkOverlaysInput) {
  const hokusaiLiveCanvasRef = useRef<HTMLCanvasElement>(null);
  const livingInkCanvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = hokusaiLiveCanvasRef.current;
    // v1 is axis-aligned. A mirrored or quarter-turn view keeps the exact retained DrawEl route;
    // presenting unmirrored material pixels would be worse than a visible capability fallback.
    if (
      !canvas
      || hokusaiSurfaceLeft === undefined
      || hokusaiSurfaceTop === undefined
      || hokusaiSurfaceWidth === undefined
      || hokusaiSurfaceHeight === undefined
      || canvasFlipH
      || canvasRotation !== 0
      || !(effScale > 0)
    ) {
      setHokusaiLiveOverlaySurface(null);
      return undefined;
    }
    const dpr = resolveStudioLiveInkOverlayDpr();
    const backingWidth = Math.max(1, Math.ceil(hokusaiSurfaceWidth * dpr));
    const backingHeight = Math.max(1, Math.ceil(hokusaiSurfaceHeight * dpr));
    configureStudioTransientCanvas(canvas, backingWidth, backingHeight);
    const surfaceKey = [
      activePageId,
      hokusaiSurfaceLeft,
      hokusaiSurfaceTop,
      hokusaiSurfaceWidth,
      hokusaiSurfaceHeight,
      effScale,
      dpr,
    ].join(":");
    setHokusaiLiveOverlaySurface({
      canvas,
      surfaceKey,
      projection: {
        documentX: hokusaiSurfaceLeft / effScale,
        documentY: hokusaiSurfaceTop / effScale,
        scaleX: effScale,
        scaleY: effScale,
        devicePixelRatio: dpr,
      },
    });
    // A parent render can update this effect while canvas geometry is unchanged. Publishing a
    // transient null from dependency cleanup would cancel an admitted Hokusai route before the
    // exact same binding is registered again. The guarded branch above clears genuinely missing
    // surfaces, and StudioPage owns final provider/renderer disposal when the editor unmounts.
    return undefined;
  }, [
    activePageId,
    canvasFlipH,
    canvasRotation,
    effScale,
    hokusaiSurfaceHeight,
    hokusaiSurfaceLeft,
    hokusaiSurfaceTop,
    hokusaiSurfaceWidth,
    setHokusaiLiveOverlaySurface,
  ]);

  useLayoutEffect(() => {
    const canvas = livingInkCanvasRef.current;
    if (
      !canvas
      || hokusaiSurfaceLeft === undefined
      || hokusaiSurfaceTop === undefined
      || hokusaiSurfaceWidth === undefined
      || hokusaiSurfaceHeight === undefined
      || canvasFlipH
      || canvasRotation !== 0
      || !(effScale > 0)
    ) {
      setLivingInkOverlaySurface(null);
      return undefined;
    }
    const dpr = resolveStudioLiveInkOverlayDpr();
    const backingWidth = Math.max(1, Math.ceil(hokusaiSurfaceWidth * dpr));
    const backingHeight = Math.max(1, Math.ceil(hokusaiSurfaceHeight * dpr));
    configureStudioTransientCanvas(canvas, backingWidth, backingHeight);
    // Living Ink frames are full-field composites. The overlay's visible clip width/height can
    // resize when contextual editor chrome opens or closes without changing document projection;
    // canvas resizing clears old pixels, then the next full frame safely repopulates the clip.
    // Keep only physical-field/projection identity in the route key so that UI reflow cannot
    // cancel an otherwise valid pointer contact. Hokusai above stays stricter because it receives
    // incremental dirty patches whose accumulated canvas is invalidated by a backing resize.
    const surfaceKey = [
      "living-ink",
      activePageId,
      hokusaiSurfaceLeft,
      hokusaiSurfaceTop,
      effScale,
      dpr,
      canvasW,
      canvasH,
    ].join(":");
    setLivingInkOverlaySurface({
      canvas,
      surfaceKey,
      projection: {
        documentX: hokusaiSurfaceLeft / effScale,
        documentY: hokusaiSurfaceTop / effScale,
        scaleX: effScale,
        scaleY: effScale,
        devicePixelRatio: dpr,
        documentWidth: canvasW,
        documentHeight: canvasH,
      },
    });
    // Dependency updates can be caused by an ordinary parent render (for example clearing the
    // selected canonical image when a Water stroke begins). Do not publish a transient null
    // surface from effect cleanup: the next layout effect often registers the exact same canvas
    // and key. A momentary teardown would reject the admitted pointer route. An unavailable surface
    // is cleared above, while editor
    // unmount disposes the coordinator and renderer at the owning StudioPage boundary.
    return undefined;
  }, [
    activePageId,
    canvasFlipH,
    canvasH,
    canvasW,
    canvasRotation,
    effScale,
    hokusaiSurfaceHeight,
    hokusaiSurfaceLeft,
    hokusaiSurfaceTop,
    hokusaiSurfaceWidth,
    setLivingInkOverlaySurface,
  ]);

  return { hokusaiLiveCanvasRef, livingInkCanvasRef };
}
