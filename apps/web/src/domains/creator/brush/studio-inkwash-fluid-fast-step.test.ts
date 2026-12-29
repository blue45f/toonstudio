import { describe, expect, it } from "vitest";

import {
  createStudioLivingInkFluidReference,
  stepStudioLivingInkFluidReference,
} from "../studio-living-ink-fluid-reference";

import {
  rasterizeInkwashDisplayRgba,
  stepZeroVelocityInkwashFluid,
} from "./studio-inkwash-fluid-fast-step";

const bC = (v: number): number => (!(v > 0) ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
const cl = (v: number, l: number, h: number): number => (v < l ? l : v > h ? h : v);

function referenceRasterizeInkwashDisplayRgba(
  w: number,
  h: number,
  x0: number,
  y0: number,
  outW: number,
  outH: number,
  pig: Float32Array,
  fix: Float32Array,
  wet: Float32Array,
  paper: Readonly<{ r: number; g: number; b: number }>,
  str: number,
  sh: Readonly<{ r: number; g: number; b: number }>,
  lo: number,
  hi: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(outW * outH * 4);
  const eR = bC(paper.r * 255);
  const eG = bC(paper.g * 255);
  const eB = bC(paper.b * 255);
  const inv = 1 / Math.max(1e-8, hi - lo);
  const pR = paper.r * 255;
  const pG = paper.g * 255;
  const pB2 = paper.b * 255;
  for (let y = 0; y < outH; y += 1) {
    const sy = y0 + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < outW; x += 1) {
      const sx = x0 + x;
      if (sx < 0 || sx >= w) continue;
      const idx = sy * w + sx;
      const b = idx * 4;
      const dR = (pig[b] ?? 0) + (fix[b] ?? 0);
      const dG = (pig[b + 1] ?? 0) + (fix[b + 1] ?? 0);
      const dB = (pig[b + 2] ?? 0) + (fix[b + 2] ?? 0);
      const wt = wet[idx] ?? 0;
      const d = (y * outW + x) * 4;
      if (dR === 0 && dG === 0 && dB === 0 && wt <= lo) {
        rgba[d] = eR;
        rgba[d + 1] = eG;
        rgba[d + 2] = eB;
        continue;
      }
      const g = cl((wt - lo) * inv, 0, 1);
      const e0 = dR === 0 ? 1 : Math.exp(-dR * str);
      const e1 = dG === dR ? e0 : dG === 0 ? 1 : Math.exp(-dG * str);
      const e2 = dB === dR ? e0 : dB === dG ? e1 : dB === 0 ? 1 : Math.exp(-dB * str);
      const tR = e0 * (1 - g * sh.r);
      const tG = e1 * (1 - g * sh.g);
      const tB = e2 * (1 - g * sh.b);
      rgba[d] = bC(pR * tR);
      rgba[d + 1] = bC(pG * tG);
      rgba[d + 2] = bC(pB2 * tB);
      rgba[d + 3] = bC((1 - Math.min(tR, tG, tB)) * 255);
    }
  }
  return rgba;
}

