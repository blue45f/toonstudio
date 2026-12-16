import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import type { LiveTilePatch, PixelBounds } from "../brush/baked-tile-cache/layer-stroke-bitmap-baker";
import {
  attachStudioWasmFastKernelsFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap";
import {
  compositeTilePremulFast,
  DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT,
  StudioCumulativeLayerBakeBridge,
  type StudioCumulativeStrokeRecord,
} from "./studio-cumulative-layer-bake-bridge";

afterEach(() => {
  resetStudioWasm64SuiteBootstrapForTests();
});

const TILE = 256;

function makePatch(tx: number, ty: number, x0: number, y0: number, x1: number, y1: number, rgba: [number, number, number, number]): LiveTilePatch {
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      const off = (py * TILE + px) * 4;
      data[off] = rgba[0];
      data[off + 1] = rgba[1];
      data[off + 2] = rgba[2];
      data[off + 3] = rgba[3];
    }
  }
  return { tx, ty, data, dirtyRect: { minX: x0, minY: y0, maxX: x1, maxY: y1 } };
}

function makeStrokeRecord(layerId: string, index: number, rgba: [number, number, number, number] = [32, 96, 180, 220]): StudioCumulativeStrokeRecord {
  const tx = index % 4;
  const ty = Math.floor(index / 4) % 4;
  const x0 = 16 + (index % 3) * 8;
  const y0 = 16 + ((index * 5) % 40);
  const bounds: PixelBounds = {
    minX: tx * TILE + x0,
    minY: ty * TILE + y0,
    maxX: tx * TILE + x0 + 16,
    maxY: ty * TILE + y0 + 16,
  };
  return {
    id: `${layerId}-s-${index}`,
    layerId,
    bounds,
    renderPatches: () => [makePatch(tx, ty, x0, y0, x0 + 16, y0 + 16, rgba)],
  };
}

