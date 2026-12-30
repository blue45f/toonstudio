import {
  CUT_MAX_DIMENSION_PX,
  CUT_PSD_FOLDERS,
  assertCutRgbaBuffer,
  clamp01,
  createCutRgbaBuffer,
  type CutProductionLayer,
  type CutRgbaBuffer,
} from "./cut-production-types";

import { sha256HexPortable } from "../studio-sha256";

const MAX_STRIP_HEIGHT_PX = 32_768;
const MAX_STRIP_PIXELS = 32_000_000;
const PROTECTED_INTERSECT_PENALTY = 1_000_000_000;
const MAX_CLOAK_DELTA = 6;
const MAX_SHEET_WIDTH_PX = 2_048;
const MAX_FULL_HASH_BYTES = 1_048_576;
const WARM_MATTE_RGBA: readonly [number, number, number, number] = [250, 248, 243, 255];
const TILE_BORDER_RGBA: readonly [number, number, number, number] = [30, 28, 36, 255];
const UTF8_ENCODER = new TextEncoder();

export const SLICE_PLATFORM_IDS = ["naver", "kakao", "global-canvas", "tapas"] as const;
export type SlicePlatformId = (typeof SLICE_PLATFORM_IDS)[number];

export interface SlicePlatformPreset {
  readonly id: SlicePlatformId; readonly labelKo: string;
  readonly targetWidthPx: number; readonly maxSliceHeightPx: number; readonly maxFileSizeKb: number;
}

export const SLICE_PLATFORM_PRESETS: Readonly<Record<SlicePlatformId, SlicePlatformPreset>> = Object.freeze({
  naver: Object.freeze({ id: "naver", labelKo: "네이버 웹툰 (690×1280)", targetWidthPx: 690, maxSliceHeightPx: 1280, maxFileSizeKb: 2048 }),
  kakao: Object.freeze({ id: "kakao", labelKo: "카카오 웹툰 (720×1280)", targetWidthPx: 720, maxSliceHeightPx: 1280, maxFileSizeKb: 2048 }),
  "global-canvas": Object.freeze({ id: "global-canvas", labelKo: "글로벌 캔버스 (800×1280)", targetWidthPx: 800, maxSliceHeightPx: 1280, maxFileSizeKb: 2048 }),
  tapas: Object.freeze({ id: "tapas", labelKo: "글로벌 연재 플랫폼 (940×1280)", targetWidthPx: 940, maxSliceHeightPx: 1280, maxFileSizeKb: 2048 }),
});

export interface ProtectedSliceRect {
  readonly id?: string; readonly x: number; readonly y: number;
  readonly width: number; readonly height: number; readonly kind: "bubble" | "face" | "sfx";
}

export interface SmartWebtoonSliceInput {
  readonly stripRgba: CutRgbaBuffer; readonly protectedRects: readonly ProtectedSliceRect[];
  readonly platformId: SlicePlatformId; readonly maxSliceHeightOverridePx?: number; readonly minSliceHeightRatio?: number;
}

export interface SmartWebtoonSlicePiece {
  readonly index: number; readonly yStart: number; readonly yEnd: number; readonly rgba: CutRgbaBuffer;
}

export interface SmartWebtoonSliceResult {
  readonly platformId: SlicePlatformId; readonly slices: readonly SmartWebtoonSlicePiece[];
  readonly seamYs: readonly number[]; readonly protectedViolationsCount: number; readonly summaryKo: string;
}

export interface AntiScrapingCloakInput {
  readonly rgba: CutRgbaBuffer; readonly strength01: number;
  readonly creatorSignature: string; readonly seed?: number;
}

export interface AntiScrapingCloakResult {
  readonly protectedRgba: CutRgbaBuffer; readonly protectedLayer: CutProductionLayer;
  readonly psnrDb: number; readonly signatureDigest: string; readonly summaryKo: string;
}

export interface TimelapseProcessStage {
  readonly stageId: string; readonly labelKo: string; readonly rgba: CutRgbaBuffer;
  readonly timestampIso: string; readonly isServerAi: boolean;
}

