/**
 * 스튜디오 Wave-5 프로덕션 드로잉 툴 Native `wasm64` (`memory64`, `i64` 주소 공간) 동기식 가속 브리지.
 *
 * - `studio-wasm64-drawing-tools-bridge.ts`와 동일한 확장 스위트 싱글턴(`getCachedStudioWasmSuiteRuntime`)을 공유하여
 *   추가 `.wasm` 네트워크 다운로드나 중복 선형 메모리 인스턴스 없이 22개 프로덕션 TS 드로잉/선택/보정/필터/벡터 모듈을
 *   단일 `studio-wasm64-extended-suite-memory64.wasm` (`flags = 0x04`, `95` exports)에 직결한다.
 * - Wasm 미예열 또는 경계 예외 시 즉시 `null` / `false`를 반환하여 기존 순수 TS 구현으로 무중단 Fail-Closed 폴백한다.
 */

import { getCachedStudioWasmSuiteRuntime, recordStudioWasmBridgeOutcome } from "./studio-wasm64-drawing-tools-bridge";
import type { RgbaColorInput } from "./wasm64-extended-suite-types";

function withWave5<T>(
  toolName: string,
  fn: (wave5: NonNullable<ReturnType<typeof getCachedStudioWasmSuiteRuntime>>["wave5"]) => T,
): T | null {
  const suite = getCachedStudioWasmSuiteRuntime();
  if (!suite) {
    recordStudioWasmBridgeOutcome(toolName, false);
    return null;
  }
  try {
    const out = fn(suite.wave5);
    recordStudioWasmBridgeOutcome(toolName, true);
    return out;
  } catch (err: unknown) {
    recordStudioWasmBridgeOutcome(
      toolName,
      false,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export function tryWasmMixPigmentsKm38(
  rgbaA: readonly [number, number, number, number],
  rgbaB: readonly [number, number, number, number],
  ratio: number,
  tintA = 1,
  tintB = 1,
): [number, number, number, number] | null {
  return withWave5("km38-mix", (w) => {
    const packed = w.mixPigmentsKm38Packed(rgbaA, rgbaB, ratio, tintA, tintB);
    return [
      packed & 0xff,
      (packed >>> 8) & 0xff,
      (packed >>> 16) & 0xff,
      (packed >>> 24) & 0xff,
    ];
  });
}

export function tryWasmSoftFalloffStampRgba(
  exponent: number,
  resolution: number,
  gutterPx: number,
  linearTone: boolean,
  tintRgba?: RgbaColorInput | null,
): Uint8ClampedArray | null {
  return withWave5("soft-falloff-stamp", (w) =>
    w.rasterizeSoftFalloffStampRgba(exponent, resolution, gutterPx, linearTone, tintRgba),
  );
}

export function tryWasmColorRangeMaskRedmean(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  sr: number,
  sg: number,
  sb: number,
  fuzziness: number,
  invert: boolean,
  antiAlias: boolean,
): Uint8Array | null {
  return withWave5("color-range-redmean", (w) =>
    w.colorRangeMaskRedmean(rgba, width, height, sr, sg, sb, fuzziness, invert, antiAlias),
  );
}

export function tryWasmLassoPolygonMask(
  pointsXy: Float32Array,
  width: number,
  height: number,
  fillRuleNonZero: boolean,
) {
  return withWave5("lasso-polygon-mask", (w) =>
    w.rasterizeLassoPolygonMask(pointsXy, width, height, fillRuleNonZero),
  );
}

export function tryWasmColorToAlphaInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  kr: number,
  kg: number,
  kb: number,
  strength: number,
): boolean {
  return (
    withWave5("color-to-alpha", (w) => {
      w.applyColorToAlphaInPlace(rgba, kr, kg, kb, strength);
      return true;
    }) === true
  );
}

export function tryWasmAlphaLockRgba(
  lockSrc: Uint8Array | Uint8ClampedArray,
  before: Uint8Array | Uint8ClampedArray,
  edited: Uint8Array | Uint8ClampedArray,
) {
  return withWave5("alpha-lock", (w) => w.applyAlphaLockRgba(lockSrc, before, edited));
}

export function tryWasmShrinkSelectionMask(
  rgba: Uint8Array | Uint8ClampedArray,
  lassoMask: Uint8Array,
  holeSeeds: Uint8Array | null,
  width: number,
  height: number,
  packedOpts: number,
  minHoleArea: number,
) {
  return withWave5("shrink-selection", (w) =>
    w.computeShrinkSelectionMask(rgba, lassoMask, holeSeeds, width, height, packedOpts, minHoleArea),
  );
}

export function tryWasmGrabCutSegment(
  rgb: Uint8Array,
  width: number,
  height: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  iterCount: number,
  rngSeed: number,
): Uint8Array | null {
  return withWave5("grabcut-potts", (w) =>
    w.grabCutPottsSegment(rgb, width, height, rx, ry, rw, rh, iterCount, rngSeed),
  );
}

export function tryWasmRgbLut256InPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  lut768: Uint8Array,
  lumaIndexed: boolean,
): boolean {
  return (
    withWave5(lumaIndexed ? "gradient-map-lut256" : "levels-curves-lut256", (w) => {
      w.applyRgbLut256InPlace(rgba, lut768, lumaIndexed);
      return true;
    }) === true
  );
}

export function tryWasmTonalColorOpInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  opKind: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  params: Float32Array | readonly number[],
): boolean {
  return (
    withWave5(`tonal-op:${opKind}`, (w) => {
      w.applyTonalColorOpInPlace(rgba, width, height, opKind, params);
      return true;
    }) === true
  );
}

export function tryWasmSpatialPixelFilterRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  filterKind: 0 | 1 | 2 | 3 | 4 | 5,
  params: Float32Array | readonly number[],
): Uint8ClampedArray | null {
  return withWave5(`spatial-filter:${filterKind}`, (w) =>
    w.applySpatialPixelFilterRgba(srcRgba, width, height, filterKind, params),
  );
}

export function tryWasmComputeHistogram256(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  channel: 0 | 1 | 2 | 3,
  stride: number,
) {
  return withWave5("histogram-256", (w) =>
    w.computeHistogram256(rgba, width, height, channel, stride),
  );
}

export function tryWasmBoxBlurRgbF32(
  src: Uint8ClampedArray | Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number,
): boolean {
  return (
    withWave5("box-blur-rgb", (w) => {
      w.boxBlurRgbF32(src, dst, width, height, radius);
      return true;
    }) === true
  );
}

export function tryWasmApplyGlowBloomInPlace(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
  size: number,
  threshold: number,
  tintRgb: readonly [number, number, number] | null,
): boolean {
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
    return false;
  }
  return (
    withWave5("glow-bloom-rgba", (w) => {
      w.applyGlowBloomInPlace(rgba, width, height, strength, size, threshold, tintRgb);
      return true;
    }) === true
  );
}

export function tryWasmSmoothPolylineAroundAnchor(
  pointsXy: Float64Array,
  anchorIndex: number,
  strength: number,
  radius: number,
): Float64Array | null {
  return withWave5("curve-smoothing", (w) =>
    w.smoothPolylineAroundAnchor(pointsXy, anchorIndex, strength, radius),
  );
}

export function tryWasmExpandDihedralSymmetryPoints(
  pointsXy: Float64Array,
  cx: number,
  cy: number,
  segments: number,
  mirror: boolean,
  includePrimary: boolean,
): Float64Array | null {
  return withWave5("dihedral-symmetry", (w) =>
    w.expandDihedralSymmetryPoints(pointsXy, cx, cy, segments, mirror, includePrimary),
  );
}

export function tryWasmGeometricDistortRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  mode: 0 | 1 | 2 | 3,
  amount: number,
  scale: number,
): Uint8ClampedArray | null {
  return withWave5(`distort:${mode}`, (w) =>
    w.applyGeometricDistortRgba(srcRgba, width, height, mode, amount, scale),
  );
}

export function tryWasmMeshLiquifyPoints(
  pointsXy: Float64Array,
  cx: number,
  cy: number,
  prevX: number,
  prevY: number,
  radius: number,
  strength: number,
  mode: 0 | 1 | 2 | 3,
): Float64Array | null {
  return withWave5(`mesh-liquify:${mode}`, (w) =>
    w.applyMeshLiquifyPoints(pointsXy, cx, cy, prevX, prevY, radius, strength, mode),
  );
}

export function tryWasmQuantizeImageTraceLayers(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  maxColors: number,
  lineartMode: boolean,
  inkLumaThreshold: number,
  minLayerPixels: number,
) {
  return withWave5("image-trace-quantize", (w) =>
    w.quantizeImageTraceLayers(
      rgba,
      width,
      height,
      maxColors,
      lineartMode,
      inkLumaThreshold,
      minLayerPixels,
    ),
  );
}

export function tryWasmSrgbToCielabBatch(rgba: Uint8Array | Uint8ClampedArray): Float32Array | null {
  return withWave5("srgb-to-cielab-batch", (w) => w.srgbToCielabBatch(rgba));
}

export function tryWasmCielabToSrgbBatch(
  labInterleaved: Float32Array,
  alphaSrc?: Uint8Array | Uint8ClampedArray | null,
): Uint8ClampedArray | null {
  return withWave5("cielab-to-srgb-batch", (w) => w.cielabToSrgbBatch(labInterleaved, alphaSrc));
}