describe("studio-inkwash-fluid-fast-step", () => {
  it("matches exact Math.exp 0..255 RGBA output bit-for-bit across dense densities, sheen, and bounds", () => {
    const count = 40_000;
    const w = 200;
    const h = count / w;
    const pig = new Float32Array(count * 4);
    const fix = new Float32Array(count * 4);
    const wet = new Float32Array(count);
    const str = 1.9;
    const paper = { r: 0.965, g: 0.956, b: 0.932 };
    const sh = { r: 0.05, g: 0.045, b: 0.04 };
    const lo = 0.08;
    const hi = 0.72;

    for (let i = 0; i < count; i += 1) {
      const b = i * 4;
      const t = i / (count - 1);
      // Cover 0..15/str, exact x=12 boundary, negative edge, and equal-channel fast paths.
      const x = i === 0 ? 0 : i === 1 ? -0.15 : i === 2 ? 12 / str : t * (15 / str);
      pig[b] = x * 0.7;
      fix[b] = x * 0.3;
      pig[b + 1] = i % 5 === 0 ? pig[b]! : x * 0.52;
      fix[b + 1] = i % 5 === 0 ? fix[b]! : x * 0.41;
      pig[b + 2] = i % 7 === 0 ? pig[b + 1]! : x * 0.25;
      fix[b + 2] = i % 7 === 0 ? fix[b + 1]! : x * 0.62;
      wet[i] = i % 11 === 0 ? 0 : (i % 100) / 99;
    }

    const got = rasterizeInkwashDisplayRgba(w, h, 0, 0, w, h, pig, fix, wet, paper, str, sh, lo, hi);
    const expected = referenceRasterizeInkwashDisplayRgba(w, h, 0, 0, w, h, pig, fix, wet, paper, str, sh, lo, hi);
    let maxDiff = 0;
    let diffCount = 0;
    for (let i = 0; i < expected.length; i += 1) {
      const diff = Math.abs(got[i]! - expected[i]!);
      if (diff !== 0) {
        diffCount += 1;
        if (diff > maxDiff) maxDiff = diff;
      }
    }
    expect({ diffCount, maxDiff }).toEqual({ diffCount: 0, maxDiff: 0 });

    // Out-of-bounds clip fallback path matches exact reference too.
    const clippedGot = rasterizeInkwashDisplayRgba(w, h, -3, -2, 24, 18, pig, fix, wet, paper, str, sh, lo, hi);
    const clippedExpected = referenceRasterizeInkwashDisplayRgba(w, h, -3, -2, 24, 18, pig, fix, wet, paper, str, sh, lo, hi);
    expect(clippedGot).toEqual(clippedExpected);
  });

  it("produces identical fluid steps across pooled st1 buffer reuse with growing and shrinking regions", () => {
    const params = {
      dt: 1 / 60,
      flow: 0.72,
      bleed: 0.56,
      dryRate: 0.18,
      chromaticSeparation: 0.5,
      vorticity: 0.18,
      capillaryCreep: 0.34,
      pressureIterations: 8,
    };
    const seed = (field: ReturnType<typeof createStudioLivingInkFluidReference>) => {
      for (let y = 10; y < 38; y += 1) {
        for (let x = 10; x < 54; x += 1) {
          const i = y * field.width + x;
          field.wet[i] = 0.7;
          const b = i * 4;
          field.pigment[b] = 0.6;
          field.pigment[b + 1] = 0.45;
          field.pigment[b + 2] = 0.35;
          field.pigment[b + 3] = 0.8;
        }
      }
    };

    const ref = createStudioLivingInkFluidReference({ width: 64, height: 48 });
    const fast = createStudioLivingInkFluidReference({ width: 64, height: 48 });
    seed(ref);
    seed(fast);

    // Exercise shrink -> grow -> shrink across pooled st1 scratch buffers before comparing full region.
    stepZeroVelocityInkwashFluid(createStudioLivingInkFluidReference({ width: 80, height: 64 }), 1, params, { x0: 4, y0: 4, x1: 72, y1: 56 });
    stepZeroVelocityInkwashFluid(createStudioLivingInkFluidReference({ width: 32, height: 24 }), 1, params, { x0: 2, y0: 2, x1: 20, y1: 18 });

    for (let s = 0; s < 4; s += 1) {
      stepStudioLivingInkFluidReference(ref, params);
    }
    stepZeroVelocityInkwashFluid(fast, 4, params);

    let maxWet = 0;
    let maxPig = 0;
    for (let i = 0; i < ref.wet.length; i += 1) {
      maxWet = Math.max(maxWet, Math.abs(ref.wet[i]! - fast.wet[i]!));
    }
    for (let i = 0; i < ref.pigment.length; i += 1) {
      maxPig = Math.max(maxPig, Math.abs(ref.pigment[i]! - fast.pigment[i]!));
    }
    expect(maxWet).toBeLessThan(1e-5);
    expect(maxPig).toBeLessThan(1e-5);
  });
});
