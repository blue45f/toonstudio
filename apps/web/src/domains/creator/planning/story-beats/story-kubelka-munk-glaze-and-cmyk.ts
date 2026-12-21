/**
 * 8밴드(410~675nm) Kubelka-Munk 2-Flux 유한 두께 분광 글레이즈(Spectral Glaze) 워시 필터 및
 * ISO Coated v2 / Fogra39 오프셋 인쇄 CMYK 소프트 프루핑 · 총 잉크량(TAC <= 300%) 안전 보정 엔진.
 *
 * - 선형 sRGB 알파 블렌딩에서 청+황 중첩이 탁한 회녹색으로 죽는 현상을 방지하기 위해
 *   유한 두께(X) 쌍곡선 반사율 방정식으로 종이·밑색 반사율(R_g) 위에 물리 수채 글레이즈를 입힌다.
 * - B5 단행본 오프셋 인쇄 출고 시 네온 채도 클리핑(ΔE_OK)과 총 잉크량(C+M+Y+K > 300%) 번짐을
 *   사전 진단하고 GCR(회색 성분 대체) 기반으로 안전 색역 안으로 1클릭 압축한다.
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
import {
  compressLinearRgbGamutOklabToBytes,
  linearToSrgbByte,
  srgbByteToLinear,
} from "./story-spectral-and-spline-kernels";

export type SpectralGlazePresetId = "golden-sunset" | "cobalt-night" | "emerald-canopy";

export interface SpectralGlazePresetSpec {
  readonly id: SpectralGlazePresetId;
  readonly labelKo: string;
  readonly pigmentRgb: readonly [number, number, number];
  readonly thickness: number;
}

export const SPECTRAL_GLAZE_PRESETS: Readonly<Record<SpectralGlazePresetId, SpectralGlazePresetSpec>> =
  Object.freeze({
    "golden-sunset": Object.freeze({
      id: "golden-sunset",
      labelKo: "황금 노을 분광 글레이즈",
      pigmentRgb: Object.freeze([255, 176, 36] as const),
      thickness: 0.34,
    }),
    "cobalt-night": Object.freeze({
      id: "cobalt-night",
      labelKo: "심야 코발트 수채 워시",
      pigmentRgb: Object.freeze([38, 102, 236] as const),
      thickness: 0.32,
    }),
    "emerald-canopy": Object.freeze({
      id: "emerald-canopy",
      labelKo: "에메랄드 숲 투과광",
      pigmentRgb: Object.freeze([36, 198, 138] as const),
      thickness: 0.28,
    }),
  });

const RGB_TO_SPEC8 = new Float64Array([
  0.02, 0.04, 0.94, 0.02, 0.14, 0.84, 0.03, 0.44, 0.53, 0.08, 0.76, 0.16,
  0.22, 0.72, 0.06, 0.58, 0.40, 0.02, 0.86, 0.13, 0.01, 0.95, 0.04, 0.01,
]);

const SPEC8_TO_RGB = new Float64Array([
  -0.04, -0.06, -0.08, -0.10, 0.06, 0.30, 0.46, 0.46,
  -0.05, -0.07, 0.12, 0.56, 0.52, 0.04, -0.06, -0.06,
  0.38, 0.48, 0.24, -0.02, -0.03, -0.02, -0.02, -0.01,
]);

function srgbToOklab(rByte: number, gByte: number, bByte: number, out3: Float64Array): void {
  const lr = srgbByteToLinear(rByte);
  const lg = srgbByteToLinear(gByte);
  const lb = srgbByteToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out3[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out3[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out3[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/**
 * 밑색 반사율(R_g) 위에 유한 광학 두께(SX)를 가진 Kubelka-Munk 2-Flux 반투명 안료 막을 통과시킨
 * 물리 분광 글레이즈 RGBA 버퍼를 무할당 루프로 합성한다(먹선 `lum <= 56` 보존).
 */
