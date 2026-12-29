import {
  assertCutRgbaBuffer,
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  DEFAULT_CUT_INK_HEX,
  parseHexRgb,
  type CutLayerSourceMeta,
  type CutProductionLayer,
  type CutRgb,
  type CutRgbaBuffer,
} from "./cut-production-types";

export type CutFlattenSubjectKind = "character" | "object-prop" | "background-scene";

export interface Flatten3dTo2dInput {
  readonly sourceRgba: CutRgbaBuffer;
  readonly subjectKind: CutFlattenSubjectKind;
  readonly bandCount?: 3 | 4 | 5;
  readonly lineThreshold?: number;
  readonly inkColor?: string;
  readonly sourceMeta?: CutLayerSourceMeta;
}

export interface Flatten3dTo2dResult {
  readonly baseColorLayer: CutProductionLayer;
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly lineartLayer: CutProductionLayer;
  readonly edgePixelCount: number;
  readonly summaryKo: string;
}

interface SubjectProfile {
  readonly labelKo: string;
  readonly defaultBands: 3 | 4 | 5;
  readonly defaultLineThreshold: number;
  readonly shadowTint: CutRgb;
  readonly highlightTint: CutRgb;
}

const SUBJECT_PROFILES: Readonly<Record<CutFlattenSubjectKind, SubjectProfile>> = Object.freeze({
  character: Object.freeze({
    labelKo: "캐릭터",
    defaultBands: 4,
    defaultLineThreshold: 56,
    shadowTint: { r: 158, g: 166, b: 196 },
    highlightTint: { r: 255, g: 249, b: 238 },
  }),
  "object-prop": Object.freeze({
    labelKo: "소품",
    defaultBands: 3,
    defaultLineThreshold: 48,
    shadowTint: { r: 152, g: 162, b: 180 },
    highlightTint: { r: 248, g: 252, b: 255 },
  }),
  "background-scene": Object.freeze({
    labelKo: "배경",
    defaultBands: 5,
    defaultLineThreshold: 72,
    shadowTint: { r: 144, g: 160, b: 184 },
    highlightTint: { r: 255, g: 245, b: 228 },
  }),
});

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function resolveBandCount(raw: number | undefined, fallback: 3 | 4 | 5): 3 | 4 | 5 {
  if (raw === 3 || raw === 4 || raw === 5) return raw;
  return fallback;
}

function computeLuminanceCenters(
  lumBuf: Float32Array,
  data: Uint8ClampedArray,
  bandCount: 3 | 4 | 5,
): { readonly centers: readonly number[]; readonly minLum: number; readonly maxLum: number } {
  const hist = new Uint32Array(256);
  let minLum = 255;
  let maxLum = 0;
  let opaqueCount = 0;

  for (let p = 0, i = 0; p < lumBuf.length; p += 1, i += 4) {
    if (data[i + 3]! <= 12) continue;
    const lv = Math.max(0, Math.min(255, Math.round(lumBuf[p]!)));
    hist[lv] = hist[lv]! + 1;
    if (lv < minLum) minLum = lv;
    if (lv > maxLum) maxLum = lv;
    opaqueCount += 1;
  }

  if (opaqueCount === 0) {
    const empty = Array.from({ length: bandCount }, (_, idx) => (idx / (bandCount - 1)) * 255);
    return { centers: empty, minLum: 0, maxLum: 0 };
  }

  const centers = new Float64Array(bandCount);
  const span = maxLum - minLum;
  for (let k = 0; k < bandCount; k += 1) {
    centers[k] = span === 0 ? minLum : minLum + (span * (k + 0.5)) / bandCount;
  }

  if (span > 0) {
    for (let iter = 0; iter < 8; iter += 1) {
      const sums = new Float64Array(bandCount);
      const weights = new Float64Array(bandCount);
      for (let lv = minLum; lv <= maxLum; lv += 1) {
        const w = hist[lv]!;
        if (w === 0) continue;
        let bestIdx = 0;
        let bestDist = Math.abs(lv - centers[0]!);
        for (let k = 1; k < bandCount; k += 1) {
          const d = Math.abs(lv - centers[k]!);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = k;
          }
        }
        sums[bestIdx] = sums[bestIdx]! + lv * w;
        weights[bestIdx] = weights[bestIdx]! + w;
      }
      for (let k = 0; k < bandCount; k += 1) {
        if (weights[k]! > 0) {
          centers[k] = sums[k]! / weights[k]!;
        }
      }
    }
  }

  return {
    centers: Array.from(centers, (v) => Math.round(v)),
    minLum,
    maxLum,
  };
}

