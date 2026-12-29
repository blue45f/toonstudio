import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioIncrementalFxLuminousRibbonBuilder,
  createStudioIncrementalFxPressurePathBuilder,
  planGlowBrushPasses,
} from "../workspace/fx-brush";

import { STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1 } from "./material-pressure-model";
import { planStudioLuminousBrushRender } from "./studio-draw-node-stroke-helpers";
import {
  paintStudioDrawGlowBloom,
  releaseStudioFxGlowBloomRetainedCache,
  resetStudioFxGlowBloomPoolsForTest,
  resolveStudioFxGlowBloomProfile,
  separableBoxBlurAlpha,
  studioFxGlowBloomPoolFits,
  STUDIO_FX_GLOW_BLOOM_MAX_BYTES,
  STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX,
  STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT,
} from "./studio-fx-glow-bloom-runtime";
import {
  createStudioFxLuminousRetainedPass,
  studioFxLuminousDraftRetentionFits,
} from "./studio-fx-luminous-retained-path";

import type { StudioCanvasContextLike } from "../canvas/studio-stage-handle-types";
import type { DrawEl } from "../studio-element-model";

function makeDrawEl(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "glow-bloom-test",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "glow",
    points: [20, 40, 80, 40, 140, 55, 200, 40],
    pressures: [0.6, 0.8, 0.9, 0.7],
    materialPressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
    stroke: "#ff4488",
    strokeWidth: 16,
    opacity: 1,
    ...overrides,
  };
}

function createFakeCanvasEnv() {
  const createdCanvases: Array<{ width: number; height: number; data: Uint8ClampedArray }> = [];
  class FakeOffscreenCanvas {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
      this.data = new Uint8ClampedArray(width * height * 4);
      createdCanvases.push(this);
    }
    getContext() {
      const readSize = () => ({ w: this.width, h: this.height, data: this.data });
      return {
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        fillStyle: "#ffffff",
        strokeStyle: "#ffffff",
        lineWidth: 1,
        lineCap: "round",
        lineJoin: "round",
        save() {},
        restore() {},
        setTransform() {},
        clearRect() {
          readSize().data.fill(0);
        },
        beginPath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        closePath() {},
        fill() {
          // Stamp a bright center disk so blur + LUT produces non-zero halo & core pixels.
          const { w, h, data } = readSize();
          const cx = w * 0.5;
          const cy = h * 0.5;
          const r = Math.max(2, Math.min(w, h) * 0.18);
          for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
              if (Math.hypot(x - cx, y - cy) <= r) {
                data[(y * w + x) * 4 + 3] = 255;
              }
            }
          }
        },
        stroke() {},
        fillRect() {},
        getImageData(_x: number, _y: number, w: number, h: number) {
          return { width: w, height: h, data: readSize().data.slice(0, w * h * 4) };
        },
        createImageData(w: number, h: number) {
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        },
        putImageData(image: { data: Uint8ClampedArray }, _dx: number, _dy: number, _sx = 0, _sy = 0, sw?: number, sh?: number) {
          const { data } = readSize();
          const copyLen = sw !== undefined && sh !== undefined ? sw * sh * 4 : image.data.length;
          data.set(image.data.subarray(0, Math.min(copyLen, data.length)));
        },
      };
    }
  }
  return { FakeOffscreenCanvas, createdCanvases };
}

function createRecordingContext() {
  const fills: number[] = [];
  const drawImages: Array<{ dx: number; dy: number; dw: number; dh: number; alpha: number }> = [];
  const ctx: StudioCanvasContextLike = {
    fillStyle: "#000",
    strokeStyle: "#000",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    lineCap: "round",
    lineJoin: "round",
    lineWidth: 1,
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    rect() {},
    arc() {},
    fill() {
      fills.push(this.globalAlpha);
    },
    stroke() {},
    fillRect() {},
    translate() {},
    rotate() {},
    scale() {},
    drawImage(_img, _sx, _sy, _sw, _sh, dx, dy, dw, dh) {
      drawImages.push({ dx, dy, dw, dh, alpha: this.globalAlpha });
    },
    createRadialGradient() {
      return { addColorStop() {} } as unknown as CanvasGradient;
    },
  };
  return { ctx, fills, drawImages };
}

afterEach(() => {
  resetStudioFxGlowBloomPoolsForTest();
  vi.unstubAllGlobals();
});

