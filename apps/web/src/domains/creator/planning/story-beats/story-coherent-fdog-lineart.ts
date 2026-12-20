/**
 * 구조 텐서(Structure Tensor) 접선 흐름장(Edge Tangent Flow, ETF) 기반
 * 결맞음 만화 펜선 추출기(Flow-Based Coherent Line Drawing, FDoG) 온디바이스 베이킹 엔진.
 *
 * - 픽셀 루프 내부 힙 할당 0건(선할당 Float32Array · Uint8Array 재사용)
 * - 러프 콘티·3D 캡처·채색 컷에서 노이즈 파편 없이 이어지는 만화 먹선 밀도장과 선화 RGBA를 추출한다.
 */
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface CoherentLineArtOptions {
  readonly sigmaCenter?: number;
  readonly tauSensitivity?: number;
  readonly phiSharpness?: number;
  readonly transparentBackground?: boolean;
}

const GAUSS_5 = new Float32Array([0.06136, 0.24477, 0.38774, 0.24477, 0.06136]);

function clampIdx(v: number, maxExclusive: number): number {
  return v < 0 ? 0 : v >= maxExclusive ? maxExclusive - 1 : v;
}

function blurSeparable5(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  w: number,
  h: number,
): void {
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        sum += (src[row + clampIdx(x + k, w)] ?? 0) * (GAUSS_5[k + 2] ?? 0);
      }
      tmp[row + x] = sum;
    }
  }
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        sum += (tmp[clampIdx(y + k, h) * w + x] ?? 0) * (GAUSS_5[k + 2] ?? 0);
      }
      dst[row + x] = sum;
    }
  }
}

function sampleBilinear(field: Float32Array, w: number, h: number, fx: number, fy: number): number {
  const cx = fx < 0 ? 0 : fx > w - 1 ? w - 1 : fx;
  const cy = fy < 0 ? 0 : fy > h - 1 ? h - 1 : fy;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const wx = cx - x0;
  const wy = cy - y0;
  const top = (field[y0 * w + x0] ?? 0) * (1 - wx) + (field[y0 * w + x1] ?? 0) * wx;
  const bot = (field[y1 * w + x0] ?? 0) * (1 - wx) + (field[y1 * w + x1] ?? 0) * wx;
  return top * (1 - wy) + bot * wy;
}

/**
 * 구조 텐서 접선 흐름장(ETF)과 직교 차분 가우시안(FDoG) 적분으로 결맞음 펜선 밀도(`0..1`, `1`=진한 먹선)를 계산한다.
 */
