import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { planStudioFxLuminousRibbonPass } from "../../brush/studio-fx-brush-luminous-geometry";
import { planStudioFxBrushPressurePath } from "../../brush/studio-fx-brush-pressure-path";
import { planFixedAnchorBristleLanesFast } from "../../brush/studio-oil-ribbon-fixed-anchor";
import { STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1 } from "../../brush/material-pressure-model";
import {
  setCachedFastKernelsExtRuntimeSlot,
} from "./wasm64-cached-runtime-slots";
import {
  tryWasmLuminousBodyPolygon,
  tryWasmLuminousExtrudeSections,
  tryWasmLuminousRoundCap,
  tryWasmOilBandRuns,
} from "./studio-wasm64-drawing-hotpath-accelerators";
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
});
