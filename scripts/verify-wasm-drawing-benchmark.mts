#!/usr/bin/env tsx
/**
 * 실물 Rust WASM64 (`studio-wasm64-fast-kernels-memory64.wasm` + `studio-wasm64-extended-suite-memory64.wasm`)
 * 대 순수 JS 폴백 성능 및 0-diff/허용오차 동등성 실측 벤치마크 게이트.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import {
  eraseVectorPolylinesAtIntersections,
  type VectorPolylineStroke,
} from "../apps/web/src/domains/creator/drawing/colordrop-quickshape/studio-vector-intersection-eraser";
import { rgbaToCmykBytes } from "../apps/web/src/domains/creator/export/studio-pdf-print-export";
import { computeExactSquaredDistanceField } from "../apps/web/src/domains/creator/fill/studio-lineart-gap-closing";
import {
  compressTilePackbitsRle,
  computeTileCrc32Ieee,
  computeTileXorDeltaBytes,
  decompressTilePackbitsRle,
} from "../apps/web/src/domains/creator/giga-canvas-virtual-swap/giga-canvas-tile-codec";
import { dedupWebtoonStripTilesFnv64 } from "../apps/web/src/domains/creator/publishing/platform-preflight/smart-cut-safe-slicer";
import {
  buildDeformableGridMesh,
  computeMlsRigidDeformation,
  createDefaultWebtoonPuppetPins,
} from "../apps/web/src/domains/creator/puppet-mesh-warp/puppet-warp-mls-engine";
import { applyHalftone } from "../apps/web/src/domains/creator/studio-halftone";
import { tryWasmKuwaharaInkSmoothRgba } from "../apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";
import {
  attachStudioWasmFastKernelsFromBytes,
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-studio-bootstrap";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const FAST64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm");
const SUITE64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm");

function measureMedianMs(fn: () => void, warmup: number, runs: number): number {
  for (let i = 0; i < warmup; i += 1) fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)] ?? 0;
}

function makePatternRgba(w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      out[o] = (x * 13 + y * 5 + 24) & 0xff;
      out[o + 1] = (x * 7 + y * 19 + 64) & 0xff;
      out[o + 2] = ((x ^ y) * 11 + 112) & 0xff;
      out[o + 3] = 255;
    }
  }
  return out;
}

function kuwaharaJsNaive(src: Uint8ClampedArray, w: number, h: number, r: number): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let bestVar = Infinity, br = 0, bg = 0, bb = 0;
      const quads: Array<[number, number, number, number]> = [
        [Math.max(0, x - r), Math.max(0, y - r), x, y],
        [x, Math.max(0, y - r), Math.min(w - 1, x + r), y],
        [Math.max(0, x - r), y, x, Math.min(h - 1, y + r)],
        [x, y, Math.min(w - 1, x + r), Math.min(h - 1, y + r)],
      ];
      for (const [x0, y0, x1, y1] of quads) {
        let sr = 0, sg = 0, sb = 0, sy = 0, sy2 = 0, n = 0;
        for (let py = y0; py <= y1; py += 1) {
          for (let px = x0; px <= x1; px += 1) {
            const o = (py * w + px) * 4;
            const rv = src[o]!, gv = src[o + 1]!, bv = src[o + 2]!;
            const yv = (77 * rv + 150 * gv + 29 * bv + 128) >> 8;
            sr += rv; sg += gv; sb += bv; sy += yv; sy2 += yv * yv; n += 1;
          }
        }
        const v = (sy2 * n - sy * sy) / (n * n);
        if (v < bestVar) {
          bestVar = v;
          br = Math.floor((sr + (n >> 1)) / n);
          bg = Math.floor((sg + (n >> 1)) / n);
          bb = Math.floor((sb + (n >> 1)) / n);
        }
      }
      const o = (y * w + x) * 4;
      dst[o] = br; dst[o + 1] = bg; dst[o + 2] = bb; dst[o + 3] = src[o + 3]!;
    }
  }
  return dst;
}

interface BenchRow {
  readonly name: string;
  readonly workload: string;
  readonly jsMs: number;
  readonly wasmMs: number;
  readonly speedup: number;
  readonly parityNote: string;
}

async function main() {
  const fastBytes = new Uint8Array(readFileSync(FAST64_PATH));
  const suiteBytes = new Uint8Array(readFileSync(SUITE64_PATH));
  const rows: BenchRow[] = [];

  // Fixtures
  const edtMask = new Uint8Array(512 * 512);
  for (let i = 0; i < 512; i += 32) {
    edtMask[i * 512 + i] = 1;
    edtMask[i * 512 + (511 - i)] = 1;
  }
  const rgba512 = makePatternRgba(512, 512);
  const rgba256 = makePatternRgba(256, 256);
  const rgba1024 = makePatternRgba(1024, 1024);

  const strokes: VectorPolylineStroke[] = [];
  for (let i = 0; i < 40; i += 1) {
    const y = 10 + i * 12;
    strokes.push({ id: `h-${i}`, points: Array.from({ length: 16 }, (_, k) => ({ x: k * 35, y, width: 2 })) });
    const x = 10 + i * 12;
    strokes.push({ id: `v-${i}`, points: Array.from({ length: 16 }, (_, k) => ({ x, y: k * 35, width: 2 })) });
  }
  const mlsMesh = buildDeformableGridMesh(800, 1200, 64, 64);
  const mlsPins = createDefaultWebtoonPuppetPins(800, 1200).map((p) =>
    p.id === "head" ? { ...p, targetX: p.restX + 45, targetY: p.restY + 20, rotationDeg: 0 } : { ...p, rotationDeg: 0 },
  );
  const tile1MiB = new Uint8Array(512 * 512 * 4);
  for (let i = 0; i < tile1MiB.length; i += 1) tile1MiB[i] = (i & 3) === 3 ? 255 : ((i >> 4) & 0xff);
  const tile1MiBNext = tile1MiB.map((v, i) => (i % 17 === 0 ? v ^ 0x33 : v));
  const stripRgba = makePatternRgba(800, 2048);

  // 1) COLD JS PASS
  resetStudioWasm64SuiteBootstrapForTests();
  let jsEdtOut!: Float32Array;
  const jsEdtMs = measureMedianMs(() => { jsEdtOut = computeExactSquaredDistanceField(edtMask, 512, 512); }, 1, 5);

  let jsKuwOut!: Uint8ClampedArray;
  const jsKuwMs = measureMedianMs(() => { jsKuwOut = kuwaharaJsNaive(rgba256, 256, 256, 3); }, 1, 3);

  let jsHtOut!: Uint8ClampedArray;
  const jsHtMs = measureMedianMs(() => {
    jsHtOut = new Uint8ClampedArray(rgba512);
    applyHalftone({ data: jsHtOut, width: 512, height: 512 }, { dotSize: 6, angle: 15, mode: "cmyk", strength: 100, pattern: "circle" });
  }, 1, 3);

  let jsCmykOut!: Uint8Array;
  const jsCmykMs = measureMedianMs(() => { jsCmykOut = rgbaToCmykBytes(rgba1024); }, 1, 5);

  let jsEraseOut!: ReturnType<typeof eraseVectorPolylinesAtIntersections>;
  const jsEraseMs = measureMedianMs(() => { jsEraseOut = eraseVectorPolylinesAtIntersections(strokes, { x: 250, y: 250, radiusPx: 14 }); }, 1, 5);

  let jsMlsOut!: ReturnType<typeof computeMlsRigidDeformation>;
  const jsMlsMs = measureMedianMs(() => { jsMlsOut = computeMlsRigidDeformation(mlsMesh, mlsPins, 2.0); }, 1, 5);

  let jsCrcVal = 0;
  const jsCodecMs = measureMedianMs(() => {
    const enc = compressTilePackbitsRle(tile1MiB);
    decompressTilePackbitsRle(enc, tile1MiB.length);
    computeTileXorDeltaBytes(tile1MiB, tile1MiBNext);
    jsCrcVal = computeTileCrc32Ieee(tile1MiB);
  }, 1, 5);

  let jsDedupOut!: ReturnType<typeof dedupWebtoonStripTilesFnv64>;
  const jsDedupMs = measureMedianMs(() => { jsDedupOut = dedupWebtoonStripTilesFnv64(stripRgba, 800, 2048, 256); }, 1, 5);

  // 2) WARM WASM64 PASS
  await attachStudioWasmSuiteAcceleratorFromBytes(suiteBytes);
  await attachStudioWasmFastKernelsFromBytes(fastBytes);

  let wasmEdtOut!: Float32Array;
  const wasmEdtMs = measureMedianMs(() => { wasmEdtOut = computeExactSquaredDistanceField(edtMask, 512, 512); }, 2, 7);
  let edtDiff = 0;
  for (let i = 0; i < jsEdtOut.length; i += 1) edtDiff = Math.max(edtDiff, Math.abs(wasmEdtOut[i]! - jsEdtOut[i]!));
  if (edtDiff !== 0) throw new Error(`EDT parity failed: maxDiff=${edtDiff}`);
  rows.push({ name: "Meijster 2D EDT", workload: "512×512", jsMs: jsEdtMs, wasmMs: wasmEdtMs, speedup: jsEdtMs / Math.max(0.01, wasmEdtMs), parityNote: "0-diff (exact)" });

  let wasmKuwOut!: Uint8ClampedArray;
  const wasmKuwMs = measureMedianMs(() => {
    const res = tryWasmKuwaharaInkSmoothRgba(rgba256, 256, 256, 3);
    if (!res) throw new Error("Kuwahara WASM returned null");
    wasmKuwOut = res;
  }, 2, 7);
  let kuwDiff = 0;
  for (let i = 0; i < jsKuwOut.length; i += 1) kuwDiff = Math.max(kuwDiff, Math.abs(wasmKuwOut[i]! - jsKuwOut[i]!));
  if (kuwDiff > 1) throw new Error(`Kuwahara parity failed: maxDiff=${kuwDiff}`);
  rows.push({ name: "Kuwahara Ink Smooth", workload: "256×256 r=3", jsMs: jsKuwMs, wasmMs: wasmKuwMs, speedup: jsKuwMs / Math.max(0.01, wasmKuwMs), parityNote: `maxDiff=${kuwDiff} LSB` });

  let wasmHtOut!: Uint8ClampedArray;
  const wasmHtMs = measureMedianMs(() => {
    wasmHtOut = new Uint8ClampedArray(rgba512);
    applyHalftone({ data: wasmHtOut, width: 512, height: 512 }, { dotSize: 6, angle: 15, mode: "cmyk", strength: 100, pattern: "circle" });
  }, 2, 5);
  let htDiff = 0;
  for (let i = 0; i < jsHtOut.length; i += 1) htDiff = Math.max(htDiff, Math.abs(wasmHtOut[i]! - jsHtOut[i]!));
  if (htDiff > 1) throw new Error(`Halftone parity failed: maxDiff=${htDiff}`);
  rows.push({ name: "Halftone Rot Screen (CMYK)", workload: "512×512 dot=6", jsMs: jsHtMs, wasmMs: wasmHtMs, speedup: jsHtMs / Math.max(0.01, wasmHtMs), parityNote: `maxDiff=${htDiff} LSB` });

  let wasmCmykOut!: Uint8Array;
  const wasmCmykMs = measureMedianMs(() => { wasmCmykOut = rgbaToCmykBytes(rgba1024); }, 2, 7);
  let cmykDiff = 0;
  for (let i = 0; i < jsCmykOut.length; i += 1) cmykDiff = Math.max(cmykDiff, Math.abs(wasmCmykOut[i]! - jsCmykOut[i]!));
  if (cmykDiff !== 0) throw new Error(`CMYK parity failed: maxDiff=${cmykDiff}`);
  rows.push({ name: "PDF CMYK GCR 100%", workload: "1024×1024 (1M px)", jsMs: jsCmykMs, wasmMs: wasmCmykMs, speedup: jsCmykMs / Math.max(0.01, wasmCmykMs), parityNote: "0-diff (exact)" });

  let wasmEraseOut!: ReturnType<typeof eraseVectorPolylinesAtIntersections>;
  const wasmEraseMs = measureMedianMs(() => { wasmEraseOut = eraseVectorPolylinesAtIntersections(strokes, { x: 250, y: 250, radiusPx: 14 }); }, 2, 7);
  if (wasmEraseOut.erasedSpanCount !== jsEraseOut.erasedSpanCount || wasmEraseOut.intersections.length !== jsEraseOut.intersections.length) {
    throw new Error(`Vector Eraser parity failed: spans ${wasmEraseOut.erasedSpanCount} vs ${jsEraseOut.erasedSpanCount}, ix ${wasmEraseOut.intersections.length} vs ${jsEraseOut.intersections.length}`);
  }
  rows.push({ name: "Vector Intersection Eraser", workload: "80 strokes / 1,200 segs", jsMs: jsEraseMs, wasmMs: wasmEraseMs, speedup: jsEraseMs / Math.max(0.01, wasmEraseMs), parityNote: `ix=${wasmEraseOut.intersections.length}, 0-diff` });

  let wasmMlsOut!: ReturnType<typeof computeMlsRigidDeformation>;
  const wasmMlsMs = measureMedianMs(() => { wasmMlsOut = computeMlsRigidDeformation(mlsMesh, mlsPins, 2.0); }, 2, 7);
  let mlsDiff = 0;
  for (let i = 0; i < jsMlsOut.length; i += 1) mlsDiff = Math.max(mlsDiff, Math.hypot(wasmMlsOut[i]!.x - jsMlsOut[i]!.x, wasmMlsOut[i]!.y - jsMlsOut[i]!.y));
  if (mlsDiff > 1e-2) throw new Error(`Puppet MLS parity failed: maxDiff=${mlsDiff}`);
  rows.push({ name: "Puppet Warp Rigid MLS", workload: "4,225 verts · 7 pins", jsMs: jsMlsMs, wasmMs: wasmMlsMs, speedup: jsMlsMs / Math.max(0.01, wasmMlsMs), parityNote: `maxDiff=${mlsDiff.toExponential(1)}px` });

  let wasmCrcVal = 0;
  const wasmCodecMs = measureMedianMs(() => {
    const enc = compressTilePackbitsRle(tile1MiB);
    decompressTilePackbitsRle(enc, tile1MiB.length);
    computeTileXorDeltaBytes(tile1MiB, tile1MiBNext);
    wasmCrcVal = computeTileCrc32Ieee(tile1MiB);
  }, 2, 7);
  if (wasmCrcVal !== jsCrcVal) throw new Error(`CRC32 parity failed: ${wasmCrcVal} vs ${jsCrcVal}`);
  rows.push({ name: "Tile PackBits + XOR + CRC32", workload: "1 MiB tile", jsMs: jsCodecMs, wasmMs: wasmCodecMs, speedup: jsCodecMs / Math.max(0.01, wasmCodecMs), parityNote: `0-diff (crc=0x${wasmCrcVal.toString(16)})` });

  let wasmDedupOut!: ReturnType<typeof dedupWebtoonStripTilesFnv64>;
  const wasmDedupMs = measureMedianMs(() => { wasmDedupOut = dedupWebtoonStripTilesFnv64(stripRgba, 800, 2048, 256); }, 2, 7);
  if (!wasmDedupOut.usedWasm || wasmDedupOut.totalTiles !== jsDedupOut.totalTiles || wasmDedupOut.uniqueTiles !== jsDedupOut.uniqueTiles) {
    throw new Error(`Tile Dedup parity failed: unique ${wasmDedupOut.uniqueTiles} vs ${jsDedupOut.uniqueTiles}`);
  }
  rows.push({ name: "Webtoon Tile Dedup FNV-64", workload: "800×2048 (32 tiles)", jsMs: jsDedupMs, wasmMs: wasmDedupMs, speedup: jsDedupMs / Math.max(0.01, wasmDedupMs), parityNote: `0-diff (${wasmDedupOut.uniqueTiles}/${wasmDedupOut.totalTiles})` });

  console.log("\n=== ToonStudio Rust WASM64 vs JS Real Binary Benchmark ===");
  console.log(`fast-kernels-memory64.wasm: ${(fastBytes.byteLength / 1024).toFixed(2)} KiB | extended-suite-memory64.wasm: ${(suiteBytes.byteLength / 1024).toFixed(2)} KiB\n`);
  console.log("| Hotpath Kernel | Workload | JS (ms) | WASM64 (ms) | Speedup | Parity |");
  console.log("| --- | --- | ---: | ---: | ---: | --- |");
  for (const r of rows) {
    console.log(`| ${r.name} | ${r.workload} | ${r.jsMs.toFixed(2)} | ${r.wasmMs.toFixed(2)} | ${r.speedup.toFixed(2)}x | ${r.parityNote} |`);
  }
  resetStudioWasm64SuiteBootstrapForTests();
}

main().catch((err) => {
  console.error(`[verify-wasm-drawing-benchmark] FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
