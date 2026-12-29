import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb,
  type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutWindPresetId = "breeze" | "gale-left" | "gale-right" | "updraft-jump" | "indoor-calm";

export const CUT_WIND_PRESET_IDS: readonly CutWindPresetId[] = Object.freeze([
  "breeze", "gale-left", "gale-right", "updraft-jump", "indoor-calm",
]);

export const CUT_WIND_PRESET_LABELS: Readonly<Record<CutWindPresetId, string>> = Object.freeze({
  breeze: "산들바람",
  "gale-left": "강한 좌측풍",
  "gale-right": "강한 우측풍",
  "updraft-jump": "상승 도약풍",
  "indoor-calm": "실내 정적",
});

export type CutClothFoldStyle = "tension-pull" | "zigzag-sleeve" | "flowing-cloak" | "pleated-skirt";

export const CUT_CLOTH_FOLD_STYLES: readonly CutClothFoldStyle[] = Object.freeze([
  "tension-pull", "zigzag-sleeve", "flowing-cloak", "pleated-skirt",
]);

export const CUT_CLOTH_FOLD_LABELS: Readonly<Record<CutClothFoldStyle, string>> = Object.freeze({
  "tension-pull": "당김 주름",
  "zigzag-sleeve": "지그재그 소매 주름",
  "flowing-cloak": "휘날리는 망토",
  "pleated-skirt": "플리츠 치마 주름",
});

interface Point2 {
  readonly x: number;
  readonly y: number;
}

const WIND_BASE_VECTORS: Readonly<Record<CutWindPresetId, Point2>> = Object.freeze({
  breeze: { x: 0.55, y: 0.14 },
  "gale-left": { x: -1.15, y: 0.08 },
  "gale-right": { x: 1.15, y: 0.08 },
  "updraft-jump": { x: 0.18, y: -1.05 },
  "indoor-calm": { x: 0.08, y: 0.24 },
});

const DEFAULT_INK_RGB: CutRgb = { r: 30, g: 28, b: 36 };
const DEFAULT_SHADOW_RGB: CutRgb = { r: 58, g: 70, b: 108 };
const LCG_MULT = 0x19660d;
const LCG_INC = 0x3c6ef35f;
const UINT32_SPAN = 2 ** 32;

function seededRandom(seed: number): () => number {
  let state = (Math.floor(seed) >>> 0) || 1;
  return () => {
    state = (Math.imul(state, LCG_MULT) + LCG_INC) >>> 0;
    return state / UINT32_SPAN;
  };
}

function blendPixel(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const i = (y * buf.width + x) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const inv = dstA * (1 - srcA);
  buf.data[i] = Math.round((rgb.r * srcA + buf.data[i]! * inv) / outA);
  buf.data[i + 1] = Math.round((rgb.g * srcA + buf.data[i + 1]! * inv) / outA);
  buf.data[i + 2] = Math.round((rgb.b * srcA + buf.data[i + 2]! * inv) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

function drawSegment(
  buf: CutRgbaBuffer, a: Point2, b: Point2, thickness: number, rgb: CutRgb, alpha: number,
): void {
  const half = Math.max(0.55, thickness * 0.5);
  const pad = Math.ceil(half + 1);
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad));
  const maxX = Math.min(buf.width - 1, Math.ceil(Math.max(a.x, b.x) + pad));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
  const maxY = Math.min(buf.height - 1, Math.ceil(Math.max(a.y, b.y) + pad));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const t = lenSq > 0 ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / lenSq) : 0;
      const dist = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (dist <= half + 0.85) blendPixel(buf, x, y, rgb, alpha * clamp01((half + 0.85 - dist) / 1.05));
    }
  }
}

