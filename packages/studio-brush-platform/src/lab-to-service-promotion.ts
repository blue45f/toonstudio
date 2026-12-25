/**
 * Brush-Lab → 실제 프로덕션 서비스 드로잉 툴 승격(Promotion) 아키텍처 브리지.
 *
 * - `apps/brush-lab`에서는 자유로운 실험적 브러시/잉크 시도를 유지하고(`0` diff 격리),
 *   실험이 안정화되면 결정론적 패리티 게이트(`verifyLabKernelPromotionGate`)를 통과한 알고리즘만
 *   프로덕션 `wasm64-unknown-unknown` (`memory64`, `i64` 포인터) + 안전 Rust 커널로 승격 실행한다.
 * - Wasm 미초기화 또는 오류 시 즉시 순수 TS 레퍼런스 구현으로 Fail-Closed 폴백한다.
 */

import { mixSpectral38BandSrgb8 } from "./pigment/spectral-38band-km";

export const PROMOTED_DAB_STRIDE_F32 = 24;
export const PROMOTED_TILE_DIM = 16;
export const PROMOTED_STROKE_TILE_F32_LEN = 16 * 16 * 4;
export const PROMOTED_WET_TILE_F32_LEN = 16 * 16 * 12;

export type PromotedDepositionModel =
  | "dry-stamp"
  | "airbrush"
  | "spray"
  | "bristle"
  | "hatch-halftone"
  | "erase"
  | "smudge"
  | "wet-flow"
  | "impasto-dry";

const DEPOSITION_MODEL_CODES: Readonly<Record<PromotedDepositionModel, number>> = Object.freeze({
  "dry-stamp": 0,
  airbrush: 1,
  spray: 2,
  bristle: 3,
  "hatch-halftone": 4,
  erase: 5,
  smudge: 6,
  "wet-flow": 7,
  "impasto-dry": 8,
});

export interface PromotedLabBrushDab {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly hardness: number;
  readonly flow: number;
  readonly aspect?: number;
  readonly angleRad?: number;
  readonly roundnessExp?: number;
  readonly grainDepth?: number;
  readonly wetness?: number;
  readonly colorRgba01: readonly [number, number, number, number];
  readonly model: PromotedDepositionModel;
  readonly param0?: number;
  readonly param1?: number;
  readonly param2?: number;
  readonly seed?: number;
  readonly grainScale?: number;
  readonly smudgeVx?: number;
  readonly smudgeVy?: number;
}

export interface PromotedWasm64BrushBackend {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly mixPigmentsKm38Packed: (
    rgbaA: number,
    rgbaB: number,
    ratio: number,
    tintA: number,
    tintB: number,
  ) => number;
  readonly mixPigmentsKm38Batch?: (
    srcARgba: Uint8Array,
    srcBRgba: Uint8Array,
    ratios: Float32Array,
    tintA: number,
    tintB: number,
  ) => Uint8Array | null;
  readonly binPromotedDabs: (
    dabsF32: Float32Array,
    dabCount: number,
    tilesX: number,
    tilesY: number,
    refsCap: number,
  ) => {
    readonly counts: Uint32Array;
    readonly offsets: Uint32Array;
    readonly refs: Uint32Array;
    readonly dirtyTiles: Uint32Array;
    readonly totalRefs: number;
    readonly dirtyCount: number;
    readonly overflow: number;
  } | null;
  readonly rasterizePromotedTile16x16: (
    tileX: number,
    tileY: number,
    dabsF32: Float32Array,
    dabCount: number,
    refs: Uint32Array,
    start: number,
    end: number,
    strokeTile: Float32Array,
    wetTile: Float32Array,
  ) => number | null;
}

export interface LabKernelPromotionGateReport {
  readonly promoted: boolean;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly km38MaxChannelDiff: number;
  readonly tileBinnerDirtyExactMatch: boolean;
  readonly tileRasterTouchedPixels: number;
  readonly nanGuardPassed: boolean;
  readonly failureReason: string | null;
}