export interface ProcessTimelapsePackageInput {
  readonly titleKo: string; readonly stages: readonly TimelapseProcessStage[]; readonly tileWidthPx?: number;
}

export interface ProvenanceStageEntry {
  readonly stageId: string; readonly labelKo: string; readonly timestampIso: string;
  readonly isServerAi: boolean; readonly width: number; readonly height: number;
  readonly sha256: string; readonly hashMode: "full" | "sampled-1m";
}

export interface LocalProcessProvenanceLedger {
  readonly ledgerKind: "toonstudio-process-provenance"; readonly formatRevision: 1;
  readonly titleKo: string; readonly stageCount: number; readonly humanStageCount: number;
  readonly serverAiStageCount: number; readonly humanEditedRatio: number;
  readonly stages: readonly ProvenanceStageEntry[]; readonly bundleDigest: string;
}

export interface ProcessTimelapsePackageResult {
  readonly contactSheetRgba: CutRgbaBuffer; readonly manifestJson: string;
  readonly bundleDigest: string; readonly humanEditedRatio: number; readonly summaryKo: string;
}

function clampRange(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
}

function utf8Bytes(text: string): Uint8Array {
  return UTF8_ENCODER.encode(text);
}

function assertStripRgbaBuffer(buffer: CutRgbaBuffer): void {
  const { width, height, data } = buffer;
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 1 || height < 1 || width > CUT_MAX_DIMENSION_PX || height > MAX_STRIP_HEIGHT_PX
    || width * height > MAX_STRIP_PIXELS
  ) {
    throw new RangeError(`세로 스트립 크기는 가로 1~${CUT_MAX_DIMENSION_PX}px, 세로 1~${MAX_STRIP_HEIGHT_PX}px 정수여야 해요.`);
  }
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
    throw new RangeError("세로 스트립 RGBA 버퍼 길이가 가로×세로×4와 맞지 않아요.");
  }
}

function computeRowInkEnergy(strip: CutRgbaBuffer): Float64Array {
  const { width, height, data } = strip;
  const energies = new Float64Array(height);
  for (let row = 0; row < height; row += 1) {
    const rowOffset = row * width * 4;
    let nonWhiteSum = 0;
    let lumSum = 0;
    let lumSqSum = 0;
    let horizGradSum = 0;
    let prevLum = 255;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x * 4;
      const alpha = (data[idx + 3] ?? 0) / 255;
      const rawLum = 0.299 * (data[idx] ?? 0) + 0.587 * (data[idx + 1] ?? 0) + 0.114 * (data[idx + 2] ?? 0);
      const lum = rawLum * alpha + 255 * (1 - alpha);
      nonWhiteSum += (255 - lum) / 255;
      lumSum += lum;
      lumSqSum += lum * lum;
      if (x > 0) horizGradSum += Math.abs(lum - prevLum) / 255;
      prevLum = lum;
    }
    const meanLum = lumSum / width;
    const varianceNorm = Math.max(0, lumSqSum / width - meanLum * meanLum) / (255 * 255);
    const gradMean = width > 1 ? horizGradSum / (width - 1) : 0;
    energies[row] = nonWhiteSum / width + gradMean * 2.0 + varianceNorm * 4.0;
  }
  return energies;
}

function extractStripSlice(strip: CutRgbaBuffer, yStart: number, yEnd: number): CutRgbaBuffer {
  const sliceHeight = yEnd - yStart;
  const rowBytes = strip.width * 4;
  const data = new Uint8ClampedArray(sliceHeight * rowBytes);
  data.set(strip.data.subarray(yStart * rowBytes, yEnd * rowBytes));
  return { width: strip.width, height: sliceHeight, data };
}

