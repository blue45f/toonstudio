import { afterEach, describe, expect, it, vi } from "vitest";

import { paintStudioWetRibbonPlanFast } from "./studio-wet-ribbon-canvas-cache";

import type { StudioWetRibbonCarrierBatch } from "./studio-wet-ribbon-carrier";

afterEach(() => vi.unstubAllGlobals());

describe("wet ribbon native path reuse", () => {
  it("reuses only identical ordered geometry while preserving the alpha of every fill", () => {
    const created: object[] = [];
    class TestPath {
      constructor() { created.push(this); }
      moveTo() {}
      lineTo() {}
      closePath() {}
    }
    vi.stubGlobal("Path2D", TestPath);

    const draws: { path: unknown; alpha: number }[] = [];
    const context = {
      fillStyle: "",
      globalAlpha: 1,
      fill(path: unknown) { draws.push({ path, alpha: this.globalAlpha }); },
    };
    const first = { points: [0, 0, 8, 0, 8, 8] };
    const second = { points: [8, 8, 12, 8, 12, 12] };
    function band(opacity: number, polygons: StudioWetRibbonCarrierBatch["polygons"]): StudioWetRibbonCarrierBatch {
      return { layer: "core", coverageCeiling: opacity, opacity, polygons };
    }

    paintStudioWetRibbonPlanFast(context as unknown as CanvasRenderingContext2D, [
      band(0.125, [first, second]),
      band(0.25, [first, second]),
      band(0.5, [second, first]),
      band(0.75, [second, first]),
    ], "#123456", 0.5, true);

    expect(created).toHaveLength(2);
    expect(draws).toEqual([
      { path: created[0], alpha: 0.0625 },
      { path: created[0], alpha: 0.125 },
      { path: created[1], alpha: 0.25 },
      { path: created[1], alpha: 0.375 },
    ]);
  });
  it("reuses the native path for unchanged live arrays, but detects changes at the same length", () => {
    const created: object[] = [];
    class TestPath {
      constructor() { created.push(this); }
      moveTo() {}
      lineTo() {}
      closePath() {}
    }
    vi.stubGlobal("Path2D", TestPath);
    const fill = vi.fn();
    const context = { fillStyle: "", globalAlpha: 1, fill } as unknown as CanvasRenderingContext2D;
    const fixed = Object.freeze({ points: Object.freeze([0, 0, 8, 0, 8, 8]) });
    const next = Object.freeze({ points: Object.freeze([2, 1, 10, 1, 10, 8]) });
    const polygons = [fixed];
    const batch = { layer: "core", opacity: 0.5, coverageCeiling: 0.5, polygons } as const;
    const paint = () => paintStudioWetRibbonPlanFast(context, [batch], "#123456", 1, true);

    paint();
    paint();
    expect(created).toHaveLength(1);
    polygons[0] = next;
    paint();
    paint();
    expect(created).toHaveLength(2);
    expect(fill.mock.calls).toEqual([[created[0]], [created[0]], [created[1]], [created[1]]]);
  });

  it.each([false, true])("never retains native geometry sourced from mutable points (frozen array: %s)", (freeze) => {
    const fill = vi.fn();
    class TestPath {
      moveTo() {}
      lineTo() {}
      closePath() {}
    }
    vi.stubGlobal("Path2D", TestPath);
    const context = { fillStyle: "", globalAlpha: 1, fill } as unknown as CanvasRenderingContext2D;
    const points = [0, 0, 8, 0, 8, 8];
    const sources = [Object.freeze({ points })];
    const polygons = freeze ? Object.freeze(sources) : sources;
    const batch = { layer: "core", opacity: 0.5, coverageCeiling: 0.5, polygons } as const;
    paintStudioWetRibbonPlanFast(context, [batch], "#123456", 1, true);
    points[0] = 2;
    paintStudioWetRibbonPlanFast(context, [batch], "#123456", 1, true);
    expect(fill.mock.calls[0]?.[0]).not.toBe(fill.mock.calls[1]?.[0]);
  });

  it("measures shared geometry once while including all distinct polygons in the baked bounds", () => {
    const boundsReads = vi.fn();
    const makePolygon = (points: readonly number[]) => ({
      get points() { boundsReads(); return points; },
    });
    const shared = makePolygon([1, 2, 8, 2, 8, 8]);
    const distinct = makePolygon([12, 11, 16, 11, 16, 18]);
    const bakedDimensions = vi.fn();
    class TestSurface {
      constructor(width: number, height: number) {
        bakedDimensions(width, height, boundsReads.mock.calls.length);
      }
      getContext() { return null; } // The fallback still paints the original geometry.
    }
    vi.stubGlobal("OffscreenCanvas", TestSurface);
    const context = {
      fillStyle: "", globalAlpha: 1, beginPath() {}, moveTo() {},
      lineTo() {}, closePath() {}, fill() {}, drawImage() {},
    };
    const batches: readonly StudioWetRibbonCarrierBatch[] = Object.freeze([
      { layer: "core", coverageCeiling: 0.25, opacity: 0.25, polygons: [shared, distinct] },
      { layer: "core", coverageCeiling: 0.5, opacity: 0.5, polygons: [shared] },
    ]);
    paintStudioWetRibbonPlanFast(context as unknown as CanvasRenderingContext2D, batches, "#123456", 1, false);
    expect(bakedDimensions).toHaveBeenCalledExactlyOnceWith(19, 20, 2);
  });
});
