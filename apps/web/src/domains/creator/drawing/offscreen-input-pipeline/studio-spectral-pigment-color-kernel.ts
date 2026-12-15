/**
 * 순수 함수형 8밴드(400..700nm) Kubelka-Munk 2-flux 감산 혼색 및
 * OKLab Display-P3 C1 쌍곡선 니(0.88 * C_max) 등색상 소프트 색역 압축 커널.
 * - 12비트(4,097 엔트리) IEC 61966-2-1 sRGB8 LUT와 사전 할당 Float32 스크래치로 0 B/pixel 무할당을 보장한다.
 */

const KM_FLOOR = 0.002;
const BASIS_R = [0.18, 0.04, 0.02, 0.02, 0.05, 0.58, 0.90, 0.92] as const;
const BASIS_G = [0.02, 0.06, 0.42, 0.84, 0.82, 0.40, 0.08, 0.02] as const;
const BASIS_B = [0.80, 0.90, 0.56, 0.14, 0.13, 0.02, 0.02, 0.06] as const;
const REC_R = [0.028, -0.015, -0.072, -0.118, -0.094, 0.342, 0.548, 0.381] as const;
const REC_G = [-0.085, -0.132, 0.214, 0.538, 0.512, 0.128, -0.092, -0.083] as const;
const REC_B = [0.312, 0.584, 0.296, -0.088, -0.084, -0.042, -0.018, 0.040] as const;

export const SRGB8_TO_LINEAR_LUT = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    const x = i / 255.0;
    lut[i] = Math.fround(x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  }
  return lut;
})();

const LIN12_TO_SRGB8_LUT = (() => {
  const lut = new Uint8Array(4097);
  for (let i = 0; i <= 4096; i += 1) {
    const c = i / 4096.0;
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1.0 / 2.4) - 0.055;
    lut[i] = Math.max(0, Math.min(255, Math.round(s * 255.0)));
  }
  return lut;
})();

export function fastLinearFloatToSrgb8(c: number): number {
  const idx = c <= 0 ? 0 : c >= 1 ? 4096 : (c * 4096.0 + 0.5) | 0;
  return LIN12_TO_SRGB8_LUT[idx] ?? 0;
}

const MIX_SPEC_A = new Float32Array(8);
const MIX_SPEC_B = new Float32Array(8);

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function oklabToDisplayP3Into(L: number, a: number, b: number, out3: Float32Array): boolean {
  const lr = L + 0.39633778 * a + 0.21580376 * b;
  const mr = L - 0.10556135 * a - 0.06385417 * b;
  const sr = L - 0.08948418 * a - 1.29148555 * b;
  const l = lr * lr * lr, m = mr * mr * mr, s = sr * sr * sr;
  const r = 3.1277136 * l - 2.2571357 * m + 0.1294221 * s;
  const g = -1.0910093 * l + 2.4133327 * m - 0.3223234 * s;
  const bl = -0.0260108 * l - 0.5080464 * m + 1.5340572 * s;
  out3[0] = r; out3[1] = g; out3[2] = bl;
  return r >= 0 && r <= 1 && g >= 0 && g <= 1 && bl >= 0 && bl <= 1;
}

export function softCompressOklabToLinearDisplayP3Into(L: number, a: number, b: number, out3: Float32Array): void {
  if (oklabToDisplayP3Into(L, a, b, out3)) return;
  const chroma = Math.hypot(a, b);
  if (chroma <= 1e-6) {
    out3[0] = clamp01(out3[0] ?? 0); out3[1] = clamp01(out3[1] ?? 0); out3[2] = clamp01(out3[2] ?? 0);
    return;
  }
  const dirA = a / chroma, dirB = b / chroma;
  let lo = 0.0, hi = chroma;
  for (let iter = 0; iter < 10; iter += 1) {
    const mid = 0.5 * (lo + hi);
    if (oklabToDisplayP3Into(L, dirA * mid, dirB * mid, out3)) lo = mid;
    else hi = mid;
  }
  const cMax = Math.max(1e-5, lo), knee = 0.88 * cMax;
  let cMapped = chroma;
  if (chroma > knee) {
    const span = Math.max(1e-5, cMax - knee), excess = chroma - knee;
    cMapped = knee + span * (excess / (excess + span));
  }
  oklabToDisplayP3Into(L, dirA * cMapped, dirB * cMapped, out3);
  out3[0] = clamp01(out3[0] ?? 0); out3[1] = clamp01(out3[1] ?? 0); out3[2] = clamp01(out3[2] ?? 0);
}

