import { useEffect, useRef } from "react";

import type { StudioGpuStroke } from "./studio-webgpu-stroke";
import type { StudioWebGpuSurfaceBounds } from "./studio-webgpu-viewport";
import type { StrokeSampleRecord } from "../wasm64/worker-pipeline/sab-command-ring";
import type { WorkerEngineClient } from "../wasm64/worker-pipeline/worker-engine-client";

const STUDIO_OFFSCREEN_STROKE_EVENT = "studio:offscreen-stroke-sample" as const;

function parseHexToPackedRgba(color: string, opacity = 1): number {
  const hex = color.trim().replace(/^#/, "");
  if (hex.length !== 6 && hex.length !== 8) return 0xff1e293b;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const rawA = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255;
  if (![r, g, b, rawA].every(Number.isFinite)) return 0xff1e293b;
  const a = Math.max(0, Math.min(255, Math.round(rawA * Math.max(0, Math.min(1, opacity)))));
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function syncStrokesToClient(
  client: WorkerEngineClient | null,
  strokes: readonly StudioGpuStroke[] | undefined,
  forwardedCounts: Map<string, number>,
): void {
  if (!client || !strokes) return;
  const activeIds = new Set<string>();
  for (const stroke of strokes) {
    activeIds.add(stroke.id);
    const pointPairs = Math.floor(stroke.points.length / 2);
    const prev = forwardedCounts.get(stroke.id) ?? 0;
    const startIdx = pointPairs < prev ? 0 : prev;
    if (startIdx >= pointPairs) continue;
    const colorRgba = parseHexToPackedRgba(stroke.color, stroke.opacity ?? 1);
    const toolId = stroke.composite === "erase" ? 2 : 1;
    for (let i = startIdx; i < pointPairs; i += 1) {
      const x = stroke.points[i * 2] ?? 0;
      const y = stroke.points[i * 2 + 1] ?? 0;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      client.enqueueStroke({
        x,
        y,
        pressure: stroke.pressures?.[i] ?? 0.5,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        speed: 0,
        timestampMs: Date.now(),
        toolId,
        colorRgba,
        strokePhase: i === 0 ? 0 : 1,
        pointerType: 1,
      });
    }
    forwardedCounts.set(stroke.id, pointPairs);
  }
  for (const id of forwardedCounts.keys()) {
    if (!activeIds.has(id)) forwardedCounts.delete(id);
  }
}

export interface StudioOffscreenPaintRasterLayerProps {
  readonly enabled: boolean;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly surfaceBounds: StudioWebGpuSurfaceBounds | null;
  readonly strokes?: readonly StudioGpuStroke[];
  readonly onReady?: (diagnostics: { readonly backend: string; readonly offscreenTransferred: boolean }) => void;
}

/**
 * Konva 입력·선택 스테이지(z-10+) 아래에 놓이는 독립 Worker OffscreenCanvas 래스터 표면.
 * 마운트된 <canvas> 생애주기당 WorkerEngineClient 및 transferControlToOffscreen()을 1회만 수행하고,
 * 문서 크기·뷰포트 리사이즈는 resizeSurface()와 2D ImageData 폴백으로 처리한다.
 */
export function StudioOffscreenPaintRasterLayer({
  enabled,
  documentWidth,
  documentHeight,
  surfaceBounds,
  strokes,
  onReady,
}: StudioOffscreenPaintRasterLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clientRef = useRef<WorkerEngineClient | null>(null);
  const attachedSizeRef = useRef<{ width: number; height: number } | null>(null);
  const forwardedStrokeCountsRef = useRef<Map<string, number>>(new Map());
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const boundsWidth = surfaceBounds?.width ?? 0;
  const boundsHeight = surfaceBounds?.height ?? 0;
  const hasSurface = Boolean(enabled && surfaceBounds && boundsWidth > 0 && boundsHeight > 0);
  const targetW = Math.max(1, Math.min(8192, Math.floor(Number.isFinite(documentWidth) ? documentWidth : 1)));
  const targetH = Math.max(1, Math.min(8192, Math.floor(Number.isFinite(documentHeight) ? documentHeight : 1)));
  const desiredSizeRef = useRef({ width: targetW, height: targetH });
  desiredSizeRef.current = { width: targetW, height: targetH };

  useEffect(() => {
    if (!hasSurface) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const forwardedCounts = forwardedStrokeCountsRef.current;

    let cancelled = false;
    void import("../wasm64/worker-pipeline/worker-engine-client").then(async ({ WorkerEngineClient }) => {
      if (cancelled) return;
      const client = new WorkerEngineClient();
      const initialSize = desiredSizeRef.current;
      const result = await client.attachPaintRasterSurface(canvas, initialSize.width, initialSize.height);
      if (cancelled) {
        client.dispose();
        return;
      }
      clientRef.current = client;
      attachedSizeRef.current = { ...initialSize };
      const latestSize = desiredSizeRef.current;
      if (latestSize.width !== initialSize.width || latestSize.height !== initialSize.height) {
        await client.resizeSurface(latestSize.width, latestSize.height);
        if (cancelled) return;
        attachedSizeRef.current = { ...latestSize };
      }
      syncStrokesToClient(client, strokesRef.current, forwardedCounts);
      onReadyRef.current?.(result);
    }).catch(() => {
      // Offscreen surface activation is non-blocking; main canvas authoring remains unaffected.
    });

    return () => {
      cancelled = true;
      clientRef.current?.dispose();
      clientRef.current = null;
      attachedSizeRef.current = null;
      forwardedCounts.clear();
    };
  }, [hasSurface]);

  useEffect(() => {
    const client = clientRef.current;
    const prev = attachedSizeRef.current;
    if (!hasSurface || !client || (prev && prev.width === targetW && prev.height === targetH)) return;
    attachedSizeRef.current = { width: targetW, height: targetH };
    void client.resizeSurface(targetW, targetH).catch(() => undefined);
  }, [hasSurface, targetW, targetH]);

  useEffect(() => {
    if (!hasSurface) return;
    const handleStrokeSample = (event: Event) => {
      const sample = (event as CustomEvent<StrokeSampleRecord | undefined>).detail;
      if (!sample || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) return;
      clientRef.current?.enqueueStroke(sample);
    };
    window.addEventListener(STUDIO_OFFSCREEN_STROKE_EVENT, handleStrokeSample);
    return () => window.removeEventListener(STUDIO_OFFSCREEN_STROKE_EVENT, handleStrokeSample);
  }, [hasSurface]);

  useEffect(() => {
    if (!hasSurface) return;
    syncStrokesToClient(clientRef.current, strokes, forwardedStrokeCountsRef.current);
  }, [hasSurface, strokes]);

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