export function applyKubelkaMunkSpectralGlazeRgba(
  source: KernelRgbaBuffer,
  presetId: SpectralGlazePresetId = "golden-sunset",
  thicknessOverride?: number,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const spec = SPECTRAL_GLAZE_PRESETS[presetId];
  const sx = Math.max(0.05, Math.min(1.4, thicknessOverride ?? spec.thickness));
  const out = new Uint8Array(pixels);

  const pLr = srgbByteToLinear(spec.pigmentRgb[0]);
  const pLg = srgbByteToLinear(spec.pigmentRgb[1]);
  const pLb = srgbByteToLinear(spec.pigmentRgb[2]);

  // 안료 8밴드 a = 1 + K/S, b = sqrt(a^2 - 1), sinh(b*SX), cosh(b*SX) 사전 계산
  const bandA = new Float64Array(8);
  const bandB = new Float64Array(8);
  const bandSinh = new Float64Array(8);
  const bandCosh = new Float64Array(8);

  for (let band = 0; band < 8; band += 1) {
    const base = band * 3;
    const rInf = Math.max(
      1e-4,
      Math.min(
        0.9999,
        (RGB_TO_SPEC8[base] ?? 0) * pLr +
          (RGB_TO_SPEC8[base + 1] ?? 0) * pLg +
          (RGB_TO_SPEC8[base + 2] ?? 0) * pLb,
      ),
    );
    const ks = ((1 - rInf) * (1 - rInf)) / (2 * rInf);
    const a = 1 + ks;
    const b = Math.sqrt(Math.max(1e-10, a * a - 1));
    bandA[band] = a;
    bandB[band] = b;
    bandSinh[band] = Math.sinh(b * sx);
    bandCosh[band] = Math.cosh(b * sx);
  }

  const glazedRgb = new Uint8Array(3);
  const count = w * h;
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const sr = pixels[p] ?? 0;
    const sg = pixels[p + 1] ?? 0;
    const sb = pixels[p + 2] ?? 0;
    const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
    if (lum <= 56) continue;

    const lr = srgbByteToLinear(sr);
    const lg = srgbByteToLinear(sg);
    const lb = srgbByteToLinear(sb);

    let outLr = 0;
    let outLg = 0;
    let outLb = 0;
    for (let band = 0; band < 8; band += 1) {
      const base = band * 3;
      const rg = Math.max(
        1e-4,
        Math.min(
          0.9999,
          (RGB_TO_SPEC8[base] ?? 0) * lr +
            (RGB_TO_SPEC8[base + 1] ?? 0) * lg +
            (RGB_TO_SPEC8[base + 2] ?? 0) * lb,
        ),
      );
      const a = bandA[band] ?? 1;
      const b = bandB[band] ?? 1e-5;
      const sh = bandSinh[band] ?? 0;
      const ch = bandCosh[band] ?? 1;
      const num = (1 - rg * a) * sh + rg * b * ch;
      const den = Math.max(1e-6, (a - rg) * sh + b * ch);
      const rGlazed = Math.max(0, Math.min(1, num / den));

      outLr += (SPEC8_TO_RGB[band] ?? 0) * rGlazed;
      outLg += (SPEC8_TO_RGB[8 + band] ?? 0) * rGlazed;
      outLb += (SPEC8_TO_RGB[16 + band] ?? 0) * rGlazed;
    }

    compressLinearRgbGamutOklabToBytes(outLr, outLg, outLb, glazedRgb, 0);
    // 먹선 가장자리(56..96) 부드러운 페더링 보존
    const inkFeather = lum < 96 ? (lum - 56) / 40 : 1;
    out[p] = Math.round(sr + ((glazedRgb[0] ?? sr) - sr) * inkFeather);
    out[p + 1] = Math.round(sg + ((glazedRgb[1] ?? sg) - sg) * inkFeather);
    out[p + 2] = Math.round(sb + ((glazedRgb[2] ?? sb) - sb) * inkFeather);
  }

  return { width: w, height: h, pixels: out };
}

