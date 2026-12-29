/**
 * `studio-wasm64-extended-suite` Wave-5 프로덕션 드로잉 툴 C-ABI 타입 안전 래퍼.
 *
 * - Brush-Lab 승격 커널(CSR 타일 비닝, 9-침적 모델 16x16 타일 래스터라이저, 38파장 KM38, 소프트 폴오프),
 *   선택/채움(Redmean Color Range, Lasso Scanline, ColorToAlpha, AlphaLock, Shrink Selection, GrabCut),
 *   톤/색공간/필터(RGB LUT256, ColorBalance/ChannelMixer/Clarity/Temperature/Sharpen/Threshold/Duotone,
 *   Morphology/Offset/Convolution/EdgeDetect/HistEqualize/Clouds, Histogram256, CIELAB, BoxBlurRgb),
 *   벡터/트레이스(Catmull-Rom 곡선 스무딩, Dihedral 대칭, 기하 왜곡, 메시 리퀴파이, 이미지 트레이스 양자화)를
 *   제로 누수 `withArena` 스코프로 감싼다.
 */

import {
  assertFfiOk,
  packRgbaInput,
  type ExtendedSuiteArenaManager,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";
import type { RgbaColorInput } from "./wasm64-extended-suite-types";

export interface RawWave5Exports {
  readonly wasm_production_wave5_capabilities: () => number;
  readonly wasm_mix_pigments_km38_packed: (a: number, b: number, ratio: number, ta: number, tb: number) => number;
  readonly wasm_mix_pigments_km38_batch: (sa: number, sb: number, rp: number, cnt: number, ta: number, tb: number, out: number) => number;
  readonly wasm_promoted_brush_bin_dabs: (dp: number, dc: number, tx: number, ty: number, cp: number, op: number, rp: number, rc: number, dtp: number, sp: number) => number;
  readonly wasm_promoted_brush_raster_tile: (tx: number, ty: number, dp: number, dc: number, rp: number, rl: number, s: number, e: number, sp: number, wp: number) => number;
  readonly wasm_rasterize_soft_falloff_stamp_rgba: (exp: number, res: number, gut: number, lin: number, tint: number, useTint: number, out: number, len: number) => number;
  readonly wasm_color_range_mask_redmean: (rgba: number, w: number, h: number, sr: number, sg: number, sb: number, fuz: number, flg: number, out: number) => number;
  readonly wasm_rasterize_lasso_polygon_mask: (pts: number, cnt: number, w: number, h: number, rule: number, out: number, bnd: number) => number;
  readonly wasm_apply_color_to_alpha_rgba: (rgba: number, px: number, kr: number, kg: number, kb: number, str: number) => number;
  readonly wasm_apply_alpha_lock_rgba: (lk: number, bf: number, ed: number, out: number, px: number) => number;
  readonly wasm_shrink_selection_inward_mask: (rgba: number, las: number, hol: number, w: number, h: number, opts: number, minH: number, out: number, st: number) => number;
  readonly wasm_grabcut_potts_segment: (rgb: number, w: number, h: number, rx: number, ry: number, rw: number, rh: number, it: number, seed: number, out: number) => number;
  readonly wasm_apply_rgb_lut256_rgba: (rgba: number, px: number, lut: number, luma: number) => number;
  readonly wasm_apply_tonal_color_op_rgba: (rgba: number, w: number, h: number, op: number, p: number, plen: number) => number;
  readonly wasm_apply_spatial_pixel_filter_rgba: (src: number, dst: number, w: number, h: number, kind: number, p: number, plen: number) => number;
  readonly wasm_compute_histogram_256: (rgba: number, w: number, h: number, ch: number, str: number, bins: number, st: number) => number;
  readonly wasm_cielab_batch_convert: (inp: number, out: number, px: number, dir: number) => number;
  readonly wasm_box_blur_rgb_f32: (src: number, dst: number, w: number, h: number, r: number) => number;
  readonly wasm_apply_glow_bloom_rgba: (rgba: number, w: number, h: number, strength: number, size: number, threshold: number, tintPacked: number, useTint: number) => number;
  readonly wasm_smooth_polyline_around_anchor: (pts: number, cnt: number, anc: number, str: number, rad: number, out: number) => number;
  readonly wasm_expand_dihedral_symmetry_points: (pts: number, cnt: number, cx: number, cy: number, seg: number, flg: number, out: number, cap: number) => number;
  readonly wasm_apply_geometric_distort_rgba: (src: number, dst: number, w: number, h: number, mode: number, amt: number, scl: number) => number;
  readonly wasm_apply_mesh_liquify_points: (pts: number, cnt: number, p: number, mode: number, out: number) => number;
  readonly wasm_quantize_image_trace_layers: (rgba: number, w: number, h: number, maxC: number, flg: number, thr: number, msk: number, cap: number, meta: number) => number;
}

export function createExtendedWave5Ops(
  rawExports: RawExtendedSuiteExports & Partial<RawWave5Exports>,
  manager: ExtendedSuiteArenaManager,
) {
  const e = rawExports as RawExtendedSuiteExports & RawWave5Exports;

  return {
    getCapabilitiesMask: (): number =>
      typeof e.wasm_production_wave5_capabilities === "function"
        ? e.wasm_production_wave5_capabilities() >>> 0
        : 0,

    mixPigmentsKm38Packed: (
      rgbaA: RgbaColorInput,
      rgbaB: RgbaColorInput,
      ratio: number,
      tintA = 1,
      tintB = 1,
    ): number => e.wasm_mix_pigments_km38_packed(packRgbaInput(rgbaA), packRgbaInput(rgbaB), ratio, tintA, tintB) >>> 0,

    mixPigmentsKm38Batch: (
      srcARgba: Uint8Array | Uint8ClampedArray,
      srcBRgba: Uint8Array | Uint8ClampedArray,
      ratios: Float32Array,
      tintA = 1,
      tintB = 1,
    ): Uint8Array =>
      manager.withArena((arena) => {
        const count = ratios.length;
        if (count === 0) return new Uint8Array(0);
        const saPtr = arena.copyU8(srcARgba);
        const sbPtr = arena.copyU8(srcBRgba);
        const rPtr = arena.copyF32(ratios);
        const outPtr = arena.zeroU8(count * 4);
        assertFfiOk(
          e.wasm_mix_pigments_km38_batch(saPtr, sbPtr, rPtr, count, tintA, tintB, outPtr),
          "wasm_mix_pigments_km38_batch",
        );
        return arena.readU8(outPtr, count * 4);
      }),

    binPromotedBrushDabs: (
      dabsF32: Float32Array,
      dabCount: number,
      tilesX: number,
      tilesY: number,
      refsCap: number,
    ) =>
      manager.withArena((arena) => {
        const tileTotal = tilesX * tilesY;
        const dabsPtr = arena.copyF32(dabsF32);
        const countsPtr = arena.zeroU32(tileTotal);
        const offsetsPtr = arena.zeroU32(tileTotal + 1);
        const refsPtr = arena.zeroU32(Math.max(1, refsCap));
        const dirtyPtr = arena.zeroU32(tileTotal);
        const statsPtr = arena.zeroU32(3);
        assertFfiOk(
          e.wasm_promoted_brush_bin_dabs(
            dabsPtr,
            dabCount,
            tilesX,
            tilesY,
            countsPtr,
            offsetsPtr,
            refsPtr,
            refsCap,
            dirtyPtr,
            statsPtr,
          ),
          "wasm_promoted_brush_bin_dabs",
        );
        const stats = arena.readU32(statsPtr, 3);
        return {
          counts: arena.readU32(countsPtr, tileTotal),
          offsets: arena.readU32(offsetsPtr, tileTotal + 1),
          refs: arena.readU32(refsPtr, Math.max(1, refsCap)),
          dirtyTiles: arena.readU32(dirtyPtr, tileTotal),
          totalRefs: stats[0] ?? 0,
          dirtyCount: stats[1] ?? 0,
          overflow: stats[2] ?? 0,
        };
      }),

    rasterizePromotedBrushTile: (
      tileX: number,
      tileY: number,
      dabsF32: Float32Array,
      dabCount: number,
      refs: Uint32Array,
      start: number,
      end: number,
      strokeTileInOut: Float32Array,
      wetTileInOut: Float32Array,
    ): number =>
      manager.withArena((arena) => {
        const dabsPtr = arena.copyF32(dabsF32);
        const refsPtr = refs.length > 0 ? arena.copyI32(new Int32Array(refs.buffer, refs.byteOffset, refs.length)) : 0;
        const strokePtr = arena.copyF32(strokeTileInOut);
        const wetPtr = arena.copyF32(wetTileInOut);
        const touched = assertFfiOk(
          e.wasm_promoted_brush_raster_tile(
            tileX,
            tileY,
            dabsPtr,
            dabCount,
            refsPtr,
            refs.length,
            start,
            end,
            strokePtr,
            wetPtr,
          ),
          "wasm_promoted_brush_raster_tile",
        );
        strokeTileInOut.set(arena.readF32(strokePtr, strokeTileInOut.length, strokeTileInOut));
        wetTileInOut.set(arena.readF32(wetPtr, wetTileInOut.length, wetTileInOut));
        return touched;
      }),

    rasterizeSoftFalloffStampRgba: (
      exponent: number,
      resolution: number,
      gutterPx: number,
      linearTone: boolean,
      tintRgba?: RgbaColorInput | null,
      targetOut?: Uint8ClampedArray,
    ): Uint8ClampedArray =>
      manager.withArena((arena) => {
        const surface = resolution + gutterPx * 2;
        const byteLen = surface * surface * 4;
        const outPtr = arena.zeroU8(byteLen);
        assertFfiOk(
          e.wasm_rasterize_soft_falloff_stamp_rgba(
            exponent,
            resolution,
            gutterPx,
            linearTone ? 1 : 0,
            tintRgba != null ? packRgbaInput(tintRgba) : 0,
            tintRgba != null ? 1 : 0,
            outPtr,
            byteLen,
          ),
          "wasm_rasterize_soft_falloff_stamp_rgba",
        );
        return arena.readU8Clamped(outPtr, byteLen, targetOut);
      }),

    colorRangeMaskRedmean: (
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      sr: number,
      sg: number,
      sb: number,
      fuzziness: number,
      invert: boolean,
      antiAlias: boolean,
    ): Uint8Array =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaPtr = arena.copyU8(rgba);
        const outPtr = arena.zeroU8(px);
        const flags = (invert ? 1 : 0) | (antiAlias ? 2 : 0);
        assertFfiOk(
          e.wasm_color_range_mask_redmean(rgbaPtr, width, height, sr, sg, sb, fuzziness, flags, outPtr),
          "wasm_color_range_mask_redmean",
        );
        return arena.readU8(outPtr, px);
      }),

    rasterizeLassoPolygonMask: (
      pointsXy: Float32Array,
      width: number,
      height: number,
      fillRuleNonZero: boolean,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const ptsPtr = arena.copyF32(pointsXy);
        const outPtr = arena.zeroU8(px);
        const boundsPtr = arena.zeroU32(4);
        const coveredPixels = assertFfiOk(
          e.wasm_rasterize_lasso_polygon_mask(
            ptsPtr,
            pointsXy.length >>> 1,
            width,
            height,
            fillRuleNonZero ? 1 : 0,
            outPtr,
            boundsPtr,
          ),
          "wasm_rasterize_lasso_polygon_mask",
        );
        const bView = new Int32Array(e.memory.buffer, boundsPtr, 4);
        return {
          mask: arena.readU8(outPtr, px),
          coveredPixels,
          bounds:
            coveredPixels > 0
              ? { minX: bView[0]!, minY: bView[1]!, maxX: bView[2]!, maxY: bView[3]! }
              : null,
        };
      }),

    applyColorToAlphaInPlace: (
      rgba: Uint8Array | Uint8ClampedArray,
      kr: number,
      kg: number,
      kb: number,
      strength: number,
    ): void =>
      manager.withArena((arena) => {
        const px = rgba.length >>> 2;
        if (px === 0) return;
        const ptr = arena.copyU8(rgba);
        assertFfiOk(
          e.wasm_apply_color_to_alpha_rgba(ptr, px, kr, kg, kb, strength),
          "wasm_apply_color_to_alpha_rgba",
        );
        arena.readU8Into(ptr, rgba.length, rgba);
      }),

    applyAlphaLockRgba: (
      lockSrc: Uint8Array | Uint8ClampedArray,
      before: Uint8Array | Uint8ClampedArray,
      edited: Uint8Array | Uint8ClampedArray,
      targetOut?: Uint8ClampedArray,
    ): { readonly pixels: Uint8ClampedArray; readonly changedPixelCount: number } =>
      manager.withArena((arena) => {
        const px = lockSrc.length >>> 2;
        const lPtr = arena.copyU8(lockSrc);
        const bPtr = arena.copyU8(before);
        const ePtr = arena.copyU8(edited);
        const oPtr = arena.zeroU8(lockSrc.length);
        const changedPixelCount = assertFfiOk(
          e.wasm_apply_alpha_lock_rgba(lPtr, bPtr, ePtr, oPtr, px),
          "wasm_apply_alpha_lock_rgba",
        );
        return {
          pixels: arena.readU8Clamped(oPtr, lockSrc.length, targetOut),
          changedPixelCount,
        };
      }),

    computeShrinkSelectionMask: (
      rgba: Uint8Array | Uint8ClampedArray,
      lassoMask: Uint8Array,
      holeSeeds: Uint8Array | null,
      width: number,
      height: number,
      packedOpts: number,
      minHoleArea: number,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbaPtr = arena.copyU8(rgba);
        const lassoPtr = arena.copyU8(lassoMask);
        const holesPtr = holeSeeds && holeSeeds.length >= px ? arena.copyU8(holeSeeds) : 0;
        const outPtr = arena.zeroU8(px);
        const statsPtr = arena.zeroU32(2);
        assertFfiOk(
          e.wasm_shrink_selection_inward_mask(
            rgbaPtr,
            lassoPtr,
            holesPtr,
            width,
            height,
            packedOpts,
            minHoleArea,
            outPtr,
            statsPtr,
          ),
          "wasm_shrink_selection_inward_mask",
        );
        const st = arena.readU32(statsPtr, 2);
        return {
          mask: arena.readU8(outPtr, px),
          selectedPixelCount: st[0] ?? 0,
          holeCount: st[1] ?? 0,
        };
      }),

    grabCutPottsSegment: (
      rgb: Uint8Array,
      width: number,
      height: number,
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      iterCount: number,
      rngSeed: number,
    ): Uint8Array =>
      manager.withArena((arena) => {
        const px = width * height;
        const rgbPtr = arena.copyU8(rgb);
        const outPtr = arena.zeroU8(px);
        assertFfiOk(
          e.wasm_grabcut_potts_segment(rgbPtr, width, height, rx, ry, rw, rh, iterCount, rngSeed, outPtr),
          "wasm_grabcut_potts_segment",
        );
        return arena.readU8(outPtr, px);
      }),

    applyRgbLut256InPlace: (
      rgba: Uint8Array | Uint8ClampedArray,
      lut768: Uint8Array,
      lumaIndexed: boolean,
    ): void =>
      manager.withArena((arena) => {
        const px = rgba.length >>> 2;
        if (px === 0) return;
        const rgbaPtr = arena.copyU8(rgba);
        const lutPtr = arena.copyU8(lut768);
        assertFfiOk(
          e.wasm_apply_rgb_lut256_rgba(rgbaPtr, px, lutPtr, lumaIndexed ? 1 : 0),
          "wasm_apply_rgb_lut256_rgba",
        );
        arena.readU8Into(rgbaPtr, rgba.length, rgba);
      }),

    applyTonalColorOpInPlace: (
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      opKind: number,
      params: Float32Array | readonly number[],
    ): void =>
      manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba);
        const pPtr = arena.copyF32(params);
        assertFfiOk(
          e.wasm_apply_tonal_color_op_rgba(rgbaPtr, width, height, opKind, pPtr, params.length),
          "wasm_apply_tonal_color_op_rgba",
        );
        arena.readU8Into(rgbaPtr, rgba.length, rgba);
      }),

    applySpatialPixelFilterRgba: (
      srcRgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      filterKind: number,
      params: Float32Array | readonly number[],
      targetOut?: Uint8ClampedArray,
    ): Uint8ClampedArray =>
      manager.withArena((arena) => {
        const byteLen = width * height * 4;
        const srcPtr = arena.copyU8(srcRgba.subarray(0, byteLen));
        const dstPtr = arena.zeroU8(byteLen);
        const pPtr = arena.copyF32(params);
        assertFfiOk(
          e.wasm_apply_spatial_pixel_filter_rgba(
            srcPtr,
            dstPtr,
            width,
            height,
            filterKind,
            pPtr,
            params.length,
          ),
          "wasm_apply_spatial_pixel_filter_rgba",
        );
        return arena.readU8Clamped(dstPtr, byteLen, targetOut);
      }),

    computeHistogram256: (
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      channel: 0 | 1 | 2 | 3,
      stride: number,
    ) =>
      manager.withArena((arena) => {
        const rgbaPtr = arena.copyU8(rgba.subarray(0, width * height * 4));
        const binsPtr = arena.zeroU32(256);
        const statsPtr = arena.zeroF64(6);
        assertFfiOk(
          e.wasm_compute_histogram_256(rgbaPtr, width, height, channel, stride, binsPtr, statsPtr),
          "wasm_compute_histogram_256",
        );
        const st = arena.readF64(statsPtr, 6);
        return {
          bins: arena.readU32(binsPtr, 256),
          max: st[0] ?? 0,
          mean: st[1] ?? 0,
          median: st[2] ?? 0,
          clippedLow: st[3] ?? 0,
          clippedHigh: st[4] ?? 0,
          sampledPixels: st[5] ?? 0,
        };
      }),

    srgbToCielabBatch: (
      rgba: Uint8Array | Uint8ClampedArray,
      targetOut?: Float32Array,
    ): Float32Array =>
      manager.withArena((arena) => {
        const px = rgba.length >>> 2;
        if (px === 0) return targetOut ? targetOut.subarray(0, 0) : new Float32Array(0);
        const inPtr = arena.copyU8(rgba.subarray(0, px * 4));
        const outPtr = arena.zeroF32(px * 4);
        assertFfiOk(e.wasm_cielab_batch_convert(inPtr, outPtr, px, 0), "wasm_cielab_batch_convert");
        const laba = arena.viewF32(outPtr, px * 4);
        const lab3 =
          targetOut && targetOut.length >= px * 3
            ? (targetOut.length === px * 3 ? targetOut : targetOut.subarray(0, px * 3))
            : new Float32Array(px * 3);
        for (let i = 0; i < px; i += 1) {
          lab3[i * 3] = laba[i * 4]!;
          lab3[i * 3 + 1] = laba[i * 4 + 1]!;
          lab3[i * 3 + 2] = laba[i * 4 + 2]!;
        }
        return lab3;
      }),

    cielabToSrgbBatch: (
      labInterleaved: Float32Array,
      alphaSrc?: Uint8Array | Uint8ClampedArray | null,
      targetOut?: Uint8ClampedArray,
    ): Uint8ClampedArray =>
      manager.withArena((arena) => {
        const px = Math.floor(labInterleaved.length / 3);
        if (px === 0) return targetOut ? targetOut.subarray(0, 0) : new Uint8ClampedArray(0);
        const inPtr = arena.zeroF32(px * 4);
        const laba = arena.viewF32(inPtr, px * 4);
        for (let i = 0; i < px; i += 1) {
          laba[i * 4] = labInterleaved[i * 3]!;
          laba[i * 4 + 1] = labInterleaved[i * 3 + 1]!;
          laba[i * 4 + 2] = labInterleaved[i * 3 + 2]!;
          laba[i * 4 + 3] = alphaSrc ? (alphaSrc[i * 4 + 3] ?? 255) / 255 : 1;
        }
        const outPtr = arena.zeroU8(px * 4);
        assertFfiOk(e.wasm_cielab_batch_convert(inPtr, outPtr, px, 1), "wasm_cielab_batch_convert");
        return arena.readU8Clamped(outPtr, px * 4, targetOut);
      }),

    boxBlurRgbF32: (
      src: Uint8ClampedArray | Float32Array,
      dst: Float32Array,
      width: number,
      height: number,
      radius: number,
    ): void =>
      manager.withArena((arena) => {
        const len = width * height * 4;
        let sPtr: number;
        if (src instanceof Float32Array) {
          sPtr = arena.copyF32(src.subarray(0, len));
        } else {
          sPtr = arena.zeroF32(len);
          arena.viewF32(sPtr, len).set(src.subarray(0, len));
        }
        const dPtr = arena.zeroF32(len);
        assertFfiOk(
          e.wasm_box_blur_rgb_f32(sPtr, dPtr, width, height, radius),
          "wasm_box_blur_rgb_f32",
        );
        arena.readF32(dPtr, len, dst);
      }),

    applyGlowBloomInPlace: (
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      strength: number,
      size: number,
      threshold: number,
      tintRgb: readonly [number, number, number] | null,
    ): void =>
      manager.withArena((arena) => {
        if (typeof e.wasm_apply_glow_bloom_rgba !== "function") {
          throw new Error("wasm_apply_glow_bloom_rgba export missing");
        }
        const byteLen = width * height * 4;
        if (
          !Number.isInteger(width)
          || width <= 0
          || !Number.isInteger(height)
          || height <= 0
          || !Number.isSafeInteger(byteLen)
          || rgba.length < byteLen
          || !Number.isInteger(size)
          || size < 0
          || !Number.isFinite(strength)
          || !Number.isFinite(threshold)
        ) {
          throw new RangeError("글로우 블룸 입력 파라미터 또는 버퍼 크기가 올바르지 않아요");
        }
        const rgbaPtr = arena.copyU8(rgba.subarray(0, byteLen));
        const tintPacked = tintRgb
          ? ((tintRgb[0] & 0xff) | ((tintRgb[1] & 0xff) << 8) | ((tintRgb[2] & 0xff) << 16) | 0xff00_0000) >>> 0
          : 0;
        assertFfiOk(
          e.wasm_apply_glow_bloom_rgba(
            rgbaPtr,
            width >>> 0,
            height >>> 0,
            strength,
            size >>> 0,
            threshold,
            tintPacked,
            tintRgb ? 1 : 0,
          ),
          "wasm_apply_glow_bloom_rgba",
        );
        arena.readU8Into(rgbaPtr, byteLen, rgba);
      }),

    smoothPolylineAroundAnchor: (
      pointsXy: Float64Array,
      anchorIndex: number,
      strength: number,
      radius: number,
    ): Float64Array =>
      manager.withArena((arena) => {
        const count = pointsXy.length >>> 1;
        if (count === 0) return new Float64Array(0);
        const inPtr = arena.copyF64(pointsXy);
        const outPtr = arena.zeroF64(pointsXy.length);
        assertFfiOk(
          e.wasm_smooth_polyline_around_anchor(inPtr, count, anchorIndex, strength, radius, outPtr),
          "wasm_smooth_polyline_around_anchor",
        );
        return arena.readF64(outPtr, pointsXy.length);
      }),

    expandDihedralSymmetryPoints: (
      pointsXy: Float64Array,
      cx: number,
      cy: number,
      segments: number,
      mirror: boolean,
      includePrimary: boolean,
    ): Float64Array =>
      manager.withArena((arena) => {
        const ptCount = pointsXy.length >>> 1;
        const n = Math.max(1, Math.min(32, Math.round(segments)));
        const armCount = includePrimary ? (mirror ? n * 2 : n) : mirror ? n - 1 + n : Math.max(0, n - 1);
        const outPoints = ptCount * armCount;
        if (outPoints === 0) return new Float64Array(0);
        const inPtr = arena.copyF64(pointsXy);
        const outPtr = arena.zeroF64(outPoints * 2);
        const flags = (mirror ? 1 : 0) | (includePrimary ? 2 : 0);
        assertFfiOk(
          e.wasm_expand_dihedral_symmetry_points(inPtr, ptCount, cx, cy, n, flags, outPtr, outPoints),
          "wasm_expand_dihedral_symmetry_points",
        );
        return arena.readF64(outPtr, outPoints * 2);
      }),

    applyGeometricDistortRgba: (
      srcRgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      mode: 0 | 1 | 2 | 3,
      amount: number,
      scale: number,
      targetOut?: Uint8ClampedArray,
    ): Uint8ClampedArray =>
      manager.withArena((arena) => {
        const byteLen = width * height * 4;
        const sPtr = arena.copyU8(srcRgba.subarray(0, byteLen));
        const dPtr = arena.zeroU8(byteLen);
        assertFfiOk(
          e.wasm_apply_geometric_distort_rgba(sPtr, dPtr, width, height, mode, amount, scale),
          "wasm_apply_geometric_distort_rgba",
        );
        return arena.readU8Clamped(dPtr, byteLen, targetOut);
      }),

    applyMeshLiquifyPoints: (
      pointsXy: Float64Array,
      cx: number,
      cy: number,
      prevX: number,
      prevY: number,
      radius: number,
      strength: number,
      mode: 0 | 1 | 2 | 3,
    ): Float64Array =>
      manager.withArena((arena) => {
        const count = pointsXy.length >>> 1;
        if (count === 0) return new Float64Array(0);
        const inPtr = arena.copyF64(pointsXy);
        const pPtr = arena.copyF64([cx, cy, prevX, prevY, radius, strength]);
        const outPtr = arena.zeroF64(pointsXy.length);
        assertFfiOk(
          e.wasm_apply_mesh_liquify_points(inPtr, count, pPtr, mode, outPtr),
          "wasm_apply_mesh_liquify_points",
        );
        return arena.readF64(outPtr, pointsXy.length);
      }),

    quantizeImageTraceLayers: (
      rgba: Uint8Array | Uint8ClampedArray,
      width: number,
      height: number,
      maxColors: number,
      lineartMode: boolean,
      inkLumaThreshold: number,
      minLayerPixels: number,
    ) =>
      manager.withArena((arena) => {
        const px = width * height;
        const cap = lineartMode ? 1 : Math.max(1, Math.min(16, maxColors));
        const rgbaPtr = arena.copyU8(rgba.subarray(0, px * 4));
        const masksPtr = arena.zeroU8(px * cap);
        const metaPtr = arena.zeroU32(cap * 4);
        const flagsAndMin = ((minLayerPixels & 0x7fff_ffff) << 1) | (lineartMode ? 1 : 0);
        const layerCount = assertFfiOk(
          e.wasm_quantize_image_trace_layers(
            rgbaPtr,
            width,
            height,
            cap,
            flagsAndMin >>> 0,
            inkLumaThreshold,
            masksPtr,
            cap,
            metaPtr,
          ),
          "wasm_quantize_image_trace_layers",
        );
        const allMasks = arena.readU8(masksPtr, px * layerCount);
        const meta = arena.readU32(metaPtr, layerCount * 4);
        const layers: { readonly r: number; readonly g: number; readonly b: number; readonly pixelCount: number; readonly mask: Uint8Array }[] = [];
        for (let i = 0; i < layerCount; i += 1) {
          layers.push({
            r: meta[i * 4] ?? 0,
            g: meta[i * 4 + 1] ?? 0,
            b: meta[i * 4 + 2] ?? 0,
            pixelCount: meta[i * 4 + 3] ?? 0,
            mask: allMasks.slice(i * px, (i + 1) * px),
          });
        }
        return layers;
      }),
  };
}

export type ExtendedWave5Ops = ReturnType<typeof createExtendedWave5Ops>;