/** 말풍선·얼굴·효과음 보호 영역과 잉크 밀도를 함께 계산해 깨끗한 여백에서 세로 웹툰 원고를 분할한다. */
export function planAndSliceWebtoonStripSmart(input: SmartWebtoonSliceInput): SmartWebtoonSliceResult {
  assertStripRgbaBuffer(input.stripRgba);
  const preset = SLICE_PLATFORM_PRESETS[input.platformId];
  const rawMaxH = input.maxSliceHeightOverridePx ?? preset.maxSliceHeightPx;
  if (!Number.isFinite(rawMaxH) || rawMaxH < 2) {
    throw new RangeError("최대 분할 높이는 2px 이상의 유한한 숫자여야 해요.");
  }
  const maxH = Math.max(2, Math.round(rawMaxH));
  const minRatio = clampRange(input.minSliceHeightRatio ?? 0.55, 0.1, 0.99);
  const validRects = input.protectedRects.filter(
    (rect) => Number.isFinite(rect.x) && Number.isFinite(rect.y) && Number.isFinite(rect.width) && Number.isFinite(rect.height)
      && rect.height > 0 && rect.width > 0 && rect.x < input.stripRgba.width && rect.x + rect.width > 0,
  );

  const rowEnergy = computeRowInkEnergy(input.stripRgba);
  const slices: SmartWebtoonSlicePiece[] = [];
  const seamYs: number[] = [];
  let protectedViolationsCount = 0;
  let y = 0;

  while (y + maxH < input.stripRgba.height) {
    const minY = Math.min(input.stripRgba.height - 1, Math.max(y + 1, y + Math.round(maxH * minRatio)));
    const maxY = Math.min(input.stripRgba.height - 1, y + maxH);
    const span = Math.max(1, maxY - minY);
    let bestCy = maxY;
    let bestCost = Number.POSITIVE_INFINITY;

    for (let cy = minY; cy <= maxY; cy += 1) {
      let protectedHits = 0;
      for (const rect of validRects) {
        if (cy > rect.y && cy < rect.y + rect.height) protectedHits += 1;
      }
      const seamEnergy = 0.5 * ((rowEnergy[cy - 1] ?? 0) + (rowEnergy[cy] ?? 0));
      const cost = protectedHits * PROTECTED_INTERSECT_PENALTY + seamEnergy + 1e-6 * ((maxY - cy) / span);
      if (cost < bestCost) {
        bestCost = cost;
        bestCy = cy;
      }
    }

    if (validRects.some((rect) => bestCy > rect.y && bestCy < rect.y + rect.height)) {
      protectedViolationsCount += 1;
    }
    slices.push({ index: slices.length, yStart: y, yEnd: bestCy, rgba: extractStripSlice(input.stripRgba, y, bestCy) });
    seamYs.push(bestCy);
    y = bestCy;
  }

  if (y < input.stripRgba.height) {
    slices.push({ index: slices.length, yStart: y, yEnd: input.stripRgba.height, rgba: extractStripSlice(input.stripRgba, y, input.stripRgba.height) });
  }

  const summaryKo = `${preset.labelKo} 기준 ${slices.length}개 조각으로 분할했어요 (보호 영역 침범 ${protectedViolationsCount}건).`;
  return { platformId: input.platformId, slices, seamYs, protectedViolationsCount, summaryKo };
}

function parseDigestWords(digestHex: string): readonly number[] {
  return Array.from({ length: 8 }, (_, i) => Number.parseInt(digestHex.slice(i * 8, i * 8 + 8), 16) >>> 0);
}

