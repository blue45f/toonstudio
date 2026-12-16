/**
 * 내추럴 미디어(만화 딥펜·유화 임파스토·2D↔3D Linked-Ink) 및
 * 습식 매체·듀얼 브러시·웹툰 핀홀/블리드 QA 14개 C-ABI 확장 스위트 래퍼.
 *
 * 모든 호출은 `ExtendedSuiteArenaManager.withArena` 스코프 내에서 동작하여
 * 정상·예외 경로 모두 선형 메모리 누수 0건을 보장한다.
 */

import {
  assertFfiOk,
  type ExtendedSuiteArenaManager,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";

interface RawNaturalMediaQaExports {
  readonly wasm_natural_media_qa_capabilities: () => number;
  readonly wasm_dip_pen_nib_flex_batch: (
    stateF32Ptr: number,
    pressuresPtr: number,
    dtMsPtr: number,
    count: number,
    specF32Ptr: number,
    outF32Ptr: number,
  ) => number;
  readonly wasm_dip_pen_railroad_lut: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    crossPos: number,
    sampleCount: number,
    outLutPtr: number,
    outMetaPtr: number,
  ) => number;
  readonly wasm_impasto_oil_deposit_and_push: (
    mode: number,
    width: number,
    height: number,
    heightPtr: number,
    basePtr: number,
    wetPtr: number,
    crPtr: number,
    cgPtr: number,
    cbPtr: number,
    auxF32Ptr: number,
    dirXyI8Ptr: number,
    paramsF32Ptr: number,
  ) => number;
  readonly wasm_impasto_bingham_and_normals: (
    mode: number,
    width: number,
    height: number,
    heightPtr: number,
    basePtr: number,
    wetPtr: number,
    crPtr: number,
    cgPtr: number,
    cbPtr: number,
    paramsF32Ptr: number,
    outF32Ptr: number,
  ) => number;
  readonly wasm_project_world_points_screen: (
    pointsF64Ptr: number,
    count: number,
    cameraF64Ptr: number,
    outProjF64Ptr: number,
  ) => number;
  readonly wasm_linked_ink_barycentric_eval: (
    trianglesF64Ptr: number,
    triCount: number,
    anchorsF64Ptr: number,
    anchorCount: number,
    cameraF64Ptr: number,
    outSamplesF64Ptr: number,
    outSummaryF64Ptr: number,
  ) => number;
  readonly wasm_generate_dual_brush_texture_tile: (
    textureKind: number,
    size: number,
    seed: number,
    outTileF32Ptr: number,
  ) => number;
  readonly wasm_composite_dual_brush_f32: (
    baseMaskPtr: number,
    tilePtr: number,
    tileSize: number,
    width: number,
    height: number,
    blendMode: number,
    strength: number,
    scale: number,
    outMaskPtr: number,
  ) => number;
  readonly wasm_simulate_capillary_soak_rgba: (
    srcRgbaPtr: number,
    paperHeightsPtr: number,
    initWetnessPtr: number,
    width: number,
    height: number,
    iterations: number,
    paramsF32Ptr: number,
    outRgbaPtr: number,
    outWetnessPtr: number,
    outMetricsF32Ptr: number,
  ) => number;
  readonly wasm_deposit_impasto_bristle_ridge: (
    rgbaPtr: number,
    heightFieldPtr: number,
    width: number,
    height: number,
    paramsF32Ptr: number,
  ) => number;
  readonly wasm_apply_impasto_sobel_relief_rgba: (
    srcRgbaPtr: number,
    effectiveHeightPtr: number,
    rawHeightPtr: number,
    width: number,
    height: number,
    paramsF32Ptr: number,
    outRgbaPtr: number,
    outMetricsF32Ptr: number,
  ) => number;
  readonly wasm_apply_cross_media_rgba: (
    mode: number,
    baseRgbaPtr: number,
    paperHeightsPtr: number,
    auxMaskPtr: number,
    watercolorRgbaPtr: number,
    watercolorMaskPtr: number,
    width: number,
    height: number,
    paramsF32Ptr: number,
    outRgbaPtr: number,
    outMetricsF32Ptr: number,
  ) => number;
  readonly wasm_scan_and_seal_pinhole_bleed_rgba: (
    mode: number,
    lineartRgbaPtr: number,
    flatRgbaPtr: number,
    width: number,
    height: number,
    optsF32Ptr: number,
    outDefectMapI32Ptr: number,
    outDefectRecordsF32Ptr: number,
    maxDefects: number,
    outRgbaPtr: number,
    outSummaryU32Ptr: number,
  ) => number;
}

