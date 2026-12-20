/**
 * 8밴드(400~700nm) Kubelka-Munk 2-Flux 분광 안료 혼합 · OKLab C1 소프트 색역 압축 ·
 * 등방성 1-Euro 필터 + 나이퀴스트 소거 Taubin 곡률 페어링 + C2/구심 스플라인 올가미 안정화 ·
 * 야코비-푸아송 조화 막(Harmonic Membrane) 무봉합 영역 인페인팅 커널.
 */
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import type { NormalizedPoint2D, RgbByte } from "./story-cut-pixel-kernels";

/** 8개 가시광 파장 대역(410..675nm) 기저 행렬 (각 행 합 = 1.0, 청+황 녹색 교차 투과창 보존). */
const RGB_TO_SPECTRAL_8 = new Float64Array([
  0.02, 0.04, 0.94, 0.02, 0.14, 0.84, 0.03, 0.44, 0.53, 0.08, 0.76, 0.16,
  0.22, 0.72, 0.06, 0.58, 0.40, 0.02, 0.86, 0.13, 0.01, 0.95, 0.04, 0.01,
]);

/** 8밴드 반사율 -> 선형 sRGB 역변환 행렬 (각 행 합 = 1.0, D65 백색점 보존). */
const SPECTRAL_8_TO_RGB = new Float64Array([
  -0.04, -0.06, -0.08, -0.10, 0.06, 0.30, 0.46, 0.46,
  -0.05, -0.07, 0.12, 0.56, 0.52, 0.04, -0.06, -0.06,
  0.38, 0.48, 0.24, -0.02, -0.03, -0.02, -0.02, -0.01,
]);

const KM_EPS = 1e-4;
const SCRATCH_SPEC_A = new Float64Array(8);
const SCRATCH_SPEC_B = new Float64Array(8);

export function srgbByteToLinear(byteVal: number): number {
  const c = Math.max(0, Math.min(255, byteVal)) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgbByte(lin: number): number {
  const clamped = Math.max(0, Math.min(1, lin));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(encoded * 255)));
}

function liftLinearRgbTo8Bands(lr: number, lg: number, lb: number, out8: Float64Array): void {
  for (let b = 0; b < 8; b += 1) {
    const base = b * 3;
    const refl =
      (RGB_TO_SPECTRAL_8[base] ?? 0) * lr +
      (RGB_TO_SPECTRAL_8[base + 1] ?? 0) * lg +
      (RGB_TO_SPECTRAL_8[base + 2] ?? 0) * lb;
    out8[b] = Math.max(KM_EPS, Math.min(1 - KM_EPS, refl));
  }
}

/** OKLab 등색상(Constant-Hue) C1 쌍곡선 무릎(0.88) 소프트 색역 압축 후 sRGB 바이트를 기록한다. */
export function compressLinearRgbGamutOklabToBytes(
  lrRaw: number,
  lgRaw: number,
  lbRaw: number,
  outBytes: Uint8Array,
  byteOffset: number,
): void {
  const lr0 = Math.max(0, lrRaw);
  const lg0 = Math.max(0, lgRaw);
  const lb0 = Math.max(0, lbRaw);

  const l = Math.cbrt(0.4122214708 * lr0 + 0.5363325363 * lg0 + 0.0514459929 * lb0);
  const m = Math.cbrt(0.2119034982 * lr0 + 0.6806995451 * lg0 + 0.1073969566 * lb0);
  const s = Math.cbrt(0.0883024619 * lr0 + 0.2817188376 * lg0 + 0.6299787005 * lb0);

  const okL = Math.max(0, Math.min(1, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s));
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const chroma = Math.hypot(okA, okB);
  const cMax = 0.32;
  const knee = 0.88 * cMax;
  let scale = 1;
  if (chroma > knee && chroma > 1e-7) {
    const excess = chroma - knee;
    const span = cMax - knee;
    scale = (knee + (span * excess) / (span + excess)) / chroma;
  }

  const evalLin = (sFactor: number): readonly [number, number, number] => {
    const a = okA * sFactor;
    const b = okB * sFactor;
    const l_ = okL + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = okL - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = okL - 0.0894841775 * a - 1.291485548 * b;
    const lc = l_ * l_ * l_;
    const mc = m_ * m_ * m_;
    const sc = s_ * s_ * s_;
    return [
      4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
      -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
      -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
    ];
  };

  let lo = 0;
  let hi = scale;
  let [fr, fg, fb] = evalLin(hi);
  if (fr < 0 || fr > 1 || fg < 0 || fg > 1 || fb < 0 || fb > 1) {
    for (let iter = 0; iter < 10; iter += 1) {
      const mid = 0.5 * (lo + hi);
      const [tr, tg, tb] = evalLin(mid);
      if (tr >= -1e-4 && tr <= 1.0001 && tg >= -1e-4 && tg <= 1.0001 && tb >= -1e-4 && tb <= 1.0001) {
        lo = mid;
        fr = tr;
        fg = tg;
        fb = tb;
      } else {
        hi = mid;
      }
    }
  }

  outBytes[byteOffset] = linearToSrgbByte(fr);
  outBytes[byteOffset + 1] = linearToSrgbByte(fg);
  outBytes[byteOffset + 2] = linearToSrgbByte(fb);
}

