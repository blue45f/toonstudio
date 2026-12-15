import { readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyStabilizer } from "@toonstudio/studio-brush-platform";

import type { LiveTilePatch, PixelBounds } from "../brush/baked-tile-cache/layer-stroke-bitmap-baker";
import { StudioCumulativeLayerBakeBridge } from "../render/studio-cumulative-layer-bake-bridge";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getLoadedStudioWasmSuiteRuntime,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
} from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { tryWasmTonalColorOpInPlace } from "../wasm64/runtime-bridge/studio-wasm64-production-drawing-bridge";
import type { DrawEl } from "../studio-element-model";
import { StudioLiveDynamicBrushOverlayRenderer } from "./studio-live-dynamic-brush-overlay";
import { StudioLiveRetainedMediaOverlayRenderer } from "./studio-live-retained-media-overlay";

const TILE = 256;
const STAGES = [50, 250, 500, 1000] as const;
const LAYERS = ["lineart", "shading", "accent"] as const;
const WASM_PATH = path.resolve(
  import.meta.dirname,
  "../../../../public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function createStubCanvas(width = 1024, height = 1024): HTMLCanvasElement {
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "round",
    lineJoin: "round",
    shadowBlur: 0,
    shadowColor: "transparent",
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    setTransform() {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    clearRect() {},
    drawImage() {},
    createImageData: (w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(Math.max(1, w) * Math.max(1, h) * 4),
      width: Math.max(1, w),
      height: Math.max(1, h),
    }),
    putImageData() {},
  };
  return { width, height, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx] ?? 0;
}

function buildPatch(tx: number, ty: number, x0: number, y0: number, color: [number, number, number]): LiveTilePatch {
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  for (let py = y0; py < y0 + 16; py += 1) {
    for (let px = x0; px < x0 + 16; px += 1) {
      const off = (py * TILE + px) * 4;
      data[off] = color[0];
      data[off + 1] = color[1];
      data[off + 2] = color[2];
      data[off + 3] = 210;
    }
  }
  return { tx, ty, data, dirtyRect: { minX: x0, minY: y0, maxX: x0 + 16, maxY: y0 + 16 } };
}

function buildStroke(index: number): { element: DrawEl; layerId: string; bounds: PixelBounds; tx: number; ty: number; x0: number; y0: number } {
  const layerId = LAYERS[index % LAYERS.length]!;
  const tx = index % 4;
  const ty = Math.floor(index / 4) % 4;
  const x0 = 16 + (index % 10) * 16;
  const y0 = 16 + ((index * 7) % 180);
  const bx = tx * TILE + x0;
  const by = ty * TILE + y0;
  const points: number[] = [];
  const pressures: number[] = [];
  for (let k = 0; k < 12; k += 1) {
    points.push(bx + k * 1.4, by + Math.sin(k * 0.5) * 6);
    pressures.push(0.45 + 0.35 * (k / 11));
  }
  const brush = index % 4 === 0 ? "brush--crayon-tooth" : index % 4 === 1 ? "paint-tube" : index % 4 === 2 ? "pencil" : "highlighter";
  const element: DrawEl = {
    id: `cum-${index}`,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush,
    points,
    pressures,
    stroke: "#2d4c8a",
    strokeWidth: 10,
    opacity: 0.85,
    sampleSpacing: 1,
    materialPressureModel: "canonical-material-v1",
  };
  return {
    element,
    layerId,
    bounds: { minX: bx, minY: by, maxX: bx + 16, maxY: by + 16 },
    tx,
    ty,
    x0,
    y0,
  };
}