export const WASM_PINHOLE_BLEED_RECORD_STRIDE = 13;
export const WASM_PINHOLE_BLEED_SUMMARY_LEN = 11;

export interface WasmCapillarySoakRawResult {
  readonly rgba: Uint8ClampedArray;
  readonly wetness: Float32Array;
  readonly diffusedPixelCount: number;
  readonly wetEdgePixelCount: number;
  readonly meanInteriorOpticalDensity: number;
  readonly meanEdgeOpticalDensity: number;
  readonly wetEdgeRingRatio: number;
}

export interface WasmImpastoSobelRawResult {
  readonly rgba: Uint8ClampedArray;
  readonly litPixelCount: number;
  readonly highlightPixelCount: number;
  readonly shadowPixelCount: number;
  readonly maxLuminanceBoost: number;
  readonly maxShadowDrop: number;
}

export interface WasmCrossMediaRawResult {
  readonly rgba: Uint8ClampedArray;
  readonly metrics9: Float32Array;
}

export interface WasmPinholeBleedRawResult {
  readonly defectMapI32: Int32Array;
  readonly recordsF32: Float32Array;
  readonly recordCount: number;
  readonly summaryU32: Uint32Array;
  readonly sealedRgba: Uint8ClampedArray | null;
}

export interface ExtendedNaturalMediaOps {
  readonly getCapabilities: () => number;
  readonly generateDualBrushTextureTile: (
    textureKind: 0 | 1 | 2 | 3 | 4 | 5,
    size: number,
    seed: number,
  ) => Float32Array;
  readonly compositeDualBrushF32: (
    baseMask: Float32Array,
    textureTile: Float32Array,
    tileSize: number,
    width: number,
    height: number,
    blendMode: 0 | 1 | 2 | 3 | 4,
    strength: number,
    scale: number,
    target?: Float32Array,
  ) => Float32Array;
  readonly simulateCapillarySoakRgba: (
    srcRgba: Uint8Array | Uint8ClampedArray,
    paperHeights: Float32Array,
    initWetness: Float32Array | null,
    width: number,
    height: number,
    iterations: number,
    params7: Float32Array | readonly number[],
    targetRgbaOut?: Uint8ClampedArray,
    targetWetnessOut?: Float32Array,
  ) => WasmCapillarySoakRawResult;
  readonly depositImpastoBristleRidgeInPlace: (
    rgba: Uint8Array | Uint8ClampedArray,
    heightField: Float32Array,
    width: number,
    height: number,
    params11: Float32Array | readonly number[],
  ) => number;
  readonly applyImpastoSobelReliefRgba: (
    srcRgba: Uint8Array | Uint8ClampedArray,
    effectiveHeight: Float32Array,
    rawHeight: Float32Array,
    width: number,
    height: number,
    params5: Float32Array | readonly number[],
    targetOut?: Uint8ClampedArray,
  ) => WasmImpastoSobelRawResult;
  readonly applyCrossMediaRgba: (
    mode: 0 | 1 | 2,
    baseRgba: Uint8Array | Uint8ClampedArray,
    paperHeights: Float32Array,
    auxMask: Float32Array | null,
    watercolorRgba: Uint8Array | Uint8ClampedArray | null,
    watercolorMask: Float32Array | null,
    width: number,
    height: number,
    params9: Float32Array | readonly number[],
    targetOut?: Uint8ClampedArray,
  ) => WasmCrossMediaRawResult;
  readonly scanAndSealPinholeBleed: (
    autoSeal: boolean,
    lineartRgba: Uint8Array | Uint8ClampedArray,
    flatRgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    opts9: Float32Array | readonly number[],
    targetSealedOut?: Uint8ClampedArray,
  ) => WasmPinholeBleedRawResult;
  readonly stepDipPenNibFlexBatch: (
    state2: Float32Array,
    pressures: Float32Array | readonly number[],
    dtMsList: Float32Array | readonly number[],
    spec7: Float32Array | readonly number[],
  ) => Float32Array;
  readonly evaluateDipPenRailroadLut: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    crossPos: number,
    sampleCount: number,
  ) => { readonly meta4: Float32Array; readonly lut: Float32Array };
  readonly projectWorldPointsScreen: (
    pointsXyz: Float64Array | readonly number[],
    camera14: Float64Array | readonly number[],
  ) => Float64Array;
  readonly evaluateLinkedInkBarycentric: (
    triangles9: Float64Array | readonly number[],
    anchors8: Float64Array | readonly number[],
    camera16: Float64Array | readonly number[],
  ) => { readonly samples7: Float64Array; readonly summary8: Float64Array; readonly validCount: number };
}

