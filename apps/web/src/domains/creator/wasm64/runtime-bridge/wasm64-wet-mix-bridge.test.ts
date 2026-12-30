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

  it("ABI 1의 이전 캐시 동작은 실제 획 연결 전에 거절하고 probe를 폐기한다", async () => {
    const bytes = readFileSync(WASM32_PATH);
    const fetchImpl = async () => new Response(bytes, { headers: { "content-type": "application/wasm" } });
    const origInstantiate = WebAssembly.instantiate;
    const origStreaming = WebAssembly.instantiateStreaming;
    let oldStampCalls = 0, destroyed = 0;
    try {
      WebAssembly.instantiateStreaming = undefined as unknown as typeof WebAssembly.instantiateStreaming;
      WebAssembly.instantiate = (async () => {
        const res = await origInstantiate(bytes, {});
        const raw = res.instance.exports;
        const destroy = raw.wasm_wet_mix_session_destroy as (handle: number) => number;
        const fakeExports = {
          ...raw,
          // 이전 ABI 1은 꼬리 도장을 포함한 호출 개수를 일반 도장 개수로 처리했다.
          wasm_wet_mix_session_stamp_dabs: (_handle: number, _ptr: number, count: number) => { oldStampCalls += 1; return count; },
          wasm_wet_mix_session_destroy: (handle: number) => { destroyed += 1; return destroy(handle); },
        };
        return { instance: { exports: fakeExports } as WebAssembly.Instance, module: res.module };
      }) as unknown as typeof WebAssembly.instantiate;
      expect(await loadWetMixWasmRuntime({ preferMemory64: false, fetchImpl })).toBeNull();
      expect(oldStampCalls).toBe(1);
      expect(destroyed).toBe(1);
      expect(tryCreateWetMixWasmSession(32, 32, "single-roi")).toBeNull();
    } finally {
      WebAssembly.instantiate = origInstantiate;
      WebAssembly.instantiateStreaming = origStreaming;
    }
    // 새 모듈은 실제 WASM probe를 통과하고 probe 세션은 남지 않는다.
    expect(await loadWetMixWasmRuntime({ preferMemory64: false, fetchImpl })).not.toBeNull();
    const live = tryCreateWetMixWasmSession(32, 32, "single-roi")!;
    try { expect(live.stats().liveSessions).toBe(1); } finally { live.destroy(); }
  });

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: 희소 더티 합집합 구멍과 부분 타일을 변경 전에 거절한다", async ({ path, memory64 }) => {
    const rt = await loadLocalRuntime(path, memory64);
    const session = tryCreateWetMixWasmSession(600, 32, "sparse-tiles", rt)!;
    const params = {
      radiusPx: 4, hardness: 0.5, strength: 0.7, wetness: 0.55, pickup: 0.45,
      paintR: 220, paintG: 40, paintB: 30, mixModel: "lerp" as const, jitterSeed: 17,
    };
    const left = new Uint8Array(256 * 32 * 4).fill(70);
    const middle = new Uint8Array(256 * 32 * 4).fill(123);
    const edge = new Uint8Array(88 * 32 * 4).fill(197);
    const a = { x: 30, y: 16, size: 1, strength: 1 };
    const b = { x: 570, y: 16, size: 1, strength: 1 };
    try {
      const beforeUpload = session.stats();
      expect(() => session.uploadTile(0, 0, 255, 32, new Uint8Array(255 * 32 * 4))).toThrow(/전체 데이터/);
      expect(() => session.uploadTile(2, 0, 87, 32, new Uint8Array(87 * 32 * 4))).toThrow(/전체 데이터/);
      expect(() => session.uploadTile(2 ** 32, 0, 88, 32, edge)).toThrow(RangeError);
      expect(session.stats()).toEqual(beforeUpload);
      session.uploadTile(0, 0, 256, 32, left);
      session.uploadTile(2, 0, 88, 32, edge);
      const clean = session.readState();
      expect(() => session.stampDabs([a, b], params)).toThrow(/미적재 타일/);
      expect(session.readState()).toEqual(clean);
      expect(session.readDirtyRgba().rgba).toBeNull();
      expect(() => session.stampDabs([{ ...a, x: 251 }], { ...params, blur: 1 })).toThrow(/미적재 타일/);
      expect(session.readState()).toEqual(clean);

      expect(session.stampDabs([a], params)).toBe(1);
      const pending = session.readState();
      expect(() => session.stampDabs([b], params)).toThrow(/미적재 타일/);
      expect(session.readState()).toEqual(pending);
      expect(() => session.uploadTile(0, 0, 256, 32, left)).toThrow(/더티 타일/);
      expect(session.readState()).toEqual(pending);

      session.uploadTile(1, 0, 256, 32, middle);
      expect(session.stampDabs([b], params)).toBe(1);
      const dirty = session.readDirtyRgba();
      const untouched = ((16 - dirty.y) * dirty.width + (300 - dirty.x)) * 4;
      expect(Array.from(dirty.rgba!.subarray(untouched, untouched + 4))).toEqual([123, 123, 123, 123]);
      expect(session.readDirtyRgba().rgba).toBeNull();
    } finally {
      session.destroy();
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

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: lookaheadNext 청크 호출이 원샷과 0 LSB 일치하고 상한 초과를 거부한다", async ({ path, memory64 }) => {
    const rt = await loadLocalRuntime(path, memory64);
    const [w, h] = [64, 64];
    const bg = new Uint8Array(w * h * 4).fill(180);
    const dabs = [
      { x: 14, y: 20, size: 1, strength: 1 },
      { x: 24, y: 28, size: 1, strength: 0.9 },
      { x: 36, y: 22, size: 0.95, strength: 1 },
      { x: 46, y: 34, size: 1, strength: 0.85 },
    ];
    const baseParams = {
      radiusPx: 10, hardness: 0.55, strength: 0.8, wetness: 0.6, pickup: 0.45,
      paintR: 220, paintG: 50, paintB: 25, loadDepletion: 0.08,
      bristleStreak: 0.35, paperGrainDepth: 0.4, blur: 0.25,
      mixModel: "km7" as const, jitterSeed: 42, familyOil: true,
    };
    const once = tryCreateWetMixWasmSession(w, h, "single-roi", rt)!;
    const chunk = tryCreateWetMixWasmSession(w, h, "single-roi", rt)!;
    try {
      once.uploadTile(0, 0, w, h, bg);
      chunk.uploadTile(0, 0, w, h, bg);
      expect(once.stampDabs(dabs, { ...baseParams, resetWellAndLoad: true })).toBe(dabs.length);
      for (let i = 0; i < dabs.length; i += 1) {
        const next = dabs[i + 1];
        expect(chunk.stampDabs([dabs[i]!], {
          ...baseParams,
          dabIndexBase: i,
          resetWellAndLoad: i === 0,
          lookaheadNext: next ? { x: next.x, y: next.y } : undefined,
        })).toBe(1);
      }
      const dOnce = once.readDirtyRgba();
      const dChunk = chunk.readDirtyRgba();
      expect(dChunk).toEqual(dOnce);
      expect(() => chunk.stampDabs(
        new Array(65_536).fill({ x: 1, y: 1, size: 1, strength: 1 }),
        { ...baseParams, lookaheadNext: { x: 2, y: 2 } },
      )).toThrow(RangeError);
    } finally {
      once.destroy();
      chunk.destroy();
    }
  });
});
