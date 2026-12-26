import { describe, expect, it, vi } from "vitest";

import {
  drawOrientedStampSurface,
  drawTransformedArcEllipseFallback,
  type DirectTransformContextLike,
} from "../brush/studio-dynamic-brush-stamp-draw";
import { studioLivingInkSamplesFromDrawElement } from "../studio-legacy-editor-runtime-helpers";
import type { DrawEl } from "../studio-element-model";
import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import {
  appendPaintTubeMarkPolygons,
  drawPaintTubeDirtyRegion,
} from "./studio-live-paint-tube-cache";

function makeTransformTrackingCtx(initial: readonly [number, number, number, number, number, number]) {
  let matrix = [...initial] as [number, number, number, number, number, number];
  const setTransforms: number[][] = [];
  const clears: number[][] = [];
  const clips: number[] = [];
  const moves: number[][] = [];
  const save = vi.fn();
  const restore = vi.fn();
  const clip = vi.fn(() => { clips.push(1); });
  const ctx: DirectTransformContextLike & {
    globalAlpha: number;
    fillStyle: string;
    rect: (x: number, y: number, w: number, h: number) => void;
    clearRect: (x: number, y: number, w: number, h: number) => void;
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    closePath: () => void;
    clip: () => void;
  } = {
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
    globalAlpha: 1,
    fillStyle: "#000000",
    save,
    restore,
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    drawImage: vi.fn(),
    rect: vi.fn(),
    clearRect: (x, y, w, h) => { clears.push([x, y, w, h]); },
    moveTo: (x, y) => { moves.push([x, y]); },
    lineTo: vi.fn(),
    closePath: vi.fn(),
    clip,
    getTransform: () => ({ a: matrix[0], b: matrix[1], c: matrix[2], d: matrix[3], e: matrix[4], f: matrix[5] }),
    setTransform: (a, b, c, d, e, f) => {
      matrix = [a, b, c, d, e, f];
      setTransforms.push([a, b, c, d, e, f]);
    },
  };
  return { ctx, getMatrix: () => matrix, setTransforms, clears, clips, moves, save, restore };
}

function paintTubeMark(poly: readonly number[], role: "body" | "highlight" | "shadow" = "body"): StudioDynamicBrushCoverageMark {
  return {
    x: 0, y: 0, radiusX: 1, radiusY: 1, angleRadians: 0, alpha: 0.8, color: "#112233",
    ribbon: {
      kind: "competitor-specialty-ribbon-polygon",
      version: "competitor-specialty-ribbon-carrier-v1",
      role: "stroke-union",
      semanticProfile: "extruded-paint-bead",
      polygons: [poly],
      contourStyles: [{ role, color: "#112233", alphaMultiplier: 1 }],
    },
  };
}