function hashPixelChannel(x: number, y: number, channel: number, words: readonly number[]): number {
  const w0 = (words[0] ?? 0x9e3779b1) | 1;
  const w1 = (words[1] ?? 0x85ebca77) | 1;
  const w2 = (words[2] ?? 0xc2b2ae3d) | 1;
  const wMix = (words[3] ?? 0x27d4eb2f) ^ (words[(x + y + channel) & 7] ?? 0x165667b1);
  let h = (Math.imul(x + 1, w0) ^ Math.imul(y + 1, w1) ^ Math.imul(channel + 1, w2) ^ wMix) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 윤곽선·질감 영역에 가중치를 둔 결정론적 고주파 섭동으로 무단 학습 방지 보호 필터를 적용한다. */
export function applyAntiScrapingCloakFilter(input: AntiScrapingCloakInput): AntiScrapingCloakResult {
  assertCutRgbaBuffer(input.rgba);
  const clampedStrength = clamp01(input.strength01);
  const cleanSignature = input.creatorSignature.trim();
  const resolvedSeed = typeof input.seed === "number" && Number.isFinite(input.seed) ? Math.trunc(input.seed) : 0;
  const signatureDigest = sha256HexPortable(utf8Bytes(`${cleanSignature}|${resolvedSeed}`));
  const { width, height, data: srcData } = input.rgba;
  const protectedRgba = createCutRgbaBuffer(width, height);
  const outData = protectedRgba.data;
  let sumSqErr = 0;

  if (clampedStrength === 0) {
    outData.set(srcData);
  } else {
    const digestWords = parseDigestWords(signatureDigest);
    const lum = new Float32Array(width * height);
    for (let i = 0, p = 0; i < srcData.length; i += 4, p += 1) {
      lum[p] = 0.299 * (srcData[i] ?? 0) + 0.587 * (srcData[i + 1] ?? 0) + 0.114 * (srcData[i + 2] ?? 0);
    }
    const maxScale = clampedStrength * MAX_CLOAK_DELTA;

    for (let y = 0; y < height; y += 1) {
      const ym1 = y > 0 ? y - 1 : 0;
      const yp1 = y + 1 < height ? y + 1 : height - 1;
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        const alpha = srcData[idx + 3] ?? 0;
        outData[idx + 3] = alpha;
        if (alpha === 0) {
          outData[idx] = srcData[idx] ?? 0;
          outData[idx + 1] = srcData[idx + 1] ?? 0;
          outData[idx + 2] = srcData[idx + 2] ?? 0;
          continue;
        }
        const xm1 = x > 0 ? x - 1 : 0;
        const xp1 = x + 1 < width ? x + 1 : width - 1;
        const tl = lum[ym1 * width + xm1] ?? 0;
        const tc = lum[ym1 * width + x] ?? 0;
        const tr = lum[ym1 * width + xp1] ?? 0;
        const ml = lum[y * width + xm1] ?? 0;
        const mc = lum[y * width + x] ?? 0;
        const mr = lum[y * width + xp1] ?? 0;
        const bl = lum[yp1 * width + xm1] ?? 0;
        const bc = lum[yp1 * width + x] ?? 0;
        const br = lum[yp1 * width + xp1] ?? 0;
        const sobel = Math.hypot(-tl + tr - 2 * ml + 2 * mr - bl + br, -tl - 2 * tc - tr + bl + 2 * bc + br);
        const laplacian = Math.abs(4 * mc - (ml + mr + tc + bc));
        const mask = 0.15 + 0.85 * Math.min(1, Math.max(sobel, laplacian) / 180);
        const diag = ((x - y) & 2) === 0 ? 1 : -1;

        for (let c = 0; c < 3; c += 1) {
          const h = hashPixelChannel(x, y, c, digestWords);
          const checker = ((x + y + c) & 1) === 0 ? 1 : -1;
          const sign = ((h & 3) === 0 ? -1 : 1) * checker * (c === 1 ? -diag : diag);
          const amplitude = 0.55 + 0.45 * (((h >>> 8) & 0xff) / 255);
          const delta = Math.max(-MAX_CLOAK_DELTA, Math.min(MAX_CLOAK_DELTA, Math.round(sign * amplitude * mask * maxScale)));
          const srcVal = srcData[idx + c] ?? 0;
          const dstVal = Math.max(0, Math.min(255, srcVal + delta));
          outData[idx + c] = dstVal;
          const err = dstVal - srcVal;
          sumSqErr += err * err;
        }
      }
    }
  }

  const mse = sumSqErr / (width * height * 3);
  const psnrDb = mse === 0 ? 99.9 : Number(Math.min(99.9, 10 * Math.log10((255 * 255) / mse)).toFixed(2));
  const protectedLayer: CutProductionLayer = {
    id: `anti-scraping-cloak-${signatureDigest.slice(0, 12)}`,
    name: "무단 학습 방지 보호 합성본",
    role: "base-color",
    folder: CUT_PSD_FOLDERS.characterColor,
    rgba: protectedRgba,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
  };
  const summaryKo = `무단 학습 방지 보호 필터를 적용했어요 (강도 ${Math.round(clampedStrength * 100)}%, PSNR ${psnrDb.toFixed(1)} dB).`;
  return { protectedRgba, protectedLayer, psnrDb, signatureDigest, summaryKo };
}

