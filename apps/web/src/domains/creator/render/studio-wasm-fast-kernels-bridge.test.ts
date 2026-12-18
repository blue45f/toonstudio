import { afterEach, describe, expect, it } from "vitest";
import {
  LUMINOUS_QUAD_FLOATS,
  LUMINOUS_ROUND_CAP_FLOATS,
  LUMINOUS_ROUND_STEPS,
  OIL_WIDTH_BUCKETS,
  fastEmitLuminousRoundCap,
  fastExtrudeLuminousSections,
  fastMediaDabModulateBatch,
  fastOilBandRunsI8,
  getStudioWasmFastKernelMode,
  installStudioWasmFastKernels,
} from "./studio-wasm-fast-kernels-bridge";

afterEach(() => {
  installStudioWasmFastKernels(null);
});

describe("studio-wasm-fast-kernels-bridge", () => {
  it("falls back cleanly to deterministic TS when WASM is not installed", () => {
    expect(getStudioWasmFastKernelMode()).toBe("ts-fallback");

    const sections = new Float32Array([
      0, 0, 5, 10, 0, 5,
      3, 3, 5, 3, 3, 5, // degenerate, skipped
    ]);
    const outQuads = new Float32Array(2 * LUMINOUS_QUAD_FLOATS);
    const emitted = fastExtrudeLuminousSections(sections, 2, outQuads);
    expect(emitted).toBe(1);

    // Verify CCW positive signed area
    let sum = 0;
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      sum += outQuads[i * 2]! * outQuads[j * 2 + 1]! - outQuads[j * 2]! * outQuads[i * 2 + 1]!;
    }
    expect(sum).toBeGreaterThan(0);

    const cap = new Float32Array(LUMINOUS_ROUND_CAP_FLOATS);
    const verts = fastEmitLuminousRoundCap(10, 20, 4, cap);
    expect(verts).toBe(LUMINOUS_ROUND_STEPS);
    expect(cap[0]).toBeCloseTo(14, 3);
    expect(cap[1]).toBeCloseTo(20, 3);
  });

  it("matches Schmitt-trigger oil bristle banding and liftoff reset", () => {
    const loads = new Float32Array([0.02, 0.30, 0.32, 0.45, 0.01, 0.31]);
    const widths = new Float32Array([1.0, 5.0, 9.0, 40.0, 3.0, 2.0]);
    const bands = new Int8Array(6);
    const buckets = new Int8Array(6);
    const active = fastOilBandRunsI8(loads, widths, 6, 4, 0.08, 0.15, bands, buckets);
    expect(active).toBe(4);
    expect(bands[0]).toBe(-1);
    expect(buckets[0]).toBe(-1);
    expect(buckets[3]).toBe(OIL_WIDTH_BUCKETS - 1);
    expect(bands[4]).toBe(-1);
    expect(bands[1]).toBe(bands[2]);
  });

  it("evaluates all 6 WGSL-parity procedural media dab modes distinctly", () => {
    const inputs = new Float32Array([14.5, 22.25, 0.35, 0.42, 1.2]);
    const sigs: [number, number][] = [];
    for (let mode = 1; mode <= 6; mode += 1) {
      const out = new Float32Array(2);
      const count = fastMediaDabModulateBatch(
        mode,
        0x1234_5678,
        0.48,
        9.0,
        0.7,
        0.65,
        0.8,
        0.4,
        inputs,
        1,
        out,
      );
      expect(count).toBe(1);
      expect(Number.isFinite(out[0])).toBe(true);
      expect(Number.isFinite(out[1])).toBe(true);
      sigs.push([out[0]!, out[1]!]);
    }
    let distinct = 0;
    for (let i = 0; i < sigs.length; i += 1) {
      for (let j = i + 1; j < sigs.length; j += 1) {
        if (Math.abs(sigs[i]![0] - sigs[j]![0]) > 1e-3 || Math.abs(sigs[i]![1] - sigs[j]![1]) > 1e-3) {
          distinct += 1;
        }
      }
    }
    expect(distinct).toBeGreaterThanOrEqual(12);
  });

  it("switches to WASM mode when exports are installed", () => {
    installStudioWasmFastKernels({ memory: new WebAssembly.Memory({ initial: 1 }) }, "wasm-simd128");
    expect(getStudioWasmFastKernelMode()).toBe("wasm-simd128");
  });
});