function nearestCenter(lum: number, centers: readonly number[]): number {
  let best = centers[0]!;
  let bestDist = Math.abs(lum - best);
  for (let k = 1; k < centers.length; k += 1) {
    const c = centers[k]!;
    const d = Math.abs(lum - c);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function sobelAt(
  grid: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const xm = Math.max(0, x - 1);
  const xp = Math.min(width - 1, x + 1);
  const ym = Math.max(0, y - 1);
  const yp = Math.min(height - 1, y + 1);

  const tl = grid[ym * width + xm]!;
  const tc = grid[ym * width + x]!;
  const tr = grid[ym * width + xp]!;
  const ml = grid[y * width + xm]!;
  const mr = grid[y * width + xp]!;
  const bl = grid[yp * width + xm]!;
  const bc = grid[yp * width + x]!;
  const br = grid[yp * width + xp]!;

  const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  return Math.hypot(gx, gy) / 4;
}

function quantizeToBand(r: number, g: number, b: number, lum: number, bandLum: number): CutRgb {
  if (lum < 8) {
    return { r: bandLum, g: bandLum, b: bandLum };
  }
  const ratio = bandLum / lum;
  return {
    r: clampByte(r * ratio),
    g: clampByte(g * ratio),
    b: clampByte(b * ratio),
  };
}

/**
 * 3D 렌더링·오브젝트 RGBA를 Sobel 윤곽선, K-계단 밑색, 셀 명암, 하이라이트
 * 4층 웹툰 2D 레이어로 평면화한다. 입력 버퍼는 변경하지 않는다.
 */
export function flatten3dRenderTo2dLayers(input: Flatten3dTo2dInput): Flatten3dTo2dResult {
  assertCutRgbaBuffer(input.sourceRgba);
  const profile = SUBJECT_PROFILES[input.subjectKind];
  if (!profile) {
    throw new RangeError(`지원하지 않는 평면화 대상 유형이에요: ${String(input.subjectKind)}`);
  }

  const { width, height, data } = input.sourceRgba;
  const bandCount = resolveBandCount(input.bandCount, profile.defaultBands);
  const rawThreshold = input.lineThreshold ?? profile.defaultLineThreshold;
  const lineThreshold = Math.max(8, Math.min(255, Number.isFinite(rawThreshold) ? rawThreshold : profile.defaultLineThreshold));
  const inkRgb = parseHexRgb(input.inkColor ?? DEFAULT_CUT_INK_HEX, { r: 30, g: 28, b: 36 });
  const source: CutLayerSourceMeta = input.sourceMeta ? { ...input.sourceMeta } : { isServerAi: false };
  const folder = input.subjectKind === "background-scene"
    ? CUT_PSD_FOLDERS.backgroundCrowd
    : CUT_PSD_FOLDERS.characterColor;

  const total = width * height;
  const lumGrid = new Float32Array(total);
  const alphaGrid = new Float32Array(total);
  for (let p = 0, i = 0; p < total; p += 1, i += 4) {
    lumGrid[p] = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    alphaGrid[p] = data[i + 3]!;
  }

  const { centers, minLum, maxLum } = computeLuminanceCenters(lumGrid, data, bandCount);
  const spread = maxLum - minLum;
  const shadowCutoff = spread > 28 ? minLum + spread * 0.4 : 108;
  const highlightCutoff = spread > 28 ? minLum + spread * 0.78 : 204;

  const baseBuf = createCutRgbaBuffer(width, height);
  const shadowBuf = createCutRgbaBuffer(width, height);
  const highlightBuf = createCutRgbaBuffer(width, height);
  const lineBuf = createCutRgbaBuffer(width, height);
  let edgePixelCount = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      const i = p * 4;
      const a = data[i + 3]!;
      const lum = lumGrid[p]!;

      if (a > 12) {
        const bandLum = nearestCenter(lum, centers);
        const flatRgb = quantizeToBand(data[i]!, data[i + 1]!, data[i + 2]!, lum, bandLum);
        baseBuf.data[i] = flatRgb.r;
        baseBuf.data[i + 1] = flatRgb.g;
        baseBuf.data[i + 2] = flatRgb.b;
        baseBuf.data[i + 3] = a;

        if (lum < shadowCutoff) {
          const depth = clamp01((shadowCutoff - lum) / Math.max(1, shadowCutoff - minLum));
          shadowBuf.data[i] = profile.shadowTint.r;
          shadowBuf.data[i + 1] = profile.shadowTint.g;
          shadowBuf.data[i + 2] = profile.shadowTint.b;
          shadowBuf.data[i + 3] = clampByte((0.42 + depth * 0.42) * a);
        } else if (lum >= highlightCutoff) {
          const lift = clamp01((lum - highlightCutoff) / Math.max(1, maxLum - highlightCutoff));
          highlightBuf.data[i] = profile.highlightTint.r;
          highlightBuf.data[i + 1] = profile.highlightTint.g;
          highlightBuf.data[i + 2] = profile.highlightTint.b;
          highlightBuf.data[i + 3] = clampByte((0.36 + lift * 0.52) * a);
        }
      }

      const lumEdge = sobelAt(lumGrid, width, height, x, y);
      const alphaEdge = sobelAt(alphaGrid, width, height, x, y) * 1.25;
      const edgeMag = Math.max(lumEdge, alphaEdge);
      if (edgeMag >= lineThreshold && (a > 12 || alphaEdge >= lineThreshold)) {
        const edgeAlpha = clamp01(0.48 + (edgeMag - lineThreshold) / Math.max(1, 220 - lineThreshold));
        lineBuf.data[i] = inkRgb.r;
        lineBuf.data[i + 1] = inkRgb.g;
        lineBuf.data[i + 2] = inkRgb.b;
        lineBuf.data[i + 3] = clampByte(edgeAlpha * 255);
        edgePixelCount += 1;
      }
    }
  }

  const baseId = `cut-flatten-${input.subjectKind}`;
  const baseColorLayer: CutProductionLayer = {
    id: `${baseId}-base`,
    name: `${profile.labelKo} 밑색`,
    role: "base-color",
    folder,
    rgba: baseBuf,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { ...source },
  };
  const celShadowLayer: CutProductionLayer = {
    id: `${baseId}-shadow`,
    name: `${profile.labelKo} 셀 명암`,
    role: "cel-shadow",
    folder,
    rgba: shadowBuf,
    blendMode: "multiply",
    opacity: 0.9,
    clipBelow: true,
    visible: true,
    source: { ...source },
  };
  const highlightLayer: CutProductionLayer = {
    id: `${baseId}-highlight`,
    name: `${profile.labelKo} 하이라이트`,
    role: "highlight",
    folder,
    rgba: highlightBuf,
    blendMode: "screen",
    opacity: 0.85,
    clipBelow: true,
    visible: true,
    source: { ...source },
  };
  const lineartLayer: CutProductionLayer = {
    id: `${baseId}-lineart`,
    name: `${profile.labelKo} 선화`,
    role: "lineart",
    folder,
    rgba: lineBuf,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { ...source },
  };

  return {
    baseColorLayer,
    celShadowLayer,
    highlightLayer,
    lineartLayer,
    edgePixelCount,
    summaryKo: `${profile.labelKo} 3D 렌더를 ${bandCount}단계 셀 밑색·명암·하이라이트·윤곽선(${edgePixelCount}px) 4층 2D 레이어로 평면화했어요.`,
  };
}