export function computeCoherentInkDensityField(
  source: KernelRgbaBuffer,
  options?: CoherentLineArtOptions,
): Float32Array {
  const { width: w, height: h, pixels } = source;
  const count = w * h;
  const lum = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const a = (pixels[p + 3] ?? 255) / 255;
    lum[i] =
      ((((pixels[p] ?? 255) * 0.2126 +
        (pixels[p + 1] ?? 255) * 0.7152 +
        (pixels[p + 2] ?? 255) * 0.0722) /
        255) *
        a) +
      (1 - a);
  }

  const j11 = new Float32Array(count);
  const j12 = new Float32Array(count);
  const j22 = new Float32Array(count);
  const gradMag = new Float32Array(count);

  for (let y = 0; y < h; y += 1) {
    const ym = clampIdx(y - 1, h) * w;
    const y0 = y * w;
    const yp = clampIdx(y + 1, h) * w;
    for (let x = 0; x < w; x += 1) {
      const xm = clampIdx(x - 1, w);
      const xp = clampIdx(x + 1, w);
      const gx =
        -(lum[ym + xm] ?? 0) +
        (lum[ym + xp] ?? 0) -
        2 * (lum[y0 + xm] ?? 0) +
        2 * (lum[y0 + xp] ?? 0) -
        (lum[yp + xm] ?? 0) +
        (lum[yp + xp] ?? 0);
      const gy =
        -(lum[ym + xm] ?? 0) -
        2 * (lum[ym + x] ?? 0) -
        (lum[ym + xp] ?? 0) +
        (lum[yp + xm] ?? 0) +
        2 * (lum[yp + x] ?? 0) +
        (lum[yp + xp] ?? 0);
      const idx = y0 + x;
      j11[idx] = gx * gx;
      j12[idx] = gx * gy;
      j22[idx] = gy * gy;
      gradMag[idx] = Math.hypot(gx, gy);
    }
  }

  const scratch = new Float32Array(count);
  const s11 = new Float32Array(count);
  const s12 = new Float32Array(count);
  const s22 = new Float32Array(count);
  blurSeparable5(j11, scratch, s11, w, h);
  blurSeparable5(j12, scratch, s12, w, h);
  blurSeparable5(j22, scratch, s22, w, h);

  let tx = new Float32Array(count);
  let ty = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const e = s11[i] ?? 0;
    const f = s12[i] ?? 0;
    const g = s22[i] ?? 0;
    const disc = Math.hypot(e - g, 2 * f);
    const lambdaMin = 0.5 * (e + g - disc);
    let vx = f;
    let vy = lambdaMin - e;
    const norm = Math.hypot(vx, vy);
    if (norm > 1e-6) {
      vx /= norm;
      vy /= norm;
    } else {
      vx = 1;
      vy = 0;
    }
    tx[i] = vx;
    ty[i] = vy;
  }

  const nextTx = new Float32Array(count);
  const nextTy = new Float32Array(count);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const cx = tx[idx] ?? 1;
      const cy = ty[idx] ?? 0;
      const cm = gradMag[idx] ?? 0;
      let accX = cx * 0.4;
      let accY = cy * 0.4;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = clampIdx(y + dy, h) * w;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nIdx = ny + clampIdx(x + dx, w);
          const sign = cx * (tx[nIdx] ?? 0) + cy * (ty[nIdx] ?? 0) >= 0 ? 1 : -1;
          const wm = 0.5 * (1 + Math.tanh(((gradMag[nIdx] ?? 0) - cm) * 3));
          accX += sign * (tx[nIdx] ?? 0) * wm;
          accY += sign * (ty[nIdx] ?? 0) * wm;
        }
      }
      const len = Math.hypot(accX, accY);
      nextTx[idx] = len > 1e-5 ? accX / len : cx;
      nextTy[idx] = len > 1e-5 ? accY / len : cy;
    }
  }
  tx = nextTx;
  ty = nextTy;

  const sigmaC = Math.max(0.55, Math.min(2.2, options?.sigmaCenter ?? 0.88));
  const sigmaS = sigmaC * 1.6;
  const tau = Math.max(0.9, Math.min(0.998, options?.tauSensitivity ?? 0.982));
  const radius = Math.min(4, Math.max(2, Math.ceil(sigmaS * 2.2)));
  const wc = new Float32Array(radius * 2 + 1);
  const ws = new Float32Array(radius * 2 + 1);
  let sumC = 0;
  let sumS = 0;
  for (let k = -radius; k <= radius; k += 1) {
    const gc = Math.exp(-(k * k) / (2 * sigmaC * sigmaC));
    const gs = Math.exp(-(k * k) / (2 * sigmaS * sigmaS));
    wc[k + radius] = gc;
    ws[k + radius] = gs;
    sumC += gc;
    sumS += gs;
  }
  for (let i = 0; i < wc.length; i += 1) {
    wc[i] = (wc[i] ?? 0) / sumC;
    ws[i] = (ws[i] ?? 0) / sumS;
  }

  const dogRaw = new Float32Array(count);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const nx = -(ty[idx] ?? 0);
      const ny = tx[idx] ?? 1;
      let respC = 0;
      let respS = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sVal = sampleBilinear(lum, w, h, x + nx * k, y + ny * k);
        respC += sVal * (wc[k + radius] ?? 0);
        respS += sVal * (ws[k + radius] ?? 0);
      }
      dogRaw[idx] = respC - tau * respS;
    }
  }

  const phi = Math.max(8, Math.min(60, options?.phiSharpness ?? 26));
  const ink = new Float32Array(count);
  const flowW = new Float32Array([0.12, 0.23, 0.3, 0.23, 0.12]);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      let fx = x;
      let fy = y;
      let fSum = (dogRaw[idx] ?? 0) * (flowW[2] ?? 0.3);
      for (let step = 1; step <= 2; step += 1) {
        const sIdx = clampIdx(Math.round(fy), h) * w + clampIdx(Math.round(fx), w);
        fx += tx[sIdx] ?? 1;
        fy += ty[sIdx] ?? 0;
        fSum += sampleBilinear(dogRaw, w, h, fx, fy) * (flowW[2 + step] ?? 0.12);
      }
      fx = x;
      fy = y;
      for (let step = 1; step <= 2; step += 1) {
        const sIdx = clampIdx(Math.round(fy), h) * w + clampIdx(Math.round(fx), w);
        fx -= tx[sIdx] ?? 1;
        fy -= ty[sIdx] ?? 0;
        fSum += sampleBilinear(dogRaw, w, h, fx, fy) * (flowW[2 - step] ?? 0.12);
      }
      const fdogEdge = fSum < 0 ? Math.min(1, -Math.tanh(phi * fSum)) : 0;
      const directDark = lum[idx]! < 0.34 ? Math.min(1, (0.36 - lum[idx]!) / 0.24) : 0;
      ink[idx] = Math.max(fdogEdge, directDark);
    }
  }
  return ink;
}

/** 결맞음 펜선 밀도장을 만화 원고용 선화 RGBA 픽셀 버퍼로 변환한다. */
export function extractCoherentLineArtRgba(
  source: KernelRgbaBuffer,
  options?: CoherentLineArtOptions,
): KernelRgbaBuffer {
  const { width: w, height: h } = source;
  const ink = computeCoherentInkDensityField(source, options);
  const out = new Uint8Array(w * h * 4);
  const transparent = options?.transparentBackground ?? false;

  for (let i = 0; i < ink.length; i += 1) {
    const d = Math.max(0, Math.min(1, ink[i] ?? 0));
    const p = i * 4;
    if (transparent) {
      out[p] = 20;
      out[p + 1] = 24;
      out[p + 2] = 34;
      out[p + 3] = d >= 0.08 ? Math.round(d * 255) : 0;
    } else {
      out[p] = Math.round(252 * (1 - d) + 18 * d);
      out[p + 1] = Math.round(251 * (1 - d) + 22 * d);
      out[p + 2] = Math.round(248 * (1 - d) + 32 * d);
      out[p + 3] = 255;
    }
  }
  return { width: w, height: h, pixels: out };
}

function retainHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/** 선택 컷을 온디바이스 FDoG 결맞음 펜선화로 추출·베이킹하고 원본 히스토리를 보존한다. */
export function bakeCutCoherentLineArtOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 온디바이스 선화 추출을 지원하지 않아요. 원본은 그대로 유지했어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const extracted = extractCoherentLineArtRgba(source);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(extracted.width, extracted.height, extracted.pixels);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: extracted.width,
    height: extracted.height,
    model: "local-fdog-coherent-lineart",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[결맞음 펜선화 추출] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "fdog-coherent-lineart",
    }),
  });
  const retained = retainHistory(target);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}