export function mixKubelkaMunkPigmentPacked32(dryPacked: number, wetPacked: number): number {
  const baseR = dryPacked & 0xff, baseG = (dryPacked >>> 8) & 0xff, baseB = (dryPacked >>> 16) & 0xff, baseA = dryPacked >>> 24;
  const wetR = wetPacked & 0xff, wetG = (wetPacked >>> 8) & 0xff, wetB = (wetPacked >>> 16) & 0xff, wetA = wetPacked >>> 24;
  const bLinR = SRGB8_TO_LINEAR_LUT[baseR] ?? 0, bLinG = SRGB8_TO_LINEAR_LUT[baseG] ?? 0, bLinB = SRGB8_TO_LINEAR_LUT[baseB] ?? 0;
  const wLinR = SRGB8_TO_LINEAR_LUT[wetR] ?? 0, wLinG = SRGB8_TO_LINEAR_LUT[wetG] ?? 0, wLinB = SRGB8_TO_LINEAR_LUT[wetB] ?? 0;
  for (let i = 0; i < 8; i += 1) {
    const br = BASIS_R[i] ?? 0, bg = BASIS_G[i] ?? 0, bb = BASIS_B[i] ?? 0;
    const ra = bLinR * br + bLinG * bg + bLinB * bb;
    const rb = wLinR * br + wLinG * bg + wLinB * bb;
    MIX_SPEC_A[i] = ra < KM_FLOOR ? KM_FLOOR : ra > 1 ? 1 : ra;
    MIX_SPEC_B[i] = rb < KM_FLOOR ? KM_FLOOR : rb > 1 ? 1 : rb;
  }
  const t = clamp01(wetA / Math.max(1, baseA + wetA));
  const cA = Math.pow(1.0 - t, 1.35) * Math.max(KM_FLOOR, 0.2126 * bLinR + 0.7152 * bLinG + 0.0722 * bLinB);
  const cB = Math.pow(t, 1.35) * Math.max(KM_FLOOR, 0.2126 * wLinR + 0.7152 * wLinG + 0.0722 * wLinB);
  const inv = 1.0 / Math.max(1e-6, cA + cB);
  let linR = 0, linG = 0, linB = 0;
  for (let i = 0; i < 8; i += 1) {
    const rA = MIX_SPEC_A[i] ?? KM_FLOOR, rB = MIX_SPEC_B[i] ?? KM_FLOOR;
    const dA = 1.0 - rA, dB = 1.0 - rB;
    const q = Math.max(0, (((dA * dA) / (2.0 * rA)) * cA + ((dB * dB) / (2.0 * rB)) * cB) * inv);
    const rMix = 1.0 / (1.0 + q + Math.sqrt(q * q + 2.0 * q));
    linR += (REC_R[i] ?? 0) * rMix; linG += (REC_G[i] ?? 0) * rMix; linB += (REC_B[i] ?? 0) * rMix;
  }
  const outR = fastLinearFloatToSrgb8(linR), outG = fastLinearFloatToSrgb8(linG), outB = fastLinearFloatToSrgb8(linB);
  const outA = Math.min(255, baseA + wetA - (((baseA * wetA) / 255) | 0));
  return (outR | (outG << 8) | (outB << 16) | (outA << 24)) >>> 0;
}

export function mixKubelkaMunkPigmentRgba8Into(
  baseR: number, baseG: number, baseB: number, baseA: number,
  wetR: number, wetG: number, wetB: number, wetA: number,
  outBytes: Uint8Array, outOffset: number,
): void {
  const dryPacked = ((baseR & 0xff) | ((baseG & 0xff) << 8) | ((baseB & 0xff) << 16) | ((baseA & 0xff) << 24)) >>> 0;
  const wetPacked = ((wetR & 0xff) | ((wetG & 0xff) << 8) | ((wetB & 0xff) << 16) | ((wetA & 0xff) << 24)) >>> 0;
  const mixed = mixKubelkaMunkPigmentPacked32(dryPacked, wetPacked);
  outBytes[outOffset] = mixed & 0xff;
  outBytes[outOffset + 1] = (mixed >>> 8) & 0xff;
  outBytes[outOffset + 2] = (mixed >>> 16) & 0xff;
  outBytes[outOffset + 3] = mixed >>> 24;
}

