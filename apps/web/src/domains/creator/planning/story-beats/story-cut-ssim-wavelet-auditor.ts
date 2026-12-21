/**
 * 컷 리비전 지각 구조 유사도(Wang-Bovik OKLab-SSIM · 5채널 적분 영상 O(W·H)) ·
 * 2D 직교 Haar 이산 웨이블릿 변환(LL/LH/HL/HH 서브밴드) 먹선 선예도(Ink Acutance) 진단기 및
 * 색번짐(Halo) 없는 OKLab-L 엣지 보존 먹선 선명도 복원 엔진.
 *
 * - 픽셀 루프 내부 힙 할당 0B (선할당 Float64Array · Float32Array · Uint8Array 재사용)
 * - 단순 색차(ΔE)로는 구별할 수 없는 '조명만 바뀐 정상 리라이팅(높은 SSIM)'과
 *   '인체·구도가 무너진 구조 붕괴 또는 AI 블러 번짐(낮은 SSIM / 낮은 고주파 웨이블릿 에너지)'을 정량 판별한다.
 */
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import { encodeLargeRgbaToPngDataUrl } from "./story-vertical-webtoon-strip-compositor";

export interface HaarWaveletAcuityReport {
  readonly hfToLfEnergyRatio: number;
  readonly diagonalDetailRatio: number;
  readonly acuityScore: number;
  readonly isBlurryWarning: boolean;
  readonly gradeLabelKo: string;
}

export interface CutSsimAndWaveletAuditReport {
  readonly width: number;
  readonly height: number;
  readonly meanSsim: number;
  readonly minWindowSsim: number;
  readonly structuralCollapsePct: number;
  readonly wavelet: HaarWaveletAcuityReport;
  readonly ssimMapPngDataUrl: string;
  readonly summaryKo: string;
}

function srgbToOklabLightness(rByte: number, gByte: number, bByte: number): number {
  const r = srgbByteToLinear(rByte);
  const g = srgbByteToLinear(gByte);
  const b = srgbByteToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return Math.max(0, Math.min(1, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s));
}

function extractOklabLightnessField(buf: KernelRgbaBuffer, targetW: number, targetH: number): Float32Array {
  const out = new Float32Array(targetW * targetH);
  const sameSize = buf.width === targetW && buf.height === targetH;
  for (let y = 0; y < targetH; y += 1) {
    const sy = sameSize ? y : Math.min(buf.height - 1, Math.floor((y / Math.max(1, targetH)) * buf.height));
    for (let x = 0; x < targetW; x += 1) {
      const sx = sameSize ? x : Math.min(buf.width - 1, Math.floor((x / Math.max(1, targetW)) * buf.width));
      const p = (sy * buf.width + sx) * 4;
      out[y * targetW + x] = srgbToOklabLightness(
        buf.pixels[p] ?? 240,
        buf.pixels[p + 1] ?? 240,
        buf.pixels[p + 2] ?? 240,
      );
    }
  }
  return out;
}

/**
 * 2D 직교 Haar 이산 웨이블릿 변환(1단계 서브밴드 분해: LL, LH, HL, HH)으로
 * 수평·수직·대각 고주파 먹선 에너지를 계측해 선화 선예도(0~100점)와 블러 번짐 여부를 판정한다.
 */
