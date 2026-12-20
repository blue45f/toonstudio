/**
 * Reinhard-OKLab 비먹선 통계 기반 장면 간 노출·화이트밸런스·색온도 정밀 정합(Color-Transfer Harmonizer) 엔진.
 *
 * - 먹선(`lum <= 56`)과 순백 여백(`lum >= 248`)을 통계 모수에서 제외해 선화 밀도에 왜곡되지 않는
 *   순수 채색 톤의 OKLab 평균·표준편차(`meanL, stdL, meanA, stdA, meanB, stdB`)를 계측하고,
 *   C1 등색상 색역 압축(`compressLinearRgbGamutOklabToBytes`)으로 인접 컷과의 톤 튀는 현상을 정합한다.
 */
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
  srgbByteToLinear,
} from "./story-spectral-and-spline-kernels";
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";

export interface OklabToneStatistics {
  readonly meanL: number;
  readonly stdL: number;
  readonly meanA: number;
  readonly stdA: number;
  readonly meanB: number;
  readonly stdB: number;
  readonly sampleCount: number;
}

function retainCutHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

function rgbByteToOklabScalar(
  r: number,
  g: number,
  b: number,
  outLab3: Float64Array,
): void {
  const lr = srgbByteToLinear(r);
  const lg = srgbByteToLinear(g);
  const lb = srgbByteToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  outLab3[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  outLab3[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  outLab3[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/** 먹선과 종이 여백을 제외한 채색 픽셀의 OKLab 1·2차 모멘트 통계량을 무할당 루프로 추출한다. */
export function measureNonInkOklabStatistics(buffer: KernelRgbaBuffer): OklabToneStatistics {
  const { width: w, height: h, pixels } = buffer;
  const total = w * h;
  const lab = new Float64Array(3);

  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  let sumL2 = 0;
  let sumA2 = 0;
  let sumB2 = 0;
  let count = 0;

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if ((pixels[p + 3] ?? 255) < 64) continue;
    const r = pixels[p] ?? 0;
    const g = pixels[p + 1] ?? 0;
    const b = pixels[p + 2] ?? 0;
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (lum <= 56 || lum >= 248) continue;

    rgbByteToOklabScalar(r, g, b, lab);
    const okL = lab[0] ?? 0.6;
    const okA = lab[1] ?? 0;
    const okB = lab[2] ?? 0;
    sumL += okL;
    sumA += okA;
    sumB += okB;
    sumL2 += okL * okL;
    sumA2 += okA * okA;
    sumB2 += okB * okB;
    count += 1;
  }

  if (count < 8) {
    return { meanL: 0.68, stdL: 0.14, meanA: 0, stdA: 0.04, meanB: 0, stdB: 0.04, sampleCount: count };
  }

  const meanL = sumL / count;
  const meanA = sumA / count;
  const meanB = sumB / count;
  return {
    meanL,
    stdL: Math.max(0.025, Math.sqrt(Math.max(0, sumL2 / count - meanL * meanL))),
    meanA,
    stdA: Math.max(0.008, Math.sqrt(Math.max(0, sumA2 / count - meanA * meanA))),
    meanB,
    stdB: Math.max(0.008, Math.sqrt(Math.max(0, sumB2 / count - meanB * meanB))),
    sampleCount: count,
  };
}

export function computeOklabStatsDistance(a: OklabToneStatistics, b: OklabToneStatistics): number {
  return Math.hypot(a.meanL - b.meanL, a.meanA - b.meanA, a.meanB - b.meanB);
}

/**
 * 기준 앵커 컷의 OKLab 노출·화이트밸런스 분포로 대상 버퍼를 Bounded Reinhard 색 전이하며 먹선을 100% 보존한다.
 */
export function harmonizeRgbaToOklabAnchor(
  source: KernelRgbaBuffer,
  anchorStats: OklabToneStatistics,
  blendStrength = 0.72,
): Uint8Array {
  const { width: w, height: h, pixels } = source;
  const total = w * h;
  const srcStats = measureNonInkOklabStatistics(source);
  const out = new Uint8Array(pixels);
  const t = Math.max(0, Math.min(1, blendStrength));
  if (t <= 1e-4 || srcStats.sampleCount < 8) return out;

  const scaleL = Math.max(0.72, Math.min(1.36, anchorStats.stdL / srcStats.stdL));
  const scaleA = Math.max(0.7, Math.min(1.38, anchorStats.stdA / srcStats.stdA));
  const scaleB = Math.max(0.7, Math.min(1.38, anchorStats.stdB / srcStats.stdB));

  const lab = new Float64Array(3);
  const rgbScratch = new Uint8Array(3);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if ((pixels[p + 3] ?? 255) < 64) continue;
    const r = pixels[p] ?? 0;
    const g = pixels[p + 1] ?? 0;
    const b = pixels[p + 2] ?? 0;
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    // 먹선은 절대 변색시키지 않고 보존
    if (lum <= 56) continue;

    rgbByteToOklabScalar(r, g, b, lab);
    const okL0 = lab[0] ?? 0.6;
    const okA0 = lab[1] ?? 0;
    const okB0 = lab[2] ?? 0;

    const targetL = Math.max(0.05, Math.min(0.98, anchorStats.meanL + (okL0 - srcStats.meanL) * scaleL));
    const targetA = anchorStats.meanA + (okA0 - srcStats.meanA) * scaleA;
    const targetB = anchorStats.meanB + (okB0 - srcStats.meanB) * scaleB;

    const okL = okL0 + (targetL - okL0) * t;
    const okA = okA0 + (targetA - okA0) * t;
    const okB = okB0 + (targetB - okB0) * t;

    const l_ = okL + 0.3963377774 * okA + 0.2158037573 * okB;
    const m_ = okL - 0.1055613458 * okA - 0.0638541728 * okB;
    const s_ = okL - 0.0894841775 * okA - 1.291485548 * okB;
    const lc = l_ * l_ * l_;
    const mc = m_ * m_ * m_;
    const sc = s_ * s_ * s_;

    const linR = 4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc;
    const linG = -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc;
    const linB = -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc;

    compressLinearRgbGamutOklabToBytes(linR, linG, linB, rgbScratch, 0);
    out[p] = rgbScratch[0] ?? r;
    out[p + 1] = rgbScratch[1] ?? g;
    out[p + 2] = rgbScratch[2] ?? b;
  }

  return out;
}

/**
 * 선택 컷의 노출·화이트밸런스를 동일 장면 기준 컷(또는 직전 컷)의 OKLab 톤 분포에 맞춰 정합한다.
 */
export function bakeCutSceneOklabColorMatchOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const cutIndex = doc.cuts.findIndex((c) => c.id === cutId);
  if (cutIndex < 0) return doc;
  const target = doc.cuts[cutIndex]!;

  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });

  const refCut =
    doc.cuts.find(
      (c, idx) =>
        idx !== cutIndex &&
        c.locationName.trim() !== "" &&
        c.locationName.trim() === target.locationName.trim(),
    ) ??
    (cutIndex > 0 ? doc.cuts[cutIndex - 1] : doc.cuts[cutIndex + 1]) ??
    target;

  const refExisting = storyCutLocalEditSource(refCut, true);
  const refBuffer =
    (refExisting ? decodePngDataUrlToRgba(refExisting) : null) ??
    buildSyntheticCutRgbaBuffer(doc, refCut, { lineartOnly: false });

  const anchorStats = measureNonInkOklabStatistics(refBuffer);
  const gradedPixels = harmonizeRgbaToOklabAnchor(source, anchorStats, 0.75);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, gradedPixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: "local-reinhard-oklab-harmonizer",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[OKLab 장면 톤·화이트밸런스 정합 -> ${refCut.sceneTitle}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      anchorCutId: refCut.id,
      anchorMeanL: Number(anchorStats.meanL.toFixed(3)),
    }),
  });
  const retained = retainCutHistory(target);

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? { ...c, generatedImage: rendered, renderReady: true, ...(retained ? { sourceImages: retained } : {}) }
        : c,
    ),
  };
}