/** 8밴드 Kubelka-Munk 2-Flux 물리 안료 감산 혼합 (루프 내부 무할당). */
export function writeKubelkaMunkMixedRgbBytes(
  a: RgbByte,
  b: RgbByte,
  ratioB: number,
  outBytes: Uint8Array,
  byteOffset: number,
): void {
  const t = Math.max(0, Math.min(1, ratioB));
  const invT = 1 - t;
  liftLinearRgbTo8Bands(srgbByteToLinear(a.r), srgbByteToLinear(a.g), srgbByteToLinear(a.b), SCRATCH_SPEC_A);
  liftLinearRgbTo8Bands(srgbByteToLinear(b.r), srgbByteToLinear(b.g), srgbByteToLinear(b.b), SCRATCH_SPEC_B);

  let linR = 0;
  let linG = 0;
  let linB = 0;
  for (let band = 0; band < 8; band += 1) {
    const rA = SCRATCH_SPEC_A[band] ?? 0.5;
    const rB = SCRATCH_SPEC_B[band] ?? 0.5;
    const ksA = ((1 - rA) * (1 - rA)) / (2 * rA);
    const ksB = ((1 - rB) * (1 - rB)) / (2 * rB);
    const ksMix = invT * ksA + t * ksB;
    const rMix = 1 + ksMix - Math.sqrt(ksMix * ksMix + 2 * ksMix);
    linR += (SPECTRAL_8_TO_RGB[band] ?? 0) * rMix;
    linG += (SPECTRAL_8_TO_RGB[8 + band] ?? 0) * rMix;
    linB += (SPECTRAL_8_TO_RGB[16 + band] ?? 0) * rMix;
  }
  compressLinearRgbGamutOklabToBytes(linR, linG, linB, outBytes, byteOffset);
}

export function mixRgbKubelkaMunk(a: RgbByte, b: RgbByte, ratioB: number): RgbByte {
  const buf = new Uint8Array(3);
  writeKubelkaMunkMixedRgbBytes(a, b, ratioB, buf, 0);
  return { r: buf[0] ?? 0, g: buf[1] ?? 0, b: buf[2] ?? 0 };
}

/** 2D 폴리라인의 이산 G^2 곡률 변화 에너지(Curvature Variation Energy, CVE)를 계산한다. */
export function computeDiscreteCurvatureVariationEnergy(points: readonly NormalizedPoint2D[]): number {
  const n = points.length;
  if (n < 4) return 0;
  const curvatures = new Float64Array(n - 2);
  for (let i = 1; i < n - 1; i += 1) {
    const p0 = points[i - 1]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const ax = p1.x - p0.x;
    const ay = p1.y - p0.y;
    const bx = p2.x - p1.x;
    const by = p2.y - p1.y;
    const lenA = Math.hypot(ax, ay);
    const lenB = Math.hypot(bx, by);
    if (lenA < 1e-6 || lenB < 1e-6) continue;
    const cross = ax * by - ay * bx;
    const chord = Math.hypot(p2.x - p0.x, p2.y - p0.y) || 1e-6;
    curvatures[i - 1] = (2 * cross) / (lenA * lenB * chord);
  }
  let energy = 0;
  for (let i = 1; i < curvatures.length; i += 1) {
    const dk = (curvatures[i] ?? 0) - (curvatures[i - 1] ?? 0);
    energy += dk * dk;
  }
  return energy;
}