export function measureHaarWaveletInkAcuity(
  lightness: Float32Array,
  width: number,
  height: number,
): HaarWaveletAcuityReport {
  const halfW = Math.floor(width / 2);
  const halfH = Math.floor(height / 2);
  if (halfW < 2 || halfH < 2) {
    return {
      hfToLfEnergyRatio: 0,
      diagonalDetailRatio: 0,
      acuityScore: 50,
      isBlurryWarning: false,
      gradeLabelKo: "표본 소형",
    };
  }

  let energyLLVariance = 0;
  let sumLL = 0;
  const count = halfW * halfH;
  const llBuf = new Float32Array(count);
  let energyLH = 0;
  let energyHL = 0;
  let energyHH = 0;

  for (let hy = 0; hy < halfH; hy += 1) {
    const r0 = (hy * 2) * width;
    const r1 = (hy * 2 + 1) * width;
    for (let hx = 0; hx < halfW; hx += 1) {
      const c0 = hx * 2;
      const a = lightness[r0 + c0] ?? 0;
      const b = lightness[r0 + c0 + 1] ?? 0;
      const c = lightness[r1 + c0] ?? 0;
      const d = lightness[r1 + c0 + 1] ?? 0;

      // 2D Orthonormal Haar Wavelet basis (1/2 정규화)
      const ll = 0.5 * (a + b + c + d);
      const lh = 0.5 * (a - b + c - d);
      const hl = 0.5 * (a + b - c - d);
      const hh = 0.5 * (a - b - c + d);

      llBuf[hy * halfW + hx] = ll;
      sumLL += ll;
      energyLH += lh * lh;
      energyHL += hl * hl;
      energyHH += hh * hh;
    }
  }

  const meanLL = sumLL / count;
  for (let i = 0; i < count; i += 1) {
    const diff = (llBuf[i] ?? 0) - meanLL;
    energyLLVariance += diff * diff;
  }

  const hfEnergy = energyLH + energyHL + energyHH;
  const hfPerCoeff = hfEnergy / count;
  const hfToLfEnergyRatio = Number((hfEnergy / Math.max(1e-4, energyLLVariance + count * 0.002)).toFixed(4));
  const diagonalDetailRatio = Number((energyHH / Math.max(1e-6, hfEnergy)).toFixed(4));

  // 포화(clamping) 없이 블러 감쇠와 선명도 복원에 엄밀 단조 반응하는 쌍곡선(Michaelis-Menten) 선예도 척도
  const normalized =
    0.55 * (hfToLfEnergyRatio / (hfToLfEnergyRatio + 0.35)) +
    0.45 * (hfPerCoeff / (hfPerCoeff + 0.02));
  const acuityScore = Math.max(4, Math.min(99, Math.round(normalized * 100)));
  const isBlurryWarning = acuityScore < 34;
  const gradeLabelKo =
    acuityScore >= 68 ? "출판급 선명 먹선" : acuityScore >= 34 ? "표준 콘티 선명도" : "흐림·번짐 보정 권장";

  return {
    hfToLfEnergyRatio,
    diagonalDetailRatio,
    acuityScore,
    isBlurryWarning,
    gradeLabelKo,
  };
}

/**
 * 5채널 적분 영상(Summed-Area Table: X, Y, X², Y², X·Y)으로 8×8 슬라이딩 윈도우
 * Wang-Bovik OKLab-SSIM 지도를 O(W·H) 시간에 무할당 계산하고 Haar 웨이블릿 선명도를 함께 리포트한다.
 */