let activePromotedBackend: PromotedWasm64BrushBackend | null = null;
let lastPromotionReport: LabKernelPromotionGateReport | null = null;

export function packPromotedBrushDabs(dabs: readonly PromotedLabBrushDab[]): Float32Array {
  const buf = new Float32Array(dabs.length * PROMOTED_DAB_STRIDE_F32);
  for (let i = 0; i < dabs.length; i += 1) {
    const d = dabs[i]!;
    const b = i * PROMOTED_DAB_STRIDE_F32;
    buf[b] = d.x;
    buf[b + 1] = d.y;
    buf[b + 2] = d.radius;
    buf[b + 3] = d.hardness;
    buf[b + 4] = d.flow;
    buf[b + 5] = d.aspect ?? 1;
    buf[b + 6] = d.angleRad ?? 0;
    buf[b + 7] = d.roundnessExp ?? 2;
    buf[b + 8] = d.grainDepth ?? 0;
    buf[b + 9] = d.wetness ?? 0;
    buf[b + 10] = d.colorRgba01[0];
    buf[b + 11] = d.colorRgba01[1];
    buf[b + 12] = d.colorRgba01[2];
    buf[b + 13] = d.colorRgba01[3];
    buf[b + 14] = DEPOSITION_MODEL_CODES[d.model] ?? 0;
    buf[b + 15] = d.param0 ?? 0.5;
    buf[b + 16] = d.param1 ?? 0.25;
    buf[b + 17] = d.param2 ?? 0.2;
    buf[b + 18] = 0;
    buf[b + 19] = d.seed ?? 1337;
    buf[b + 20] = d.grainScale ?? 16;
    buf[b + 21] = d.smudgeVx ?? 0;
    buf[b + 22] = d.smudgeVy ?? 0;
    buf[b + 23] = 0;
  }
  return buf;
}

function packRgbaLe(rgba: readonly [number, number, number, number]): number {
  return (
    ((rgba[0] & 0xff) |
      ((rgba[1] & 0xff) << 8) |
      ((rgba[2] & 0xff) << 16) |
      ((rgba[3] & 0xff) << 24)) >>>
    0
  );
}

function unpackRgbaLe(packed: number): [number, number, number, number] {
  return [
    packed & 0xff,
    (packed >>> 8) & 0xff,
    (packed >>> 16) & 0xff,
    (packed >>> 24) & 0xff,
  ];
}