function evalBarryGoldmanCentripetal(
  p0x: number, p0y: number, p1x: number, p1y: number,
  p2x: number, p2y: number, p3x: number, p3y: number,
  u: number, outXY: Float64Array,
): void {
  const d01 = Math.max(1e-5, Math.pow((p1x - p0x) ** 2 + (p1y - p0y) ** 2, 0.25));
  const d12 = Math.max(1e-5, Math.pow((p2x - p1x) ** 2 + (p2y - p1y) ** 2, 0.25));
  const d23 = Math.max(1e-5, Math.pow((p3x - p2x) ** 2 + (p3y - p2y) ** 2, 0.25));
  const t1 = d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const t = t1 + u * (t2 - t1);

  const a1x = ((t1 - t) / t1) * p0x + (t / t1) * p1x;
  const a1y = ((t1 - t) / t1) * p0y + (t / t1) * p1y;
  const a2x = ((t2 - t) / (t2 - t1)) * p1x + ((t - t1) / (t2 - t1)) * p2x;
  const a2y = ((t2 - t) / (t2 - t1)) * p1y + ((t - t1) / (t2 - t1)) * p2y;
  const a3x = ((t3 - t) / (t3 - t2)) * p2x + ((t - t2) / (t3 - t2)) * p3x;
  const a3y = ((t3 - t) / (t3 - t2)) * p2y + ((t - t2) / (t3 - t2)) * p3y;

  const b1x = ((t2 - t) / t2) * a1x + (t / t2) * a2x;
  const b1y = ((t2 - t) / t2) * a1y + (t / t2) * a2y;
  const b2x = ((t3 - t) / (t3 - t1)) * a2x + ((t - t1) / (t3 - t1)) * a3x;
  const b2y = ((t3 - t) / (t3 - t1)) * a2y + ((t - t1) / (t3 - t1)) * a3y;

  outXY[0] = Math.max(0, Math.min(1, ((t2 - t) / (t2 - t1)) * b1x + ((t - t1) / (t2 - t1)) * b2x));
  outXY[1] = Math.max(0, Math.min(1, ((t2 - t) / (t2 - t1)) * b1y + ((t - t1) / (t2 - t1)) * b2y));
}

