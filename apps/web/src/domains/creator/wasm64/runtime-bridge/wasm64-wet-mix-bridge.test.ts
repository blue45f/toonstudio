import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { mixKm7SpectralSrgb8Into } from "../../render/studio-webgpu-km7-spectral-core";
import { applyWetMixDab, sampleWetMixDabAverage } from "../../brush/studio-wet-mix";
import {
  studioFluidPaintRgbToRyb,
  studioFluidPaintRybToRgb,
} from "../../brush/studio-fluid-paint-reference";
import {
  loadWetMixWasmRuntime,
  setCachedWetMixWasmRuntimeForTests,
  tryCreateWetMixWasmSession,
  type WetMixWasmMixModel,
  type WetMixWasmRuntime,
} from "./wasm64-wet-mix-bridge";

const WASM32_PATH = resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-wet-mix.wasm");
const WASM64_PATH = resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-wet-mix-memory64.wasm");

async function loadLocalRuntime(filePath: string, memory64Active: boolean): Promise<WetMixWasmRuntime> {
  const bytes = readFileSync(filePath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports as Record<string, unknown>;
  return {
    backend: memory64Active ? "wasm64" : "wasm32",
    memory64Active,
    getRawExports: () => exportsObj,
    dispose: () => undefined,
  };
}

function runJsReference(
  initial: Uint8ClampedArray,
  w: number,
  h: number,
  dabs: readonly { x: number; y: number; size: number; strength: number }[],
  opts: {
    radiusPx: number;
    hardness: number;
    strength: number;
    wetness: number;
    pickup: number;
    paint: [number, number, number];
    mixModel: WetMixWasmMixModel;
  },
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(initial);
  let hasWell = false;
  let wellR = 0;
  let wellG = 0;
  let wellB = 0;
  const scratch = new Float64Array(3);
  const paintRyb = opts.mixModel === "ryb"
    ? studioFluidPaintRgbToRyb(opts.paint[0] / 255, opts.paint[1] / 255, opts.paint[2] / 255)
    : null;
  const paintBack = paintRyb ? studioFluidPaintRybToRgb(paintRyb[0], paintRyb[1], paintRyb[2]) : null;

  for (const dab of dabs) {
    const r = Math.max(1, opts.radiusPx * dab.size);
    const sampled = sampleWetMixDabAverage(out, w, h, { x: dab.x, y: dab.y }, r, opts.hardness);
    if (sampled) {
      if (!hasWell) {
        wellR = sampled.r;
        wellG = sampled.g;
        wellB = sampled.b;
        hasWell = true;
      } else {
        wellR += (sampled.r - wellR) * opts.pickup;
        wellG += (sampled.g - wellG) * opts.pickup;
        wellB += (sampled.b - wellB) * opts.pickup;
      }
    }
    let depR = opts.paint[0];
    let depG = opts.paint[1];
    let depB = opts.paint[2];
    if (hasWell) {
      if (opts.mixModel === "km7") {
        mixKm7SpectralSrgb8Into(depR, depG, depB, wellR, wellG, wellB, opts.wetness, scratch);
        depR = scratch[0]!;
        depG = scratch[1]!;
        depB = scratch[2]!;
      } else if (opts.mixModel === "ryb" && paintRyb && paintBack) {
        const keep = 1 - opts.wetness;
        const wellRyb = studioFluidPaintRgbToRyb(wellR / 255, wellG / 255, wellB / 255);
        const mixed = studioFluidPaintRybToRgb(
          paintRyb[0] * keep + wellRyb[0] * opts.wetness,
          paintRyb[1] * keep + wellRyb[1] * opts.wetness,
          paintRyb[2] * keep + wellRyb[2] * opts.wetness,
        );
        const wellBack = studioFluidPaintRybToRgb(wellRyb[0], wellRyb[1], wellRyb[2]);
        depR = depR * keep + wellR * opts.wetness + (mixed[0] - (paintBack[0] * keep + wellBack[0] * opts.wetness)) * 255;
        depG = depG * keep + wellG * opts.wetness + (mixed[1] - (paintBack[1] * keep + wellBack[1] * opts.wetness)) * 255;
        depB = depB * keep + wellB * opts.wetness + (mixed[2] - (paintBack[2] * keep + wellBack[2] * opts.wetness)) * 255;
      } else {
        depR += (wellR - depR) * opts.wetness;
        depG += (wellG - depG) * opts.wetness;
        depB += (wellB - depB) * opts.wetness;
      }
    }
    applyWetMixDab(
      out,
      w,
      h,
      { x: dab.x, y: dab.y },
      { r: depR, g: depG, b: depB },
      r,
      opts.hardness,
      opts.strength * dab.strength,
    );
  }
  return out;
}

describe("wasm64-wet-mix-bridge", () => {
  afterEach(() => {
    setCachedWetMixWasmRuntimeForTests(null);
  });

  it("미준비 시 null을 반환하고 세션 생성 후 이중 destroy를 안전하게 무시한다", async () => {
    expect(tryCreateWetMixWasmSession(64, 64)).toBeNull();
    const rt = await loadLocalRuntime(WASM32_PATH, false);
    const session = tryCreateWetMixWasmSession(64, 64, "single-roi", rt);
    expect(session).not.toBeNull();
    expect(session!.readDirtyRgba()).toEqual({ x: 0, y: 0, width: 0, height: 0, rgba: null });
    session!.destroy();
    session!.destroy();
    expect(session!.isDisposed()).toBe(true);
    expect(() => session!.readState()).toThrow(/폐기된/);
    expect(() => tryCreateWetMixWasmSession(0x1_0000_0001, 64, "single-roi", rt)).toThrow(RangeError);
    expect(() => tryCreateWetMixWasmSession(64, 0x1_0000_0001, "sparse-tiles", rt)).toThrow(RangeError);
    expect(() => tryCreateWetMixWasmSession(4097, 4096, "single-roi", rt)).toThrow(RangeError);
    expect(() => tryCreateWetMixWasmSession(65537, 256, "sparse-tiles", rt)).toThrow(RangeError);
  });

  it("loadWetMixWasmRuntime은 ABI 버전 불일치를 예외로 거부하고 캐시 해제 시 활성 세션을 정리한다", async () => {
    const bytes = readFileSync(WASM32_PATH);
    const badFetch = async () => new Response(bytes, { headers: { "content-type": "application/wasm" } });
    const loaded = await loadWetMixWasmRuntime({ wasm32Url: "https://example.invalid/wm.wasm", preferMemory64: false, fetchImpl: badFetch });
    expect(loaded).not.toBeNull();
    const s = tryCreateWetMixWasmSession(32, 32, "single-roi")!;
    setCachedWetMixWasmRuntimeForTests(null);
    expect(s.isDisposed()).toBe(true);

    const origInstantiate = WebAssembly.instantiate;
    const origStreaming = WebAssembly.instantiateStreaming;
    try {
      WebAssembly.instantiateStreaming = undefined as unknown as typeof WebAssembly.instantiateStreaming;
      WebAssembly.instantiate = (async () => {
        const res = await origInstantiate(bytes, {});
        const fakeExports = { ...res.instance.exports, wasm_wet_mix_abi_version: () => 99 };
        return { instance: { exports: fakeExports } as WebAssembly.Instance, module: res.module };
      }) as unknown as typeof WebAssembly.instantiate;
      await expect(
        loadWetMixWasmRuntime({ wasm32Url: "https://example.invalid/bad.wasm", preferMemory64: false, fetchImpl: badFetch }),
      ).rejects.toThrow(/ABI 버전 불일치/);
    } finally {
      WebAssembly.instantiate = origInstantiate;
      WebAssembly.instantiateStreaming = origStreaming;
    }
  });

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: lerp·km7·ryb 모든 혼색 모드에서 JS 참조 대비 maxLsb <= 1 및 더티 스킵 일치", async ({ path, memory64 }) => {
    const rt = await loadLocalRuntime(path, memory64);
    const w = 64;
    const h = 64;
    const bg = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        bg[i] = x < 32 ? 20 : 230;
        bg[i + 1] = y < 32 ? 80 : 200;
        bg[i + 2] = x < 32 ? 210 : 40;
        bg[i + 3] = 255;
      }
    }
    const dabs = [
      { x: 24, y: 24, size: 1, strength: 1 },
      { x: 30, y: 28, size: 1, strength: 1 },
      { x: 36, y: 32, size: 0.9, strength: 0.9 },
    ];
    for (const mixModel of ["lerp", "km7", "ryb"] as const) {
      const expected = runJsReference(bg, w, h, dabs, {
        radiusPx: 12,
        hardness: 0.5,
        strength: 0.7,
        wetness: 0.55,
        pickup: 0.45,
        paint: [220, 40, 30],
        mixModel,
      });
      const session = tryCreateWetMixWasmSession(w, h, "single-roi", rt)!;
      try {
        session.uploadTile(0, 0, w, h, bg);
        const stamped = session.stampDabs(dabs, {
          radiusPx: 12,
          hardness: 0.5,
          strength: 0.7,
          wetness: 0.55,
          pickup: 0.45,
          paintR: 220,
          paintG: 40,
          paintB: 30,
          mixModel,
          jitterSeed: 0x1357_9bdf,
          resetWellAndLoad: true,
        });
        expect(stamped).toBe(dabs.length);
        const dirty = session.readDirtyRgba();
        expect(dirty.width).toBeGreaterThan(0);
        expect(dirty.height).toBeGreaterThan(0);
        expect(dirty.rgba).not.toBeNull();

        const actual = new Uint8ClampedArray(bg);
        for (let dy = 0; dy < dirty.height; dy += 1) {
          for (let dx = 0; dx < dirty.width; dx += 1) {
            const dst = ((dirty.y + dy) * w + (dirty.x + dx)) * 4;
            const src = (dy * dirty.width + dx) * 4;
            actual[dst] = dirty.rgba![src]!;
            actual[dst + 1] = dirty.rgba![src + 1]!;
            actual[dst + 2] = dirty.rgba![src + 2]!;
            actual[dst + 3] = dirty.rgba![src + 3]!;
          }
        }
        let maxLsb = 0;
        for (let i = 0; i < actual.length; i += 1) {
          const diff = Math.abs(actual[i]! - expected[i]!);
          if (diff > maxLsb) maxLsb = diff;
        }
        expect(maxLsb, `${mixModel} maxLsb`).toBeLessThanOrEqual(1);
        expect(session.readDirtyRgba()).toEqual({ x: 0, y: 0, width: 0, height: 0, rgba: null });
      } finally {
        session.destroy();
      }
    }
  });
});