export function computeRgbaSsimAndWaveletAudit(
  refRaw: KernelRgbaBuffer,
  currentBuf: KernelRgbaBuffer,
): CutSsimAndWaveletAuditReport {
  const { width: w, height: h } = currentBuf;
  const count = Math.max(1, w * h);
  const lx = extractOklabLightnessField(refRaw, w, h);
  const ly = extractOklabLightnessField(currentBuf, w, h);
  const wavelet = measureHaarWaveletInkAcuity(ly, w, h);

  const stride = w + 1;
  const satLen = stride * (h + 1);
  const satX = new Float64Array(satLen);
  const satY = new Float64Array(satLen);
  const satXX = new Float64Array(satLen);
  const satYY = new Float64Array(satLen);
  const satXY = new Float64Array(satLen);

  for (let y = 0; y < h; y += 1) {
    let rx = 0;
    let ry = 0;
    let rxx = 0;
    let ryy = 0;
    let rxy = 0;
    const srcRow = y * w;
    const curSat = (y + 1) * stride;
    const prvSat = y * stride;
    for (let x = 0; x < w; x += 1) {
      const vx = lx[srcRow + x] ?? 0;
      const vy = ly[srcRow + x] ?? 0;
      rx += vx;
      ry += vy;
      rxx += vx * vx;
      ryy += vy * vy;
      rxy += vx * vy;
      satX[curSat + x + 1] = (satX[prvSat + x + 1] ?? 0) + rx;
      satY[curSat + x + 1] = (satY[prvSat + x + 1] ?? 0) + ry;
      satXX[curSat + x + 1] = (satXX[prvSat + x + 1] ?? 0) + rxx;
      satYY[curSat + x + 1] = (satYY[prvSat + x + 1] ?? 0) + ryy;
      satXY[curSat + x + 1] = (satXY[prvSat + x + 1] ?? 0) + rxy;
    }
  }

  const C1 = 0.0001; // (0.01 * 1.0)^2
  const C2 = 0.0009; // (0.03 * 1.0)^2
  const radius = 4;
  const mapRgba = new Uint8Array(count * 4);
  let sumSsim = 0;
  let minSsim = 1;
  let collapsedPixels = 0;

  const boxSum = (sat: Float64Array, x0: number, y0: number, x1: number, y1: number): number =>
    (sat[y1 * stride + x1] ?? 0) -
    (sat[y0 * stride + x1] ?? 0) -
    (sat[y1 * stride + x0] ?? 0) +
    (sat[y0 * stride + x0] ?? 0);

  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius);
      const invN = 1 / Math.max(1, (x1 - x0) * (y1 - y0));

      const muX = boxSum(satX, x0, y0, x1, y1) * invN;
      const muY = boxSum(satY, x0, y0, x1, y1) * invN;
      const varX = Math.max(0, boxSum(satXX, x0, y0, x1, y1) * invN - muX * muX);
      const varY = Math.max(0, boxSum(satYY, x0, y0, x1, y1) * invN - muY * muY);
      const covXY = boxSum(satXY, x0, y0, x1, y1) * invN - muX * muY;

      const num = (2 * muX * muY + C1) * (2 * covXY + C2);
      const den = (muX * muX + muY * muY + C1) * (varX + varY + C2);
      const ssim = Math.max(-1, Math.min(1, den > 1e-12 ? num / den : 1));

      sumSsim += ssim;
      if (ssim < minSsim) minSsim = ssim;
      if (ssim < 0.72) collapsedPixels += 1;

      const p = (y * w + x) * 4;
      const baseLum = Math.round((ly[y * w + x] ?? 0.9) * 235 + 12);
      if (ssim >= 0.85) {
        mapRgba[p] = Math.round(baseLum * 0.88);
        mapRgba[p + 1] = Math.min(255, Math.round(baseLum * 0.96 + 10));
        mapRgba[p + 2] = Math.round(baseLum * 0.92);
      } else {
        const severity = Math.min(1, (0.85 - ssim) / 0.65);
        mapRgba[p] = Math.round(baseLum * (1 - 0.65 * severity) + 238 * 0.65 * severity);
        mapRgba[p + 1] = Math.round(baseLum * (1 - 0.7 * severity) + 64 * 0.7 * severity);
        mapRgba[p + 2] = Math.round(baseLum * (1 - 0.6 * severity) + 92 * 0.6 * severity);
      }
      mapRgba[p + 3] = 255;
    }
  }

  const meanSsim = Number((sumSsim / count).toFixed(4));
  const minWindowSsim = Number(minSsim.toFixed(4));
  const structuralCollapsePct = Number(((collapsedPixels / count) * 100).toFixed(1));
  const ssimMapPngDataUrl = encodeLargeRgbaToPngDataUrl(w, h, mapRgba);

  return {
    width: w,
    height: h,
    meanSsim,
    minWindowSsim,
    structuralCollapsePct,
    wavelet,
    ssimMapPngDataUrl,
    summaryKo: `구조 유사도(SSIM) ${meanSsim} (변형 ${structuralCollapsePct}%) · 웨이블릿 먹선 선명도 ${wavelet.acuityScore}점(${wavelet.gradeLabelKo})`,
  };
}