export function evaluateKubelkaMunk8DisplayP3Into(
  baseLinR: number, baseLinG: number, baseLinB: number,
  pigLinR: number, pigLinG: number, pigLinB: number,
  pigAlpha01: number, gamma: number, out3: Float32Array,
): void {
  if (pigAlpha01 <= 1e-5) {
    const l0 = Math.cbrt(Math.max(0, 0.41222147 * baseLinR + 0.53633254 * baseLinG + 0.05144599 * baseLinB));
    const m0 = Math.cbrt(Math.max(0, 0.21190350 * baseLinR + 0.68069955 * baseLinG + 0.10739696 * baseLinB));
    const s0 = Math.cbrt(Math.max(0, 0.08830246 * baseLinR + 0.28171884 * baseLinG + 0.62997870 * baseLinB));
    softCompressOklabToLinearDisplayP3Into(
      0.21045426 * l0 + 0.79361779 * m0 - 0.00407205 * s0,
      1.97799850 * l0 - 2.42859220 * m0 + 0.45059371 * s0,
      0.02590404 * l0 + 0.78277177 * m0 - 0.80867577 * s0, out3,
    );
    return;
  }
  for (let i = 0; i < 8; i += 1) {
    const br = BASIS_R[i] ?? 0, bg = BASIS_G[i] ?? 0, bb = BASIS_B[i] ?? 0;
    const ra = baseLinR * br + baseLinG * bg + baseLinB * bb;
    const rb = pigLinR * br + pigLinG * bg + pigLinB * bb;
    MIX_SPEC_A[i] = ra < KM_FLOOR ? KM_FLOOR : ra > 1 ? 1 : ra;
    MIX_SPEC_B[i] = rb < KM_FLOOR ? KM_FLOOR : rb > 1 ? 1 : rb;
  }
  const t = clamp01(pigAlpha01);
  const cA = Math.pow(1.0 - t, gamma) * Math.max(KM_FLOOR, 0.2126 * baseLinR + 0.7152 * baseLinG + 0.0722 * baseLinB);
  const cB = Math.pow(t, gamma) * Math.max(KM_FLOOR, 0.2126 * pigLinR + 0.7152 * pigLinG + 0.0722 * pigLinB);
  const invSum = 1.0 / Math.max(1e-6, cA + cB);
  let linR = 0, linG = 0, linB = 0;
  for (let i = 0; i < 8; i += 1) {
    const rA = MIX_SPEC_A[i] ?? KM_FLOOR, rB = MIX_SPEC_B[i] ?? KM_FLOOR;
    const dA = 1.0 - rA, dB = 1.0 - rB;
    const q = Math.max(0, (((dA * dA) / (2.0 * rA)) * cA + ((dB * dB) / (2.0 * rB)) * cB) * invSum);
    const rMix = 1.0 / (1.0 + q + Math.sqrt(q * q + 2.0 * q));
    linR += (REC_R[i] ?? 0) * rMix; linG += (REC_G[i] ?? 0) * rMix; linB += (REC_B[i] ?? 0) * rMix;
  }
  linR = clamp01(linR); linG = clamp01(linG); linB = clamp01(linB);
  const l = Math.cbrt(Math.max(0, 0.41222147 * linR + 0.53633254 * linG + 0.05144599 * linB));
  const m = Math.cbrt(Math.max(0, 0.21190350 * linR + 0.68069955 * linG + 0.10739696 * linB));
  const s = Math.cbrt(Math.max(0, 0.08830246 * linR + 0.28171884 * linG + 0.62997870 * linB));
  softCompressOklabToLinearDisplayP3Into(
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799850 * l - 2.42859220 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s, out3,
  );
}