export function createExtendedNaturalMediaOps(
  baseExports: RawExtendedSuiteExports,
  manager: ExtendedSuiteArenaManager,
): ExtendedNaturalMediaOps {
  const e = baseExports as unknown as RawExtendedSuiteExports & RawNaturalMediaQaExports;

  return {
    getCapabilities: () => e.wasm_natural_media_qa_capabilities() >>> 0,

    generateDualBrushTextureTile: (textureKind, size, seed) =>
      manager.withArena((arena) => {
        const safeSize = Math.max(8, Math.min(512, Math.floor(size)));
        const count = safeSize * safeSize;
        const outPtr = arena.zeroF32(count);
        assertFfiOk(
          e.wasm_generate_dual_brush_texture_tile(textureKind, safeSize >>> 0, seed | 0, outPtr),
          "wasm_generate_dual_brush_texture_tile",
        );
        return arena.readF32(outPtr, count);
      }),

    compositeDualBrushF32: (
      baseMask,
      textureTile,
      tileSize,
      width,
      height,
      blendMode,
      strength,
      scale,
      target,
    ) =>
      manager.withArena((arena) => {
        const n = width * height;
        const basePtr = arena.copyF32(baseMask.subarray(0, n));
        const tilePtr = arena.copyF32(textureTile);
        const outPtr = arena.zeroF32(n);
        assertFfiOk(
          e.wasm_composite_dual_brush_f32(
            basePtr,
            tilePtr,
            tileSize >>> 0,
            width >>> 0,
            height >>> 0,
            blendMode,
            strength,
            scale,
            outPtr,
          ),
          "wasm_composite_dual_brush_f32",
        );
        return arena.readF32(outPtr, n, target);
      }),

    simulateCapillarySoakRgba: (
      srcRgba,
      paperHeights,
      initWetness,
      width,
      height,
      iterations,
      params7,
      targetRgbaOut,
      targetWetnessOut,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaLen = px * 4;
        const srcPtr = arena.copyU8(srcRgba.subarray(0, rgbaLen));
        const phPtr = arena.copyF32(paperHeights.subarray(0, px));
        const iwPtr = initWetness ? arena.copyF32(initWetness.subarray(0, px)) : 0;
        const pPtr = arena.copyF32(params7);
        const outRgbaPtr = arena.zeroU8(rgbaLen);
        const outWetPtr = arena.zeroF32(px);
        const outMetPtr = arena.zeroF32(5);
        assertFfiOk(
          e.wasm_simulate_capillary_soak_rgba(
            srcPtr,
            phPtr,
            iwPtr,
            width >>> 0,
            height >>> 0,
            iterations >>> 0,
            pPtr,
            outRgbaPtr,
            outWetPtr,
            outMetPtr,
          ),
          "wasm_simulate_capillary_soak_rgba",
        );
        const m = arena.readF32(outMetPtr, 5);
        return {
          rgba: arena.readU8Clamped(outRgbaPtr, rgbaLen, targetRgbaOut),
          wetness: arena.readF32(outWetPtr, px, targetWetnessOut),
          diffusedPixelCount: Math.round(m[0] ?? 0),
          wetEdgePixelCount: Math.round(m[1] ?? 0),
          meanInteriorOpticalDensity: m[2] ?? 0,
          meanEdgeOpticalDensity: m[3] ?? 0,
          wetEdgeRingRatio: m[4] ?? 1,
        };
      }),

    depositImpastoBristleRidgeInPlace: (rgba, heightField, width, height, params11) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaLen = px * 4;
        const rgbaPtr = arena.copyU8(rgba.subarray(0, rgbaLen));
        const hfPtr = arena.copyF32(heightField.subarray(0, px));
        const pPtr = arena.copyF32(params11);
        const touched = assertFfiOk(
          e.wasm_deposit_impasto_bristle_ridge(rgbaPtr, hfPtr, width >>> 0, height >>> 0, pPtr),
          "wasm_deposit_impasto_bristle_ridge",
        );
        rgba.set(new Uint8Array(e.memory.buffer, rgbaPtr, rgbaLen), 0);
        heightField.set(new Float32Array(e.memory.buffer, hfPtr, px), 0);
        return touched;
      }),

    applyImpastoSobelReliefRgba: (
      srcRgba,
      effectiveHeight,
      rawHeight,
      width,
      height,
      params5,
      targetOut,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaLen = px * 4;
        const srcPtr = arena.copyU8(srcRgba.subarray(0, rgbaLen));
        const effPtr = arena.copyF32(effectiveHeight.subarray(0, px));
        const rawPtr =
          effectiveHeight === rawHeight ? effPtr : arena.copyF32(rawHeight.subarray(0, px));
        const pPtr = arena.copyF32(params5);
        const outRgbaPtr = arena.zeroU8(rgbaLen);
        const outMetPtr = arena.zeroF32(5);
        assertFfiOk(
          e.wasm_apply_impasto_sobel_relief_rgba(
            srcPtr,
            effPtr,
            rawPtr,
            width >>> 0,
            height >>> 0,
            pPtr,
            outRgbaPtr,
            outMetPtr,
          ),
          "wasm_apply_impasto_sobel_relief_rgba",
        );
        const m = arena.readF32(outMetPtr, 5);
        return {
          rgba: arena.readU8Clamped(outRgbaPtr, rgbaLen, targetOut),
          litPixelCount: Math.round(m[0] ?? 0),
          highlightPixelCount: Math.round(m[1] ?? 0),
          shadowPixelCount: Math.round(m[2] ?? 0),
          maxLuminanceBoost: m[3] ?? 0,
          maxShadowDrop: m[4] ?? 0,
        };
      }),

    applyCrossMediaRgba: (
      mode,
      baseRgba,
      paperHeights,
      auxMask,
      watercolorRgba,
      watercolorMask,
      width,
      height,
      params9,
      targetOut,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaLen = px * 4;
        const basePtr = arena.copyU8(baseRgba.subarray(0, rgbaLen));
        const phPtr = arena.copyF32(paperHeights.subarray(0, px));
        const auxPtr = auxMask ? arena.copyF32(auxMask.subarray(0, px)) : 0;
        const wcRgbaPtr = watercolorRgba ? arena.copyU8(watercolorRgba.subarray(0, rgbaLen)) : 0;
        const wcMaskPtr = watercolorMask ? arena.copyF32(watercolorMask.subarray(0, px)) : 0;
        const pPtr = arena.copyF32(params9);
        const outRgbaPtr = arena.zeroU8(rgbaLen);
        const outMetPtr = arena.zeroF32(9);
        assertFfiOk(
          e.wasm_apply_cross_media_rgba(
            mode,
            basePtr,
            phPtr,
            auxPtr,
            wcRgbaPtr,
            wcMaskPtr,
            width >>> 0,
            height >>> 0,
            pPtr,
            outRgbaPtr,
            outMetPtr,
          ),
          "wasm_apply_cross_media_rgba",
        );
        return {
          rgba: arena.readU8Clamped(outRgbaPtr, rgbaLen, targetOut),
          metrics9: arena.readF32(outMetPtr, 9),
        };
      }),

    scanAndSealPinholeBleed: (
      autoSeal,
      lineartRgba,
      flatRgba,
      width,
      height,
      opts9,
      targetSealedOut,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaLen = px * 4;
        const maxDefects = Math.min(4096, Math.max(64, Math.ceil(px / 4)));
        const linePtr = arena.copyU8(lineartRgba.subarray(0, rgbaLen));
        const flatPtr = arena.copyU8(flatRgba.subarray(0, rgbaLen));
        const optsPtr = arena.copyF32(opts9);
        const mapPtr = arena.zeroU32(px);
        const recPtr = arena.zeroF32(maxDefects * WASM_PINHOLE_BLEED_RECORD_STRIDE);
        const outRgbaPtr = autoSeal ? arena.zeroU8(rgbaLen) : 0;
        const sumPtr = arena.zeroU32(WASM_PINHOLE_BLEED_SUMMARY_LEN);

        assertFfiOk(
          e.wasm_scan_and_seal_pinhole_bleed_rgba(
            autoSeal ? 1 : 0,
            linePtr,
            flatPtr,
            width >>> 0,
            height >>> 0,
            optsPtr,
            mapPtr,
            recPtr,
            maxDefects >>> 0,
            outRgbaPtr,
            sumPtr,
          ),
          "wasm_scan_and_seal_pinhole_bleed_rgba",
        );
        const summaryU32 = arena.readU32(sumPtr, WASM_PINHOLE_BLEED_SUMMARY_LEN);
        const totalDefects = Math.min(maxDefects, (summaryU32[2] ?? 0) + (summaryU32[3] ?? 0));
        const mapU32 = arena.readU32(mapPtr, px);
        return {
          defectMapI32: new Int32Array(mapU32.buffer, mapU32.byteOffset, mapU32.length),
          recordsF32: arena.readF32(recPtr, totalDefects * WASM_PINHOLE_BLEED_RECORD_STRIDE),
          recordCount: totalDefects,
          summaryU32,
          sealedRgba: autoSeal ? arena.readU8Clamped(outRgbaPtr, rgbaLen, targetSealedOut) : null,
        };
      }),

    stepDipPenNibFlexBatch: (state2, pressures, dtMsList, spec7) =>
      manager.withArena((arena) => {
        const count = Math.min(pressures.length, dtMsList.length);
        if (count === 0) return new Float32Array(0);
        const statePtr = arena.copyF32(state2.subarray(0, 2));
        const pPtr = arena.copyF32(pressures);
        const dtPtr = arena.copyF32(dtMsList);
        const sPtr = arena.copyF32(spec7);
        const outPtr = arena.zeroF32(count * 4);
        assertFfiOk(
          e.wasm_dip_pen_nib_flex_batch(statePtr, pPtr, dtPtr, count >>> 0, sPtr, outPtr),
          "wasm_dip_pen_nib_flex_batch",
        );
        state2.set(new Float32Array(e.memory.buffer, statePtr, 2), 0);
        return arena.readF32(outPtr, count * 4);
      }),

    evaluateDipPenRailroadLut: (nibGap, gapMax, railroadThresholdRatio, crossPos, sampleCount) =>
      manager.withArena((arena) => {
        const safeCount = sampleCount > 0 ? Math.max(3, Math.floor(sampleCount)) : 0;
        const lutPtr = safeCount > 0 ? arena.zeroF32(safeCount) : 0;
        const metaPtr = arena.zeroF32(4);
        assertFfiOk(
          e.wasm_dip_pen_railroad_lut(
            nibGap,
            gapMax,
            railroadThresholdRatio,
            crossPos,
            safeCount >>> 0,
            lutPtr,
            metaPtr,
          ),
          "wasm_dip_pen_railroad_lut",
        );
        return {
          meta4: arena.readF32(metaPtr, 4),
          lut: safeCount > 0 ? arena.readF32(lutPtr, safeCount) : new Float32Array(0),
        };
      }),

    projectWorldPointsScreen: (pointsXyz, camera14) =>
      manager.withArena((arena) => {
        const count = Math.floor(pointsXyz.length / 3);
        if (count === 0) return new Float64Array(0);
        const ptsPtr = arena.copyF64(pointsXyz);
        const camPtr = arena.copyF64(camera14);
        const outPtr = arena.zeroF64(count * 4);
        assertFfiOk(
          e.wasm_project_world_points_screen(ptsPtr, count >>> 0, camPtr, outPtr),
          "wasm_project_world_points_screen",
        );
        return arena.readF64(outPtr, count * 4);
      }),

    evaluateLinkedInkBarycentric: (triangles9, anchors8, camera16) =>
      manager.withArena((arena) => {
        const triCount = Math.floor(triangles9.length / 9);
        const anchorCount = Math.floor(anchors8.length / 8);
        const triPtr = triCount > 0 ? arena.copyF64(triangles9) : 0;
        const ancPtr = anchorCount > 0 ? arena.copyF64(anchors8) : 0;
        const camPtr = arena.copyF64(camera16);
        const smpPtr = anchorCount > 0 ? arena.zeroF64(anchorCount * 7) : 0;
        const sumPtr = arena.zeroF64(8);
        const validCount = assertFfiOk(
          e.wasm_linked_ink_barycentric_eval(
            triPtr,
            triCount >>> 0,
            ancPtr,
            anchorCount >>> 0,
            camPtr,
            smpPtr,
            sumPtr,
          ),
          "wasm_linked_ink_barycentric_eval",
        );
        return {
          samples7: validCount > 0 ? arena.readF64(smpPtr, validCount * 7) : new Float64Array(0),
          summary8: arena.readF64(sumPtr, 8),
          validCount,
        };
      }),
  };
}