function sampleCubic(p0: Point2, p1: Point2, p2: Point2, p3: Point2, steps: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

function drawTaperedPath(
  buf: CutRgbaBuffer, pts: readonly Point2[], baseWidth: number, rgb: CutRgb, alpha: number, taperTail = true,
): void {
  const last = Math.max(1, pts.length - 1);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const t = i / last;
    const factor = taperTail ? 1 - t * 0.72 : 0.75 + Math.sin(t * Math.PI) * 0.35;
    drawSegment(buf, pts[i]!, pts[i + 1]!, baseWidth * factor, rgb, alpha * (1 - t * 0.14));
  }
}

function drawShadowBand(
  buf: CutRgbaBuffer, pts: readonly Point2[], offX: number, offY: number, bandW: number, rgb: CutRgb, alpha: number,
): void {
  const last = Math.max(1, pts.length - 1);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const taper = 0.55 + Math.sin((i / last) * Math.PI) * 0.65;
    const a: Point2 = { x: pts[i]!.x + offX * taper, y: pts[i]!.y + offY * taper };
    const b: Point2 = { x: pts[i + 1]!.x + offX * taper, y: pts[i + 1]!.y + offY * taper };
    drawSegment(buf, a, b, bandW * taper, rgb, alpha);
  }
}

function renderHairStrands(
  lineBuf: CutRgbaBuffer, shadowBuf: CutRgbaBuffer, wind: Point2,
  preset: CutWindPresetId, inkRgb: CutRgb, shadowRgb: CutRgb, rand: () => number,
): number {
  const { width: w, height: h } = lineBuf;
  const cx = w * 0.5;
  const crownY = h * 0.12;
  const headR = Math.min(w, h) * 0.13;
  const baseW = Math.max(1, Math.min(4, Math.min(w, h) * 0.009));
  const strandCount = preset === "gale-left" || preset === "gale-right"
    ? 16
    : preset === "updraft-jump"
      ? 14
      : preset === "breeze" ? 12 : 9;
  const shOffX = wind.x * headR * 0.08 + baseW * 1.1;
  const shOffY = Math.max(1, baseW * 1.2 + wind.y * headR * 0.06);

  for (let i = 0; i < strandCount; i += 1) {
    const u = strandCount > 1 ? i / (strandCount - 1) : 0.5;
    const span = (u - 0.5) * 2;
    const sx = cx + span * headR * 0.92;
    const sy = crownY + Math.abs(span) * headR * 0.52;
    const len = headR * (1.7 + rand() * 1.35);
    const flutter = (rand() - 0.5) * headR * 0.55;
    const grav = preset === "updraft-jump" ? -0.35 : 0.72;
    const pts = sampleCubic(
      { x: sx, y: sy },
      { x: sx + wind.x * len * 0.38 + span * headR * 0.18, y: sy + len * 0.28 * grav + wind.y * len * 0.25 + flutter * 0.3 },
      { x: sx + wind.x * len * 0.78 - flutter * 0.55, y: sy + len * 0.64 * grav + wind.y * len * 0.52 + flutter * 0.4 },
      { x: sx + wind.x * len * 1.15 + flutter * 0.35, y: sy + len * 0.9 * grav + wind.y * len * 0.74 },
      18,
    );
    drawShadowBand(shadowBuf, pts, shOffX, shOffY, baseW * 1.65, shadowRgb, 0.42);
    drawTaperedPath(lineBuf, pts, baseW * (0.85 + (1 - Math.abs(span)) * 0.28), inkRgb, 0.95);
  }
  return strandCount;
}

