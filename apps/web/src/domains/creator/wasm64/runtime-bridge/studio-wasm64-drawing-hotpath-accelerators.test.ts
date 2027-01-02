import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { planStudioFxLuminousRibbonPass } from "../../brush/studio-fx-brush-luminous-geometry";
import { planStudioFxBrushPressurePath } from "../../brush/studio-fx-brush-pressure-path";
import { planFixedAnchorBristleLanesFast } from "../../brush/studio-oil-ribbon-fixed-anchor";
import { STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1 } from "../../brush/material-pressure-model";
import {
  notifyFastKernelsRawExportsDisposed,
  setCachedFastKernelsExtRuntimeSlot,
} from "./wasm64-cached-runtime-slots";
import {
  tryWasmLuminousBodyPolygon,
  tryWasmLuminousExtrudeSections,
  tryWasmLuminousExtrudeSectionsFlat,
  tryWasmLuminousRoundCap,
  tryWasmKm16PigmentMix,
  tryWasmKm16PigmentMixBatch,
  tryWasmMediaDabModulation,
  tryWasmMediaDabModulationBatch,
  tryWasmOilBandRuns,
  tryWasmOilBandRunsInto,
} from "./studio-wasm64-drawing-hotpath-accelerators";
import { mixPigmentsKubelkaMunkFast, mixPigmentsKubelkaMunkFastBatch } from "../../brush/baked-tile-cache/real-media-tip-atlas";
import {
  compositeRgbaPixelInto,
  compositeTileSubRectInto,
} from "../../brush/baked-tile-cache/layer-stroke-bitmap-baker";
import {
  evaluateStudioWebGpuMediaDabModulation,
  resolveStudioWebGpuMediaDabSpec,
} from "../../render/studio-webgpu-media-dab-wgsl";
import {
  createFastKernelsExtFromBytes,
  type FastKernelsExtRuntime,
} from "./wasm64-fast-kernels-ext-loader";

const REPO_ROOT = path.resolve(process.cwd());
const FAST32_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels.wasm");

function quantize(value: number): number {
  const result = Math.round(value * 10_000) / 10_000;
  return Object.is(result, -0) ? 0 : result;
}

function sameWinding(points: number[]): number[] {
  let area = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    area += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
  }
  if (area >= 0) return points;
  const reversed: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) reversed.push(points[i]!, points[i + 1]!);
  return reversed;
}

function jsBodyPolygon(fromX: number, fromY: number, fromRadius: number, toX: number, toY: number, toRadius: number): number[] {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const length = Math.hypot(dx, dy);
  const normalX = -dy / length;
  const normalY = dx / length;
  return sameWinding([
    quantize(fromX + normalX * fromRadius),
    quantize(fromY + normalY * fromRadius),
    quantize(toX + normalX * toRadius),
    quantize(toY + normalY * toRadius),
    quantize(toX - normalX * toRadius),
    quantize(toY - normalY * toRadius),
    quantize(fromX - normalX * fromRadius),
    quantize(fromY - normalY * fromRadius),
  ]);
}

function jsRoundCap(cx: number, cy: number, radius: number): number[] {
  const points: number[] = [];
  for (let step = 0; step < 24; step += 1) {
    const angle = Math.PI * 2 * step / 24;
    points.push(quantize(cx + Math.cos(angle) * radius), quantize(cy + Math.sin(angle) * radius));
  }
  return sameWinding(points);
}

function jsOilBands(loads: Float32Array, widths: Float32Array, loadBands: number, dryLiftoff: number, hysteresis: number) {
  const bands = new Int8Array(loads.length);
  const buckets = new Int8Array(loads.length);
  let held = -1;
  for (let i = 0; i < loads.length; i += 1) {
    const norm = loads[i]! / 0.62;
    if (norm < dryLiftoff) {
      held = -1;
      bands[i] = -1;
      buckets[i] = -1;
      continue;
    }
    const sc = norm * loadBands;
    const raw = Math.min(loadBands - 1, Math.floor(sc));
    const band = held < 0 || (raw > held && sc >= held + 1 + hysteresis) || (raw < held && sc <= held - hysteresis) ? raw : held;
    held = band;
    bands[i] = band;
    buckets[i] = Math.min(7, Math.floor(widths[i]! / 4));
  }
  return { bands, buckets };
}