export function inspectCutSsimAndWavelet(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
): CutSsimAndWaveletAuditReport {
  const currentBuf = loadCutEditSource(doc, cut, false);
  const prevImg = cut.sourceImages?.[cut.sourceImages.length - 1];
  const refBuf =
    (prevImg?.dataUrl ? decodePngDataUrlToRgba(prevImg.dataUrl) : null) ??
    loadCutEditSource(doc, cut, true);
  return computeRgbaSsimAndWaveletAudit(refBuf, currentBuf);
}

/**
 * 색번짐(Chromatic Halo) 없이 어두운 먹선 윤곽 주변의 고주파 대비만 선택적으로 복원하는
 * 엣지 보존 언샵(Edge-Gated Luminance Unsharp) 커널.
 */
export function sharpenCutInkAcuityRgba(
  source: KernelRgbaBuffer,
  strength = 1.25,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const count = w * h;
  const lum = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    lum[i] =
      0.2126 * (pixels[p] ?? 0) +
      0.7152 * (pixels[p + 1] ?? 0) +
      0.0722 * (pixels[p + 2] ?? 0);
  }

  const blurH = new Float32Array(count);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);
      blurH[row + x] = 0.25 * (lum[row + xm1] ?? 0) + 0.5 * (lum[row + x] ?? 0) + 0.25 * (lum[row + xp1] ?? 0);
    }
  }

  const out = new Uint8Array(pixels.length);
  const safeStrength = Math.max(0.25, Math.min(2.6, strength));

  for (let y = 0; y < h; y += 1) {
    const ym1 = Math.max(0, y - 1) * w;
    const yc = y * w;
    const yp1 = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x += 1) {
      const idx = yc + x;
      const p = idx * 4;
      const origL = lum[idx] ?? 240;
      const smoothL = 0.25 * (blurH[ym1 + x] ?? 0) + 0.5 * (blurH[yc + x] ?? 0) + 0.25 * (blurH[yp1 + x] ?? 0);
      const detail = origL - smoothL;

      // 밝은 하이라이트 링잉(Halo)은 억제하고 어두운 먹선 골짜기(detail < 0 또는 어두운 윤곽)에 선명도 집중
      const inkWeight = origL < 185 ? 1.0 : 0.42;
      const haloClamp = detail > 0 ? Math.min(14, detail * 0.45) : Math.max(-48, detail);
      const targetL = Math.max(4, Math.min(255, origL + haloClamp * safeStrength * inkWeight));
      const scale = origL > 1 ? targetL / origL : 1;

      out[p] = Math.max(0, Math.min(255, Math.round((pixels[p] ?? 0) * scale)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round((pixels[p + 1] ?? 0) * scale)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round((pixels[p + 2] ?? 0) * scale)));
      out[p + 3] = pixels[p + 3] ?? 255;
    }
  }

  return { width: w, height: h, pixels: out };
}

export function restoreCrispCutInkAcuityOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const sharpened = sharpenCutInkAcuityRgba(source, 1.45);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(sharpened.width, sharpened.height, sharpened.pixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: sharpened.width,
    height: sharpened.height,
    model: "local-wavelet-ink-acuity-restorer",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[먹선 선명도 복원] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "wavelet-ink-acuity-restore",
      w: sharpened.width,
      h: sharpened.height,
    }),
  });

  const prevStack = target.generatedImage
    ? target.sourceImages?.some((img) => img.dataUrl === target.generatedImage?.dataUrl)
      ? target.sourceImages
      : [...(target.sourceImages ?? []), target.generatedImage].slice(-199)
    : target.sourceImages;

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(prevStack ? { sourceImages: prevStack } : {}),
          }
        : c,
    ),
  };
}