function renderClothFolds(
  lineBuf: CutRgbaBuffer, shadowBuf: CutRgbaBuffer, wind: Point2,
  style: CutClothFoldStyle, inkRgb: CutRgb, shadowRgb: CutRgb, rand: () => number,
): number {
  const { width: w, height: h } = lineBuf;
  const cx = w * 0.5;
  const baseW = Math.max(1, Math.min(4.2, Math.min(w, h) * 0.0095));
  const shX = baseW * 1.45 + wind.x * w * 0.008;
  const shY = baseW * 1.35 + Math.max(0, wind.y) * h * 0.006;

  if (style === "tension-pull") {
    const anchors = [0.38, 0.44, 0.51, 0.58, 0.64, 0.71, 0.77];
    for (let i = 0; i < anchors.length; i += 1) {
      const y = h * anchors[i]!;
      const halfSpan = w * (0.14 + (i % 3) * 0.035);
      const lift = (rand() - 0.5) * h * 0.018;
      const pts = sampleCubic(
        { x: cx - halfSpan, y: y + lift },
        { x: cx - halfSpan * 0.35 + wind.x * w * 0.04, y: y + h * 0.03 + wind.y * h * 0.015 },
        { x: cx + halfSpan * 0.35 + wind.x * w * 0.06, y: y - h * 0.012 + wind.y * h * 0.025 },
        { x: cx + halfSpan + wind.x * w * 0.03, y: y - lift },
        14,
      );
      drawShadowBand(shadowBuf, pts, shX, shY, baseW * 2.1, shadowRgb, 0.44);
      drawTaperedPath(lineBuf, pts, baseW, inkRgb, 0.92, false);
    }
    return anchors.length;
  }

  if (style === "zigzag-sleeve") {
    let count = 0;
    for (const side of [-1, 1] as const) {
      const shoulderX = cx + side * w * 0.14;
      for (let k = 0; k < 4; k += 1) {
        const y0 = h * (0.43 + k * 0.062);
        const drift = wind.x * w * (0.04 + k * 0.015);
        const zig = k % 2 === 0 ? side * w * 0.065 : -side * w * 0.045;
        const p0: Point2 = { x: shoulderX + side * w * 0.03 * k * 0.4, y: y0 };
        const pts: Point2[] = [
          p0,
          { x: p0.x + zig + drift * 0.5, y: y0 + h * 0.018 },
          { x: p0.x - zig * 0.65 + drift, y: y0 + h * 0.04 + wind.y * h * 0.012 },
        ];
        drawShadowBand(shadowBuf, pts, shX * 0.9, shY, baseW * 2, shadowRgb, 0.46);
        drawTaperedPath(lineBuf, pts, baseW * 0.95, inkRgb, 0.94, true);
        count += 1;
      }
    }
    return count;
  }

  if (style === "flowing-cloak") {
    const count = 9;
    const collarY = h * 0.36;
    const rise = Math.min(0, wind.y) * h * 0.18 + Math.max(0, wind.y) * h * 0.08;
    for (let i = 0; i < count; i += 1) {
      const u = i / (count - 1);
      const sx = cx + (u - 0.5) * w * 0.28;
      const sway = (0.5 + u * 0.5) * wind.x * w * 0.34;
      const ripple = Math.sin(u * Math.PI * 3 + rand() * 0.8) * w * 0.04;
      const pts = sampleCubic(
        { x: sx, y: collarY },
        { x: sx + sway * 0.35 + ripple * 0.4, y: h * 0.54 + rise * 0.3 },
        { x: sx + sway * 0.78 - ripple * 0.6, y: h * 0.72 + rise * 0.7 },
        { x: sx + sway + ripple, y: h * 0.88 + rise },
        18,
      );
      drawShadowBand(shadowBuf, pts, shX * 1.1, shY * 1.1, baseW * 2.4, shadowRgb, 0.48);
      drawTaperedPath(lineBuf, pts, baseW * 1.08, inkRgb, 0.95, true);
    }
    return count;
  }

  const pleats = 8;
  const bellLift = Math.min(0, wind.y) * h * 0.12;
  for (let i = 0; i < pleats; i += 1) {
    const u = i / (pleats - 1);
    const topX = cx + (u - 0.5) * w * 0.26;
    const spread = (u - 0.5) * w * (0.48 + Math.abs(wind.y) * 0.12);
    const blowX = wind.x * w * (0.14 + u * 0.08);
    const pts = sampleCubic(
      { x: topX, y: h * 0.55 },
      { x: topX + spread * 0.32 + blowX * 0.28, y: h * 0.66 + bellLift * 0.3 },
      { x: topX + spread * 0.68 + blowX * 0.66, y: h * 0.77 + bellLift * 0.7 },
      { x: topX + spread + blowX, y: h * 0.86 + bellLift },
      14,
    );
    if (i % 2 === 0) drawShadowBand(shadowBuf, pts, shX * 1.15, shY * 0.7, baseW * 2.8, shadowRgb, 0.45);
    drawTaperedPath(lineBuf, pts, baseW, inkRgb, 0.94, false);
  }
  return pleats;
}