describe("누적 드로잉·타일 베이킹·WASM64 필터 1,000획 스트레스 벤치마크", () => {
  beforeAll(async () => {
    const wasmBytes = new Uint8Array(readFileSync(WASM_PATH));
    const telemetry = await attachStudioWasmDrawingToolsFromBytes(wasmBytes, {
      wasmUrl: "/wasm/studio-wasm64-extended-suite-memory64.wasm",
    });
    expect(telemetry.wasmReady).toBe(true);
    expect(telemetry.memory64Active).toBe(true);
  });

  afterAll(() => {
    resetStudioWasmDrawingToolsBridge();
  });

  it("리셋 없이 50→250→500→1,000획 누적·다중 레이어·톤 필터 실행 시 O(1) ms/획과 메모리 상한을 유지한다", async () => {
    const dynOverlay = new StudioLiveDynamicBrushOverlayRenderer();
    const retOverlay = new StudioLiveRetainedMediaOverlayRenderer();
    const surface = { left: 0, top: 0, width: 1024, height: 1024, documentScale: 1, documentWidth: 1024, flipX: false };
    dynOverlay.attach({ activeCanvas: createStubCanvas(), settledCanvas: createStubCanvas(), presentationCanvas: createStubCanvas() });
    retOverlay.attach({ activeCanvas: createStubCanvas(), settledCanvas: createStubCanvas() });
    dynOverlay.setSurface(surface);
    retOverlay.setSurface(surface);

    const bridge = new StudioCumulativeLayerBakeBridge({
      canvasWidth: 1024,
      canvasHeight: 1024,
      maxMemoryBytes: 8 * 1024 * 1024,
      maxActiveHotStrokes: 24,
    });
    await bridge.ensureReady();
    for (const l of LAYERS) bridge.configureLayer(l, { blendMode: l === "accent" ? "multiply" : "normal", opacity: 1 });

    const filterTile = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < filterTile.length; i += 4) {
      filterTile[i] = 128;
      filterTile[i + 1] = 144;
      filterTile[i + 2] = 172;
      filterTile[i + 3] = 255;
    }
    const cbParams = [12, 0, -10, 6, 0, -6, 0, 0, 0, 1];
    const clParams = [35, 18];

    const readWasmLinearBytes = (): number => {
      const mem = getLoadedStudioWasmSuiteRuntime()?.getRawExports?.()?.memory as WebAssembly.Memory | undefined;
      return mem?.buffer.byteLength ?? 0;
    };
    tryWasmTonalColorOpInPlace(filterTile, 256, 256, 0, cbParams);
    tryWasmTonalColorOpInPlace(filterTile, 256, 256, 2, clParams);
    const baselineLinearBytes = readWasmLinearBytes();
    const baselineHeapBytes = process.memoryUsage().heapUsed;

    const stageRows: Array<{
      stage: number; p50Ms: number; p95Ms: number; cbMs: number; clarityMs: number;
      baked: number; bakerMiB: number; linearMiB: number; heapDeltaMiB: number;
    }> = [];
    const bracketLatencies: number[] = [];
    let stageCursor = 0;
    let dynPending = 0;
    let retPending = 0;

    for (let index = 0; index < 1000; index += 1) {
      const s = buildStroke(index);
      const t0 = performance.now();

      const stabilizedInput = new Array<{
        x: number; y: number; tMs: number; pressure: number;
        velocity: number; altitudeDeg: number; azimuthDeg: number;
      }>(12);
      for (let k = 0; k < 12; k += 1) {
        stabilizedInput[k] = {
          x: s.element.points[k * 2]!,
          y: s.element.points[k * 2 + 1]!,
          tMs: k * 8,
          pressure: s.element.pressures![k]!,
          velocity: 1,
          altitudeDeg: 90,
          azimuthDeg: 0,
        };
      }
      applyStabilizer(stabilizedInput, { kind: "spring", strength: 0.5, predictionMs: 0 });

      const head: DrawEl = {
        ...s.element,
        points: s.element.points.slice(0, 16),
        pressures: s.element.pressures!.slice(0, 8),
      };
      if (index % 2 === 0) {
        dynOverlay.begin(head);
        dynOverlay.appendFrom(s.element);
        dynOverlay.end(s.element);
        dynPending += 1;
        if (dynPending >= 24) dynPending -= dynOverlay.releaseSettledPrefix(12);
      } else {
        retOverlay.begin(head);
        retOverlay.appendFrom(s.element);
        retOverlay.end(s.element);
        retPending += 1;
        if (retPending >= 24) retPending -= retOverlay.releaseSettledPrefix(12);
      }

      const bakeMetrics = bridge.recordCommittedStrokeSync({
        id: s.element.id,
        layerId: s.layerId,
        bounds: s.bounds,
        renderPatches: () => [buildPatch(s.tx, s.ty, s.x0, s.y0, [48, 84, 152])],
      });
      if ((index + 1) % 25 === 0) bridge.flushDirtyTiles();
      bracketLatencies.push(performance.now() - t0);

      if (index + 1 === STAGES[stageCursor]) {
        const tCb = performance.now();
        expect(tryWasmTonalColorOpInPlace(filterTile, 256, 256, 0, cbParams)).toBe(true);
        const cbMs = performance.now() - tCb;
        const tCl = performance.now();
        expect(tryWasmTonalColorOpInPlace(filterTile, 256, 256, 2, clParams)).toBe(true);
        const clarityMs = performance.now() - tCl;
        const row = {
          stage: index + 1,
          p50Ms: percentile(bracketLatencies, 0.5),
          p95Ms: percentile(bracketLatencies, 0.95),
          cbMs,
          clarityMs,
          baked: bakeMetrics.bakedStrokeCount,
          bakerMiB: bakeMetrics.totalTrackedBytes / (1024 * 1024),
          linearMiB: readWasmLinearBytes() / (1024 * 1024),
          heapDeltaMiB: (process.memoryUsage().heapUsed - baselineHeapBytes) / (1024 * 1024),
        };
        stageRows.push(row);
        expect(bakeMetrics.budgetComplianceOk).toBe(true);
        bracketLatencies.length = 0;
        stageCursor += 1;
      }
    }

    const summary = stageRows
      .map((r) => `N=${r.stage}: p50=${r.p50Ms.toFixed(3)}ms p95=${r.p95Ms.toFixed(3)}ms cb=${r.cbMs.toFixed(2)}ms cl=${r.clarityMs.toFixed(2)}ms baked=${r.baked} baker=${r.bakerMiB.toFixed(2)}MiB wasmMem=${r.linearMiB.toFixed(2)}MiB heap+=${r.heapDeltaMiB.toFixed(1)}MiB`)
      .join("\n");
    console.info(`[STRESS_BENCH_1000]\n${summary}`);

    const first = stageRows[0]!;
    const last = stageRows[stageRows.length - 1]!;
    expect(last.p50Ms).toBeLessThan(Math.max(4, first.p50Ms * 3.5 + 1.5));
    expect(last.p95Ms).toBeLessThan(Math.max(12, first.p95Ms * 4.0 + 3.0));
    expect(getStudioWasmDrawingToolsTelemetry().jsFallbackCount).toBe(0);
    expect(readWasmLinearBytes()).toBeLessThanOrEqual(baselineLinearBytes + 256 * 1024);
    expect(readWasmLinearBytes()).toBeGreaterThan(0);
    expect(last.heapDeltaMiB).toBeLessThan(128);

    bridge.dispose();
    dynOverlay.attach(null);
    retOverlay.attach(null);
  });
});
