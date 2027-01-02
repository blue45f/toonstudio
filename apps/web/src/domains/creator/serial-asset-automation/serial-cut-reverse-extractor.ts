/**
 * 연재 컷 RGBA 역분석 및 스타일 DNA 추출기 (온디바이스 · 순수 TS).
 *
 * 픽셀 실측으로 선 굵기·명암 대비·셀 음영 점수·잉크 선색을 계산하고,
 * 기존 대표 팔레트 추출기·배경 투시 추정기·연출 DNA 힌트 생성기를 재사용해
 * 다음 회차 컷 작화와 3D 재촬영이 바로 이어받는 정규화 묶음을 만든다.
 */

import {
  SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD,
  SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS,
  extractSerialReverseAssetPaletteHexes,
} from "../assets/serial-reverse-asset-palette";
import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import {
  describePerspectiveEstimateKo,
  estimateBackgroundCameraPerspective,
  type BackgroundPerspectiveEstimate,
} from "../reverse-kit/reverse-perspective-estimator";
import { buildDirectingDnaPromptHint } from "../storyworld/reverse-analysis/reverse-style-dna-extractor";

import type {
  SerialAssetRightsDefault,
  SerialCutRgbaInput,
  SerialCutStyleDnaMetrics,
  SerialExtractCutOptions,
  SerialExtractedAssetPack,
  SerialVanishingPoint,
  SerialWorldviewHintSource,
} from "./serial-asset-automation-types";

const MAX_LUMA_SAMPLES = 65_536;
const MAX_LINE_SCAN_LINES = 64;
const COARSE_BIN_COUNT = 32;
const ALLOWED_RIGHTS_STATUSES = new Set<StudioLift3dLibraryRights>(["owned", "public-domain", "unknown"]);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const roundTo = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;
const channelToHex = (value: number): string => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");
const rgbToHex = (r: number, g: number, b: number): string => `#${channelToHex(r)}${channelToHex(g)}${channelToHex(b)}`;

function srgbToLinear(channel: number): number {
  const normalized = clamp(channel, 0, 255) / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function pixelLuminance(data: Uint8ClampedArray, offset: number): number {
  return 0.2126 * (data[offset] ?? 0) + 0.7152 * (data[offset + 1] ?? 0) + 0.0722 * (data[offset + 2] ?? 0);
}

export const MAX_SERIAL_CUT_DIMENSION = 4096;
export const MAX_SERIAL_CUT_PIXELS = 4_194_304;

function assertValidCutInput(input: SerialCutRgbaInput): void {
  if (!Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height)) {
    throw new Error("연재 컷 이미지 크기는 안전한 정수여야 해요.");
  }
  if (input.width <= 0 || input.height <= 0) {
    throw new Error("연재 컷 이미지 크기는 1px 이상이어야 해요.");
  }
  if (input.width > MAX_SERIAL_CUT_DIMENSION || input.height > MAX_SERIAL_CUT_DIMENSION) {
    throw new Error(`연재 컷 이미지 한 변은 최대 ${MAX_SERIAL_CUT_DIMENSION}px까지만 지원해요.`);
  }
  const pixelCount = input.width * input.height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > MAX_SERIAL_CUT_PIXELS) {
    throw new Error(`연재 컷 이미지 총 픽셀 수는 최대 ${MAX_SERIAL_CUT_PIXELS.toLocaleString("ko-KR")}px까지만 지원해요.`);
  }
  if (!(input.data instanceof Uint8ClampedArray)) {
    throw new Error("연재 컷 픽셀 버퍼는 Uint8ClampedArray 여야 해요.");
  }
  const expectedLength = pixelCount * 4;
  if (!Number.isSafeInteger(expectedLength) || input.data.length < expectedLength) {
    throw new Error("연재 컷 픽셀 버퍼 길이가 이미지 크기와 맞지 않아요.");
  }
}