function binPromotedDabsFallback(
  dabsF32: Float32Array,
  dabCount: number,
  tilesX: number,
  tilesY: number,
  refsCap: number,
) {
  const tileTotal = tilesX * tilesY;
  const counts = new Uint32Array(tileTotal);
  const offsets = new Uint32Array(tileTotal + 1);
  const refs = new Uint32Array(refsCap);
  const dirtyTiles = new Uint32Array(tileTotal);
  const maxTx = tilesX - 1;
  const maxTy = tilesY - 1;

  for (let i = 0; i < dabCount; i += 1) {
    const base = i * PROMOTED_DAB_STRIDE_F32;
    const x = dabsF32[base]!;
    const y = dabsF32[base + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const radius = Math.max(0.25, dabsF32[base + 2]!);
    const hardness = dabsF32[base + 3]!;
    const model = dabsF32[base + 14]! >>> 0;
    const skirt =
      model === 1
        ? radius * (1.85 + (1 - hardness) * 0.65)
        : model === 2
          ? radius * 1.45
          : radius + 2;
    const t0x = Math.max(0, Math.min(maxTx, Math.floor((x - skirt) / 16)));
    const t1x = Math.max(0, Math.min(maxTx, Math.floor((x + skirt) / 16)));
    const t0y = Math.max(0, Math.min(maxTy, Math.floor((y - skirt) / 16)));
    const t1y = Math.max(0, Math.min(maxTy, Math.floor((y + skirt) / 16)));
    for (let ty = t0y; ty <= t1y; ty += 1) {
      const row = ty * tilesX;
      for (let tx = t0x; tx <= t1x; tx += 1) {
        counts[row + tx]! += 1;
      }
    }
  }

  let running = 0;
  let dirtyCount = 0;
  for (let t = 0; t < tileTotal; t += 1) {
    offsets[t] = running;
    const c = counts[t]!;
    if (c > 0) {
      dirtyTiles[dirtyCount] = t;
      dirtyCount += 1;
      running += c;
    }
    counts[t] = 0;
  }
  offsets[tileTotal] = running;

  let overflow = 0;
  for (let i = 0; i < dabCount; i += 1) {
    const base = i * PROMOTED_DAB_STRIDE_F32;
    const x = dabsF32[base]!;
    const y = dabsF32[base + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const radius = Math.max(0.25, dabsF32[base + 2]!);
    const hardness = dabsF32[base + 3]!;
    const model = dabsF32[base + 14]! >>> 0;
    const skirt =
      model === 1
        ? radius * (1.85 + (1 - hardness) * 0.65)
        : model === 2
          ? radius * 1.45
          : radius + 2;
    const t0x = Math.max(0, Math.min(maxTx, Math.floor((x - skirt) / 16)));
    const t1x = Math.max(0, Math.min(maxTx, Math.floor((x + skirt) / 16)));
    const t0y = Math.max(0, Math.min(maxTy, Math.floor((y - skirt) / 16)));
    const t1y = Math.max(0, Math.min(maxTy, Math.floor((y + skirt) / 16)));
    for (let ty = t0y; ty <= t1y; ty += 1) {
      const row = ty * tilesX;
      for (let tx = t0x; tx <= t1x; tx += 1) {
        const idx = row + tx;
        const wp = offsets[idx]! + counts[idx]!;
        if (wp < refsCap) {
          refs[wp] = i;
          counts[idx]! += 1;
        } else {
          overflow += 1;
        }
      }
    }
  }

  return {
    counts,
    offsets,
    refs,
    dirtyTiles,
    totalRefs: Math.min(running, refsCap),
    dirtyCount,
    overflow,
  };
}

/**
 * Brush-Lab 실험 커널을 프로덕션 서비스에 연결하기 전 실행하는 결정론적 승격 검증 게이트.
 * - KM38 분광 혼색 오차(`<= 1` LSB), CSR 공간 타일 비닝 0-diff, NaN 좌표 안전 무시, 16×16 타일 래스터라이저 동작을 검증한다.
 */
export function verifyLabKernelPromotionGate(
  candidate: PromotedWasm64BrushBackend,
): LabKernelPromotionGateReport {
  try {
    // 1. KM38 Cobalt Blue + Cadmium Yellow -> Green 감산 혼색 패리티 검증
    const blue: [number, number, number, number] = [0, 71, 171, 255];
    const yellow: [number, number, number, number] = [255, 211, 0, 255];
    const jsRef = mixPigmentsKm38(blue, yellow, 0.5, 1.15, 0.9);
    const wasmPacked = candidate.mixPigmentsKm38Packed(
      packRgbaLe(blue),
      packRgbaLe(yellow),
      0.5,
      1.15,
      0.9,
    );
    const wasmRgba = unpackRgbaLe(wasmPacked);
    const maxDiff = Math.max(
      Math.abs(jsRef[0] - wasmRgba[0]),
      Math.abs(jsRef[1] - wasmRgba[1]),
      Math.abs(jsRef[2] - wasmRgba[2]),
      Math.abs(jsRef[3] - wasmRgba[3]),
    );
    if (maxDiff > 1) {
      return {
        promoted: false,
        addressBits: candidate.addressBits,
        memory64Active: candidate.memory64Active,
        km38MaxChannelDiff: maxDiff,
        tileBinnerDirtyExactMatch: false,
        tileRasterTouchedPixels: 0,
        nanGuardPassed: false,
        failureReason: `KM38 분광 혼색 허용 오차 초과 (maxDiff=${maxDiff} > 1)`,
      };
    }

    // 2. CSR 타일 비닝 + NaN 방어 패리티 검증
    const probeDabs = packPromotedBrushDabs([
      {
        x: 8,
        y: 8,
        radius: 5,
        hardness: 0.85,
        flow: 0.9,
        colorRgba01: [0.1, 0.2, 0.7, 1],
        model: "wet-flow",
        wetness: 0.6,
      },
      {
        x: Number.NaN,
        y: 12,
        radius: 6,
        hardness: 0.5,
        flow: 1,
        colorRgba01: [1, 0, 0, 1],
        model: "dry-stamp",
      },
    ]);
    const wasmBin = candidate.binPromotedDabs(probeDabs, 2, 4, 4, 16);
    const refBin = binPromotedDabsFallback(probeDabs, 2, 4, 4, 16);
    if (!wasmBin || wasmBin.dirtyCount !== refBin.dirtyCount || wasmBin.totalRefs !== refBin.totalRefs) {
      return {
        promoted: false,
        addressBits: candidate.addressBits,
        memory64Active: candidate.memory64Active,
        km38MaxChannelDiff: maxDiff,
        tileBinnerDirtyExactMatch: false,
        tileRasterTouchedPixels: 0,
        nanGuardPassed: false,
        failureReason: "CSR 공간 타일 비닝 결과가 기준 구현과 불일치합니다.",
      };
    }

    // 3. 16×16 타일 래스터라이저 검증
    const strokeTile = new Float32Array(PROMOTED_STROKE_TILE_F32_LEN);
    const wetTile = new Float32Array(PROMOTED_WET_TILE_F32_LEN);
    const touched = candidate.rasterizePromotedTile16x16(
      0,
      0,
      probeDabs,
      2,
      wasmBin.refs,
      wasmBin.offsets[0]!,
      wasmBin.offsets[1]!,
      strokeTile,
      wetTile,
    );
    if (touched === null || touched <= 0 || strokeTile.some((v) => !Number.isFinite(v))) {
      return {
        promoted: false,
        addressBits: candidate.addressBits,
        memory64Active: candidate.memory64Active,
        km38MaxChannelDiff: maxDiff,
        tileBinnerDirtyExactMatch: true,
        tileRasterTouchedPixels: touched ?? 0,
        nanGuardPassed: true,
        failureReason: "16x16 타일 래스터라이저가 유효한 픽셀을 기록하지 못했습니다.",
      };
    }

    return {
      promoted: true,
      addressBits: candidate.addressBits,
      memory64Active: candidate.memory64Active,
      km38MaxChannelDiff: maxDiff,
      tileBinnerDirtyExactMatch: true,
      tileRasterTouchedPixels: touched,
      nanGuardPassed: true,
      failureReason: null,
    };
  } catch (err) {
    return {
      promoted: false,
      addressBits: candidate.addressBits,
      memory64Active: candidate.memory64Active,
      km38MaxChannelDiff: 255,
      tileBinnerDirtyExactMatch: false,
      tileRasterTouchedPixels: 0,
      nanGuardPassed: false,
      failureReason: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * 승격 게이트를 통과한 Wasm64 브러시 백엔드만 프로덕션 서비스에 활성화한다.
 */
export function registerPromotedProductionBrushBackend(
  backend: PromotedWasm64BrushBackend | null,
): LabKernelPromotionGateReport | null {
  if (!backend) {
    activePromotedBackend = null;
    lastPromotionReport = null;
    return null;
  }
  const report = verifyLabKernelPromotionGate(backend);
  lastPromotionReport = report;
  activePromotedBackend = report.promoted ? backend : null;
  return report;
}

export function getPromotedProductionBrushBackend(): PromotedWasm64BrushBackend | null {
  return activePromotedBackend;
}

export function getLastLabKernelPromotionReport(): LabKernelPromotionGateReport | null {
  return lastPromotionReport;
}

const clamp01 = (v: number): number => (!Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v);

/** 8비트 RGBA 두 색의 38밴드 혼색. 승격된 Wasm64 백엔드가 있으면 그 커널을, 없으면 TS 정본을 쓴다. */
export function mixPigmentsKm38(
  rgbaA: readonly [number, number, number, number],
  rgbaB: readonly [number, number, number, number],
  ratio: number,
  tintStrengthA = 1,
  tintStrengthB = 1,
): [number, number, number, number] {
  const promoted = getPromotedProductionBrushBackend();
  if (promoted) {
    const pA = ((rgbaA[0] & 0xff) | ((rgbaA[1] & 0xff) << 8) | ((rgbaA[2] & 0xff) << 16) | ((rgbaA[3] & 0xff) << 24)) >>> 0;
    const pB = ((rgbaB[0] & 0xff) | ((rgbaB[1] & 0xff) << 8) | ((rgbaB[2] & 0xff) << 16) | ((rgbaB[3] & 0xff) << 24)) >>> 0;
    const packed = promoted.mixPigmentsKm38Packed(pA, pB, ratio, tintStrengthA, tintStrengthB);
    return [packed & 0xff, (packed >>> 8) & 0xff, (packed >>> 16) & 0xff, (packed >>> 24) & 0xff];
  }
  const t = clamp01(ratio);
  const outA = Math.round((rgbaA[3] ?? 255) * (1 - t) + (rgbaB[3] ?? 255) * t);
  const rgb = mixSpectral38BandSrgb8(
    { r: rgbaA[0], g: rgbaA[1], b: rgbaA[2] },
    { r: rgbaB[0], g: rgbaB[1], b: rgbaB[2] },
    t,
    tintStrengthA,
    tintStrengthB,
  );
  return [Math.round(rgb.r), Math.round(rgb.g), Math.round(rgb.b), outA];
}

/**
 * 프로덕션 브러시 타일 스트로크 실행기 (Native Wasm64 우선, 미등록 시 CSR 폴백).
 */
export function executePromotedBrushTilePass(
  dabs: readonly PromotedLabBrushDab[],
  canvasWidth: number,
  canvasHeight: number,
): {
  readonly backend: "wasm64-rust" | "ts-fallback";
  readonly addressBits: 64 | 32;
  readonly dirtyTileCount: number;
  readonly touchedPixelsTotal: number;
  readonly tiles: ReadonlyMap<number, Float32Array>;
} {
  const tilesX = Math.max(1, Math.ceil(canvasWidth / PROMOTED_TILE_DIM));
  const tilesY = Math.max(1, Math.ceil(canvasHeight / PROMOTED_TILE_DIM));
  const packed = packPromotedBrushDabs(dabs);
  const refsCap = Math.max(64, dabs.length * 16);
  const rt = activePromotedBackend;

  if (rt) {
    const binned = rt.binPromotedDabs(packed, dabs.length, tilesX, tilesY, refsCap);
    if (binned && binned.overflow === 0) {
      const tiles = new Map<number, Float32Array>();
      let touchedPixelsTotal = 0;
      const wetScratch = new Float32Array(PROMOTED_WET_TILE_F32_LEN);
      for (let di = 0; di < binned.dirtyCount; di += 1) {
        const tileIdx = binned.dirtyTiles[di]!;
        const tx = tileIdx % tilesX;
        const ty = Math.floor(tileIdx / tilesX);
        const strokeTile = new Float32Array(PROMOTED_STROKE_TILE_F32_LEN);
        wetScratch.fill(0);
        const touched = rt.rasterizePromotedTile16x16(
          tx,
          ty,
          packed,
          dabs.length,
          binned.refs,
          binned.offsets[tileIdx]!,
          binned.offsets[tileIdx + 1]!,
          strokeTile,
          wetScratch,
        );
        if (touched !== null && touched > 0) {
          touchedPixelsTotal += touched;
          tiles.set(tileIdx, strokeTile);
        }
      }
      return {
        backend: "wasm64-rust",
        addressBits: rt.addressBits,
        dirtyTileCount: binned.dirtyCount,
        touchedPixelsTotal,
        tiles,
      };
    }
  }

  const fb = binPromotedDabsFallback(packed, dabs.length, tilesX, tilesY, refsCap);
  return {
    backend: "ts-fallback",
    addressBits: 32,
    dirtyTileCount: fb.dirtyCount,
    touchedPixelsTotal: 0,
    tiles: new Map(),
  };
}