describe("studio-fx-glow-bloom-runtime", () => {
  it("derives bloom & compact fallback profiles directly from planGlowBrushPasses", () => {
    for (const [width, soft, expectedFallbackCount] of [
      [16, false, 3],
      [4, false, 3],
      [16, true, 4],
    ] as const) {
      const shells = planGlowBrushPasses(width, soft);
      const expectedCoreAlpha = shells.reduce((acc, s) => 1 - (1 - acc) * (1 - s.opacity), 0);
      const profile = resolveStudioFxGlowBloomProfile(width, soft);

      expect(profile.outerScale).toBeCloseTo(shells[0]!.widthScale, 6);
      expect(profile.coreScale).toBeCloseTo(shells.at(-1)!.widthScale, 6);
      expect(profile.coreAlpha).toBeCloseTo(expectedCoreAlpha, 6);
      expect(profile.fallbackRings).toHaveLength(expectedFallbackCount);
      expect(profile.fallbackRings.at(-1)!.cumulativeAlpha).toBeCloseTo(expectedCoreAlpha, 6);
      expect(profile.alphaLut).toHaveLength(256);
      expect(profile.alphaLut[0]).toBe(0);
      for (let i = 1; i < 256; i += 1) {
        expect(profile.alphaLut[i]!).toBeGreaterThanOrEqual(profile.alphaLut[i - 1]!);
      }
      expect(profile.alphaLut[255]!).toBeGreaterThan(0);
    }
  });

  it("refuses pooling orthogonal valid surfaces into an oversized backing store", () => {
    expect(studioFxGlowBloomPoolFits(4096, 1024, 4096, 1024)).toBe(true);
    expect(studioFxGlowBloomPoolFits(4096, 1024, 1024, 4096)).toBe(false);
    expect(studioFxGlowBloomPoolFits(1024, 4096, 4096, 1024)).toBe(false);
    expect(studioFxGlowBloomPoolFits(512, 512, 768, 1024)).toBe(true);
  });

  it("runs deterministic symmetric zero-padded separable box blur over single-channel alpha", () => {
    const w = 31;
    const h = 31;
    const src = new Uint16Array(w * h);
    const tmp = new Uint16Array(w * h);
    const dstA = new Uint16Array(w * h);
    const dstB = new Uint16Array(w * h);
    src[15 * w + 15] = 255;

    separableBoxBlurAlpha(src, tmp, dstA, w, h, 3);
    separableBoxBlurAlpha(src, tmp, dstB, w, h, 3);

    expect(dstA).toEqual(dstB);
    expect(dstA[15 * w + 15]!).toBeGreaterThan(dstA[15 * w + 18]!);
    expect(dstA[15 * w + 12]).toBe(dstA[15 * w + 18]);
    expect(dstA[12 * w + 15]).toBe(dstA[18 * w + 15]);
    expect(dstA[0]).toBe(0);
    expect(dstA[w * h - 1]).toBe(0);
  });

  it("plans canonical glow strokes with 1 retained core pass while leaving neon/legacy/taps intact", () => {
    const glowPlan = planStudioLuminousBrushRender({
      family: "glow",
      el: makeDrawEl(),
      points: [0, 0, 40, 0, 80, 10],
      stroke: "#ff4488",
      strokeWidth: 16,
      renderSampleDistance: 1,
      activeDraft: true,
      symmetryVariationCount: 16,
    });
    expect(glowPlan.useGlowBloom).toBe(true);
    expect(glowPlan.passes).toHaveLength(1);
    expect(glowPlan.passes[0]?.luminousCore).toBe(true);
    expect(glowPlan.retainLuminousPasses).toBe(true);
    // 10,000 samples × 1 pass × 16 variations = 160,000 fits budget (48x more than 48-shell glow).
    expect(studioFxLuminousDraftRetentionFits(true, 20_000, STUDIO_FX_GLOW_BLOOM_RETAINED_PASS_COUNT, 16)).toBe(true);

    const tapPlan = planStudioLuminousBrushRender({
      family: "glow",
      el: makeDrawEl({ points: [10, 20], pressures: [0.8] }),
      points: [10, 20],
      stroke: "#ff4488",
      strokeWidth: 16,
      renderSampleDistance: 1,
      activeDraft: false,
      symmetryVariationCount: 1,
    });
    expect(tapPlan.useGlowBloom).toBe(false);
    expect(tapPlan.passes).toHaveLength(48);

    const legacyPlan = planStudioLuminousBrushRender({
      family: "glow",
      el: makeDrawEl({ materialPressureModel: undefined }),
      points: [0, 0, 40, 0, 80, 10],
      stroke: "#ff4488",
      strokeWidth: 16,
      renderSampleDistance: 1,
      activeDraft: false,
      symmetryVariationCount: 1,
    });
    expect(legacyPlan.useGlowBloom).toBe(false);

    const neonPlan = planStudioLuminousBrushRender({
      family: "neon",
      el: makeDrawEl({ brush: "neon" }),
      points: [0, 0, 40, 0, 80, 10],
      stroke: "#00ccff",
      strokeWidth: 16,
      renderSampleDistance: 1,
      activeDraft: false,
      symmetryVariationCount: 1,
    });
    expect(neonPlan.useGlowBloom).toBe(false);
    expect(neonPlan.passes).toHaveLength(3);
  });

  it("reuses pooled bloom surface on unchanged stroke and rebuilds cleanly on mutation", () => {
    const { FakeOffscreenCanvas } = createFakeCanvasEnv();
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    const { ctx, fills, drawImages } = createRecordingContext();
    const producer = createStudioIncrementalFxPressurePathBuilder();
    const retained = createStudioFxLuminousRetainedPass(createStudioIncrementalFxLuminousRibbonBuilder());

    const baseParams = {
      brushId: "glow" as const,
      points: [20, 40, 80, 40, 140, 55, 200, 40],
      pressures: [0.6, 0.8, 0.9, 0.7],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 16,
      strokeColor: "#ff4488",
      devicePixelsPerUnit: 1,
      producer,
      retained,
    };

    const r1 = paintStudioDrawGlowBloom(ctx, baseParams);
    expect(r1.mode).toBe("bloom");
    expect(r1.passCount).toBe(1);
    expect(r1.cacheHit).toBe(false);
    expect(r1.surfaceBytes).toBeLessThanOrEqual(STUDIO_FX_GLOW_BLOOM_MAX_BYTES);
    expect(r1.surfaceWidth).toBeLessThanOrEqual(STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX);
    expect(r1.surfaceHeight).toBeLessThanOrEqual(STUDIO_FX_GLOW_BLOOM_MAX_EDGE_PX);
    expect(drawImages).toHaveLength(1);
    expect(fills).toHaveLength(0);

    // Same stroke & settings -> cache hit without re-blurring.
    const r2 = paintStudioDrawGlowBloom(ctx, baseParams);
    expect(r2.mode).toBe("bloom");
    expect(r2.cacheHit).toBe(true);

    // Color change -> cache invalidation & clean rebuild.
    const r3 = paintStudioDrawGlowBloom(ctx, { ...baseParams, strokeColor: "#22aaff" });
    expect(r3.mode).toBe("bloom");
    expect(r3.cacheHit).toBe(false);
  });

  it("maps blitted dimensions to exact surfaceW/scale without fractional compression and preserves tiny surfaces", () => {
    const { FakeOffscreenCanvas } = createFakeCanvasEnv();
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    const { ctx, drawImages } = createRecordingContext();
    const receipt = paintStudioDrawGlowBloom(ctx, {
      brushId: "glow",
      points: [10.3, 20.7, 73.1, 20.7, 130.9, 44.2],
      pressures: [0.6, 0.8, 0.7],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 16,
      strokeColor: "#38bdf8",
      devicePixelsPerUnit: 1,
      producer: null,
      retained: null,
    });
    expect(receipt.mode).toBe("bloom");
    const scale = 1 / receipt.downsample;
    expect(drawImages[0]!.dw).toBeCloseTo(receipt.surfaceWidth / scale, 6);
    expect(drawImages[0]!.dh).toBeCloseTo(receipt.surfaceHeight / scale, 6);

    // Tiny zoomed-out stroke (surface <= 2px on an edge) keeps non-zero alpha instead of blanking.
    const tiny = paintStudioDrawGlowBloom(ctx, {
      brushId: "glow",
      points: [0, 0, 1, 0, 2, 0],
      pressures: [0.8, 0.8, 0.8],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 1,
      strokeColor: "#38bdf8",
      devicePixelsPerUnit: 0.05,
      producer: null,
      retained: null,
      cacheKey: "tiny-zoom",
    });
    expect(tiny.mode).toBe("bloom");
    expect(tiny.surfaceWidth).toBeLessThanOrEqual(2);
  });

  it("invalidates bloom cache on interior point/pressure mutations, enforces true LRU, and zeroes detached canvases", () => {
    const { FakeOffscreenCanvas, createdCanvases } = createFakeCanvasEnv();
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    const { ctx } = createRecordingContext();
    const retained = createStudioFxLuminousRetainedPass(createStudioIncrementalFxLuminousRibbonBuilder());

    const base = {
      brushId: "glow" as const,
      points: [0, 0, 40, 0, 80, 10, 120, 0, 160, 0],
      pressures: [0.8, 0.8, 0.8, 0.8, 0.8],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 16,
      strokeColor: "#ff4488",
      devicePixelsPerUnit: 1,
      producer: null,
      retained: null,
    };

    // Interior point mutation with identical endpoints & bbox must invalidate cache.
    expect(paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "mut" }).cacheHit).toBe(false);
    expect(paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "mut" }).cacheHit).toBe(true);
    const interiorPointMoved = [0, 0, 40, 0, 80, 5, 120, 0, 160, 0];
    expect(paintStudioDrawGlowBloom(ctx, { ...base, points: interiorPointMoved, cacheKey: "mut" }).cacheHit).toBe(false);

    // Interior pressure mutation with identical points & bbox must invalidate cache.
    const interiorPressureMoved = [0.8, 0.8, 0.35, 0.8, 0.8];
    expect(paintStudioDrawGlowBloom(ctx, { ...base, points: interiorPointMoved, pressures: interiorPressureMoved, cacheKey: "mut" }).cacheHit).toBe(false);

    // Retained snapshot release zeroes its detached canvas backing store.
    const beforeRetainedCount = createdCanvases.length;
    paintStudioDrawGlowBloom(ctx, { ...base, retained, producer: createStudioIncrementalFxPressurePathBuilder() });
    expect(createdCanvases.length).toBeGreaterThan(beforeRetainedCount);
    const retainedSnap = createdCanvases.at(-1)!;
    releaseStudioFxGlowBloomRetainedCache(retained);
    expect(retainedSnap.width).toBe(0);
    expect(retainedSnap.height).toBe(0);

    // True LRU: fill 24 entries (k0..k23), touch k0, add k24 -> k1 evicted (zeroed), k0 stays hot.
    resetStudioFxGlowBloomPoolsForTest();
    const lruCreatedStart = createdCanvases.length;
    for (let i = 0; i < 24; i += 1) {
      paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: `k${i}`, strokeColor: `#${i.toString(16).padStart(2, "0")}4488` });
    }
    expect(paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "k0", strokeColor: "#004488" }).cacheHit).toBe(true);
    paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "k24", strokeColor: "#244488" });
    expect(paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "k0", strokeColor: "#004488" }).cacheHit).toBe(true);
    expect(paintStudioDrawGlowBloom(ctx, { ...base, cacheKey: "k1", strokeColor: "#014488" }).cacheHit).toBe(false);
    const zeroedCount = createdCanvases.slice(lruCreatedStart).filter((c) => c.width === 0 && c.height === 0).length;
    expect(zeroedCount).toBeGreaterThanOrEqual(2);
  });

  it("falls back cleanly to 3-4 base rings when surface budget is exceeded or Canvas2D is missing", () => {
    const { ctx, fills } = createRecordingContext();
    const noSurface = paintStudioDrawGlowBloom(ctx, {
      brushId: "soft-glow",
      points: [0, 0, 80, 0, 160, 10],
      pressures: [0.8, 0.8, 0.8],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 16,
      strokeColor: "#33ccff",
      devicePixelsPerUnit: 1,
      producer: null,
      retained: null,
    });
    expect(noSurface.mode).toBe("fallback-rings");
    expect(noSurface.passCount).toBe(4);
    expect(fills).toHaveLength(4);

    // Huge stroke exceeding 4096px edge / 16 MiB even at 4x downsample.
    const { FakeOffscreenCanvas } = createFakeCanvasEnv();
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    const overBudget = paintStudioDrawGlowBloom(ctx, {
      brushId: "glow",
      points: [0, 0, 20_000, 0, 40_000, 0],
      pressures: [0.8, 0.8, 0.8],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      minimumDiameterRatio: undefined,
      tension: 0.3,
      baseWidth: 16,
      strokeColor: "#33ccff",
      devicePixelsPerUnit: 2,
      producer: null,
      retained: null,
    });
    expect(overBudget.mode).toBe("fallback-rings");
    expect(overBudget.passCount).toBe(3);
  });
});
