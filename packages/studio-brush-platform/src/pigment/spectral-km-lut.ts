/**
 * 자체 설계 32³ Kubelka-Munk 분광 4채널 기저 LUT 빌더 (`f32` 512 KiB / `f16` 256 KiB).
 *
 * 저장소 정본 38밴드 기저(`SPECTRAL_38BAND_BASIS`)의 `R = 1 - C`, `G = 1 - M`, `B = 1 - Y` 대수 구조를
 * 그대로 이용해 모든 선형 sRGB 색의 38밴드 반사율 곡선을 4개 계수 `(u0, u1, u2, u3)`로 정확히 압축한다:
 *   R(λ) = u0 + u1·C(λ) + u2·M(λ) + u3·Y(λ)
 * 외부 패키지·제3자 계수 테이블을 전혀 쓰지 않는다.
 *
 * 텍셀 배치(`x=R, y=G, z=B`): `((b * 32 + g) * 32 + r) * 4 + k`
 * WebGPU `rgba32float`(512 KiB) 및 `rgba16float`(256 KiB) 3D 텍스처에 그대로 업로드할 수 있으며,
 * 모든 계수가 `[-1, 1]` 범위에 머물러 IEEE-754 binary16 오버플로가 발생하지 않는다.
 */
import {
  CIE_1931_D65_WEIGHTS_X,
  CIE_1931_D65_WEIGHTS_Y,
  CIE_1931_D65_WEIGHTS_Z,
  SPECTRAL_38BAND_BASIS,
  SPECTRAL_38BAND_COUNT,
  spectralLinearToSrgb01,
  spectralSrgbToLinear01,
} from "./spectral-38band-km";

export const SPECTRAL_KM_LUT_SIZE = 32 as const;
export const SPECTRAL_KM_LUT_CHANNELS = 4 as const;
export const SPECTRAL_KM_LUT_TEXEL_COUNT = 32_768 as const; // 32³
export const SPECTRAL_KM_LUT_FLOAT_COUNT = 131_072 as const; // 32³ × 4
export const SPECTRAL_KM_LUT_F32_BYTES = 524_288 as const; // 512 KiB
export const SPECTRAL_KM_LUT_F16_BYTES = 262_144 as const; // 256 KiB

const EPS = 1e-4;
const LUT_MAX_INDEX = SPECTRAL_KM_LUT_SIZE - 1;
const LUT_MAX_CELL = SPECTRAL_KM_LUT_SIZE - 2;

const CIE_WX = Float64Array.from(CIE_1931_D65_WEIGHTS_X);
const CIE_WY = Float64Array.from(CIE_1931_D65_WEIGHTS_Y);
const CIE_WZ = Float64Array.from(CIE_1931_D65_WEIGHTS_Z);
const BASIS_C = Float64Array.from(SPECTRAL_38BAND_BASIS.C);
const BASIS_M = Float64Array.from(SPECTRAL_38BAND_BASIS.M);
const BASIS_Y = Float64Array.from(SPECTRAL_38BAND_BASIS.Y);

const BASIS_LUM_W0 = CIE_WY.reduce((sum, w) => sum + w, 0);
const BASIS_LUM_W1 = BASIS_C.reduce((sum, c, i) => sum + c * CIE_WY[i]!, 0);
const BASIS_LUM_W2 = BASIS_M.reduce((sum, m, i) => sum + m * CIE_WY[i]!, 0);
const BASIS_LUM_W3 = BASIS_Y.reduce((sum, y, i) => sum + y * CIE_WY[i]!, 0);

const F16_SCRATCH_BUF = new ArrayBuffer(4);
const F16_SCRATCH_F32 = new Float32Array(F16_SCRATCH_BUF);
const F16_SCRATCH_U32 = new Uint32Array(F16_SCRATCH_BUF);

const SAMPLE_A_SCRATCH = new Float64Array(SPECTRAL_KM_LUT_CHANNELS);
const SAMPLE_B_SCRATCH = new Float64Array(SPECTRAL_KM_LUT_CHANNELS);