function percentileFromHistogram(hist: Uint32Array, total: number, ratio: number): number {
  if (total <= 0) return 0;
  const target = clamp(ratio, 0, 1) * total;
  let cumulative = 0;
  for (let i = 0; i < hist.length; i += 1) {
    cumulative += hist[i] ?? 0;
    if (cumulative >= target) return i;
  }
  return hist.length - 1;
}

function extractBorderRgba(
  input: SerialCutRgbaInput,
  alphaThreshold: number,
): { readonly rgba: Uint8ClampedArray; readonly width: number; readonly height: number } | null {
  const { width, height, data } = input;
  const marginX = Math.max(1, Math.floor(width * 0.12));
  const marginY = Math.max(1, Math.floor(height * 0.12));
  const collected: number[] = [];
  for (let y = 0; y < height; y += 1) {
    const onYBorder = y < marginY || y >= height - marginY;
    for (let x = 0; x < width; x += 1) {
      if (!onYBorder && x >= marginX && x < width - marginX) continue;
      const offset = (y * width + x) * 4;
      if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
      collected.push(data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0, data[offset + 3] ?? 255);
    }
  }
  const count = Math.floor(collected.length / 4);
  return count === 0 ? null : { rgba: Uint8ClampedArray.from(collected), width: count, height: 1 };
}

function measureInkRunLength(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  threshold: number,
  alphaThreshold: number,
  limit: number,
): number {
  let length = 1;
  for (const dir of [1, -1] as const) {
    for (let step = 1; step <= limit; step += 1) {
      const nx = x + dx * step * dir;
      const ny = y + dy * step * dir;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) break;
      const offset = (ny * width + nx) * 4;
      if ((data[offset + 3] ?? 0) < alphaThreshold || pixelLuminance(data, offset) > threshold) break;
      length += 1;
    }
  }
  return length;
}