/** 바람 벡터를 따라 휘날리는 머리카락 가닥·의상 주름 선화와 방향성 셀 음영 레이어를 생성한다. */
export function generateHairAndClothWindLayers(input: {
  readonly width: number;
  readonly height: number;
  readonly windPreset: CutWindPresetId;
  readonly foldStyle: CutClothFoldStyle;
  readonly strength?: number;
  readonly inkColor?: string;
  readonly shadowColor?: string;
  readonly seed?: number;
}): {
  readonly lineartLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly celShadowLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly windVector: { readonly x: number; readonly y: number };
  readonly strandCount: number;
  readonly foldCount: number;
  readonly summaryKo: string;
} {
  assertCutDimensions(input.width, input.height);
  const strength = input.strength !== undefined && Number.isFinite(input.strength)
    ? Math.max(0, Math.min(2, input.strength))
    : 1;
  const baseVec = WIND_BASE_VECTORS[input.windPreset];
  const windVector = {
    x: Math.round(baseVec.x * strength * 1000) / 1000,
    y: Math.round(baseVec.y * strength * 1000) / 1000,
  };
  const inkRgb = parseHexRgb(input.inkColor, DEFAULT_INK_RGB);
  const shadowRgb = parseHexRgb(input.shadowColor, DEFAULT_SHADOW_RGB);
  const rand = seededRandom(input.seed ?? 42);
  const lineBuf = createCutRgbaBuffer(input.width, input.height);
  const shadowBuf = createCutRgbaBuffer(input.width, input.height);
  const strandCount = renderHairStrands(lineBuf, shadowBuf, windVector, input.windPreset, inkRgb, shadowRgb, rand);
  const foldCount = renderClothFolds(lineBuf, shadowBuf, windVector, input.foldStyle, inkRgb, shadowRgb, rand);
  const windLabel = CUT_WIND_PRESET_LABELS[input.windPreset];
  const foldLabel = CUT_CLOTH_FOLD_LABELS[input.foldStyle];

  return {
    lineartLayer: {
      id: `cut-wind-lineart-${input.windPreset}-${input.foldStyle}`,
      name: `바람 머리카락·주름 선화 (${windLabel})`,
      role: "lineart",
      folder: CUT_PSD_FOLDERS.characterColor,
      rgba: lineBuf,
      blendMode: "normal",
      opacity: 1,
      clipBelow: false,
      visible: true,
      source: { isServerAi: false },
      aiProvenance: undefined,
    },
    celShadowLayer: {
      id: `cut-wind-shadow-${input.windPreset}-${input.foldStyle}`,
      name: `바람 방향 셀 음영 (${foldLabel})`,
      role: "cel-shadow",
      folder: CUT_PSD_FOLDERS.characterColor,
      rgba: shadowBuf,
      blendMode: "multiply",
      opacity: 0.65,
      clipBelow: true,
      visible: true,
      source: { isServerAi: false },
      aiProvenance: undefined,
    },
    windVector,
    strandCount,
    foldCount,
    summaryKo: `${windLabel} 바람과 ${foldLabel} 기준으로 머리카락 ${strandCount}가닥과 의상 주름 ${foldCount}개를 생성했어요.`,
  };
}
