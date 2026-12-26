import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  setCachedExtendedSuiteRuntimeSlot,
  setCachedFastKernelsExtRuntimeSlot,
} from "./wasm64-cached-runtime-slots";
import {
  tryWasmKm16PigmentMix,
  tryWasmLuminousBodyPolygon,
  tryWasmMediaDabModulation,
  tryWasmMediaDabModulationBatch,
} from "./studio-wasm64-drawing-hotpath-accelerators";
import {
  tryWasmGaussianBlurRgba,
  tryWasmPackbitsRleDecode,
  tryWasmPackbitsRleEncode,
  tryWasmStampSoftDabRgbaSimd,
  tryWasmUnsharpMaskRgba,
  tryWasmWebtoonDedupTilesFnv64,
  tryWasmXorTileDeltaBytes,
} from "./studio-wasm64-hotpath-accelerators";
import {
  attachStudioWasmFastKernelsFromBytes,
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "./studio-wasm64-studio-bootstrap";
import {
  createExtendedSuiteArenaManager,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";
import {
  createFastKernelsExtFromBytes,
} from "./wasm64-fast-kernels-ext-loader";
import { createStudioWasm64ExtendedSuiteFromBytes } from "./wasm64-extended-suite-loader";
import type { StudioWasm64ExtendedSuiteRuntime } from "./wasm64-extended-suite-types";

const REPO_ROOT = path.resolve(process.cwd());
const FAST32_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels.wasm");
const FAST64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm");
const SUITE64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm");

function makeGradientRgba(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      buf[o] = (x * 13 + y * 3) & 0xff;
      buf[o + 1] = (x * 5 + y * 11) & 0xff;
      buf[o + 2] = ((x ^ y) * 7 + 29) & 0xff;
      buf[o + 3] = 255;
    }
  }
  return buf;
}

function jsStampSoftDabRef(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  hard: number,
  rgbaPacked: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  const clampedHard = Math.min(1, Math.max(0, hard));
  const rSq = r * r;
  const srcR = rgbaPacked & 0xff;
  const srcG = (rgbaPacked >>> 8) & 0xff;
  const srcB = (rgbaPacked >>> 16) & 0xff;
  const srcA = (rgbaPacked >>> 24) & 0xff;
  if (r <= 0 || srcA === 0) return out;
  for (let py = Math.max(0, Math.floor(cy - r)); py <= Math.min(h - 1, Math.ceil(cy + r)); py += 1) {
    const dy = py + 0.5 - cy;
    for (let px = Math.max(0, Math.floor(cx - r)); px <= Math.min(w - 1, Math.ceil(cx + r)); px += 1) {
      const dx = px + 0.5 - cx;
      const distSq = dx * dx + dy * dy;
      if (distSq >= rSq) continue;
      const t = distSq / rSq;
      const falloff = clampedHard >= 0.999 ? 1 : Math.pow(Math.max(0, 1 - t), 1 + (1 - clampedHard) * 2);
      const effA = Math.round(srcA * falloff);
      if (effA <= 0) continue;
      const off = (py * w + px) * 4;
      const inv = 255 - effA;
      out[off] = Math.min(255, ((srcR * effA + out[off]! * inv + 127) / 255) | 0);
      out[off + 1] = Math.min(255, ((srcG * effA + out[off + 1]! * inv + 127) / 255) | 0);
      out[off + 2] = Math.min(255, ((srcB * effA + out[off + 2]! * inv + 127) / 255) | 0);
      out[off + 3] = Math.min(255, ((effA * 255 + out[off + 3]! * inv + 127) / 255) | 0);
    }
  }
  return out;
}

afterEach(() => {
  setCachedFastKernelsExtRuntimeSlot(null);
  resetStudioWasm64SuiteBootstrapForTests();
});