function measureStyleDnaMetrics(
  input: SerialCutRgbaInput,
  paletteHexes: readonly string[],
  alphaThreshold: number,
): SerialCutStyleDnaMetrics {
  const { width, height, data } = input;
  const pixelCount = width * height;
  const stride = pixelCount > MAX_LUMA_SAMPLES ? Math.ceil(pixelCount / MAX_LUMA_SAMPLES) : 1;
  const hist = new Uint32Array(256);
  const coarseHist = new Uint32Array(COARSE_BIN_COUNT);

  let opaqueCount = 0;
  let lumSum = 0;
  let lumSqSum = 0;
  for (let pixel = 0; pixel < pixelCount; pixel += stride) {
    const offset = pixel * 4;
    if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
    const luma = pixelLuminance(data, offset);
    const bin = clamp(Math.round(luma), 0, 255);
    hist[bin] = (hist[bin] ?? 0) + 1;
    const coarseIdx = Math.min(COARSE_BIN_COUNT - 1, bin >> 3);
    coarseHist[coarseIdx] = (coarseHist[coarseIdx] ?? 0) + 1;
    lumSum += luma;
    lumSqSum += luma * luma;
    opaqueCount += 1;
  }

  const primaryColorHex = paletteHexes[0] ?? "#1f2328";
  if (opaqueCount === 0) {
    return Object.freeze({
      estimatedLineWeightPx: 0,
      rmsContrast: 0,
      contrastRatio: 1,
      celShadingScore: 0,
      primaryColorHex,
      secondaryColorHex: null,
      lineColorHex: primaryColorHex,
      opaqueSampleCount: 0,
      inkCoverageRatio: 0,
    });
  }

  const meanLum = lumSum / opaqueCount;
  const variance = Math.max(0, lumSqSum / opaqueCount - meanLum * meanLum);
  const rmsContrast = roundTo(clamp(Math.sqrt(variance) / 128, 0, 1), 3);
  const p5 = percentileFromHistogram(hist, opaqueCount, 0.05);
  const p95 = percentileFromHistogram(hist, opaqueCount, 0.95);
  const contrastRatio = roundTo(clamp((srgbToLinear(p95) + 0.05) / (srgbToLinear(p5) + 0.05), 1, 21), 2);

  // 인접 평탄도 + 상위 히스토그램 피크 집중도 + 낮은 엔트로피로 셀 음영 특성을 측정한다.
  let flatPairs = 0;
  let checkedPairs = 0;
  const pairStepY = Math.max(1, Math.ceil(height / 96));
  const pairStepX = Math.max(1, Math.ceil(width / 96));
  for (let y = 0; y < height; y += pairStepY) {
    for (let x = 0; x + 1 < width; x += pairStepX) {
      const a = (y * width + x) * 4;
      const b = a + 4;
      if ((data[a + 3] ?? 0) < alphaThreshold || (data[b + 3] ?? 0) < alphaThreshold) continue;
      checkedPairs += 1;
      if (Math.abs(pixelLuminance(data, a) - pixelLuminance(data, b)) <= 3) flatPairs += 1;
    }
  }
  const flatRatio = checkedPairs > 0 ? flatPairs / checkedPairs : 0;
  const sortedCoarse = Array.from(coarseHist).sort((a, b) => b - a);
  const top4Share = ((sortedCoarse[0] ?? 0) + (sortedCoarse[1] ?? 0) + (sortedCoarse[2] ?? 0) + (sortedCoarse[3] ?? 0)) / opaqueCount;
  let entropy = 0;
  for (let i = 0; i < coarseHist.length; i += 1) {
    const count = coarseHist[i] ?? 0;
    if (count > 0) {
      const p = count / opaqueCount;
      entropy -= p * Math.log2(p);
    }
  }
  const entropyConcentration = clamp(1 - entropy / Math.log2(COARSE_BIN_COUNT), 0, 1);
  const celShadingScore = clamp(Math.round((top4Share * 0.45 + flatRatio * 0.35 + entropyConcentration * 0.2) * 100), 0, 100);

  // 수평·수직 교차 런렝스의 조화 근사(h*v / hypot(h,v))로 기울기 무관 수직 단면 선 굵기를 추정한다.
  const dynamicRange = p95 - p5;
  const hasInkContrast = dynamicRange >= 18;
  const inkThreshold = hasInkContrast ? Math.min(96, Math.max(24, Math.min(meanLum - 18, p5 + dynamicRange * 0.22))) : -1;
  const maxStrokeSpan = Math.max(12, Math.round(Math.min(width, height) * 0.08));
  const rowStep = Math.max(1, Math.floor(height / MAX_LINE_SCAN_LINES));
  const colStep = Math.max(1, Math.floor(width / MAX_LINE_SCAN_LINES));

  let inkSamples = 0;
  let scannedOpaque = 0;
  let strokeWidthSum = 0;
  let strokeCount = 0;
  const strokeRgb = [0, 0, 0];
  const inkRgb = [0, 0, 0];

  if (hasInkContrast) {
    for (let y = 0; y < height; y += rowStep) {
      for (let x = 0; x < width; x += colStep) {
        const offset = (y * width + x) * 4;
        if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
        scannedOpaque += 1;
        if (pixelLuminance(data, offset) > inkThreshold) continue;
        const r = data[offset] ?? 0;
        const g = data[offset + 1] ?? 0;
        const b = data[offset + 2] ?? 0;
        inkSamples += 1;
        inkRgb[0] += r;
        inkRgb[1] += g;
        inkRgb[2] += b;

        const hRun = measureInkRunLength(data, width, height, x, y, 1, 0, inkThreshold, alphaThreshold, maxStrokeSpan);
        const vRun = measureInkRunLength(data, width, height, x, y, 0, 1, inkThreshold, alphaThreshold, maxStrokeSpan);
        if (hRun <= maxStrokeSpan || vRun <= maxStrokeSpan) {
          strokeWidthSum += (hRun * vRun) / Math.hypot(hRun, vRun);
          strokeCount += 1;
          strokeRgb[0] += r;
          strokeRgb[1] += g;
          strokeRgb[2] += b;
        }
      }
    }
  }

  const inkCoverageRatio = scannedOpaque > 0 ? roundTo(inkSamples / scannedOpaque, 4) : 0;
  const estimatedLineWeightPx = strokeCount > 0
    ? roundTo(clamp(strokeWidthSum / strokeCount, 0.5, 16), 2)
    : inkSamples > 0 ? 2 : 1;
  const lineColorHex = strokeCount > 0
    ? rgbToHex(strokeRgb[0] / strokeCount, strokeRgb[1] / strokeCount, strokeRgb[2] / strokeCount)
    : inkSamples > 0
      ? rgbToHex(inkRgb[0] / inkSamples, inkRgb[1] / inkSamples, inkRgb[2] / inkSamples)
      : primaryColorHex;
  const secondaryColorHex = paletteHexes.find((hex) => hex !== primaryColorHex && hex !== lineColorHex)
    ?? paletteHexes.find((hex) => hex !== primaryColorHex) ?? null;

  return Object.freeze({
    estimatedLineWeightPx,
    rmsContrast,
    contrastRatio,
    celShadingScore,
    primaryColorHex,
    secondaryColorHex,
    lineColorHex,
    opaqueSampleCount: opaqueCount,
    inkCoverageRatio,
  });
}

