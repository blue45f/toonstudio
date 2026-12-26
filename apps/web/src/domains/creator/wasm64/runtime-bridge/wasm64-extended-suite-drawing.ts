/**
 * `studio-wasm64-extended-suite-memory64.wasm` (`wasm64-unknown-unknown`, `memory64` `i64`)
 * Wave-4 프로 드로잉 툴 9종 C-ABI 타입 안전 래퍼 (`withArena` 0-누수 보장).
 */

import {
  assertFfiOk,
  packRgbaInput,
  type ExtendedSuiteArenaManager,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";
import type {
  WasmCubeLut3dOptions,
  WasmDelaunayResult,
  WasmDodgeBurnKernelMode,
  WasmDodgeBurnOptions,
  WasmDodgeBurnTonalRange,
  WasmHealCloneOptions,
  WasmLiquifyFieldOptions,
  WasmRasterAdjustmentKind,
  WasmSmudgeStrokeOptions,
  WasmStabilizerMode,
} from "./wasm64-extended-suite-types";

function resolveDodgeBurnModeCode(mode: WasmDodgeBurnKernelMode): number {
  switch (mode) {
    case "dodge":
      return 0;
    case "burn":
      return 1;
    case "sponge-saturate":
      return 2;
    case "sponge-desaturate":
      return 3;
  }
}

function resolveTonalRangeCode(range: WasmDodgeBurnTonalRange | undefined): number {
  switch (range) {
    case "shadows":
      return 0;
    case "highlights":
      return 2;
    case "midtones":
    default:
      return 1;
  }
}

function resolveAdjustmentKindCode(kind: WasmRasterAdjustmentKind): number {
  switch (kind) {
    case "brightness-contrast":
      return 0;
    case "exposure":
      return 1;
    case "vibrance":
      return 2;
    case "invert":
      return 3;
    case "posterize":
      return 4;
    case "threshold":
      return 5;
    case "black-white":
      return 6;
    case "photo-filter":
      return 7;
    case "selective-color":
      return 8;
  }
}

function readRgbaOutput(
  arena: {
    readonly readU8: (ptr: number, len: number) => Uint8Array;
    readonly readU8Into: (ptr: number, len: number, target: Uint8Array | Uint8ClampedArray) => void;
  },
  ptr: number,
  target: Uint8Array | Uint8ClampedArray,
  mutateInPlace: boolean | undefined,
): Uint8Array {
  if (mutateInPlace) {
    arena.readU8Into(ptr, target.length, target);
    return target instanceof Uint8Array
      ? target
      : new Uint8Array(target.buffer, target.byteOffset, target.byteLength);
  }
  return arena.readU8(ptr, target.length);
}

const ADJUSTMENT_PARAMS40_SCRATCH = new Float32Array(40);

export function createExtendedDrawingProOps(
  e: RawExtendedSuiteExports,
  manager: ExtendedSuiteArenaManager,
) {
  return {
    smudgeStrokeRgba(
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      pointsXy: Float32Array,
      options: WasmSmudgeStrokeOptions,
    ): { readonly output: Uint8Array; readonly dabCount: number } {
      if ((pointsXy.length & 1) !== 0) {
        throw new RangeError("smudgeStrokeRgba pointsXy 길이는 짝수(x,y 쌍)여야 해요");
      }
      return manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba);
        const pointCount = pointsXy.length >>> 1;
        const ptsPtr = pointCount > 0 ? arena.copyF32(pointsXy) : 0;
        const fingerPacked = options.fingerRgba ? packRgbaInput(options.fingerRgba) : 0xff000000;
        const paramsPtr = arena.copyF32([
          options.radiusPx,
          options.strength,
          options.hardness ?? -1,
          options.fingerAmount ?? 0,
          options.fingerDecay ?? 0.18,
        ]);
        const dabCount = assertFfiOk(
          e.wasm_smudge_stroke_rgba(
            rgbaPtr,
            width >>> 0,
            height >>> 0,
            ptsPtr,
            pointCount >>> 0,
            fingerPacked,
            paramsPtr,
          ),
          "wasm_smudge_stroke_rgba",
        );
        return { output: readRgbaOutput(arena, rgbaPtr, rgba, options.mutateInPlace), dabCount };
      });
    },

    dodgeBurnStrokeRgba(
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      pointsXy: Float32Array,
      options: WasmDodgeBurnOptions,
    ): { readonly output: Uint8Array; readonly dabCount: number } {
      if ((pointsXy.length & 1) !== 0) {
        throw new RangeError("dodgeBurnStrokeRgba pointsXy 길이는 짝수(x,y 쌍)여야 해요");
      }
      return manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba);
        const pointCount = pointsXy.length >>> 1;
        const ptsPtr = pointCount > 0 ? arena.copyF32(pointsXy) : 0;
        const paramsPtr = arena.copyF32([
          options.radiusPx,
          options.hardness,
          options.exposure,
          options.colorGlowShift ?? 0,
        ]);
        const dabCount = assertFfiOk(
          e.wasm_dodge_burn_stroke_rgba(
            rgbaPtr,
            width >>> 0,
            height >>> 0,
            ptsPtr,
            pointCount >>> 0,
            resolveDodgeBurnModeCode(options.mode),
            resolveTonalRangeCode(options.range),
            options.protectTones ? 1 : 0,
            paramsPtr,
          ),
          "wasm_dodge_burn_stroke_rgba",
        );
        return { output: readRgbaOutput(arena, rgbaPtr, rgba, options.mutateInPlace), dabCount };
      });
    },

    healCloneDabsRgba(
      srcRgba: Uint8Array | Uint8ClampedArray,
      srcWidth: number,
      srcHeight: number,
      dstRgba: Uint8Array | Uint8ClampedArray,
      dstWidth: number,
      dstHeight: number,
      dabsSrcDestXy: Float32Array,
      options: WasmHealCloneOptions,
    ): { readonly output: Uint8Array; readonly appliedDabs: number } {
      if ((dabsSrcDestXy.length & 3) !== 0) {
        throw new RangeError("healCloneDabsRgba dabsSrcDestXy 길이는 4의 배수여야 해요");
      }
      return manager.withArena((arena) => {
        const srcPtr = arena.copyU8(srcRgba);
        const dstPtr = arena.copyU8(dstRgba);
        const dabCount = dabsSrcDestXy.length >>> 2;
        const dabsPtr = dabCount > 0 ? arena.copyF32(dabsSrcDestXy) : 0;
        const flags =
          (options.mode === "heal" ? 1 : 0) | (options.meanFromSrcForDest ? 2 : 0);
        const appliedDabs = assertFfiOk(
          e.wasm_heal_clone_dabs_rgba(
            srcPtr,
            srcWidth >>> 0,
            srcHeight >>> 0,
            dstPtr,
            dstWidth >>> 0,
            dstHeight >>> 0,
            dabsPtr,
            dabCount >>> 0,
            options.radiusPx,
            options.hardness,
            options.opacity,
            flags >>> 0,
          ),
          "wasm_heal_clone_dabs_rgba",
        );
        return { output: readRgbaOutput(arena, dstPtr, dstRgba, options.mutateDstInPlace), appliedDabs };
      });
    },

    liquifyFieldRgba(
      srcRgba: Uint8Array | Uint8ClampedArray,
      dstRgba: Uint8Array | Uint8ClampedArray,
      bufWidth: number,
      bufHeight: number,
      dx: Float32Array,
      dy: Float32Array,
      options: WasmLiquifyFieldOptions,
    ): { readonly output: Uint8Array; readonly modifiedPixels: number } {
      return manager.withArena((arena) => {
        const srcPtr = arena.copyU8(srcRgba);
        const dstPtr = arena.copyU8(dstRgba);
        const dxPtr = arena.copyF32(dx);
        const dyPtr = arena.copyF32(dy);
        const specPtr = arena.copyI32([
          options.fieldOriginX | 0,
          options.fieldOriginY | 0,
          options.fieldWidth | 0,
          options.fieldHeight | 0,
          (options.regionOriginX ?? 0) | 0,
          (options.regionOriginY ?? 0) | 0,
          (options.canvasWidth ?? bufWidth) | 0,
          (options.canvasHeight ?? bufHeight) | 0,
        ]);
        const modifiedPixels = assertFfiOk(
          e.wasm_liquify_field_rgba(
            srcPtr,
            dstPtr,
            bufWidth >>> 0,
            bufHeight >>> 0,
            dxPtr,
            dyPtr,
            specPtr,
          ),
          "wasm_liquify_field_rgba",
        );
        return { output: readRgbaOutput(arena, dstPtr, dstRgba, options.mutateDstInPlace), modifiedPixels };
      });
    },

    scanFloodRegionMask(
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      startX: number,
      startY: number,
      tolerance = 32,
    ): { readonly mask: Uint8Array; readonly matchedPixels: number } {
      return manager.withArena((arena) => {
        const pixels = width * height;
        const rgbaPtr = arena.copyU8(rgba);
        const maskPtr = arena.zeroU8(pixels);
        const matchedPixels = assertFfiOk(
          e.wasm_scan_flood_region_mask(
            rgbaPtr,
            maskPtr,
            width >>> 0,
            height >>> 0,
            startX >>> 0,
            startY >>> 0,
            Math.max(0, Math.round(tolerance)) >>> 0,
          ),
          "wasm_scan_flood_region_mask",
        );
        return { mask: arena.readU8(maskPtr, pixels), matchedPixels };
      });
    },

    applyRasterAdjustmentRgba(
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      kind: WasmRasterAdjustmentKind,
      params40: Float32Array | readonly number[],
      mutateInPlace = false,
    ): { readonly output: Uint8Array; readonly processedPixels: number } {
      ADJUSTMENT_PARAMS40_SCRATCH.fill(0);
      const limit = Math.min(40, params40.length);
      for (let i = 0; i < limit; i += 1) ADJUSTMENT_PARAMS40_SCRATCH[i] = params40[i] ?? 0;
      return manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba);
        const paramsPtr = arena.copyF32(ADJUSTMENT_PARAMS40_SCRATCH);
        const processedPixels = assertFfiOk(
          e.wasm_apply_raster_adjustment_rgba(
            rgbaPtr,
            width >>> 0,
            height >>> 0,
            resolveAdjustmentKindCode(kind),
            paramsPtr,
          ),
          "wasm_apply_raster_adjustment_rgba",
        );
        return { output: readRgbaOutput(arena, rgbaPtr, rgba, mutateInPlace), processedPixels };
      });
    },

    applyCubeLut3dRgba(
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      lutTable: Float32Array | readonly number[],
      options: WasmCubeLut3dOptions,
    ): { readonly output: Uint8Array; readonly processedPixels: number } {
      return manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba);
        const lutPtr = arena.copyF32(lutTable);
        const processedPixels = assertFfiOk(
          e.wasm_apply_cube_lut_3d_rgba(
            rgbaPtr,
            width >>> 0,
            height >>> 0,
            lutPtr,
            options.lutSize >>> 0,
            options.bgrOrder ? 1 : 0,
          ),
          "wasm_apply_cube_lut_3d_rgba",
        );
        return { output: readRgbaOutput(arena, rgbaPtr, rgba, options.mutateInPlace), processedPixels };
      });
    },

    stabilizeStrokeSamples(
      samplesXyt: Float64Array,
      mode: WasmStabilizerMode,
      strength: number,
    ): Float64Array {
      if (samplesXyt.length % 3 !== 0) {
        throw new RangeError("stabilizeStrokeSamples samplesXyt 길이는 3의 배수(x,y,tMs)여야 해요");
      }
      const sampleCount = samplesXyt.length / 3;
      if (sampleCount === 0) return new Float64Array(0);
      return manager.withArena((arena) => {
        const inPtr = arena.copyF64(samplesXyt);
        const outPtr = arena.zeroF64(sampleCount * 2);
        const modeCode = mode === "none" ? 0 : mode === "ema" ? 1 : 2;
        const done = assertFfiOk(
          e.wasm_stabilize_stroke_samples(inPtr, sampleCount >>> 0, modeCode, strength, outPtr),
          "wasm_stabilize_stroke_samples",
        );
        return arena.readF64(outPtr, done * 2);
      });
    },

    delaunayTriangulate2d(pointsXy: Float64Array): WasmDelaunayResult {
      if ((pointsXy.length & 1) !== 0) {
        throw new RangeError("delaunayTriangulate2d pointsXy 길이는 짝수(x,y 쌍)여야 해요");
      }
      const pointCount = pointsXy.length >>> 1;
      if (pointCount < 3) {
        return { trianglesU32: new Uint32Array(0), triangleCount: 0 };
      }
      return manager.withArena((arena) => {
        const ptsPtr = arena.copyF64(pointsXy);
        const needed = assertFfiOk(
          e.wasm_delaunay_triangulate_2d(ptsPtr, pointCount >>> 0, 0, 0),
          "wasm_delaunay_triangulate_2d(count)",
        );
        if (needed === 0) {
          return { trianglesU32: new Uint32Array(0), triangleCount: 0 };
        }
        const outPtr = arena.zeroU32(needed * 3);
        const written = assertFfiOk(
          e.wasm_delaunay_triangulate_2d(ptsPtr, pointCount >>> 0, outPtr, needed >>> 0),
          "wasm_delaunay_triangulate_2d(write)",
        );
        return {
          trianglesU32: arena.readU32(outPtr, written * 3),
          triangleCount: written,
        };
      });
    },
  };
}
