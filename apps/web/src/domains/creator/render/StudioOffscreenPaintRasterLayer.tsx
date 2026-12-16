import { useEffect, useRef } from "react";

import type { StudioWebGpuSurfaceBounds } from "./studio-webgpu-viewport";

export interface StudioOffscreenPaintRasterLayerProps {
  readonly enabled: boolean;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly surfaceBounds: StudioWebGpuSurfaceBounds | null;
  readonly onReady?: (diagnostics: { readonly backend: string; readonly offscreenTransferred: boolean }) => void;
}

/**
 * Konva 입력·선택 스테이지(z-10+) 아래에 놓이는 독립 Worker OffscreenCanvas 래스터 표면.
 * Worker/WebGPU/WebGL2 클라이언트는 마운트 이후 지연 import로만 기동해 초기 번들 예산을 보존한다.
 */
export function StudioOffscreenPaintRasterLayer({
  enabled,
  documentWidth,
  documentHeight,
  surfaceBounds,
  onReady,
}: StudioOffscreenPaintRasterLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const boundsWidth = surfaceBounds?.width ?? 0;
  const boundsHeight = surfaceBounds?.height ?? 0;

  useEffect(() => {
    if (!enabled || !surfaceBounds || boundsWidth <= 0 || boundsHeight <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let disposeClient: (() => void) | null = null;

    void import("../wasm64/worker-pipeline/worker-engine-client").then(async ({ WorkerEngineClient }) => {
      if (cancelled) return;
      const client = new WorkerEngineClient();
      disposeClient = () => client.dispose();
      const targetW = Math.max(1, Math.min(8192, Math.floor(documentWidth)));
      const targetH = Math.max(1, Math.min(8192, Math.floor(documentHeight)));
      const result = await client.attachPaintRasterSurface(canvas, targetW, targetH);
      if (!cancelled) {
        onReadyRef.current?.(result);
      }
    }).catch(() => {
      // Offscreen surface activation is non-blocking; main canvas authoring remains unaffected.
    });

    return () => {
      cancelled = true;
      disposeClient?.();
    };
  }, [boundsHeight, boundsWidth, documentHeight, documentWidth, enabled, surfaceBounds]);

  if (!enabled || !surfaceBounds) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-studio-offscreen-raster-layer="true"
      className="pointer-events-none absolute z-[8]"
      style={{
        left: surfaceBounds.left,
        top: surfaceBounds.top,
        width: surfaceBounds.width,
        height: surfaceBounds.height,
      }}
    />
  );
}