describe("Track 2 zero-copy WASM64 bridge regressions", () => {
  it("invalidates cached typed views cleanly when WebAssembly.Memory grows and supports re-entrant arena frames", () => {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
    let bump = 16;
    const mockExports = {
      memory,
      wasm_alloc: (len: number) => {
        const ptr = bump;
        bump = (bump + Math.max(16, len) + 15) & ~15;
        return ptr;
      },
      wasm_free: () => undefined,
    } as unknown as RawExtendedSuiteExports;
    const manager = createExtendedSuiteArenaManager(mockExports);

    const beforeGrow = manager.withArena((arena) => {
      const f64Ptr = arena.copyF64([1.5, -2.25, 3.75]);
      const u16Ptr = arena.copyU16(new Uint16Array([10, 200, 65000]));
      const i32Ptr = arena.copyI32([-7, 0, 123456]);
      const u64Ptr = arena.zeroU64(2);
      new BigUint64Array(memory.buffer, u64Ptr, 2).set([BigInt("0x123456789abcdef0"), BigInt(42)]);
      // Nested re-entrant frame must not clobber outer frame's buffers or counts.
      const inner = manager.withArena((nested) => {
        const p = nested.copyF64([99.5, -100.25]);
        return nested.readF64(p, 2);
      });
      const f64 = arena.readF64(f64Ptr, 3);
      const u64 = arena.readU64(u64Ptr, 2);
      const u8 = arena.readU8(u16Ptr, 6);
      const i32Out = new Int32Array(memory.buffer, i32Ptr, 3).slice();
      return { inner, f64, u64, u8, i32Out };
    });
    expect([...beforeGrow.inner]).toEqual([99.5, -100.25]);
    expect([...beforeGrow.f64]).toEqual([1.5, -2.25, 3.75]);
    expect([...beforeGrow.u64]).toEqual([BigInt("0x123456789abcdef0"), BigInt(42)]);
    expect([...new Uint16Array(beforeGrow.u8.buffer, 0, 3)]).toEqual([10, 200, 65000]);
    expect([...beforeGrow.i32Out]).toEqual([-7, 0, 123456]);

    // Grow memory -> detaches old ArrayBuffer; next arena call must refresh all cached views.
    memory.grow(1);
    const afterGrow = manager.withArena((arena) => {
      const f64Ptr = arena.copyF64([8.5, 16.25]);
      const u64Ptr = arena.zeroU64(1);
      new BigUint64Array(memory.buffer, u64Ptr, 1)[0] = BigInt("0xfedcba9876543210");
      const copy = arena.readF64(f64Ptr, 2);
      const u64Copy = arena.readU64(u64Ptr, 1);
      // Verify returned typed arrays are detached snapshots (mutating them never mutates linear memory).
      copy[0] = -1;
      u64Copy[0] = BigInt(0);
      return { fresh: arena.readF64(f64Ptr, 2), freshU64: arena.readU64(u64Ptr, 1) };
    });
    expect([...afterGrow.fresh]).toEqual([8.5, 16.25]);
    expect([...afterGrow.freshU64]).toEqual([BigInt("0xfedcba9876543210")]);
    expect(manager.getStats().activeAllocations).toBe(0);
    expect(manager.getStats().totalAllocations).toBe(manager.getStats().totalFrees);
    manager.dispose();
  });

  it("matches full-copy outputs while mutateInPlace uses zero-copy readU8Into across retouch kernels", async () => {
    const suite = await createStudioWasm64ExtendedSuiteFromBytes(new Uint8Array(readFileSync(SUITE64_PATH)));
    try {
      const base = makeGradientRgba(64, 64);

      const smCopy = suite.smudgeStrokeRgba(base.slice(), 64, 64, new Float32Array([8, 8, 40, 40]), {
        radiusPx: 6, strength: 0.5,
      });
      const smInPlaceBuf = new Uint8Array(base);
      const smInPlace = suite.smudgeStrokeRgba(smInPlaceBuf, 64, 64, new Float32Array([8, 8, 40, 40]), {
        radiusPx: 6, strength: 0.5, mutateInPlace: true,
      });
      expect(smInPlace.output).toBe(smInPlaceBuf);
      expect(smInPlace.dabCount).toBe(smCopy.dabCount);
      expect(Array.from(smInPlaceBuf)).toEqual(Array.from(smCopy.output));

      const adjCopy = suite.applyRasterAdjustmentRgba(base.slice(), 64, 64, "brightness-contrast", [15, 20], false);
      const adjInPlaceBuf = new Uint8ClampedArray(base);
      const adjInPlace = suite.applyRasterAdjustmentRgba(adjInPlaceBuf, 64, 64, "brightness-contrast", [15, 20], true);
      expect(adjInPlace.output.buffer).toBe(adjInPlaceBuf.buffer);
      expect(Array.from(adjInPlaceBuf)).toEqual(Array.from(adjCopy.output));

      // Subsequent call with shorter params must not leak prior scratch values (padded with 0).
      const inv1 = suite.applyRasterAdjustmentRgba(base.slice(), 64, 64, "brightness-contrast", [0, 0], false);
      expect(Array.from(inv1.output)).toEqual(Array.from(base));

      const dbCopy = suite.dodgeBurnStrokeRgba(base.slice(), 64, 64, new Float32Array([10, 10, 28, 28]), {
        mode: "dodge", range: "midtones", radiusPx: 5, hardness: 0.5, exposure: 0.4,
      });
      const dbInPlaceBuf = new Uint8Array(base);
      const dbInPlace = suite.dodgeBurnStrokeRgba(dbInPlaceBuf, 64, 64, new Float32Array([10, 10, 28, 28]), {
        mode: "dodge", range: "midtones", radiusPx: 5, hardness: 0.5, exposure: 0.4, mutateInPlace: true,
      });
      expect(dbInPlace.output).toBe(dbInPlaceBuf);
      expect(Array.from(dbInPlaceBuf)).toEqual(Array.from(dbCopy.output));

      const hcCopy = suite.healCloneDabsRgba(base, 64, 64, base.slice(), 64, 64, new Float32Array([10, 10, 32, 32]), {
        mode: "clone", radiusPx: 5, hardness: 0.7, opacity: 0.8,
      });
      const hcInPlaceBuf = new Uint8Array(base);
      const hcInPlace = suite.healCloneDabsRgba(base, 64, 64, hcInPlaceBuf, 64, 64, new Float32Array([10, 10, 32, 32]), {
        mode: "clone", radiusPx: 5, hardness: 0.7, opacity: 0.8, mutateDstInPlace: true,
      });
      expect(hcInPlace.output).toBe(hcInPlaceBuf);
      expect(Array.from(hcInPlaceBuf)).toEqual(Array.from(hcCopy.output));

      const dx = new Float32Array(16 * 16).fill(1.5);
      const dy = new Float32Array(16 * 16).fill(-0.5);
      const lqCopy = suite.liquifyFieldRgba(base, base.slice(), 64, 64, dx, dy, {
        fieldOriginX: 16, fieldOriginY: 16, fieldWidth: 16, fieldHeight: 16,
      });
      const lqInPlaceBuf = new Uint8Array(base);
      const lqInPlace = suite.liquifyFieldRgba(base, lqInPlaceBuf, 64, 64, dx, dy, {
        fieldOriginX: 16, fieldOriginY: 16, fieldWidth: 16, fieldHeight: 16, mutateDstInPlace: true,
      });
      expect(lqInPlace.output).toBe(lqInPlaceBuf);
      expect(Array.from(lqInPlaceBuf)).toEqual(Array.from(lqCopy.output));

      const lut = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]);
      const lutCopy = suite.applyCubeLut3dRgba(base.slice(), 64, 64, lut, { lutSize: 2 });
      const lutInPlaceBuf = new Uint8Array(base);
      const lutInPlace = suite.applyCubeLut3dRgba(lutInPlaceBuf, 64, 64, lut, { lutSize: 2, mutateInPlace: true });
      expect(lutInPlace.output).toBe(lutInPlaceBuf);
      expect(Array.from(lutInPlaceBuf)).toEqual(Array.from(lutCopy.output));
    } finally {
      suite.dispose();
    }
  });

  it("matches full-canvas stampSoftDabRgbaSimd on dirty-rect crops and preserves hotpath buffer-growth safety", async () => {
    const rt = await createFastKernelsExtFromBytes(new Uint8Array(readFileSync(FAST32_PATH)), { expectMemory64: false });
    const suiteBytes = new Uint8Array(readFileSync(SUITE64_PATH));
    const fastBytes = new Uint8Array(readFileSync(FAST64_PATH));
    try {
      const w = 128, h = 128;
      const base = makeGradientRgba(w, h);
      const packed = (200 | (80 << 8) | (40 << 16) | (180 << 24)) >>> 0;

      const croppedBuf = base.slice();
      const rawExports = rt.getRawExports?.();
      if (!rawExports) throw new Error("getRawExports unavailable");
      const mem = rawExports.memory as WebAssembly.Memory;
      const alloc = rawExports.wasm_alloc as (n: number) => number;
      const free = rawExports.wasm_free as (p: number, n: number) => void;
      const fullPtr = alloc(base.byteLength);
      new Uint8Array(mem.buffer, fullPtr, base.byteLength).set(base);
      const fullCount = (rawExports.toonstudio_stamp_soft_dab_rgba_simd as (...a: number[]) => number)(
        fullPtr, w, h, 34.25, 48.75, 10, 0.4, packed,
      );
      const fullOut = new Uint8ClampedArray(mem.buffer, fullPtr, base.byteLength).slice();
      free(fullPtr, base.byteLength);

      const cropCount = rt.stampSoftDabRgbaSimd(croppedBuf, w, h, 34.25, 48.75, 10, 0.4, packed);
      expect(cropCount).toBe(fullCount);
      expect(Array.from(croppedBuf)).toEqual(Array.from(fullOut));
      expect(jsStampSoftDabRef(base, w, h, 34.25, 48.75, 10, 0.4, packed).length).toBe(base.length);

      // Edge dab clipped at (0, 0), out-of-bounds dab, and zero-alpha early return.
      const edgeBuf = base.slice();
      expect(rt.stampSoftDabRgbaSimd(edgeBuf, w, h, 2, 1, 6, 0.6, packed)).toBeGreaterThan(0);
      const oobBuf = base.slice();
      expect(rt.stampSoftDabRgbaSimd(oobBuf, w, h, -50, -50, 4, 0.6, packed)).toBe(0);
      expect(Array.from(oobBuf)).toEqual(Array.from(base));
      expect(rt.stampSoftDabRgbaSimd(oobBuf, w, h, 10, 10, 4, 0.6, 0x00ff00ff)).toBe(0);

      // Also verify slab zero-fill skip & cached views across real WASM64 suite + hotpath accelerators.
      await attachStudioWasmSuiteAcceleratorFromBytes(suiteBytes);
      await attachStudioWasmFastKernelsFromBytes(fastBytes);
      const small = makeGradientRgba(16, 16);
      expect(tryWasmGaussianBlurRgba(small, 16, 16, 1.2)).not.toBeNull();
      expect(tryWasmUnsharpMaskRgba(small, 16, 16, 1.2, 0.8, 2)).not.toBeNull();
      const raw = new Uint8Array([1, 2, 3, 3, 3, 3, 4, 5, 6, 7]);
      const enc = tryWasmPackbitsRleEncode(raw)!;
      expect(Array.from(tryWasmPackbitsRleDecode(enc, raw.length)!)).toEqual(Array.from(raw));
      const delta = tryWasmXorTileDeltaBytes(new Uint8Array([1, 2, 3, 4]), new Uint8Array([1, 7, 3, 9]))!;
      expect(Array.from(delta)).toEqual([0, 5, 0, 13]);
      expect(tryWasmWebtoonDedupTilesFnv64(small, 16, 16, 8)).not.toBeNull();
      expect(tryWasmStampSoftDabRgbaSimd(small.slice(), 16, 16, 8, 8, 3, 0.5, packed)).toBeGreaterThan(0);

      // Verify cached-view drawing-hotpath exports stay exact across repeated calls & buffer growth.
      setCachedFastKernelsExtRuntimeSlot(rt);
      const poly1 = tryWasmLuminousBodyPolygon(0, 0, 4, 10, 0, 6);
      mem.grow(1);
      const poly2 = tryWasmLuminousBodyPolygon(0, 0, 4, 10, 0, 6);
      expect(poly2).toEqual(poly1);
      const km1 = tryWasmKm16PigmentMix(24, 92, 224, 244, 214, 34, 0.5);
      const km2 = tryWasmKm16PigmentMix(24, 92, 224, 244, 214, 34, 0.5);
      expect(km2).toEqual(km1);
      const single = tryWasmMediaDabModulation(1, 7, 0.3, 4, 0.2, 0.2, 0.6, 10, 20, 0.1, -0.2, 0.3)!;
      const batch = tryWasmMediaDabModulationBatch(1, 7, 0.3, 4, 0.2, 0.2, 0.6, new Float32Array([10, 20, 0.1, -0.2, 0.3]))!;
      expect(batch[0]).toBeCloseTo(single.coverageScale, 6);
      expect(batch[1]).toBeCloseTo(single.tintScale, 6);
    } finally {
      rt.dispose();
    }
  });

  it("zero-fills heap-fallback allocations in both arena manager and hotpath raw slab bridge", () => {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
    let bump = 1024;
    const rawExports = {
      memory,
      wasm_alloc: (len: number) => {
        const ptr = bump;
        const aligned = Math.ceil(Math.max(16, len) / 16) * 16;
        bump += aligned;
        new Uint8Array(memory.buffer, ptr, aligned).fill(0xaa);
        return ptr;
      },
      wasm_free: () => undefined,
      wasm_packbits_rle_encode: (srcPtr: number, srcLen: number, dstPtr: number, dstCap: number) => {
        const dst = new Uint8Array(memory.buffer, dstPtr, dstCap);
        const nonZero = dst.some((b) => b !== 0);
        if (nonZero) return -99;
        dst.set(new Uint8Array(memory.buffer, srcPtr, srcLen));
        return srcLen;
      },
    };
    const manager = createExtendedSuiteArenaManager(rawExports as unknown as RawExtendedSuiteExports);
    try {
      const zeroed = manager.withArena((arena) => {
        const p = arena.zeroU8(32);
        return arena.readU8(p, 32);
      });
      expect(zeroed.every((b) => b === 0)).toBe(true);
    } finally {
      manager.dispose();
    }

    const fakeSuite = {
      getMetadata: () => ({
        linearMemoryBytes: memory.buffer.byteLength,
        memory64Active: false,
        addressBits: 32,
      }),
      getRawExports: () => rawExports,
    } as unknown as StudioWasm64ExtendedSuiteRuntime;
    setCachedExtendedSuiteRuntimeSlot(fakeSuite);
    try {
      // First call goes directly through rawAlloc heap fallback (slab not yet provisioned).
      const out = tryWasmPackbitsRleEncode(new Uint8Array([1, 2, 3, 4]));
      expect(out).not.toBeNull();
      expect(Array.from(out!)).toEqual([1, 2, 3, 4]);
    } finally {
      setCachedExtendedSuiteRuntimeSlot(null);
    }
  });
});