describe("Track 2 live paint-tube dirty cache, direct setTransform, and plain sample emission", () => {
  it("clears only the tight cumulative union rect without clipping so Skia path AA stays bit-exact", () => {
    const first = appendPaintTubeMarkPolygons(undefined, paintTubeMark([10, 10, 30, 10, 30, 30, 10, 30]))!;
    expect(first.hadPolygons).toBe(false);
    expect(first.cache.unionBounds).toEqual({ minX: 10, minY: 10, maxX: 30, maxY: 30 });
    const second = appendPaintTubeMarkPolygons(first.cache, paintTubeMark([200, 200, 220, 200, 220, 220, 200, 220]))!;
    expect(second.hadPolygons).toBe(true);
    expect(second.cache.unionBounds).toEqual({ minX: 10, minY: 10, maxX: 220, maxY: 220 });

    const tracked = makeTransformTrackingCtx([2, 0, 0, 2, 0, 0]);
    const applyDocTransform = vi.fn((c: CanvasRenderingContext2D) => { c.setTransform(2, 0, 0, 2, 0, 0); });
    drawPaintTubeDirtyRegion(
      tracked.ctx as unknown as CanvasRenderingContext2D,
      second.cache,
      { x: 16, y: 16, width: 428, height: 428 },
      applyDocTransform,
    );
    expect(tracked.clears).toEqual([[16, 16, 428, 428]]);
    expect(tracked.clips).toHaveLength(0);
    expect(applyDocTransform).toHaveBeenCalledTimes(1);
    // All cached polygons in the union remain emitted unclipped for exact Skia AA parity.
    expect(tracked.moves).toEqual([[10, 10], [200, 200]]);
  });

  it("draws oriented stamps and ellipse fallbacks via direct setTransform with zero save/restore and full state restoration", () => {
    const base = [1.5, 0.5, -0.5, 2.0, 12, -8] as const;
    const tracked = makeTransformTrackingCtx(base);
    const angle = Math.PI / 3;
    const usedDirect = drawOrientedStampSurface(
      tracked.ctx,
      {} as CanvasImageSource,
      64, 64, 20, 30, 10, 6, angle, null,
    );
    expect(usedDirect).toBe(true);
    expect(tracked.save).not.toHaveBeenCalled();
    expect(tracked.restore).not.toHaveBeenCalled();
    expect(tracked.getMatrix()).toEqual([...base]);
    expect(tracked.ctx.imageSmoothingEnabled).toBe(false);
    expect(tracked.ctx.imageSmoothingQuality).toBe("low");

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const applied = tracked.setTransforms[0]!;
    expect(applied[0]).toBeCloseTo(base[0] * cos + base[2] * sin, 10);
    expect(applied[1]).toBeCloseTo(base[1] * cos + base[3] * sin, 10);
    expect(applied[2]).toBeCloseTo(base[2] * cos - base[0] * sin, 10);
    expect(applied[3]).toBeCloseTo(base[3] * cos - base[1] * sin, 10);
    expect(applied[4]).toBeCloseTo(base[0] * 20 + base[2] * 30 + base[4], 10);
    expect(applied[5]).toBeCloseTo(base[1] * 20 + base[3] * 30 + base[5], 10);

    const ellipseDirect = drawTransformedArcEllipseFallback(tracked.ctx, 10, 5, 8, 4, angle, null);
    expect(ellipseDirect).toBe(true);
    expect(tracked.save).not.toHaveBeenCalled();
    expect(tracked.restore).not.toHaveBeenCalled();
    expect(tracked.getMatrix()).toEqual([...base]);
  });

  it("emits non-frozen plain sample objects with exact values from studioLivingInkSamplesFromDrawElement", () => {
    const el: DrawEl = {
      id: "s1", type: "draw", kind: "freehand", mode: "pen", brush: "ink", stroke: "#000", strokeWidth: 4,
      points: [10, 20, 30, 40], pressures: [0.25, 0.75], sampleTimeOffsets: [0, 12], tiltXs: [5, -5],
    };
    const samples = studioLivingInkSamplesFromDrawElement(el, 0, 0.5);
    expect(samples).toHaveLength(2);
    expect(Object.isFrozen(samples[0])).toBe(false);
    expect(samples[0]).toEqual({ x: 5, y: 10, pressure: 0.25, timeMs: 0, tiltX: 5 });
    expect(samples[1]).toEqual({ x: 15, y: 20, pressure: 0.75, timeMs: 12, tiltX: -5 });
    expect("tiltY" in samples[0]!).toBe(false);
  });

  it("restores transform and smoothing flags if drawImage or arc throws mid-stamp", () => {
    const base = [1.5, 0.25, -0.25, 2.0, 10, 20] as const;
    const tracked = makeTransformTrackingCtx(base);
    tracked.ctx.drawImage = () => { throw new Error("boom-draw"); };
    expect(() => drawOrientedStampSurface(
      tracked.ctx,
      {} as CanvasImageSource,
      32, 32, 5, 6, 8, 4, 0.7, null,
    )).toThrow("boom-draw");
    expect(tracked.getMatrix()).toEqual([...base]);
    expect(tracked.ctx.imageSmoothingEnabled).toBe(false);
    expect(tracked.ctx.imageSmoothingQuality).toBe("low");

    tracked.ctx.arc = () => { throw new Error("boom-arc"); };
    expect(() => drawTransformedArcEllipseFallback(
      tracked.ctx,
      5, 6, 8, 4, 0.7, null,
    )).toThrow("boom-arc");
    expect(tracked.getMatrix()).toEqual([...base]);

    const fallbackCtx: DirectTransformContextLike = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
      save: tracked.save,
      restore: tracked.restore,
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      arc: () => { throw new Error("boom-fallback-arc"); },
      fill: vi.fn(),
      drawImage: () => { throw new Error("boom-fallback-draw"); },
    };
    expect(() => drawOrientedStampSurface(fallbackCtx, {} as CanvasImageSource, 16, 16, 1, 2, 4, 4, 0.3, null)).toThrow("boom-fallback-draw");
    expect(tracked.save).toHaveBeenCalledTimes(1);
    expect(tracked.restore).toHaveBeenCalledTimes(1);
    expect(() => drawTransformedArcEllipseFallback(fallbackCtx, 1, 2, 4, 2, 0.3, null)).toThrow("boom-fallback-arc");
    expect(tracked.save).toHaveBeenCalledTimes(2);
    expect(tracked.restore).toHaveBeenCalledTimes(2);
  });

  it("rejects dirtyBounds when any of the 4 coordinates is non-finite", () => {
    const nanY = appendPaintTubeMarkPolygons(
      undefined,
      paintTubeMark([10, Number.NaN, 20, Number.NaN, 20, Number.NaN]),
    );
    expect(nanY?.dirtyBounds).toBeNull();
    expect(nanY?.cache.unionBounds).toBeNull();

    const infX = appendPaintTubeMarkPolygons(
      undefined,
      paintTubeMark([10, 10, Number.POSITIVE_INFINITY, 20, 30, 30]),
    );
    expect(infX?.dirtyBounds).toBeNull();
  });
});