function evalCubicC2BSpline(
  p0x: number, p0y: number, p1x: number, p1y: number,
  p2x: number, p2y: number, p3x: number, p3y: number,
  u: number, outXY: Float64Array,
): void {
  const inv = 1 - u;
  const b0 = (inv * inv * inv) / 6;
  const b1 = (3 * u * u * u - 6 * u * u + 4) / 6;
  const b2 = (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6;
  const b3 = (u * u * u) / 6;
  outXY[0] = Math.max(0, Math.min(1, b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x));
  outXY[1] = Math.max(0, Math.min(1, b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y));
}

/** 등방성 1-Euro 필터 + 나이퀴스트 소거 비수축 Taubin 페어링 + C2/구심 스플라인 적응형 세분화. */
export function stabilizeAndSubdivideLassoPoints(
  rawPoints: readonly NormalizedPoint2D[],
  options?: { readonly minCutoff?: number; readonly beta?: number; readonly maxChordErrorNorm?: number },
): readonly NormalizedPoint2D[] {
  const n = rawPoints.length;
  if (n < 4) return rawPoints;

  const minCutoff = options?.minCutoff ?? 0.85;
  const beta = options?.beta ?? 0.05;
  const dt = 1 / 120;
  const maxErr = options?.maxChordErrorNorm ?? 0.00038;

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const cornerFlag = new Uint8Array(n);
  fx[0] = (rawPoints[n - 1]!.x + rawPoints[0]!.x + rawPoints[1]!.x) / 3;
  fy[0] = (rawPoints[n - 1]!.y + rawPoints[0]!.y + rawPoints[1]!.y) / 3;
  let vxPrev = 0;
  let vyPrev = 0;

  const alphaFromCutoff = (fc: number): number => 1 / (1 + 1 / (2 * Math.PI * Math.max(0.05, fc) * dt));
  const dAlpha = alphaFromCutoff(1.0);

  for (let i = 1; i < n; i += 1) {
    const rx = rawPoints[i]!.x;
    const ry = rawPoints[i]!.y;
    if (i >= 3 && i + 3 < n) {
      const pBack = rawPoints[i - 3]!;
      const pFwd = rawPoints[i + 3]!;
      const ux = rx - pBack.x;
      const uy = ry - pBack.y;
      const wx = pFwd.x - rx;
      const wy = pFwd.y - ry;
      const ul = Math.hypot(ux, uy);
      const wl = Math.hypot(wx, wy);
      if (ul > 0.045 && wl > 0.045 && (ux * wx + uy * wy) / (ul * wl) < -0.25) {
        fx[i] = rx;
        fy[i] = ry;
        cornerFlag[i] = 1;
        continue;
      }
    }
    const rawVx = (rx - (fx[i - 1] ?? rx)) / dt;
    const rawVy = (ry - (fy[i - 1] ?? ry)) / dt;
    vxPrev = dAlpha * rawVx + (1 - dAlpha) * vxPrev;
    vyPrev = dAlpha * rawVy + (1 - dAlpha) * vyPrev;
    const a = alphaFromCutoff(minCutoff + beta * Math.hypot(vxPrev, vyPrev));
    fx[i] = a * rx + (1 - a) * (fx[i - 1] ?? rx);
    fy[i] = a * ry + (1 - a) * (fy[i - 1] ?? ry);
  }

  // lambda=0.5 나이퀴스트 영점 소거 + mu=-0.504 반지름 복원 비수축 Taubin 페어링
  const tmpX = new Float64Array(n);
  const tmpY = new Float64Array(n);
  const taubinWeights = [0.5, -0.504, 0.46, -0.464];
  for (let pass = 0; pass < taubinWeights.length; pass += 1) {
    const w = taubinWeights[pass]!;
    for (let i = 0; i < n; i += 1) {
      if (cornerFlag[i] === 1) {
        tmpX[i] = fx[i] ?? 0;
        tmpY[i] = fy[i] ?? 0;
        continue;
      }
      const prev = (i - 1 + n) % n;
      const next = (i + 1) % n;
      tmpX[i] = (fx[i] ?? 0) + w * (0.5 * ((fx[prev] ?? 0) + (fx[next] ?? 0)) - (fx[i] ?? 0));
      tmpY[i] = (fy[i] ?? 0) + w * (0.5 * ((fy[prev] ?? 0) + (fy[next] ?? 0)) - (fy[i] ?? 0));
    }
    fx.set(tmpX);
    fy.set(tmpY);
  }

  const keyX = new Float64Array(n);
  const keyY = new Float64Array(n);
  const keyCorner = new Uint8Array(n);
  let kCount = 0;
  for (let i = 0; i < n; i += 1) {
    const px = fx[i] ?? 0;
    const py = fy[i] ?? 0;
    if (kCount === 0 || cornerFlag[i] === 1 || Math.hypot(px - (keyX[kCount - 1] ?? 0), py - (keyY[kCount - 1] ?? 0)) >= 0.022) {
      keyX[kCount] = px;
      keyY[kCount] = py;
      keyCorner[kCount] = cornerFlag[i] ?? 0;
      kCount += 1;
    }
  }
  if (kCount < 3) return rawPoints;

  const out: NormalizedPoint2D[] = [];
  const evalScratch = new Float64Array(2);
  const midScratch = new Float64Array(2);

  for (let i = 0; i < kCount; i += 1) {
    const i0 = (i - 1 + kCount) % kCount;
    const i2 = (i + 1) % kCount;
    const i3 = (i + 2) % kCount;
    const p0x = keyX[i0] ?? 0;
    const p0y = keyY[i0] ?? 0;
    const p1x = keyX[i] ?? 0;
    const p1y = keyY[i] ?? 0;
    const p2x = keyX[i2] ?? 0;
    const p2y = keyY[i2] ?? 0;
    const p3x = keyX[i3] ?? 0;
    const p3y = keyY[i3] ?? 0;

    if (keyCorner[i] === 1 || keyCorner[i2] === 1) {
      out.push({ x: p1x, y: p1y });
      evalBarryGoldmanCentripetal(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, 0.5, midScratch);
      out.push({ x: midScratch[0] ?? p1x, y: midScratch[1] ?? p1y });
      continue;
    }

    evalCubicC2BSpline(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, 0.5, midScratch);
    const sagitta = Math.hypot((midScratch[0] ?? 0) - 0.5 * (p1x + p2x), (midScratch[1] ?? 0) - 0.5 * (p1y + p2y));
    const subdiv = Math.min(8, Math.max(2, Math.ceil(Math.sqrt(sagitta / Math.max(1e-6, maxErr)))));
    for (let s = 0; s < subdiv; s += 1) {
      evalCubicC2BSpline(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, s / subdiv, evalScratch);
      out.push({ x: evalScratch[0] ?? p1x, y: evalScratch[1] ?? p1y });
    }
  }
  return out;
}

/** 디리클레 외부 경계 조건 하에서 Screened Poisson-Jacobi 조화 막을 풀어 이음새 없는 영역 합성을 수행한다. */
export function solveHarmonicRegionInpaintRgba(options: {
  readonly source: KernelRgbaBuffer;
  readonly mask: Uint8Array;
  readonly accent: RgbByte;
  readonly rim: RgbByte;
  readonly warmBoost: number;
  readonly coolBoost: number;
  readonly iterations?: number;
}): Uint8Array {
  const { width: w, height: h, pixels } = options.source;
  const { mask } = options;
  const count = w * h;
  const out = new Uint8Array(pixels);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if ((mask[y * w + x] ?? 0) > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return out;

  const guide = new Float32Array(count * 3);
  const curr = new Float32Array(count * 3);
  const next = new Float32Array(count * 3);
  const kmScratch = new Uint8Array(3);
  const spanH = Math.max(1, maxY - minY);

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const sr = pixels[p] ?? 0;
    const sg = pixels[p + 1] ?? 0;
    const sb = pixels[p + 2] ?? 0;
    if ((mask[i] ?? 0) === 0) {
      guide[i * 3] = sr;
      guide[i * 3 + 1] = sg;
      guide[i * 3 + 2] = sb;
    } else {
      const vRatio = Math.max(0, Math.min(1, (Math.floor(i / w) - minY) / spanH));
      writeKubelkaMunkMixedRgbBytes(options.accent, options.rim, vRatio * 0.45, kmScratch, 0);
      guide[i * 3] = Math.max(0, Math.min(255, Math.round(sr * 0.36 + (kmScratch[0] ?? 0) * 0.64) + options.warmBoost));
      guide[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(sg * 0.36 + (kmScratch[1] ?? 0) * 0.64)));
      guide[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(sb * 0.36 + (kmScratch[2] ?? 0) * 0.64) + options.coolBoost));
    }
  }
  curr.set(guide);
  next.set(guide);

  const iters = Math.max(6, Math.min(28, options.iterations ?? 14));
  const screenWeight = 0.22;
  for (let it = 0; it < iters; it += 1) {
    const srcField = (it & 1) === 0 ? curr : next;
    const dstField = (it & 1) === 0 ? next : curr;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const idx = y * w + x;
        if ((mask[idx] ?? 0) === 0) continue;
        const left = x > 0 ? idx - 1 : idx;
        const right = x + 1 < w ? idx + 1 : idx;
        const up = y > 0 ? idx - w : idx;
        const down = y + 1 < h ? idx + w : idx;
        const b3 = idx * 3;
        for (let c = 0; c < 3; c += 1) {
          const gc = guide[b3 + c] ?? 0;
          const lapG =
            4 * gc -
            ((mask[left] ?? 0) > 0 ? (guide[left * 3 + c] ?? gc) : gc) -
            ((mask[right] ?? 0) > 0 ? (guide[right * 3 + c] ?? gc) : gc) -
            ((mask[up] ?? 0) > 0 ? (guide[up * 3 + c] ?? gc) : gc) -
            ((mask[down] ?? 0) > 0 ? (guide[down * 3 + c] ?? gc) : gc);
          const sumNb = (srcField[left * 3 + c] ?? 0) + (srcField[right * 3 + c] ?? 0) + (srcField[up * 3 + c] ?? 0) + (srcField[down * 3 + c] ?? 0);
          dstField[b3 + c] = (sumNb + lapG + screenWeight * gc) / (4 + screenWeight);
        }
      }
    }
  }

  const solved = (iters & 1) === 0 ? curr : next;
  for (let i = 0; i < count; i += 1) {
    if ((mask[i] ?? 0) === 0) continue;
    const p = i * 4;
    out[p] = Math.max(0, Math.min(255, Math.round(solved[i * 3] ?? 0)));
    out[p + 1] = Math.max(0, Math.min(255, Math.round(solved[i * 3 + 1] ?? 0)));
    out[p + 2] = Math.max(0, Math.min(255, Math.round(solved[i * 3 + 2] ?? 0)));
    out[p + 3] = 255;
  }
  return out;
}