export interface CmykPrintProofReport {
  readonly proofedBuffer: KernelRgbaBuffer;
  readonly outOfGamutPixelCount: number;
  readonly outOfGamutRatio: number;
  readonly meanDeltaEOk: number;
  readonly maxDeltaEOk: number;
  readonly maxTacPercentBefore: number;
  readonly maxTacPercentAfter: number;
}

/**
 * ISO Coated v2 / Fogra39 오프셋 인쇄 색역 및 GCR 총 잉크량(`TAC <= maxTacPercent`, 기본 300%)을 시뮬레이션해
 * 색역 이탈 비율(`ΔE_OK >= 0.045`)과 최대 TAC를 측정하고 인쇄 안전 RGBA 버퍼를 생성한다.
 */
export function proofAndClampCmykPrintGamutRgba(
  source: KernelRgbaBuffer,
  maxTacPercent = 300,
): CmykPrintProofReport {
  const { width: w, height: h, pixels } = source;
  const safeTacLimit = Math.max(220, Math.min(340, maxTacPercent)) / 100;
  const out = new Uint8Array(pixels);
  const count = w * h;

  const labSrc = new Float64Array(3);
  const labPrf = new Float64Array(3);

  let oogCount = 0;
  let sumDe = 0;
  let maxDe = 0;
  let maxTacBefore = 0;
  let maxTacAfter = 0;

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const sr = pixels[p] ?? 0;
    const sg = pixels[p + 1] ?? 0;
    const sb = pixels[p + 2] ?? 0;

    // 1. GCR/TAC 클램핑 이전 원시 4도 리치 블랙(약한 UCR 15% + K 풀 플레이트) 초기 총 잉크량 측정
    const rn = sr / 255;
    const gn = sg / 255;
    const bn = sb / 255;
    const c0 = 1 - rn;
    const m0 = 1 - gn;
    const y0 = 1 - bn;
    const kRaw = Math.min(c0, m0, y0);
    const tacBefore =
      (Math.max(0, c0 - kRaw * 0.15) +
        Math.max(0, m0 - kRaw * 0.15) +
        Math.max(0, y0 - kRaw * 0.15) +
        kRaw) *
      100;
    if (tacBefore > maxTacBefore) maxTacBefore = tacBefore;

    // 2. GCR(Gray Component Replacement, 0.76) 및 TAC <= safeTacLimit 클램핑
    const k = kRaw * 0.76;
    const invDen = 1 / Math.max(0.18, 1 - k * 0.85);
    let c = Math.max(0, Math.min(1, (c0 - k) * invDen));
    let m = Math.max(0, Math.min(1, (m0 - k) * invDen));
    let y = Math.max(0, Math.min(1, (y0 - k) * invDen));

    const sumCmyk = c + m + y + k;
    if (sumCmyk > safeTacLimit) {
      const cmySum = c + m + y;
      if (cmySum > 1e-5) {
        const allowedCmy = Math.max(0, safeTacLimit - k);
        const scale = Math.min(1, allowedCmy / cmySum);
        c *= scale;
        m *= scale;
        y *= scale;
      }
    }
    const tacAfter = (c + m + y + k) * 100;
    if (tacAfter > maxTacAfter) maxTacAfter = tacAfter;

    // 3. Fogra39 오프셋 잉크 부흡수(부차 교차 흡수 + 도트 게인 12%) 반사율 복원
    const cEff = Math.min(1, c * 1.06);
    const mEff = Math.min(1, m * 1.06);
    const yEff = Math.min(1, y * 1.04);
    const kEff = Math.min(1, k * 0.96);

    const paperR = 0.965;
    const paperG = 0.968;
    const paperB = 0.972;

    const prLin = paperR * (1 - 0.94 * cEff) * (1 - 0.16 * mEff) * (1 - 0.03 * yEff) * (1 - 0.965 * kEff);
    const pgLin = paperG * (1 - 0.24 * cEff) * (1 - 0.90 * mEff) * (1 - 0.07 * yEff) * (1 - 0.965 * kEff);
    const pbLin = paperB * (1 - 0.07 * cEff) * (1 - 0.36 * mEff) * (1 - 0.91 * yEff) * (1 - 0.965 * kEff);

    const pr = linearToSrgbByte(prLin ** 1.85);
    const pg = linearToSrgbByte(pgLin ** 1.85);
    const pb = linearToSrgbByte(pbLin ** 1.85);

    out[p] = pr;
    out[p + 1] = pg;
    out[p + 2] = pb;

    srgbToOklab(sr, sg, sb, labSrc);
    srgbToOklab(pr, pg, pb, labPrf);
    const de = Math.hypot(
      (labSrc[0] ?? 0) - (labPrf[0] ?? 0),
      (labSrc[1] ?? 0) - (labPrf[1] ?? 0),
      (labSrc[2] ?? 0) - (labPrf[2] ?? 0),
    );
    sumDe += de;
    if (de > maxDe) maxDe = de;
    if (de >= 0.045) oogCount += 1;
  }

  return {
    proofedBuffer: { width: w, height: h, pixels: out },
    outOfGamutPixelCount: oogCount,
    outOfGamutRatio: count > 0 ? Number((oogCount / count).toFixed(4)) : 0,
    meanDeltaEOk: count > 0 ? Number((sumDe / count).toFixed(4)) : 0,
    maxDeltaEOk: Number(maxDe.toFixed(4)),
    maxTacPercentBefore: Number(maxTacBefore.toFixed(1)),
    maxTacPercentAfter: Number(maxTacAfter.toFixed(1)),
  };
}

function retainHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

function writeBakedCutResult(
  doc: PlotrDocumentState,
  target: PlotrCutCard,
  baked: KernelRgbaBuffer,
  model: string,
  promptTag: string,
  opKey: string,
): PlotrDocumentState {
  const dataUrl = encodeRgbaPixelsToPngDataUrl(baked.width, baked.height, baked.pixels);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: baked.width,
    height: baked.height,
    model,
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[${promptTag}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({ projectId: doc.projectId, cutId: target.id, op: opKey }),
  });
  const retained = retainHistory(target);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === target.id
        ? { ...c, generatedImage: rendered, renderReady: true, ...(retained ? { sourceImages: retained } : {}) }
        : c,
    ),
  };
}

/** 선택 컷에 8밴드 Kubelka-Munk 물리 분광 수채 글레이즈를 비파괴 베이킹한다. */
export function bakeCutKubelkaMunkSpectralGlazeOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  presetId: SpectralGlazePresetId = "golden-sunset",
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 분광 글레이즈 베이킹을 지원하지 않아요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const glazed = applyKubelkaMunkSpectralGlazeRgba(source, presetId);
  return writeBakedCutResult(
    doc,
    target,
    glazed,
    "local-kubelka-munk-8band-glaze",
    SPECTRAL_GLAZE_PRESETS[presetId].labelKo,
    `km-glaze-${presetId}`,
  );
}

/** 선택 컷을 Fogra39 CMYK 인쇄 안전 색역 및 총 잉크량(TAC <= 300%) 규격으로 보정한다. */
export function bakeCutCmykPrintSafeGamutOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 CMYK 인쇄 색역 보정을 지원하지 않아요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const report = proofAndClampCmykPrintGamutRgba(source, 300);
  return writeBakedCutResult(
    doc,
    target,
    report.proofedBuffer,
    "local-fogra39-cmyk-tac300-proofer",
    `CMYK 인쇄 안전 보정(TAC ${report.maxTacPercentAfter}%)`,
    "cmyk-tac300-proof",
  );
}