function deriveVanishingPoints(perspective: BackgroundPerspectiveEstimate): readonly SerialVanishingPoint[] {
  const hy = roundTo(clamp(perspective.horizonYRatio, 0.04, 0.96), 3);
  const fovSpread = clamp((76 - perspective.fovDegrees) / 56, 0, 1);
  if (perspective.perspectiveKind === "three-point") {
    const verticalY = perspective.pitchDeg >= 0 ? roundTo(1.35 + fovSpread * 0.85, 3) : roundTo(-0.35 - fovSpread * 0.85, 3);
    return Object.freeze([
      Object.freeze({ xRatio: roundTo(-0.08 - fovSpread * 0.45, 3), yRatio: hy, role: "left" as const }),
      Object.freeze({ xRatio: roundTo(1.08 + fovSpread * 0.45, 3), yRatio: hy, role: "right" as const }),
      Object.freeze({ xRatio: 0.5, yRatio: verticalY, role: "vertical" as const }),
    ]);
  }
  if (perspective.perspectiveKind === "two-point") {
    return Object.freeze([
      Object.freeze({ xRatio: roundTo(0.06 - fovSpread * 0.36, 3), yRatio: hy, role: "left" as const }),
      Object.freeze({ xRatio: roundTo(0.94 + fovSpread * 0.36, 3), yRatio: hy, role: "right" as const }),
    ]);
  }
  return Object.freeze([Object.freeze({ xRatio: 0.5, yRatio: hy, role: "center" as const })]);
}

function normalizeRightsDefault(options: SerialExtractCutOptions): SerialAssetRightsDefault {
  const status = options.rightsStatus ?? "unknown";
  if (!ALLOWED_RIGHTS_STATUSES.has(status)) {
    throw new Error("허용되지 않는 권리 상태예요. owned, public-domain, unknown 중 하나만 지정해 주세요.");
  }
  const provenanceKo = (options.provenanceKo ?? "연재 컷 역분석 추출물 (원화 권리 확인 전)")
    .replace(/\s+/gu, " ").trim().slice(0, 120) || "연재 컷 역분석 추출물";
  return Object.freeze({ status, commercialUse: status !== "unknown" && Boolean(options.commercialUse), provenanceKo });
}

/**
 * 시각 스타일 DNA + 카메라 투시 + (선택) 서사 연출 리포트를 합쳐 연출 DNA 힌트를 생성한다.
 * `worldviewReport` 가 주어지면 `buildDirectingDnaPromptHint` 결과를 그대로 재사용한다.
 */
