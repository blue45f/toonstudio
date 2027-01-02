/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  applyStudioAdjustmentPixels,
  STUDIO_ADJUSTMENT_EXECUTOR_KINDS,
} from "../../filter/studio-adjustment-executor";
import { dodgeBurnStroke } from "../../workspace/dodge-burn";
import { scanFloodRegionMask } from "../../workspace/flood-fill";
import { applyHealCloneDabs } from "../../workspace/heal-clone";
import { applyLiquifyDisplacement, buildLiquifyDisplacementField } from "../../studio-liquify";
import { delaunayTriangulate } from "../../workspace/puppet-warp";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
  setStudioWasmDrawingToolsAccelerationEnabled,
  tryWasmApplyImpastoSobelReliefRgba,
  tryWasmApplyRgbLut256,
} from "./studio-wasm64-drawing-tools-bridge";
import { inspectWasmBinaryMemorySection } from "./wasm64-memory64-abi-adapter";

const MEMORY64_SUITE_PATH = path.resolve(
  import.meta.dirname,
  "../../../../../public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function makeTestPattern(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = (x * 19 + y * 7 + 31) & 0xff;
      data[i + 1] = (x * 5 + y * 23 + 90) & 0xff;
      data[i + 2] = ((x ^ y) * 13 + 140) & 0xff;
      data[i + 3] = 255;
    }
  }
  return data;
}

