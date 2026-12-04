import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  PROMOTED_DAB_STRIDE_F32,
  PROMOTED_STROKE_TILE_F32_LEN,
  PROMOTED_WET_TILE_F32_LEN,
  executePromotedBrushTilePass,
  getLastLabKernelPromotionReport,
  getPromotedProductionBrushBackend,
  packPromotedBrushDabs,
  registerPromotedProductionBrushBackend,
  verifyLabKernelPromotionGate,
  type PromotedWasm64BrushBackend,
} from "./lab-to-service-promotion";
import { mixPigmentsKm38 } from "./pigment/spectral-38band-km";

const EXTENDED_MEMORY64_WASM_PATH = resolve(
  __dirname,
  "../../../apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

async function createRealWasm64PromotedBackend(): Promise<PromotedWasm64BrushBackend> {
  const bytes = new Uint8Array(readFileSync(EXTENDED_MEMORY64_WASM_PATH));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const raw = instance.exports as Record<string, unknown>;
  const mem = raw.memory as WebAssembly.Memory;
  const rawAlloc = raw.wasm_alloc as (n: bigint) => bigint;
  const rawFree = raw.wasm_free as (p: bigint, n: bigint) => void;
  const alloc = (n: number): number => Number(rawAlloc(BigInt(n)));
  const free = (p: number, n: number): void => rawFree(BigInt(p), BigInt(n));
  const km38 = raw.wasm_mix_pigments_km38_packed as (
    a: number,
    b: number,
    r: number,
    ta: number,
    tb: number,
  ) => number;
  const rawBinFn = raw.wasm_promoted_brush_bin_dabs as (
    dp: bigint,
    dc: number,
    tx: number,
    ty: number,
    cp: bigint,
    op: bigint,
    rp: bigint,
    rc: number,
    dtp: bigint,
    sp: bigint,
  ) => number;
  const binFn = (
    dp: number,
    dc: number,
    tx: number,
    ty: number,
    cp: number,
    op: number,
    rp: number,
    rc: number,
    dtp: number,
    sp: number,
  ): number =>
    rawBinFn(
      BigInt(dp),
      dc,
      tx,
      ty,
      BigInt(cp),
      BigInt(op),
      BigInt(rp),
      rc,
      BigInt(dtp),
      BigInt(sp),
    );
  const rawTileFn = raw.wasm_promoted_brush_raster_tile as (
    tx: number,
    ty: number,
    dp: bigint,
    dc: number,
    rp: bigint,
    rl: number,
    s: number,
    e: number,
    sp: bigint,
    wp: bigint,
  ) => number;
  const tileFn = (
    tx: number,
    ty: number,
    dp: number,
    dc: number,
    rp: number,
    rl: number,
    s: number,
    e: number,
    sp: number,
    wp: number,
  ): number =>
    rawTileFn(tx, ty, BigInt(dp), dc, BigInt(rp), rl, s, e, BigInt(sp), BigInt(wp));

  return {
    addressBits: 64,
    memory64Active: true,
    mixPigmentsKm38Packed: (a, b, r, ta, tb) => km38(a >>> 0, b >>> 0, r, ta, tb) >>> 0,
    binPromotedDabs: (dabsF32, dabCount, tilesX, tilesY, refsCap) => {
      const tileTotal = tilesX * tilesY;
      const dp = alloc(dabsF32.byteLength);
      const cp = alloc(tileTotal * 4);
      const op = alloc((tileTotal + 1) * 4);
      const rp = alloc(refsCap * 4);
      const dtp = alloc(tileTotal * 4);
      const sp = alloc(12);
      try {
        new Float32Array(mem.buffer, dp, dabsF32.length).set(dabsF32);
        const rc = binFn(dp, dabCount, tilesX, tilesY, cp, op, rp, refsCap, dtp, sp);
        if (rc < 0) return null;
        const stats = new Uint32Array(mem.buffer, sp, 3);
        const dirtyCount = stats[1] ?? 0;
        return {
          counts: new Uint32Array(new Uint32Array(mem.buffer, cp, tileTotal)),
          offsets: new Uint32Array(new Uint32Array(mem.buffer, op, tileTotal + 1)),
          refs: new Uint32Array(new Uint32Array(mem.buffer, rp, stats[0] ?? 0)),
          dirtyTiles: new Uint32Array(new Uint32Array(mem.buffer, dtp, dirtyCount)),
          totalRefs: stats[0] ?? 0,
          dirtyCount,
          overflow: stats[2] ?? 0,
        };
      } finally {
        free(sp, 12);
        free(dtp, tileTotal * 4);
        free(rp, refsCap * 4);
        free(op, (tileTotal + 1) * 4);
        free(cp, tileTotal * 4);
        free(dp, dabsF32.byteLength);
      }
    },
    rasterizePromotedTile16x16: (
      tileX,
      tileY,
      dabsF32,
      dabCount,
      refs,
      start,
      end,
      strokeTile,
      wetTile,
    ) => {
      const dp = alloc(dabsF32.byteLength);
      const rp = refs.length > 0 ? alloc(refs.byteLength) : 0;
      const sp = alloc(PROMOTED_STROKE_TILE_F32_LEN * 4);
      const wp = alloc(PROMOTED_WET_TILE_F32_LEN * 4);
      try {
        new Float32Array(mem.buffer, dp, dabsF32.length).set(dabsF32);
        if (rp) new Uint32Array(mem.buffer, rp, refs.length).set(refs);
        new Float32Array(mem.buffer, sp, PROMOTED_STROKE_TILE_F32_LEN).set(strokeTile);
        new Float32Array(mem.buffer, wp, PROMOTED_WET_TILE_F32_LEN).set(wetTile);
        const touched = tileFn(tileX, tileY, dp, dabCount, rp, refs.length, start, end, sp, wp);
        if (touched < 0) return null;
        strokeTile.set(new Float32Array(mem.buffer, sp, PROMOTED_STROKE_TILE_F32_LEN));
        wetTile.set(new Float32Array(mem.buffer, wp, PROMOTED_WET_TILE_F32_LEN));
        return touched;
      } finally {
        free(wp, PROMOTED_WET_TILE_F32_LEN * 4);
        free(sp, PROMOTED_STROKE_TILE_F32_LEN * 4);
        if (rp) free(rp, refs.byteLength);
        free(dp, dabsF32.byteLength);
      }
    },
  };
}

describe("Brush-Lab → Production Service Promotion Gate (Native wasm64)", () => {
  afterEach(() => {
    registerPromotedProductionBrushBackend(null);
  });

  it("promotes real compiled memory64 wasm64 kernel and executes all 9 deposition models", async () => {
    const backend = await createRealWasm64PromotedBackend();
    expect(backend.addressBits).toBe(64);
    expect(backend.memory64Active).toBe(true);

    const report = registerPromotedProductionBrushBackend(backend);
    expect(report?.promoted).toBe(true);
    expect(report?.km38MaxChannelDiff).toBe(0);
    expect(report?.tileBinnerDirtyExactMatch).toBe(true);
    expect(report?.nanGuardPassed).toBe(true);
    expect(getPromotedProductionBrushBackend()).toBe(backend);
    expect(getLastLabKernelPromotionReport()?.promoted).toBe(true);

    const blue: [number, number, number, number] = [0, 71, 171, 255];
    const yellow: [number, number, number, number] = [255, 211, 0, 255];
    const mixed = mixPigmentsKm38(blue, yellow, 0.5);
    expect(mixed[1]).toBeGreaterThan(mixed[0]);
    expect(mixed[1]).toBeGreaterThan(mixed[2]);

    const models = [
      "dry-stamp",
      "airbrush",
      "spray",
      "bristle",
      "hatch-halftone",
      "erase",
      "smudge",
      "wet-flow",
      "impasto-dry",
    ] as const;
    const dabs = models.map((model, idx) => ({
      x: 8 + (idx % 3) * 16,
      y: 8 + Math.floor(idx / 3) * 16,
      radius: 6,
      hardness: 0.75,
      flow: 0.85,
      wetness: 0.5,
      grainDepth: 0.25,
      colorRgba01: [0.2, 0.45, 0.8, 1] as const,
      model,
    }));
    expect(packPromotedBrushDabs(dabs).length).toBe(models.length * PROMOTED_DAB_STRIDE_F32);

    const pass = executePromotedBrushTilePass(dabs, 64, 64);
    expect(pass.backend).toBe("wasm64-rust");
    expect(pass.addressBits).toBe(64);
    expect(pass.dirtyTileCount).toBeGreaterThan(0);
    expect(pass.touchedPixelsTotal).toBeGreaterThan(0);
  });

  it("fails closed when a candidate backend drifts on KM38 parity and falls back cleanly", () => {
    const broken: PromotedWasm64BrushBackend = {
      addressBits: 64,
      memory64Active: true,
      mixPigmentsKm38Packed: () => 0xffffffff,
      binPromotedDabs: () => null,
      rasterizePromotedTile16x16: () => null,
    };
    const gate = verifyLabKernelPromotionGate(broken);
    expect(gate.promoted).toBe(false);
    expect(registerPromotedProductionBrushBackend(broken)?.promoted).toBe(false);
    expect(getPromotedProductionBrushBackend()).toBeNull();

    const fallbackPass = executePromotedBrushTilePass(
      [{ x: 10, y: 10, radius: 5, hardness: 0.8, flow: 1, colorRgba01: [0, 0, 0, 1], model: "dry-stamp" }],
      32,
      32,
    );
    expect(fallbackPass.backend).toBe("ts-fallback");
    expect(fallbackPass.dirtyTileCount).toBeGreaterThan(0);
  });
});