export function buildCutDirectingDnaHint(
  input: {
    readonly labelKo: string;
    readonly styleDna: SerialCutStyleDnaMetrics;
    readonly paletteHexes: readonly string[];
    readonly perspective: BackgroundPerspectiveEstimate;
  },
  worldviewReport?: SerialWorldviewHintSource,
): string {
  const baseBlock = worldviewReport ? buildDirectingDnaPromptHint(worldviewReport) : `[연출 DNA 참고 — ${input.labelKo}]`;
  const paletteLine = input.paletteHexes.length > 0 ? input.paletteHexes.join(", ") : input.styleDna.primaryColorHex;
  return [
    baseBlock,
    `- 선 굵기(실측): 평균 ${input.styleDna.estimatedLineWeightPx}px · 잉크 색 ${input.styleDna.lineColorHex}`,
    `- 명암 대비(실측): ${input.styleDna.contrastRatio}:1 (RMS ${input.styleDna.rmsContrast})`,
    `- 셀 음영 점수(실측): ${input.styleDna.celShadingScore}/100`,
    `- 대표 팔레트(실측): ${paletteLine}`,
    `- 카메라 투시(추정): ${describePerspectiveEstimateKo(input.perspective)} · 수평선 ${Math.round(input.perspective.horizonYRatio * 100)}%`,
  ].join("\n");
}

/** 연재 컷 RGBA 에서 스타일 DNA·대표 팔레트·투시/소실점·권리 기본값을 결정적으로 역추출한다. */
export function extractSerialCutAssetPack(
  input: SerialCutRgbaInput,
  options: SerialExtractCutOptions = {},
): SerialExtractedAssetPack {
  assertValidCutInput(input);
  const labelKo = (options.labelKo ?? "연재 컷 기준 시트").replace(/\s+/gu, " ").trim().slice(0, 80) || "연재 컷 기준 시트";
  const alphaThreshold = clamp(Math.floor(options.alphaThreshold ?? SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD), 1, 255);
  const maxColors = clamp(Math.floor(options.maxPaletteColors ?? SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS), 1, SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS);

  const paletteHexes = extractSerialReverseAssetPaletteHexes(input.data, input.width, input.height, { maxColors, alphaThreshold });
  const border = extractBorderRgba(input, alphaThreshold);
  const backgroundPaletteHexes = border
    ? extractSerialReverseAssetPaletteHexes(border.rgba, border.width, border.height, { maxColors: Math.min(4, maxColors), alphaThreshold })
    : Object.freeze([]);
  const styleDna = measureStyleDnaMetrics(input, paletteHexes, alphaThreshold);
  const perspective = estimateBackgroundCameraPerspective(input.data, input.width, input.height);
  const vanishingPoints = deriveVanishingPoints(perspective);
  const directingPromptHint = buildCutDirectingDnaHint({ labelKo, styleDna, paletteHexes, perspective }, options.worldviewReport);
  const rightsDefault = normalizeRightsDefault(options);
  const summaryKo = `${labelKo}: 선 굵기 약 ${styleDna.estimatedLineWeightPx}px, 대비 ${styleDna.contrastRatio}:1, `
    + `셀 음영 ${styleDna.celShadingScore}점, ${describePerspectiveEstimateKo(perspective)}`;

  return Object.freeze({
    labelKo,
    styleDna,
    paletteHexes,
    backgroundPaletteHexes,
    perspective,
    vanishingPoints,
    summaryKo,
    directingPromptHint,
    cutDirectingPayload: Object.freeze({
      paletteHexes,
      primaryColorHex: styleDna.primaryColorHex,
      secondaryColorHex: styleDna.secondaryColorHex,
      lineColorHex: styleDna.lineColorHex,
      recommendedBrushWidthPx: styleDna.estimatedLineWeightPx,
      contrastRatio: styleDna.contrastRatio,
      celShadingScore: styleDna.celShadingScore,
      perspective,
      vanishingPoints,
      directingPromptHint,
    }),
    rightsDefault,
  });
}