function hashStageRgbaBytes(rgba: CutRgbaBuffer): { readonly sha256: string; readonly hashMode: "full" | "sampled-1m" } {
  const bytes = new Uint8Array(rgba.data.buffer, rgba.data.byteOffset, rgba.data.byteLength);
  if (bytes.byteLength <= MAX_FULL_HASH_BYTES) return { sha256: sha256HexPortable(bytes), hashMode: "full" };
  const sampleCount = 256;
  const chunkSize = 4096;
  const sampled = new Uint8Array(sampleCount * chunkSize);
  const maxOffset = bytes.byteLength - chunkSize;
  for (let i = 0; i < sampleCount; i += 1) {
    const offset = Math.floor((i * maxOffset) / (sampleCount - 1));
    sampled.set(bytes.subarray(offset, offset + chunkSize), i * chunkSize);
  }
  return { sha256: sha256HexPortable(sampled), hashMode: "sampled-1m" };
}

function blitStageTile(sheet: CutRgbaBuffer, stageRgba: CutRgbaBuffer, ox: number, oy: number, tileW: number, tileH: number): void {
  const innerW = Math.max(1, tileW - 2);
  const innerH = Math.max(1, tileH - 2);
  const { width: srcW, height: srcH, data: src } = stageRgba;
  const dst = sheet.data;
  for (let dy = 0; dy < innerH; dy += 1) {
    const sy = Math.min(srcH - 1, Math.floor(((dy + 0.5) / innerH) * srcH));
    for (let dx = 0; dx < innerW; dx += 1) {
      const sx = Math.min(srcW - 1, Math.floor(((dx + 0.5) / innerW) * srcW));
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = ((oy + 1 + dy) * sheet.width + (ox + 1 + dx)) * 4;
      const alpha = (src[sIdx + 3] ?? 0) / 255;
      const inv = 1 - alpha;
      dst[dIdx] = Math.round((src[sIdx] ?? 0) * alpha + WARM_MATTE_RGBA[0] * inv);
      dst[dIdx + 1] = Math.round((src[sIdx + 1] ?? 0) * alpha + WARM_MATTE_RGBA[1] * inv);
      dst[dIdx + 2] = Math.round((src[sIdx + 2] ?? 0) * alpha + WARM_MATTE_RGBA[2] * inv);
      dst[dIdx + 3] = 255;
    }
  }
  for (let x = ox; x < ox + tileW; x += 1) {
    dst.set(TILE_BORDER_RGBA, (oy * sheet.width + x) * 4);
    dst.set(TILE_BORDER_RGBA, ((oy + tileH - 1) * sheet.width + x) * 4);
  }
  for (let y = oy; y < oy + tileH; y += 1) {
    dst.set(TILE_BORDER_RGBA, (y * sheet.width + ox) * 4);
    dst.set(TILE_BORDER_RGBA, (y * sheet.width + (ox + tileW - 1)) * 4);
  }
}