describe("Studio 프로 드로잉 툴 Native wasm64(memory64) 실런타임 통합 및 Fail-Closed 동치 검증", () => {
  let memory64Bytes: Uint8Array;

  beforeAll(() => {
    memory64Bytes = new Uint8Array(readFileSync(MEMORY64_SUITE_PATH));
    const section = inspectWasmBinaryMemorySection(memory64Bytes);
    expect(section.isMemory64).toBe(true);
    expect(section.flags).toBe(0x04);
  });

  afterEach(() => {
    resetStudioWasmDrawingToolsBridge();
  });

  it("memory64 바이너리 장착 시 64비트 주소 공간과 실행 카운터가 기록되고 비활성화 시 JS 참조와 일치한다", async () => {
    const telemetry = await attachStudioWasmDrawingToolsFromBytes(memory64Bytes, {
      wasmUrl: "/wasm/studio-wasm64-extended-suite-memory64.wasm",
    });
    expect(telemetry.wasmReady).toBe(true);
    expect(telemetry.addressBits).toBe(64);
    expect(telemetry.memory64Active).toBe(true);

    const w = 16;
    const h = 16;
    const base = makeTestPattern(w, h);

    // 1. Flood / Magic Wand region scan
    const maskWasm = scanFloodRegionMask(base, w, h, 4, 4, 45);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    const maskJs = scanFloodRegionMask(base, w, h, 4, 4, 45);
    expect(Array.from(maskWasm)).toEqual(Array.from(maskJs));

    // 2. Dodge / Burn stroke
    const dodgeWasmImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const dodgeJsImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    dodgeBurnStroke(dodgeWasmImg.data, w, h, [{ x: 4, y: 5 }, { x: 12, y: 11 }], {
      mode: "dodge",
      range: "midtones",
      sponge: "saturate",
      exposure: 0.5,
      radiusPx: 4,
      hardness: 0.4,
      protectTones: true,
    });
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    dodgeBurnStroke(dodgeJsImg.data, w, h, [{ x: 4, y: 5 }, { x: 12, y: 11 }], {
      mode: "dodge",
      range: "midtones",
      sponge: "saturate",
      exposure: 0.5,
      radiusPx: 4,
      hardness: 0.4,
      protectTones: true,
    });
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(dodgeWasmImg.data[i]! - dodgeJsImg.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 3. Heal / Clone dabs
    const healSrc = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const healWasmDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const healJsDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const dabs = [
      { srcX: 3, srcY: 3, destX: 9, destY: 9 },
      { srcX: 5, srcY: 4, destX: 11, destY: 10 },
    ];
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    applyHealCloneDabs(healSrc, healWasmDst, dabs, 3, 0.5, 0.85, "heal");
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyHealCloneDabs(healSrc, healJsDst, dabs, 3, 0.5, 0.85, "heal");
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(healWasmDst.data[i]! - healJsDst.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 4. Liquify displacement field rendering
    const field = buildLiquifyDisplacementField(
      [{ x: 4, y: 4 }, { x: 11, y: 10 }],
      5,
      0.7,
      w,
      h,
      { mode: "push" },
    );
    expect(field).not.toBeNull();
    const liqWasmDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const liqJsDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    applyLiquifyDisplacement(healSrc, liqWasmDst, field!);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyLiquifyDisplacement(healSrc, liqJsDst, field!);
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(liqWasmDst.data[i]! - liqJsDst.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 5. Puppet Warp 2D Delaunay triangulation
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const trisWasm = delaunayTriangulate([
      { x: 0, y: 0 },
      { x: 16, y: 0 },
      { x: 16, y: 16 },
      { x: 0, y: 16 },
      { x: 8, y: 7 },
    ]);
    expect(trisWasm.length).toBe(4);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThanOrEqual(5);
  });

  it("래스터 보정 10종(3D .cube LUT 포함)이 memory64 경로와 JS 폴백에서 0~1 LSB 이내로 일치한다", async () => {
    await attachStudioWasmDrawingToolsFromBytes(memory64Bytes);
    const w = 8;
    const h = 8;
    const base = makeTestPattern(w, h);
    const cubeText = [
      "LUT_3D_SIZE 2",
      "0 0 0",
      "1 0 0",
      "0 1 0",
      "1 1 0",
      "0 0 1",
      "1 0 1",
      "0 1 1",
      "1 1 1",
    ].join("\n");
    const lutBytes = Array.from(cubeText, (ch) => ch.charCodeAt(0));

    const paramTable = {
      "brightness-contrast": { brightness: 24, contrast: 18 },
      exposure: { exposure: 0.5, gamma: 1.25, offset: 0.0625 },
      vibrance: { vibrance: 35, saturation: -15 },
      invert: {},
      posterize: { levels: 5 },
      threshold: { level: 132 },
      "black-white": { reds: 50, yellows: 70, useTint: true, tintColor: "#d8b48a" },
      "photo-filter": { color: "#ec8a00", density: 40, preserveLuminosity: true },
      "selective-color": { mode: "relative", "range.reds": [20, -10, 15, 5], "range.neutrals": [-5, 0, 10, 0] },
      "color-lookup": { lutBytes },
    } as const;

    const beforeExec = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
    for (const kind of STUDIO_ADJUSTMENT_EXECUTOR_KINDS) {
      const wasmImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
      const jsImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
      const params = paramTable[kind];

      setStudioWasmDrawingToolsAccelerationEnabled(true);
      expect(applyStudioAdjustmentPixels(wasmImg, kind, params)).toBe(true);

      setStudioWasmDrawingToolsAccelerationEnabled(false);
      expect(applyStudioAdjustmentPixels(jsImg, kind, params)).toBe(true);

      for (let i = 0; i < base.length; i += 1) {
        expect(Math.abs(wasmImg.data[i]! - jsImg.data[i]!)).toBeLessThanOrEqual(1);
      }
    }
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount - beforeExec).toBe(
      STUDIO_ADJUSTMENT_EXECUTOR_KINDS.length,
    );
  });

  it("growTonalField 확장 할당 실패 시 releaseTonalOpScratch에서 이중 해제(double-free)가 발생하지 않는다", async () => {
    const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
    const freeCounts = new Map<string, number>();
    let failNextAlloc = false;
    let allocCalls = 0;

    const spy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (
      source: BufferSource | WebAssembly.Module,
      imports?: WebAssembly.Imports,
    ) => {
      const result = await origInstantiate(source as BufferSource, imports);
      const inst = "instance" in result ? result.instance : result;
      const origExports = inst.exports;
      const wrappedExports: WebAssembly.Exports = {
        ...origExports,
        wasm_alloc: (len: number | bigint) => {
          allocCalls += 1;
          if (failNextAlloc) throw new Error("injected OOM");
          return (origExports.wasm_alloc as (n: number | bigint) => number | bigint)(len);
        },
        wasm_free: (ptr: number | bigint, len: number | bigint) => {
          const key = `${String(ptr)}:${String(len)}`;
          freeCounts.set(key, (freeCounts.get(key) ?? 0) + 1);
          (origExports.wasm_free as (p: number | bigint, n: number | bigint) => void)(ptr, len);
        },
      };
      return "instance" in result
        ? { module: result.module, instance: { exports: wrappedExports } as WebAssembly.Instance }
        : ({ exports: wrappedExports } as WebAssembly.Instance);
    }) as typeof WebAssembly.instantiate);

    try {
      await attachStudioWasmDrawingToolsFromBytes(memory64Bytes);
      const lut = new Uint8Array(768);
      for (let i = 0; i < 256; i += 1) {
        lut[i] = i;
        lut[256 + i] = i;
        lut[512 + i] = i;
      }
      const smallSrc = makeTestPattern(64, 64);
      const smallDst = new Uint8ClampedArray(smallSrc.length);
      expect(tryWasmApplyRgbLut256(smallSrc, smallDst, lut, false)).toBe(true);
      expect(allocCalls).toBe(2);

      // rgbaCap(65536) 초과 요청으로 free 후 realloc 실패를 유도한다.
      failNextAlloc = true;
      const largeSrc = makeTestPattern(256, 256);
      const largeDst = new Uint8ClampedArray(largeSrc.length);
      largeDst.fill(42);
      expect(tryWasmApplyRgbLut256(largeSrc, largeDst, lut, false)).toBe(false);
      expect(allocCalls).toBe(3);
      expect(largeDst.every((v) => v === 42)).toBe(true);

      resetStudioWasmDrawingToolsBridge();
      expect(freeCounts.size).toBe(2);
      for (const [key, count] of freeCounts) {
        expect(count, `double-free detected on ${key}`).toBe(1);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("ensureImpastoSobelScratch 다중 할당 중 실패 시 부분 할당을 즉시 회수해 누수·이중 해제가 0건이다", async () => {
    const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
    const activeAllocs = new Map<string, number>();
    let allocSeq = 0;
    let failOnSeq = 4;

    const spy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (
      source: BufferSource | WebAssembly.Module,
      imports?: WebAssembly.Imports,
    ) => {
      const result = await origInstantiate(source as BufferSource, imports);
      const inst = "instance" in result ? result.instance : result;
      const origExports = inst.exports;
      const wrappedExports: WebAssembly.Exports = {
        ...origExports,
        wasm_alloc: (len: number | bigint) => {
          allocSeq += 1;
          if (allocSeq === failOnSeq) throw new Error("injected partial OOM");
          const ptr = (origExports.wasm_alloc as (n: number | bigint) => number | bigint)(len);
          const key = `${String(ptr)}:${String(len)}`;
          activeAllocs.set(key, (activeAllocs.get(key) ?? 0) + 1);
          return ptr;
        },
        wasm_free: (ptr: number | bigint, len: number | bigint) => {
          const key = `${String(ptr)}:${String(len)}`;
          activeAllocs.set(key, (activeAllocs.get(key) ?? 0) - 1);
          (origExports.wasm_free as (p: number | bigint, n: number | bigint) => void)(ptr, len);
        },
      };
      return "instance" in result
        ? { module: result.module, instance: { exports: wrappedExports } as WebAssembly.Instance }
        : ({ exports: wrappedExports } as WebAssembly.Instance);
    }) as typeof WebAssembly.instantiate);

    try {
      await attachStudioWasmDrawingToolsFromBytes(memory64Bytes);
      const w = 16, h = 16;
      const src = makeTestPattern(w, h);
      const eff = new Float32Array(w * h);
      // params(1), metrics(2), srcPtr(3) 성공 후 effPtr(4)에서 실패 → srcPtr 즉시 회수
      expect(tryWasmApplyImpastoSobelReliefRgba(src, eff, eff, w, h, [1, 0, 0, 0, 0])).toBeNull();
      // 잔여 활성 할당은 params(1) + metrics(2)만 남아야 함(srcPtr 누수 0건).
      expect([...activeAllocs.values()].reduce((a, b) => a + b, 0)).toBe(2);
      resetStudioWasmDrawingToolsBridge();
      for (const [key, bal] of activeAllocs) {
        expect(bal, `leak or double-free on ${key}`).toBe(0);
      }
      failOnSeq = -1;
    } finally {
      spy.mockRestore();
    }
  });
});
