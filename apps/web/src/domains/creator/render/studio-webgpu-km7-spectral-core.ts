/**
 * 100% 클린룸 7밴드 분광 Kubelka-Munk 고속 안료 물리 코어 (CPU + WGSL 단일 진실 원본).
 *
 * 설계 원칙:
 * - 외부 독점 패키지(`mixbox`), 독점 LUT 테이블, 제3자 안료 측정 상수를 일절 사용하지 않는다.
 * - 가시광선 7개 지각 밴드(420·465·505·545·585·625·670nm)에서 합이 1인 물리 반사율 기저
 *   (`BR + BG + BB = 1`)와 가중 무어-펜로즈 의사역행렬(`M · B = I₃`)을 1차 원리로 구성해
 *   모든 선형 sRGB 색이 왕복 오차 없이 분광 공간으로 사상되도록 한다.
 * - Kubelka-Munk 흡수·산란 비 `K/S = (1 - R)² / (2R)`와 안정화된 역공식
 *   `R = 1 / (1 + q + sqrt(q² + 2q)) ≡ 1 + q - sqrt(q² + 2q)`를 사용해
 *   `f32` 연산에서도 암부 상쇄 오차 없이 감산 혼색·광학 글레이징·임파스토 음영을 계산한다.
 * - 7밴드 스펙트럼은 `vec4<f32>` 2개 레지스터(`lo: 0..3`, `hi: 4..6 + w: luminance`)로 패킹되어
 *   WebGPU WGSL Compute 셰이더에서 루프 없는 SIMD 벡터 연산으로 실행된다.
 */

export const KM7_BAND_COUNT = 7 as const;

/**
 * 반사율 및 휘도 농도 하한(동일 크기 유지).
 * 무채 암부에서 `K/S ≈ 1/(2R)`과 휘도 `Y ≈ R`의 곱이 ~0.5 상수로 안정화되어
 * 순흑+순백 혼색이 중립 회색을 유지하고 발산하지 않는다.
 */
export const KM7_REFLECTANCE_FLOOR = 0.002 as const;

export const KM7_DEFAULT_CONCENTRATION_GAMMA = 1.65 as const;
export const KM7_DEFAULT_CHROMA_PRESERVE = 0.35 as const;