/** 공정 단계별 타임랩스 콘택트 시트와 로컬 SHA-256 검증 가능 제작 이력 원장을 생성한다. */
export function buildProcessTimelapseAndProvenancePackage(input: ProcessTimelapsePackageInput): ProcessTimelapsePackageResult {
  const firstStage = input.stages[0];
  if (!firstStage) throw new RangeError("공정 타임랩스 단계가 최소 1개 이상 필요해요.");
  for (const stage of input.stages) assertCutRgbaBuffer(stage.rgba);

  const requestedTileW = Math.round(clampRange(input.tileWidthPx ?? Math.min(360, firstStage.rgba.width), 16, 1024));
  const padding = Math.min(16, Math.max(4, Math.round(requestedTileW * 0.08)));
  const singleRowW = padding + input.stages.length * (requestedTileW + padding);
  let cols = input.stages.length <= 4 && singleRowW <= MAX_SHEET_WIDTH_PX
    ? input.stages.length
    : Math.max(1, Math.ceil(input.stages.length / 2));
  let rows = Math.ceil(input.stages.length / cols);
  let maxAllowedTileW = Math.floor((MAX_SHEET_WIDTH_PX - padding * (cols + 1)) / cols);
  if (maxAllowedTileW < 16) {
    cols = Math.max(1, Math.floor((MAX_SHEET_WIDTH_PX - padding) / (16 + padding)));
    rows = Math.ceil(input.stages.length / cols);
    maxAllowedTileW = Math.floor((MAX_SHEET_WIDTH_PX - padding * (cols + 1)) / cols);
  }
  const tileW = Math.max(16, Math.min(requestedTileW, maxAllowedTileW));
  const maxAllowedTileH = Math.max(16, Math.floor((MAX_SHEET_WIDTH_PX - padding * (rows + 1)) / rows));
  const tileH = Math.max(16, Math.min(maxAllowedTileH, Math.round(tileW * (firstStage.rgba.height / firstStage.rgba.width))));
  const contactSheetRgba = createCutRgbaBuffer(padding + cols * (tileW + padding), padding + rows * (tileH + padding));
  for (let i = 0; i < contactSheetRgba.data.length; i += 4) contactSheetRgba.data.set(WARM_MATTE_RGBA, i);

  const stageEntries: ProvenanceStageEntry[] = [];
  let serverAiStageCount = 0;
  for (let i = 0; i < input.stages.length; i += 1) {
    const stage = input.stages[i];
    if (!stage) continue;
    const ox = padding + (i % cols) * (tileW + padding);
    const oy = padding + Math.floor(i / cols) * (tileH + padding);
    blitStageTile(contactSheetRgba, stage.rgba, ox, oy, tileW, tileH);
    if (stage.isServerAi) serverAiStageCount += 1;
    const hashed = hashStageRgbaBytes(stage.rgba);
    stageEntries.push({
      stageId: stage.stageId,
      labelKo: stage.labelKo,
      timestampIso: stage.timestampIso,
      isServerAi: stage.isServerAi,
      width: stage.rgba.width,
      height: stage.rgba.height,
      sha256: hashed.sha256,
      hashMode: hashed.hashMode,
    });
  }

  const stageCount = stageEntries.length;
  const humanStageCount = stageCount - serverAiStageCount;
  const humanEditedRatio = Number((humanStageCount / stageCount).toFixed(4));
  const cleanTitle = input.titleKo.trim() || "제목 없는 원고 공정";
  const unsignedLedger = {
    ledgerKind: "toonstudio-process-provenance" as const,
    formatRevision: 1 as const,
    titleKo: cleanTitle,
    stageCount,
    humanStageCount,
    serverAiStageCount,
    humanEditedRatio,
    stages: stageEntries,
  };
  const bundleDigest = sha256HexPortable(utf8Bytes(JSON.stringify(unsignedLedger)));
  const fullLedger: LocalProcessProvenanceLedger = { ...unsignedLedger, bundleDigest };
  const manifestJson = JSON.stringify(fullLedger, null, 2);
  const summaryKo = `"${cleanTitle}" ${stageCount}단계 타임랩스 콘택트 시트와 로컬 SHA-256 제작 이력 원장을 만들었어요 (직접 제작 ${Math.round(humanEditedRatio * 100)}%).`;
  return { contactSheetRgba, manifestJson, bundleDigest, humanEditedRatio, summaryKo };
}