describe("StudioCumulativeLayerBakeBridge", () => {
  it("keeps static route imports free of WGSL and loads baker lazily", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(path.join(here, "studio-cumulative-layer-bake-bridge.ts"), "utf8");
    expect(source).not.toMatch(
      /^[ \t]*(?:import|export)[ \t]+(?!type\b)[^;]*?\bfrom[ \t]*["']\.\.\/brush\/baked-tile-cache\/layer-stroke-bitmap-baker["']/mu,
    );
    expect(source).not.toMatch(
      /^[ \t]*(?:import|export)[ \t]+(?!type\b)[^;]*?\bfrom[ \t]*["']\.\.\/brush\/paper-wet-physics\/dirty-tile-compositor["']/mu,
    );
    expect(source).not.toContain("wasm64-fast-kernels-ext-loader");
    expect(source).not.toMatch(/from\s+["'][^"']*wasm64\/runtime-bridge["']/);
    expect(source).toContain('import("../brush/baked-tile-cache/layer-stroke-bitmap-baker")');
    expect(source).not.toContain("@compute");
  });

  it("incrementally bakes oldest strokes beyond the 24-stroke hot window in O(1) per stroke", async () => {
    const bridge = new StudioCumulativeLayerBakeBridge({
      canvasWidth: 2048,
      canvasHeight: 2048,
      maxMemoryBytes: 8 * 1024 * 1024,
    });
    await bridge.ensureReady();

    for (let i = 0; i < DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT; i += 1) {
      const m = bridge.recordCommittedStrokeSync(makeStrokeRecord("ink", i));
      expect(m.hotStrokeCount).toBe(i + 1);
      expect(m.bakedStrokeCount).toBe(0);
      expect(m.bakedThisStep).toBe(0);
    }

    const lateTimes: number[] = [];
    for (let i = DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT; i < 96; i += 1) {
      const m = bridge.recordCommittedStrokeSync(makeStrokeRecord("ink", i));
      expect(m.hotStrokeCount).toBe(DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT);
      expect(m.bakedStrokeCount).toBe(i + 1 - DEFAULT_CUMULATIVE_HOT_STROKE_LIMIT);
      expect(m.bakedThisStep).toBe(1);
      expect(m.budgetComplianceOk).toBe(true);
      lateTimes.push(m.elapsedMs);
    }

    const flush = bridge.flushDirtyTiles();
    expect(flush).not.toBeNull();
    expect(flush!.flushedTileCount).toBeGreaterThan(0);
    expect(flush!.skippedTileCount).toBeGreaterThan(0);
    expect(bridge.readBakedTile("ink", 0, 0)).not.toBeNull();
    expect(Math.max(...lateTimes)).toBeLessThan(25);
    bridge.dispose();
  });

  it("isolates multiple layers, handles hot vs baked undo, and keeps memory within hard cap", async () => {
    const bridge = new StudioCumulativeLayerBakeBridge({
      canvasWidth: 1024,
      canvasHeight: 1024,
      maxActiveHotStrokes: 6,
      maxMemoryBytes: 1024 * 1024,
    });
    await bridge.ensureReady();
    bridge.configureLayer("line", { blendMode: "normal", opacity: 1 });
    bridge.configureLayer("tone", { blendMode: "multiply", opacity: 0.7 });

    for (let i = 0; i < 20; i += 1) {
      bridge.recordCommittedStrokeSync(makeStrokeRecord("line", i, [10, 20, 30, 240]));
      bridge.recordCommittedStrokeSync(makeStrokeRecord("tone", i, [180, 140, 20, 180]));
    }
    expect(bridge.getLayerStats("line")).toMatchObject({ hotStrokeCount: 6, bakedStrokeCount: 14 });
    expect(bridge.getLayerStats("tone")).toMatchObject({ hotStrokeCount: 6, bakedStrokeCount: 14 });

    // Hot stroke undo removes directly without touching baked tiles.
    expect(bridge.undoStroke("line", "line-s-19")).toBe(true);
    expect(bridge.getLayerStats("line").hotStrokeCount).toBe(5);
    // Baked stroke undo triggers clipped rebake for intersecting remaining strokes only.
    expect(bridge.undoStroke("line", "line-s-0")).toBe(true);
    expect(bridge.getLayerStats("line").bakedStrokeCount).toBe(13);

    expect(bridge.invalidateLayer("tone")).toBeGreaterThan(0);
    expect(bridge.getLayerStats("tone").bakedStrokeCount).toBe(0);
    expect(bridge.getLayerStats("line").bakedStrokeCount).toBe(13);
    expect(bridge.getMemoryStats()?.budgetComplianceOk).toBe(true);
    bridge.dispose();
  });

  it("time-slices overflowing bakes under frame budget and reuses pre-allocated scratch buffers", async () => {
    const bridge = new StudioCumulativeLayerBakeBridge({
      canvasWidth: 1024,
      canvasHeight: 1024,
      maxActiveHotStrokes: 4,
      frameBudgetMs: 0.01,
      scratchPoolSlots: 2,
    });
    await bridge.ensureReady();

    for (let i = 0; i < 10; i += 1) {
      bridge.recordCommittedStrokeFrameBudgeted(makeStrokeRecord("ink", i), 0.01);
    }
    const midStats = bridge.getLayerStats("ink");
    expect(midStats.hotStrokeCount).toBe(4);
    expect(midStats.bakedStrokeCount + midStats.pendingBakeCount).toBe(6);

    const flushed = bridge.flushAllPendingBakes();
    expect(flushed).toBe(midStats.pendingBakeCount);
    expect(bridge.getLayerStats("ink")).toMatchObject({ hotStrokeCount: 4, pendingBakeCount: 0, bakedStrokeCount: 6 });

    // Pre-allocated TypedArray pool reuse check
    const initialStats = bridge.getScratchPoolStats();
    const bufA = bridge.acquireScratchTileRgba(true);
    const bufB = bridge.acquireScratchTileLinearF32(true);
    bufA[0] = 200;
    bufA[3] = 255;
    bridge.releaseScratchTileRgba(bufA);
    bridge.releaseScratchTileLinearF32(bufB);
    const reused = bridge.acquireScratchTileRgba(true);
    expect(reused).toBe(bufA);
    expect(reused[0]).toBe(0);
    expect(bridge.getScratchPoolStats().reuseCount).toBeGreaterThan(initialStats.reuseCount);

    // Fixed-point premul composite verification (cold JS fallback)
    const dst = new Uint8ClampedArray([40, 60, 80, 255]);
    const src = new Uint8ClampedArray([100, 120, 140, 128]);
    expect(compositeTilePremulFast(dst, src, 255)).toBe(1);
    expect(dst[0]).toBe(120);
    expect(dst[3]).toBe(255);

    bridge.dispose();
  });

  it("wires compositeTilePremulFast to WASM64 SIMD for len >= 4096 with bit-exact parity and JS fallback below 4096", async () => {
    const fast64Path = path.resolve(
      process.cwd(),
      "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm",
    );
    const srcLarge = new Uint8ClampedArray(32 * 32 * 4);
    const dstInit = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < srcLarge.length; i += 4) {
      const sa = i % 11 === 0 ? 0 : (i * 19 + 33) & 0xff;
      srcLarge[i + 3] = sa;
      srcLarge[i] = Math.min(sa, (i * 7 + 5) & 0xff);
      srcLarge[i + 1] = Math.min(sa, (i * 13 + 17) & 0xff);
      srcLarge[i + 2] = Math.min(sa, (i * 29 + 41) & 0xff);
      dstInit[i] = 50;
      dstInit[i + 1] = 90;
      dstInit[i + 2] = 130;
      dstInit[i + 3] = 210;
    }

    const coldLarge = new Uint8ClampedArray(dstInit);
    expect(compositeTilePremulFast(coldLarge, srcLarge, 180)).toBe(32 * 32);

    await attachStudioWasmFastKernelsFromBytes(readFileSync(fast64Path));

    const warmLarge = new Uint8ClampedArray(dstInit);
    expect(compositeTilePremulFast(warmLarge, srcLarge, 180)).toBe(32 * 32);
    expect(Array.from(warmLarge)).toEqual(Array.from(coldLarge));

    const smallDst = new Uint8ClampedArray(4092);
    const smallSrc = srcLarge.subarray(0, 4092);
    expect(compositeTilePremulFast(smallDst, smallSrc, 200)).toBe(1023);
  });
});