export interface Km7Rgb01 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface Km7MixOptions {
  readonly tintingStrengthA?: number;
  readonly tintingStrengthB?: number;
  readonly concentrationGamma?: number;
  readonly chromaPreserve?: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

export function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function km7SrgbToLinear(channel: number): number {
  const x = clamp01(channel);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

const SRGB8_TO_LINEAR_LUT = (() => {
  const lut = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) {
    const x = i / 255;
    lut[i] = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  }
  return lut;
})();

function srgb8ToLinearFast(channel255: number): number {
  if (!Number.isFinite(channel255) || channel255 <= 0) return 0;
  if (channel255 >= 255) return 1;
  const idx = channel255 | 0;
  if (idx === channel255) return SRGB8_TO_LINEAR_LUT[idx]!;
  const lo = SRGB8_TO_LINEAR_LUT[idx]!;
  return lo + (SRGB8_TO_LINEAR_LUT[idx + 1]! - lo) * (channel255 - idx);
}

const INV_LINEAR_GAMMA = 1 / 2.4;
function linearToSrgbFast(channel: number): number {
  if (!Number.isFinite(channel) || channel <= 0) return 0;
  if (channel >= 1) return 1;
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * Math.pow(channel, INV_LINEAR_GAMMA) - 0.055;
}

export function mixKm7SpectralSrgbInto(
  ar: number, ag: number, ab: number,
  br: number, bg: number, bb: number,
  t: number,
  options: Km7MixOptions | undefined,
  out3: Float64Array,
  fromSrgb8 = false,
): void {
  const mt = clamp01(t);
  const scaleOut = fromSrgb8 ? 255 : 1;
  if (mt <= 0) {
    out3[0] = (fromSrgb8 ? clamp01(ar / 255) : clamp01(ar)) * scaleOut;
    out3[1] = (fromSrgb8 ? clamp01(ag / 255) : clamp01(ag)) * scaleOut;
    out3[2] = (fromSrgb8 ? clamp01(ab / 255) : clamp01(ab)) * scaleOut;
    return;
  }
  if (mt >= 1) {
    out3[0] = (fromSrgb8 ? clamp01(br / 255) : clamp01(br)) * scaleOut;
    out3[1] = (fromSrgb8 ? clamp01(bg / 255) : clamp01(bg)) * scaleOut;
    out3[2] = (fromSrgb8 ? clamp01(bb / 255) : clamp01(bb)) * scaleOut;
    return;
  }

  const lAr = fromSrgb8 ? srgb8ToLinearFast(ar) : km7SrgbToLinear(ar);
  const lAg = fromSrgb8 ? srgb8ToLinearFast(ag) : km7SrgbToLinear(ag);
  const lAb = fromSrgb8 ? srgb8ToLinearFast(ab) : km7SrgbToLinear(ab);
  const lBr = fromSrgb8 ? srgb8ToLinearFast(br) : km7SrgbToLinear(br);
  const lBg = fromSrgb8 ? srgb8ToLinearFast(bg) : km7SrgbToLinear(bg);
  const lBb = fromSrgb8 ? srgb8ToLinearFast(bb) : km7SrgbToLinear(bb);

  const f = KM7_REFLECTANCE_FLOOR;
  const clampBand = (v: number): number => (v < f ? f : v > 1 ? 1 : v);
  const a0 = clampBand(lAr * 0.16 + lAg * 0.02 + lAb * 0.82);
  const a1 = clampBand(lAr * 0.03 + lAg * 0.07 + lAb * 0.9);
  const a2 = clampBand(lAr * 0.02 + lAg * 0.54 + lAb * 0.44);
  const a3 = clampBand(lAr * 0.03 + lAg * 0.86 + lAb * 0.11);
  const a4 = clampBand(lAr * 0.56 + lAg * 0.42 + lAb * 0.02);
  const a5 = clampBand(lAr * 0.9 + lAg * 0.08 + lAb * 0.02);
  const a6 = clampBand(lAr * 0.9 + lAg * 0.02 + lAb * 0.08);
  const lumA = Math.max(f, 0.2126 * lAr + 0.7152 * lAg + 0.0722 * lAb);

  const b0 = clampBand(lBr * 0.16 + lBg * 0.02 + lBb * 0.82);
  const b1 = clampBand(lBr * 0.03 + lBg * 0.07 + lBb * 0.9);
  const b2 = clampBand(lBr * 0.02 + lBg * 0.54 + lBb * 0.44);
  const b3 = clampBand(lBr * 0.03 + lBg * 0.86 + lBb * 0.11);
  const b4 = clampBand(lBr * 0.56 + lBg * 0.42 + lBb * 0.02);
  const b5 = clampBand(lBr * 0.9 + lBg * 0.08 + lBb * 0.02);
  const b6 = clampBand(lBr * 0.9 + lBg * 0.02 + lBb * 0.08);
  const lumB = Math.max(f, 0.2126 * lBr + 0.7152 * lBg + 0.0722 * lBb);

  const tsA = options?.tintingStrengthA !== undefined ? clampRange(options.tintingStrengthA, 0.1, 8) : 1;
  const tsB = options?.tintingStrengthB !== undefined ? clampRange(options.tintingStrengthB, 0.1, 8) : 1;
  const gamma = options?.concentrationGamma !== undefined ? clampRange(options.concentrationGamma, 0.5, 3) : KM7_DEFAULT_CONCENTRATION_GAMMA;
  const chromaPreserve = options?.chromaPreserve !== undefined ? clampRange(options.chromaPreserve, 0, 1) : KM7_DEFAULT_CHROMA_PRESERVE;

  const cA = Math.pow(1 - mt, gamma) * tsA * lumA;
  const cB = Math.pow(mt, gamma) * tsB * lumB;
  const invTotal = 1 / Math.max(1e-7, cA + cB);

  const mixR = (ra: number, rb: number): number => {
    const da = 1 - ra, db = 1 - rb;
    const q = (((da * da) / (2 * ra)) * cA + ((db * db) / (2 * rb)) * cB) * invTotal;
    return q > 0 ? 1 / (1 + q + Math.sqrt(q * q + 2 * q)) : 1;
  };
  const m0 = mixR(a0, b0), m1 = mixR(a1, b1), m2 = mixR(a2, b2), m3 = mixR(a3, b3);
  const m4 = mixR(a4, b4), m5 = mixR(a5, b5), m6 = mixR(a6, b6);

  let outR = clamp01(0.039103 * m0 - 0.018961 * m1 - 0.097571 * m2 - 0.166425 * m3 + 0.347685 * m4 + 0.540144 * m5 + 0.356026 * m6);
  let outG = clamp01(-0.110624 * m0 - 0.162648 * m1 + 0.33623 * m2 + 0.844858 * m3 + 0.271934 * m4 - 0.086017 * m5 - 0.093732 * m6);
  let outB = clamp01(0.34944 * m0 + 0.690429 * m1 + 0.252564 * m2 - 0.160496 * m3 - 0.123187 * m4 - 0.02939 * m5 + 0.02064 * m6);

  if (chromaPreserve > 0) {
    const lA = Math.cbrt(Math.max(0, 0.4122214708 * lAr + 0.5363325363 * lAg + 0.0514459929 * lAb));
    const mA = Math.cbrt(Math.max(0, 0.2119034982 * lAr + 0.6806995451 * lAg + 0.1073969566 * lAb));
    const sA = Math.cbrt(Math.max(0, 0.0883024619 * lAr + 0.2817188376 * lAg + 0.6299787005 * lAb));
    const aA = 1.9779984951 * lA - 2.428592205 * mA + 0.4505937099 * sA;
    const bLabA = 0.0259040371 * lA + 0.7827717662 * mA - 0.808675766 * sA;

    const lB = Math.cbrt(Math.max(0, 0.4122214708 * lBr + 0.5363325363 * lBg + 0.0514459929 * lBb));
    const mB = Math.cbrt(Math.max(0, 0.2119034982 * lBr + 0.6806995451 * lBg + 0.1073969566 * lBb));
    const sB = Math.cbrt(Math.max(0, 0.0883024619 * lBr + 0.2817188376 * lBg + 0.6299787005 * lBb));
    const aB = 1.9779984951 * lB - 2.428592205 * mB + 0.4505937099 * sB;
    const bLabB = 0.0259040371 * lB + 0.7827717662 * mB - 0.808675766 * sB;

    const lM = Math.cbrt(Math.max(0, 0.4122214708 * outR + 0.5363325363 * outG + 0.0514459929 * outB));
    const mM = Math.cbrt(Math.max(0, 0.2119034982 * outR + 0.6806995451 * outG + 0.1073969566 * outB));
    const sM = Math.cbrt(Math.max(0, 0.0883024619 * outR + 0.2817188376 * outG + 0.6299787005 * outB));
    const LM = 0.2104542553 * lM + 0.793617785 * mM - 0.0040720468 * sM;
    const aM = 1.9779984951 * lM - 2.428592205 * mM + 0.4505937099 * sM;
    const bLabM = 0.0259040371 * lM + 0.7827717662 * mM - 0.808675766 * sM;

    const cOkA = Math.sqrt(aA * aA + bLabA * bLabA);
    const cOkB = Math.sqrt(aB * aB + bLabB * bLabB);
    const cOkM = Math.sqrt(aM * aM + bLabM * bLabM);
    const targetC = Math.min(cOkA, cOkB) * 0.85 + Math.max(cOkA, cOkB) * 0.15;
    if (cOkM > 0.015 && targetC > cOkM) {
      const bell = 4 * mt * (1 - mt);
      const boost = 1 + chromaPreserve * bell * Math.min(0.65, (targetC - cOkM) / cOkM);
      const baM = aM * boost, bbM = bLabM * boost;
      const lr = LM + 0.3963377774 * baM + 0.2158037573 * bbM;
      const mr = LM - 0.1055613458 * baM - 0.0638541728 * bbM;
      const sr = LM - 0.0894841775 * baM - 1.291485548 * bbM;
      const ll = lr * lr * lr, mm = mr * mr * mr, ss = sr * sr * sr;
      outR = clamp01(4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss);
      outG = clamp01(-1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss);
      outB = clamp01(-0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss);
    }
  }

  out3[0] = linearToSrgbFast(outR) * scaleOut;
  out3[1] = linearToSrgbFast(outG) * scaleOut;
  out3[2] = linearToSrgbFast(outB) * scaleOut;
}

export const KM7_SCRATCH = new Float64Array(3);

/**
 * 7밴드 분광 Kubelka-Munk + 잠재 농도 가중 + Oklab 채도 보존 감산 혼색 (sRGB 0..1 입출력).
 */
export function mixKm7SpectralSrgb(
  colorA: Km7Rgb01,
  colorB: Km7Rgb01,
  t: number,
  options: Km7MixOptions = {},
): Km7Rgb01 {
  mixKm7SpectralSrgbInto(colorA.r, colorA.g, colorA.b, colorB.r, colorB.g, colorB.b, t, options, KM7_SCRATCH, false);
  return { r: KM7_SCRATCH[0]!, g: KM7_SCRATCH[1]!, b: KM7_SCRATCH[2]! };
}

export function mixKm7SpectralSrgb8Into(
  ar: number, ag: number, ab: number,
  br: number, bg: number, bb: number,
  t: number,
  out3: Float64Array,
  options?: Km7MixOptions,
): void {
  mixKm7SpectralSrgbInto(ar, ag, ab, br, bg, bb, t, options, out3, true);
}