export interface SpectralKmLut32 {
  readonly size: typeof SPECTRAL_KM_LUT_SIZE;
  readonly channels: typeof SPECTRAL_KM_LUT_CHANNELS;
  /** `32³ × 4` Float32 4채널 반사율 기저 LUT (`524,288 B` = `512 KiB`). */
  readonly f32: Float32Array;
  /** `32³ × 4` IEEE-754 binary16 패킹 LUT (`262,144 B` = `256 KiB`). */
  readonly f16: Uint16Array;
  readonly f32ByteLength: typeof SPECTRAL_KM_LUT_F32_BYTES;
  readonly f16ByteLength: typeof SPECTRAL_KM_LUT_F16_BYTES;
  /** `[dot(1, Y), dot(C, Y), dot(M, Y), dot(Y, Y)]` — 4-dot 휘도 계산용. */
  readonly basisLuminanceWeights: readonly [number, number, number, number];
}

export type SpectralKmLutPrecision = "f32" | "f16";

function clamp01(value: number): number {
  return !Number.isFinite(value) || value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/**
 * IEEE-754 binary32 값을 binary16 비트 패턴(16-bit unsigned, round-to-nearest-even)으로 인코딩한다.
 * NaN(quiet NaN 보존), ±Inf, ±0, 정규수, 비정규수(서브노멀) 경계를 정확히 처리한다.
 */
export function encodeFloat32ToFloat16Bits(value: number): number {
  const f32 = Math.fround(value);
  F16_SCRATCH_F32[0] = f32;
  const bits = F16_SCRATCH_U32[0] ?? 0;
  const sign = (bits >>> 16) & 0x8000;
  const exp = (bits >>> 23) & 0xff;
  const mant = bits & 0x7fffff;

  if (exp === 0xff) {
    return mant !== 0 ? sign | 0x7e00 | (mant >>> 13) : sign | 0x7c00;
  }

  const unb = exp - 127;
  if (unb > 15) return sign | 0x7c00;
  if (unb >= -14) {
    let hExp = unb + 15;
    let hMant = mant >>> 13;
    const rem = mant & 0x1fff;
    if (rem > 0x1000 || (rem === 0x1000 && (hMant & 1) === 1)) {
      hMant += 1;
      if (hMant === 0x400) {
        hMant = 0;
        hExp += 1;
      }
    }
    return hExp >= 31 ? sign | 0x7c00 : sign | (hExp << 10) | hMant;
  }
  if (unb >= -25) {
    const shift = -14 - unb + 13;
    const full = 0x800000 | mant;
    let sub = full >>> shift;
    const rem = full & ((1 << shift) - 1);
    const half = 1 << (shift - 1);
    if (rem > half || (rem === half && (sub & 1) === 1)) sub += 1;
    return sign | sub;
  }
  return sign;
}

/** IEEE-754 binary16 비트 패턴을 JavaScript number(binary32 정확값)로 디코딩한다. */
export function decodeFloat16BitsToFloat32(halfBits: number): number {
  const h = halfBits & 0xffff;
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return mant === 0 ? sign * 0 : sign * 2 ** -24 * mant;
  if (exp === 31) return mant === 0 ? sign * Number.POSITIVE_INFINITY : Number.NaN;
  return sign * 2 ** (exp - 15) * (1 + mant / 1024);
}

/** 결정론적 `32³ × 4` Kubelka-Munk 분광 기저 LUT(`f32` 512 KiB + `f16` 256 KiB)를 생성한다. */
export function buildSpectralKmLut32(): SpectralKmLut32 {
  const f32 = new Float32Array(SPECTRAL_KM_LUT_FLOAT_COUNT);
  const f16 = new Uint16Array(SPECTRAL_KM_LUT_FLOAT_COUNT);
  const linearAxis = new Float64Array(SPECTRAL_KM_LUT_SIZE);
  for (let i = 0; i < SPECTRAL_KM_LUT_SIZE; i += 1) {
    linearAxis[i] = spectralSrgbToLinear01(i / LUT_MAX_INDEX);
  }

  for (let bi = 0; bi < SPECTRAL_KM_LUT_SIZE; bi += 1) {
    const lb = linearAxis[bi]!;
    const bOffset = bi * SPECTRAL_KM_LUT_SIZE;
    for (let gi = 0; gi < SPECTRAL_KM_LUT_SIZE; gi += 1) {
      const lg = linearAxis[gi]!;
      const gOffset = (bOffset + gi) * SPECTRAL_KM_LUT_SIZE;
      for (let ri = 0; ri < SPECTRAL_KM_LUT_SIZE; ri += 1) {
        const lr = linearAxis[ri]!;
        const w = Math.min(lr, lg, lb);
        const r = lr - w;
        const g = lg - w;
        const b = lb - w;
        const c = Math.min(g, b);
        const m = Math.min(r, b);
        const y = Math.min(r, g);
        const pr = Math.min(Math.max(0, r - b), Math.max(0, r - g));
        const pg = Math.min(Math.max(0, g - b), Math.max(0, g - r));
        const pb = Math.min(Math.max(0, b - g), Math.max(0, b - r));

        const u0 = w + pr + pg + pb;
        const u1 = c - pr;
        const u2 = m - pg;
        const u3 = y - pb;
        const idx = (gOffset + ri) * SPECTRAL_KM_LUT_CHANNELS;
        f32[idx] = u0;
        f32[idx + 1] = u1;
        f32[idx + 2] = u2;
        f32[idx + 3] = u3;
        f16[idx] = encodeFloat32ToFloat16Bits(u0);
        f16[idx + 1] = encodeFloat32ToFloat16Bits(u1);
        f16[idx + 2] = encodeFloat32ToFloat16Bits(u2);
        f16[idx + 3] = encodeFloat32ToFloat16Bits(u3);
      }
    }
  }

  return Object.freeze({
    size: SPECTRAL_KM_LUT_SIZE,
    channels: SPECTRAL_KM_LUT_CHANNELS,
    f32,
    f16,
    f32ByteLength: SPECTRAL_KM_LUT_F32_BYTES,
    f16ByteLength: SPECTRAL_KM_LUT_F16_BYTES,
    basisLuminanceWeights: Object.freeze([
      BASIS_LUM_W0,
      BASIS_LUM_W1,
      BASIS_LUM_W2,
      BASIS_LUM_W3,
    ]) as readonly [number, number, number, number],
  });
}

function assertLutArrayLength(length: number, label: string): void {
  if (length < SPECTRAL_KM_LUT_FLOAT_COUNT) {
    throw new RangeError(`${label} 길이가 부족해요 (필요: ${SPECTRAL_KM_LUT_FLOAT_COUNT}, 실제: ${length}).`);
  }
}

/** `f32` LUT 삼선형 보간(할당 없음). 입력 sRGB 채널은 `[0, 1]`로 클램핑된다. */
export function sampleSpectralKmLut32F32Into(
  lutF32: Float32Array,
  srgbR01: number,
  srgbG01: number,
  srgbB01: number,
  out: Float32Array | Float64Array,
): Float32Array | Float64Array {
  assertLutArrayLength(lutF32.length, "f32 KM LUT");
  const fx = clamp01(srgbR01) * LUT_MAX_INDEX;
  const fy = clamp01(srgbG01) * LUT_MAX_INDEX;
  const fz = clamp01(srgbB01) * LUT_MAX_INDEX;
  const x0 = Math.min(LUT_MAX_CELL, fx | 0);
  const y0 = Math.min(LUT_MAX_CELL, fy | 0);
  const z0 = Math.min(LUT_MAX_CELL, fz | 0);
  const tx = fx - x0;
  const ty = fy - y0;
  const tz = fz - z0;
  const rowStride = SPECTRAL_KM_LUT_SIZE * SPECTRAL_KM_LUT_CHANNELS;
  const sliceStride = SPECTRAL_KM_LUT_SIZE * rowStride;
  const i000 = z0 * sliceStride + y0 * rowStride + x0 * SPECTRAL_KM_LUT_CHANNELS;
  const i100 = i000 + SPECTRAL_KM_LUT_CHANNELS;
  const i010 = i000 + rowStride;
  const i110 = i010 + SPECTRAL_KM_LUT_CHANNELS;
  const i001 = i000 + sliceStride;
  const i101 = i001 + SPECTRAL_KM_LUT_CHANNELS;
  const i011 = i001 + rowStride;
  const i111 = i011 + SPECTRAL_KM_LUT_CHANNELS;
  const wx = 1 - tx;
  const wy = 1 - ty;
  const wz = 1 - tz;

  for (let k = 0; k < SPECTRAL_KM_LUT_CHANNELS; k += 1) {
    const c00 = lutF32[i000 + k]! * wx + lutF32[i100 + k]! * tx;
    const c10 = lutF32[i010 + k]! * wx + lutF32[i110 + k]! * tx;
    const c01 = lutF32[i001 + k]! * wx + lutF32[i101 + k]! * tx;
    const c11 = lutF32[i011 + k]! * wx + lutF32[i111 + k]! * tx;
    const c0 = c00 * wy + c10 * ty;
    const c1 = c01 * wy + c11 * ty;
    out[k] = c0 * wz + c1 * tz;
  }
  return out;
}

/** `f16` 패킹 LUT 삼선형 보간(할당 없음). 입력 sRGB 채널은 `[0, 1]`로 클램핑된다. */
export function sampleSpectralKmLut32F16Into(
  lutF16: Uint16Array,
  srgbR01: number,
  srgbG01: number,
  srgbB01: number,
  out: Float32Array | Float64Array,
): Float32Array | Float64Array {
  assertLutArrayLength(lutF16.length, "f16 KM LUT");
  const fx = clamp01(srgbR01) * LUT_MAX_INDEX;
  const fy = clamp01(srgbG01) * LUT_MAX_INDEX;
  const fz = clamp01(srgbB01) * LUT_MAX_INDEX;
  const x0 = Math.min(LUT_MAX_CELL, fx | 0);
  const y0 = Math.min(LUT_MAX_CELL, fy | 0);
  const z0 = Math.min(LUT_MAX_CELL, fz | 0);
  const tx = fx - x0;
  const ty = fy - y0;
  const tz = fz - z0;
  const rowStride = SPECTRAL_KM_LUT_SIZE * SPECTRAL_KM_LUT_CHANNELS;
  const sliceStride = SPECTRAL_KM_LUT_SIZE * rowStride;
  const i000 = z0 * sliceStride + y0 * rowStride + x0 * SPECTRAL_KM_LUT_CHANNELS;
  const i100 = i000 + SPECTRAL_KM_LUT_CHANNELS;
  const i010 = i000 + rowStride;
  const i110 = i010 + SPECTRAL_KM_LUT_CHANNELS;
  const i001 = i000 + sliceStride;
  const i101 = i001 + SPECTRAL_KM_LUT_CHANNELS;
  const i011 = i001 + rowStride;
  const i111 = i011 + SPECTRAL_KM_LUT_CHANNELS;
  const wx = 1 - tx;
  const wy = 1 - ty;
  const wz = 1 - tz;

  for (let k = 0; k < SPECTRAL_KM_LUT_CHANNELS; k += 1) {
    const c00 = decodeFloat16BitsToFloat32(lutF16[i000 + k]!) * wx + decodeFloat16BitsToFloat32(lutF16[i100 + k]!) * tx;
    const c10 = decodeFloat16BitsToFloat32(lutF16[i010 + k]!) * wx + decodeFloat16BitsToFloat32(lutF16[i110 + k]!) * tx;
    const c01 = decodeFloat16BitsToFloat32(lutF16[i001 + k]!) * wx + decodeFloat16BitsToFloat32(lutF16[i101 + k]!) * tx;
    const c11 = decodeFloat16BitsToFloat32(lutF16[i011 + k]!) * wx + decodeFloat16BitsToFloat32(lutF16[i111 + k]!) * tx;
    const c0 = c00 * wy + c10 * ty;
    const c1 = c01 * wy + c11 * ty;
    out[k] = c0 * wz + c1 * tz;
  }
  return out;
}

/**
 * `32³` KM LUT(`f32` 또는 `f16`) 삼선형 조회로 sRGB8 두 안료를 할당 없이 혼색한다.
 * `mixSpectral38BandSrgb8Into`와 동일한 K/S 가중치·Saunderson 역변환·XYZ→sRGB 행렬을 사용한다.
 */
export function mixSpectralKmLut32Srgb8Into(
  lut: SpectralKmLut32,
  precision: SpectralKmLutPrecision,
  aR: number,
  aG: number,
  aB: number,
  bR: number,
  bG: number,
  bB: number,
  t: number,
  out: Float64Array,
  tsA = 1,
  tsB = 1,
): Float64Array {
  const mt = clamp01(t);
  if (mt <= 0) {
    out[0] = aR;
    out[1] = aG;
    out[2] = aB;
    return out;
  }
  if (mt >= 1) {
    out[0] = bR;
    out[1] = bG;
    out[2] = bB;
    return out;
  }

  if (precision === "f16") {
    sampleSpectralKmLut32F16Into(lut.f16, aR / 255, aG / 255, aB / 255, SAMPLE_A_SCRATCH);
    sampleSpectralKmLut32F16Into(lut.f16, bR / 255, bG / 255, bB / 255, SAMPLE_B_SCRATCH);
  } else {
    sampleSpectralKmLut32F32Into(lut.f32, aR / 255, aG / 255, aB / 255, SAMPLE_A_SCRATCH);
    sampleSpectralKmLut32F32Into(lut.f32, bR / 255, bG / 255, bB / 255, SAMPLE_B_SCRATCH);
  }

  const ua0 = SAMPLE_A_SCRATCH[0]!;
  const ua1 = SAMPLE_A_SCRATCH[1]!;
  const ua2 = SAMPLE_A_SCRATCH[2]!;
  const ua3 = SAMPLE_A_SCRATCH[3]!;
  const ub0 = SAMPLE_B_SCRATCH[0]!;
  const ub1 = SAMPLE_B_SCRATCH[1]!;
  const ub2 = SAMPLE_B_SCRATCH[2]!;
  const ub3 = SAMPLE_B_SCRATCH[3]!;

  const lumA = ua0 * BASIS_LUM_W0 + ua1 * BASIS_LUM_W1 + ua2 * BASIS_LUM_W2 + ua3 * BASIS_LUM_W3;
  const lumB = ub0 * BASIS_LUM_W0 + ub1 * BASIS_LUM_W1 + ub2 * BASIS_LUM_W2 + ub3 * BASIS_LUM_W3;
  const fA = 1 - mt;
  const fB = mt;
  const cA = fA * fA * tsA * tsA * Math.max(EPS, lumA);
  const cB = fB * fB * tsB * tsB * Math.max(EPS, lumB);
  const inv = 1 / Math.max(EPS, cA + cB);

  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let i = 0; i < SPECTRAL_38BAND_COUNT; i += 1) {
    const ci = BASIS_C[i]!;
    const mi = BASIS_M[i]!;
    const yi = BASIS_Y[i]!;
    const raRaw = ua0 + ua1 * ci + ua2 * mi + ua3 * yi;
    const rbRaw = ub0 + ub1 * ci + ub2 * mi + ub3 * yi;
    const rA = raRaw < EPS ? EPS : raRaw > 1 ? 1 : raRaw;
    const rB = rbRaw < EPS ? EPS : rbRaw > 1 ? 1 : rbRaw;
    const dA = 1 - rA;
    const dB = 1 - rB;
    const ks = (((dA * dA) / (2 * rA)) * cA + ((dB * dB) / (2 * rB)) * cB) * inv;
    const r = Math.max(EPS, 1 / (1 + ks + Math.sqrt(ks * ks + 2 * ks)));
    X += r * CIE_WX[i]!;
    Y += r * CIE_WY[i]!;
    Z += r * CIE_WZ[i]!;
  }

  out[0] = spectralLinearToSrgb01(clamp01(3.2409699419045213 * X - 1.5373831775700935 * Y - 0.4986107602930033 * Z)) * 255;
  out[1] = spectralLinearToSrgb01(clamp01(-0.9692436362808798 * X + 1.8759675015077206 * Y + 0.04155505740717561 * Z)) * 255;
  out[2] = spectralLinearToSrgb01(clamp01(0.05563007969699361 * X - 0.20397695888897657 * Y + 1.0569715142428786 * Z)) * 255;
  return out;
}