describe("drawing hot-path WASM accelerators", () => {
  let runtime: FastKernelsExtRuntime;

  beforeAll(async () => {
    const bytes = new Uint8Array(readFileSync(FAST32_PATH));
    runtime = await createFastKernelsExtFromBytes(bytes, { expectMemory64: false });
  });

  afterEach(() => {
    setCachedFastKernelsExtRuntimeSlot(null);
  });

  it("matches TypeScript luminous body and round-cap geometry after quantization", () => {
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const body = tryWasmLuminousBodyPolygon(0, 0, 5, 10, 0, 5);
    const cap = tryWasmLuminousRoundCap(10, 20, 4);
    expect(body).not.toBeNull();
    expect(cap).not.toBeNull();
    const expectedBody = jsBodyPolygon(0, 0, 5, 10, 0, 5);
    const expectedCap = jsRoundCap(10, 20, 4);
    for (let i = 0; i < expectedBody.length; i += 1) {
      expect(Math.abs(body![i]! - expectedBody[i]!)).toBeLessThanOrEqual(0.0001);
    }
    for (let i = 0; i < expectedCap.length; i += 1) {
      expect(Math.abs(cap![i]! - expectedCap[i]!)).toBeLessThanOrEqual(0.0001);
    }
  });

  it("matches TypeScript oil hysteresis bands and width buckets", () => {
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const loads = new Float32Array([0.02, 0.30, 0.32, 0.45, 0.01, 0.31]);
    const widths = new Float32Array([1, 5, 9, 40, 3, 2]);
    const wasm = tryWasmOilBandRuns(loads, widths, 4, 0.08, 0.15);
    const js = jsOilBands(loads, widths, 4, 0.08, 0.15);
    expect(wasm).not.toBeNull();
    expect([...wasm!.bands]).toEqual([...js.bands]);
    expect([...wasm!.buckets]).toEqual([...js.buckets]);

    const bandsOut = new Int8Array(16);
    const bucketsOut = new Int8Array(16);
    expect(tryWasmOilBandRunsInto(loads, widths, loads.length, 4, 0.08, 0.15, bandsOut, bucketsOut)).toBe(true);
    expect([...bandsOut.subarray(0, loads.length)]).toEqual([...js.bands]);
    expect([...bucketsOut.subarray(0, loads.length)]).toEqual([...js.buckets]);
  });

  it("keeps luminous ribbon planning and oil lane planning on the WASM path without changing output shape", () => {
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const pressure = planStudioFxBrushPressurePath({
      brushId: "glow",
      points: [10, 20, 70, 20, 110, 48],
      pressures: [0.4, 0.8, 0.55],
      pressureModel: STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
      tension: 0.3,
    });
    const plan = planStudioFxLuminousRibbonPass({
      brushId: "glow",
      pressurePath: pressure,
      baseWidth: 18,
      passWidthScale: 2.7,
      passOpacity: 0.24,
      luminousCore: false,
    });
    expect(plan.polygons.length).toBeGreaterThan(2);
    expect(plan.polygons.some((polygon) => polygon.role === "start-cap")).toBe(true);

    const lanes = planFixedAnchorBristleLanesFast(
      [[{ points: [0, 0, 8, 0], load: 0.3, width: 5, bristleIndex: 0, runIndex: 0 }]],
      {
        loadBands: 4,
        dryLiftoff: 0.08,
        hysteresis: 0.15,
        quantize,
        quantizedPathOf: (run) => ({ points: run.points }),
        bandDepositOpacity: (band) => (band + 1) / 4,
      },
    );
    expect(lanes).toHaveLength(1);
    expect(lanes[0]!.runs).toHaveLength(1);
  });

  it("measures luminous body extrusion against the TypeScript fallback", () => {
    const samples = 2_000;
    const jsStart = performance.now();
    for (let i = 0; i < samples; i += 1) jsBodyPolygon(0, i * 0.01, 5, 10, i * 0.01, 4);
    const jsMs = performance.now() - jsStart;

    setCachedFastKernelsExtRuntimeSlot(runtime);
    const batched = new Float32Array(samples * 6);
    for (let i = 0; i < samples; i += 1) {
      batched.set([0, i * 0.01, 5, 10, i * 0.01, 4], i * 6);
    }
    const wasmStart = performance.now();
    const bodies = tryWasmLuminousExtrudeSections(batched);
    const wasmMs = performance.now() - wasmStart;
    expect(bodies).toHaveLength(samples);
    console.log(`[BENCH][luminous-body-${samples}] wasm=${wasmMs.toFixed(3)}ms js=${jsMs.toFixed(3)}ms`);
    expect(wasmMs).toBeGreaterThan(0);
    expect(jsMs).toBeGreaterThan(0);
  });

  it("matches boxed extrude output bit-for-bit in the flat buffer accelerator without aliasing", () => {
    const sectionsA = new Float32Array(64 * 6);
    const sectionsB = new Float32Array(64 * 6);
    for (let i = 0; i < 64; i += 1) {
      sectionsA.set([i * 1.5, i * -0.7, 3 + (i % 7), i * 1.5 + 12, i * 0.4, 2 + (i % 5)], i * 6);
      sectionsB.set([i * -2, i * 3.1, 8, i * -2 + 4, i * 3.1 + 9, 6], i * 6);
    }
    const flatOut = new Float32Array(64 * 8);

    // Unready runtime returns 0 without mutating caller buffer.
    setCachedFastKernelsExtRuntimeSlot(null);
    flatOut.fill(77);
    expect(tryWasmLuminousExtrudeSectionsFlat(sectionsA, flatOut)).toBe(0);
    expect(flatOut[0]).toBe(77);

    setCachedFastKernelsExtRuntimeSlot(runtime);
    expect(tryWasmLuminousExtrudeSectionsFlat(new Float32Array(5), flatOut)).toBe(0);
    expect(tryWasmLuminousExtrudeSectionsFlat(sectionsA, new Float32Array(64 * 8 - 1))).toBe(0);

    const boxedA = tryWasmLuminousExtrudeSections(sectionsA);
    expect(boxedA).not.toBeNull();
    expect(tryWasmLuminousExtrudeSectionsFlat(sectionsA, flatOut)).toBe(64);
    for (let i = 0; i < 64; i += 1) {
      for (let k = 0; k < 8; k += 1) {
        expect(Object.is(flatOut[i * 8 + k], boxedA![i]![k])).toBe(true);
      }
    }

    const boxedB = tryWasmLuminousExtrudeSections(sectionsB);
    expect(boxedB).not.toBeNull();
    expect(tryWasmLuminousExtrudeSectionsFlat(sectionsB, flatOut)).toBe(64);
    for (let i = 0; i < 64; i += 1) {
      for (let k = 0; k < 8; k += 1) {
        expect(Object.is(flatOut[i * 8 + k], boxedB![i]![k])).toBe(true);
      }
    }
  });

  it("measures oil band assignment against the TypeScript fallback", () => {
    const loads = new Float32Array(2_000);
    const widths = new Float32Array(2_000);
    for (let i = 0; i < loads.length; i += 1) {
      loads[i] = (i % 17) * 0.03;
      widths[i] = 1 + (i % 11);
    }
    const jsStart = performance.now();
    jsOilBands(loads, widths, 4, 0.08, 0.15);
    const jsMs = performance.now() - jsStart;
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const wasmStart = performance.now();
    const wasm = tryWasmOilBandRuns(loads, widths, 4, 0.08, 0.15);
    const wasmMs = performance.now() - wasmStart;
    expect(wasm).not.toBeNull();
    console.log(`[BENCH][oil-bands-2000] wasm=${wasmMs.toFixed(3)}ms js=${jsMs.toFixed(3)}ms`);
    expect(wasmMs).toBeGreaterThan(0);
    expect(jsMs).toBeGreaterThan(0);
  });

  it("matches TypeScript media dab modulation across all six families", () => {
    const ids = ["watercolor", "oil", "crayon", "pencil", "marker", "airbrush"] as const;
    const samples = [
      [0.35, 0.42, 14.5, 22.25, 0.55, 0.4, 101],
      [-0.2, 0.1, 3.7, 8.6, 0.8, 1.1, 7],
    ] as const;
    for (const id of ids) {
      const spec = resolveStudioWebGpuMediaDabSpec(id)!;
      for (const [localX, localY, docX, docY, pressure, angle, seed] of samples) {
        setCachedFastKernelsExtRuntimeSlot(null);
        const js = evaluateStudioWebGpuMediaDabModulation(spec, localX, localY, docX, docY, pressure, angle, seed);
        setCachedFastKernelsExtRuntimeSlot(runtime);
        const wasm = tryWasmMediaDabModulation(
          spec.shaderModeCode,
          seed,
          spec.paperToothThreshold,
          spec.bristleRakeCount,
          spec.wetEdgeStrength,
          spec.reliefLightingStrength,
          pressure,
          docX,
          docY,
          localX,
          localY,
          angle,
        );
        expect(wasm).not.toBeNull();
        expect(Math.abs(wasm!.coverageScale - js.coverageScale)).toBeLessThan(2e-4);
        expect(Math.abs(wasm!.tintScale - js.tintScale)).toBeLessThan(2e-4);
      }
    }
  });

  it("measures media dab modulation against the TypeScript fallback", () => {
    const spec = resolveStudioWebGpuMediaDabSpec("oil")!;
    const samples = 2_000;
    setCachedFastKernelsExtRuntimeSlot(null);
    const jsStart = performance.now();
    for (let i = 0; i < samples; i += 1) {
      evaluateStudioWebGpuMediaDabModulation(spec, 0.2, -0.1, i * 0.3, i * 0.2, 0.6, 0.4, 101);
    }
    const jsMs = performance.now() - jsStart;
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const inputs = new Float32Array(samples * 5);
    for (let i = 0; i < samples; i += 1) inputs.set([i * 0.3, i * 0.2, 0.2, -0.1, 0.4], i * 5);
    const wasmStart = performance.now();
    const batched = tryWasmMediaDabModulationBatch(
      spec.shaderModeCode, 101, spec.paperToothThreshold, spec.bristleRakeCount,
      spec.wetEdgeStrength, spec.reliefLightingStrength, 0.6, inputs,
    );
    const wasmMs = performance.now() - wasmStart;
    expect(batched).toHaveLength(samples * 2);
    console.log(`[BENCH][media-dab-${samples}] wasm=${wasmMs.toFixed(3)}ms js=${jsMs.toFixed(3)}ms`);
    expect(wasmMs).toBeGreaterThan(0);
    expect(jsMs).toBeGreaterThan(0);
  });

  it.each([32, 64] as const)("matches TypeScript 16-band Kubelka-Munk pigment mixing on wasm%d", async (bits) => {
    const wasmRuntime = bits === 32 ? runtime : await createFastKernelsExtFromBytes(
      new Uint8Array(readFileSync(FAST32_PATH.replace(/\.wasm$/u, "-memory64.wasm"))),
      { expectMemory64: true },
    );
    const samples = [
      [24, 92, 224, 244, 214, 34, 0.5],
      [12, 18, 40, 220, 40, 36, 0.25],
      [250, 250, 248, 8, 10, 12, 0.8],
      [80, 80, 80, 80, 80, 80, 0.4],
      [0, 0, 0, 255, 255, 255, 0],
      [0, 0, 0, 255, 255, 255, 1],
    ] as const;
    for (const [r1, g1, b1, r2, g2, b2, ratio] of samples) {
      setCachedFastKernelsExtRuntimeSlot(null);
      const js: [number, number, number] = [0, 0, 0];
      mixPigmentsKubelkaMunkFast(r1, g1, b1, r2, g2, b2, ratio, js);
      setCachedFastKernelsExtRuntimeSlot(wasmRuntime);
      const wasm = tryWasmKm16PigmentMix(r1, g1, b1, r2, g2, b2, ratio);
      expect(wasm).not.toBeNull();
      expect(wasm).toEqual(js);
    }
    const inputs = new Float64Array(samples.length * 7);
    const batched = new Float64Array(samples.length * 3);
    samples.forEach((sample, index) => { inputs.set(sample, index * 7); });
    setCachedFastKernelsExtRuntimeSlot(wasmRuntime);
    mixPigmentsKubelkaMunkFastBatch(inputs, batched);
    samples.forEach((sample, index) => {
      const js: [number, number, number] = [0, 0, 0];
      mixPigmentsKubelkaMunkFast(sample[0], sample[1], sample[2], sample[3], sample[4], sample[5], sample[6], js);
      expect([batched[index * 3], batched[index * 3 + 1], batched[index * 3 + 2]]).toEqual(js);
    });
  });

  it("keeps Kubelka-Munk tile composite pixels identical to the per-pixel path", () => {
    const dstA = new Uint8ClampedArray(256 * 256 * 4);
    const dstB = new Uint8ClampedArray(256 * 256 * 4);
    const src = new Uint8ClampedArray(256 * 256 * 4);
    for (let i = 0; i < 64; i += 1) {
      const off = i * 4;
      dstA[off] = 40 + i; dstA[off + 1] = 80; dstA[off + 2] = 160; dstA[off + 3] = 255;
      dstB[off] = 40 + i; dstB[off + 1] = 80; dstB[off + 2] = 160; dstB[off + 3] = 255;
      src[off] = 220; src[off + 1] = 180 - i; src[off + 2] = 30; src[off + 3] = 90 + (i % 80);
    }
    const options = { mode: "kubelka-munk" as const, opacity: 0.9, wetMixStrength: 0.85 };
    compositeTileSubRectInto(dstA, src, { minX: 0, minY: 0, maxX: 8, maxY: 8 }, options);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const off = (y * 256 + x) * 4;
        compositeRgbaPixelInto(dstB, off, src[off] ?? 0, src[off + 1] ?? 0, src[off + 2] ?? 0, src[off + 3] ?? 0, options);
      }
    }
    for (let y = 0; y < 8; y += 1) {
      const start = y * 256 * 4;
      expect(Array.from(dstA.subarray(start, start + 32))).toEqual(Array.from(dstB.subarray(start, start + 32)));
    }
  });

  it("measures 16-band Kubelka-Munk mixing against the TypeScript fallback", () => {
    const samples = 2_000;
    const inputs = new Float64Array(samples * 7);
    for (let i = 0; i < samples; i += 1) {
      inputs.set([24 + (i % 40), 92, 224, 244, 214 - (i % 30), 34, 0.15 + (i % 70) / 100], i * 7);
    }
    setCachedFastKernelsExtRuntimeSlot(null);
    const jsStart = performance.now();
    const scratch: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < samples; i += 1) {
      const base = i * 7;
      mixPigmentsKubelkaMunkFast(
        inputs[base]!, inputs[base + 1]!, inputs[base + 2]!,
        inputs[base + 3]!, inputs[base + 4]!, inputs[base + 5]!,
        inputs[base + 6]!, scratch,
      );
    }
    const jsMs = performance.now() - jsStart;
    setCachedFastKernelsExtRuntimeSlot(runtime);
    const wasmStart = performance.now();
    const batched = tryWasmKm16PigmentMixBatch(inputs);
    const wasmMs = performance.now() - wasmStart;
    expect(batched).toHaveLength(samples * 3);
    console.log(`[BENCH][km16-mix-${samples}] wasm=${wasmMs.toFixed(3)}ms js=${jsMs.toFixed(3)}ms`);
    expect(wasmMs).toBeGreaterThan(0);
    expect(jsMs).toBeGreaterThan(0);
  });

  it("handles high-bit signed i32 pointers unsigned and frees scratch slots on dispose", async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const allocReturns = [-2147483648, -2147483616];
    let allocCall = 0;
    const wasmFree = vi.fn();
    const extrude = vi.fn(() => 0);
    const raw = {
      memory,
      wasm_alloc: () => allocReturns[allocCall++] ?? 0,
      wasm_free: wasmFree,
      wasm_fast_luminous_extrude_section_f32: extrude,
    };
    const mockRuntime = {
      backend: "wasm32",
      addressBits: 32,
      memory64Active: false,
      getRawExports: () => raw,
      dispose: () => notifyFastKernelsRawExportsDisposed(raw),
    } as unknown as FastKernelsExtRuntime;

    setCachedFastKernelsExtRuntimeSlot(mockRuntime);
    // Returns null because extrude returns 0, but pointers must be normalized via >>> 0.
    expect(tryWasmLuminousBodyPolygon(0, 0, 5, 10, 0, 5)).toBeNull();
    expect(extrude).toHaveBeenCalledWith(0x8000_0000, 1, 0x8000_0020);
    mockRuntime.dispose();
    expect(wasmFree).toHaveBeenCalledWith(0x8000_0000, 24);
    expect(wasmFree).toHaveBeenCalledWith(0x8000_0020, 32);

    // Also verify real FastKernelsExtRuntime.dispose() frees drawing-hotpath scratch slots.
    const freedSizes: number[] = [];
    const origInstantiate = WebAssembly.instantiate;
    const instSpy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (bytes: BufferSource, imports?: WebAssembly.Imports) => {
      const result = await origInstantiate(bytes, imports);
      const origFree = result.instance.exports.wasm_free as (ptr: number, len: number) => void;
      const wrappedExports = {
        ...result.instance.exports,
        wasm_free: (ptr: number, len: number) => {
          freedSizes.push(len);
          origFree(ptr, len);
        },
      };
      return { module: result.module, instance: { exports: wrappedExports } as WebAssembly.Instance };
    }) as unknown as typeof WebAssembly.instantiate);
    try {
      const realRt = await createFastKernelsExtFromBytes(new Uint8Array(readFileSync(FAST32_PATH)), { expectMemory64: false });
      setCachedFastKernelsExtRuntimeSlot(realRt);
      expect(tryWasmLuminousBodyPolygon(0, 0, 5, 10, 0, 5)).not.toBeNull();
      realRt.dispose();
      expect(freedSizes).toEqual(expect.arrayContaining([24, 32]));
    } finally {
      instSpy.mockRestore();
    }
  });

  it("ensureScratch 확장 할당 실패 시 dispose 알림에서 이중 해제가 0건이다", () => {
    let allocCount = 0;
    const freeCounts = new Map<string, number>();
    const raw = {
      memory: new WebAssembly.Memory({ initial: 1 }),
      wasm_alloc: () => {
        allocCount += 1;
        if (allocCount >= 3) return 0;
        return 0x100 + allocCount * 0x40;
      },
      wasm_free: (ptr: number, len: number) => {
        const key = `${ptr}:${len}`;
        freeCounts.set(key, (freeCounts.get(key) ?? 0) + 1);
      },
      wasm_fast_luminous_extrude_section_f32: () => 0,
    };
    const mockRuntime = {
      backend: "wasm32",
      addressBits: 32,
      memory64Active: false,
      getRawExports: () => raw,
      dispose: () => notifyFastKernelsRawExportsDisposed(raw),
    } as unknown as FastKernelsExtRuntime;

    setCachedFastKernelsExtRuntimeSlot(mockRuntime);
    expect(tryWasmLuminousBodyPolygon(0, 0, 5, 10, 0, 5)).toBeNull();
    expect(allocCount).toBe(2);
    // 2개 슬롯 할당 후 더 큰 요청(4 sections)으로 free 후 realloc 실패 유도
    expect(tryWasmLuminousExtrudeSections(new Float32Array(24))).toBeNull();
    expect(allocCount).toBeGreaterThanOrEqual(3);
    mockRuntime.dispose();
    expect(freeCounts.size).toBe(2);
    for (const [key, count] of freeCounts) {
      expect(count, `double-free on ${key}`).toBe(1);
    }
  });
});
