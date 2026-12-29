import { convertBlueSketchToInkSource } from "./cut-foreground-fx-and-batch";
import { extractLocalCutLineart } from "./cut-lineart-extractor";
import {
  assertCutDimensions,
  assertCutRgbaBuffer,
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  type CutProductionLayer,
  type CutRgbaBuffer,
} from "./cut-production-types";

export interface CutNormalizedRegion { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; }
export interface CutPixelBounds { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; }
export interface CutCleanInkRegionOptions { readonly lineWidth?: number; readonly detail?: number; readonly inkColor?: string; }
export interface CutCleanInkRegionResult { readonly rgba: CutRgbaBuffer; readonly cleanedPixelCount: number; readonly pixelBounds: CutPixelBounds; }
export type CutStampKind = "korean-crowd" | "cafe-props" | "street-props" | "school-props";
export interface CutAvoidRect { readonly x: number; readonly y: number; readonly w: number; readonly h: number; }
export interface CutBackgroundStampLayer extends CutProductionLayer { readonly role: "background"; readonly aiProvenance: undefined; }
export interface CutStampRegionInput {
  readonly width: number;
  readonly height: number;
  readonly region: CutNormalizedRegion;
  readonly kind: CutStampKind;
  readonly horizonYRatio: number;
  readonly avoidBoxes?: readonly CutAvoidRect[];
  readonly seed?: number;
}
export interface CutStampRegionResult {
  readonly layer: CutBackgroundStampLayer;
  readonly placedCount: number;
  readonly skippedByCollisionCount: number;
}
interface RgbColor { readonly r: number; readonly g: number; readonly b: number; }

export const CUT_STAMP_KIND_LABELS: Readonly<Record<CutStampKind, string>> = Object.freeze({
  "korean-crowd": "한국형 군중 실루엣",
  "cafe-props": "카페 소품 스탬프",
  "street-props": "거리 소품 스탬프",
  "school-props": "학교 소품 스탬프",
});

/** 0..1 정규화 사각 영역을 클램프하고 좌표 순서를 정렬한다. */
export function normalizeCutRegion(region: CutNormalizedRegion): CutNormalizedRegion {
  const ax = clamp01(region.x0);
  const bx = clamp01(region.x1);
  const ay = clamp01(region.y0);
  const by = clamp01(region.y1);
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}

function resolveRegionPixelBounds(width: number, height: number, region: CutNormalizedRegion): CutPixelBounds | null {
  const norm = normalizeCutRegion(region);
  if (norm.x1 <= norm.x0 || norm.y1 <= norm.y0) return null;
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(norm.x0 * width)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(norm.y0 * height)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(norm.x1 * width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(norm.y1 * height)));
  return { x0, y0, x1, y1 };
}

function seededPrng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * 지정 영역 내부 픽셀만 블루라인 정리 + 선화 추출로 교체한다.
 * 입력 버퍼는 변경하지 않으며 영역 바깥 픽셀은 바이트 단위로 그대로 보존한다.
 */
export function cleanInkInRegion(
  source: CutRgbaBuffer,
  region: CutNormalizedRegion,
  options?: CutCleanInkRegionOptions,
): CutCleanInkRegionResult {
  assertCutRgbaBuffer(source);
  const out = createCutRgbaBuffer(source.width, source.height);
  out.data.set(source.data);

  const bounds = resolveRegionPixelBounds(source.width, source.height, region);
  if (!bounds) {
    const ax = Math.max(0, Math.min(source.width, Math.round(clamp01(region.x0) * source.width)));
    const ay = Math.max(0, Math.min(source.height, Math.round(clamp01(region.y0) * source.height)));
    return { rgba: out, cleanedPixelCount: 0, pixelBounds: { x0: ax, y0: ay, x1: ax, y1: ay } };
  }

  const subW = bounds.x1 - bounds.x0;
  const subH = bounds.y1 - bounds.y0;
  const sub = createCutRgbaBuffer(subW, subH);
  for (let y = 0; y < subH; y += 1) {
    const srcStart = ((bounds.y0 + y) * source.width + bounds.x0) * 4;
    const dstStart = y * subW * 4;
    for (let i = 0; i < subW * 4; i += 4) {
      const r = source.data[srcStart + i]!;
      const g = source.data[srcStart + i + 1]!;
      const b = source.data[srcStart + i + 2]!;
      const a = source.data[srcStart + i + 3]!;
      // 불투명 흰 배경이 먹색 면으로 바뀌지 않도록 순백 종이 픽셀만 투명화한다.
      if (a >= 240 && r >= 242 && g >= 242 && b >= 242) continue;
      sub.data[dstStart + i] = r;
      sub.data[dstStart + i + 1] = g;
      sub.data[dstStart + i + 2] = b;
      sub.data[dstStart + i + 3] = a;
    }
  }

  let visibleCount = 0;
  let blueOnlyCount = 0;
  for (let i = 0; i < sub.data.length; i += 4) {
    if (sub.data[i + 3]! <= 12) continue;
    visibleCount += 1;
    if (sub.data[i + 2]! - Math.max(sub.data[i]!, sub.data[i + 1]!) > 30) blueOnlyCount += 1;
  }
  const hasMixedInk = visibleCount > 0 && blueOnlyCount / visibleCount < 0.85;
  const lineSource = hasMixedInk ? sub : convertBlueSketchToInkSource(sub);
  const extracted = extractLocalCutLineart(lineSource, {
    lineWidth: options?.lineWidth,
    detail: options?.detail,
    inkColor: options?.inkColor,
  });

  let cleanedPixelCount = 0;
  for (let y = 0; y < subH; y += 1) {
    const srcRow = y * subW * 4;
    const dstRow = ((bounds.y0 + y) * source.width + bounds.x0) * 4;
    for (let x = 0; x < subW * 4; x += 4) {
      const nr = extracted.layer.rgba.data[srcRow + x]!;
      const ng = extracted.layer.rgba.data[srcRow + x + 1]!;
      const nb = extracted.layer.rgba.data[srcRow + x + 2]!;
      const na = extracted.layer.rgba.data[srcRow + x + 3]!;
      if (
        out.data[dstRow + x] !== nr
        || out.data[dstRow + x + 1] !== ng
        || out.data[dstRow + x + 2] !== nb
        || out.data[dstRow + x + 3] !== na
      ) cleanedPixelCount += 1;
      out.data[dstRow + x] = nr;
      out.data[dstRow + x + 1] = ng;
      out.data[dstRow + x + 2] = nb;
      out.data[dstRow + x + 3] = na;
    }
  }
  return { rgba: out, cleanedPixelCount, pixelBounds: bounds };
}

function rectsOverlap(a: CutAvoidRect, b: CutAvoidRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function blendClippedPx(buf: CutRgbaBuffer, clip: CutPixelBounds, x: number, y: number, color: RgbColor, alpha: number): void {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < clip.x0 || px >= clip.x1 || py < clip.y0 || py >= clip.y1) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const idx = (py * buf.width + px) * 4;
  const dstA = buf.data[idx + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf.data[idx] = Math.round((color.r * srcA + buf.data[idx]! * dstA * (1 - srcA)) / outA);
  buf.data[idx + 1] = Math.round((color.g * srcA + buf.data[idx + 1]! * dstA * (1 - srcA)) / outA);
  buf.data[idx + 2] = Math.round((color.b * srcA + buf.data[idx + 2]! * dstA * (1 - srcA)) / outA);
  buf.data[idx + 3] = Math.round(outA * 255);
}

function fillRect(buf: CutRgbaBuffer, clip: CutPixelBounds, x: number, y: number, w: number, h: number, color: RgbColor, alpha = 1): void {
  const sx = Math.max(clip.x0, Math.floor(x));
  const ex = Math.min(clip.x1, Math.ceil(x + w));
  const sy = Math.max(clip.y0, Math.floor(y));
  const ey = Math.min(clip.y1, Math.ceil(y + h));
  for (let py = sy; py < ey; py += 1) {
    for (let px = sx; px < ex; px += 1) blendClippedPx(buf, clip, px, py, color, alpha);
  }
}

function fillEllipse(buf: CutRgbaBuffer, clip: CutPixelBounds, cx: number, cy: number, rx: number, ry: number, color: RgbColor, alpha = 1): void {
  const safeRx = Math.max(0.75, rx);
  const safeRy = Math.max(0.75, ry);
  const sx = Math.max(clip.x0, Math.floor(cx - safeRx));
  const ex = Math.min(clip.x1, Math.ceil(cx + safeRx));
  const sy = Math.max(clip.y0, Math.floor(cy - safeRy));
  const ey = Math.min(clip.y1, Math.ceil(cy + safeRy));
  for (let py = sy; py < ey; py += 1) {
    for (let px = sx; px < ex; px += 1) {
      const dx = (px - cx) / safeRx;
      const dy = (py - cy) / safeRy;
      if (dx * dx + dy * dy <= 1) blendClippedPx(buf, clip, px, py, color, alpha);
    }
  }
}

function mixRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = clamp01(t);
  return { r: Math.round(a.r + (b.r - a.r) * k), g: Math.round(a.g + (b.g - a.g) * k), b: Math.round(a.b + (b.b - a.b) * k) };
}

function computeStampSize(kind: CutStampKind, depthScale: number, baseUnit: number): { readonly w: number; readonly h: number } {
  if (kind === "korean-crowd") return { w: Math.max(6, Math.round(baseUnit * 0.42 * depthScale)), h: Math.max(12, Math.round(baseUnit * 1.15 * depthScale)) };
  if (kind === "cafe-props") return { w: Math.max(8, Math.round(baseUnit * 0.72 * depthScale)), h: Math.max(8, Math.round(baseUnit * 0.62 * depthScale)) };
  if (kind === "street-props") return { w: Math.max(6, Math.round(baseUnit * 0.48 * depthScale)), h: Math.max(12, Math.round(baseUnit * 1.05 * depthScale)) };
  return { w: Math.max(8, Math.round(baseUnit * 0.74 * depthScale)), h: Math.max(8, Math.round(baseUnit * 0.58 * depthScale)) };
}

function drawStampShape(buf: CutRgbaBuffer, clip: CutPixelBounds, kind: CutStampKind, box: CutAvoidRect, depthT: number, variant: number): void {
  const { x, y, w, h } = box;
  const cx = x + w * 0.5;
  if (kind === "korean-crowd") {
    const shade = mixRgb({ r: 108, g: 118, b: 138 }, { r: 34, g: 38, b: 52 }, depthT);
    const coat = variant % 2 === 0 ? shade : mixRgb(shade, { r: 78, g: 70, b: 84 }, 0.35);
    const alpha = 0.76 + clamp01(depthT) * 0.2;
    fillEllipse(buf, clip, cx, y + h * 0.14, w * 0.24, h * 0.12, coat, alpha);
    fillRect(buf, clip, cx - w * 0.08, y + h * 0.24, w * 0.16, h * 0.07, shade, alpha);
    fillEllipse(buf, clip, cx, y + h * 0.46, w * 0.44, h * 0.22, coat, alpha);
    fillRect(buf, clip, cx - w * 0.36, y + h * 0.36, w * 0.72, h * 0.32, coat, alpha);
    fillRect(buf, clip, cx - w * 0.26, y + h * 0.66, w * 0.2, h * 0.34, shade, alpha);
    fillRect(buf, clip, cx + w * 0.06, y + h * 0.66, w * 0.2, h * 0.34, shade, alpha);
    return;
  }
  if (kind === "cafe-props") {
    const wood = mixRgb({ r: 162, g: 132, b: 112 }, { r: 104, g: 70, b: 52 }, depthT);
    const metal = { r: 58, g: 52, b: 50 };
    fillEllipse(buf, clip, cx, y + h * 0.34, w * 0.46, h * 0.14, wood, 0.94);
    fillRect(buf, clip, cx - w * 0.07, y + h * 0.38, w * 0.14, h * 0.48, metal, 0.92);
    fillEllipse(buf, clip, cx, y + h * 0.88, w * 0.3, h * 0.08, metal, 0.92);
    fillRect(buf, clip, cx + w * 0.08, y + h * 0.18, w * 0.18, h * 0.14, { r: 244, g: 236, b: 224 }, 0.96);
    fillRect(buf, clip, x + w * 0.05, y + h * 0.46, w * 0.16, h * 0.44, wood, 0.86);
    return;
  }
  if (kind === "street-props") {
    const pole = mixRgb({ r: 96, g: 106, b: 122 }, { r: 44, g: 50, b: 62 }, depthT);
    if (variant % 2 === 0) {
      fillRect(buf, clip, cx - w * 0.09, y + h * 0.12, w * 0.18, h * 0.84, pole, 0.94);
      fillRect(buf, clip, cx - w * 0.34, y + h * 0.08, w * 0.68, h * 0.12, pole, 0.94);
      fillEllipse(buf, clip, cx, y + h * 0.2, w * 0.26, h * 0.08, { r: 248, g: 218, b: 142 }, 0.9);
      fillRect(buf, clip, cx - w * 0.28, y + h * 0.9, w * 0.56, h * 0.1, pole, 0.92);
    } else {
      fillRect(buf, clip, x + w * 0.08, y + h * 0.56, w * 0.84, h * 0.16, pole, 0.92);
      fillRect(buf, clip, x + w * 0.14, y + h * 0.72, w * 0.14, h * 0.26, pole, 0.9);
      fillRect(buf, clip, x + w * 0.72, y + h * 0.72, w * 0.14, h * 0.26, pole, 0.9);
    }
    return;
  }
  const deskTop = mixRgb({ r: 196, g: 164, b: 128 }, { r: 152, g: 112, b: 78 }, depthT);
  const frame = { r: 78, g: 88, b: 102 };
  fillRect(buf, clip, x + w * 0.04, y + h * 0.28, w * 0.92, h * 0.18, deskTop, 0.95);
  fillRect(buf, clip, x + w * 0.1, y + h * 0.46, w * 0.1, h * 0.48, frame, 0.92);
  fillRect(buf, clip, x + w * 0.8, y + h * 0.46, w * 0.1, h * 0.48, frame, 0.92);
  fillRect(buf, clip, x + w * 0.24, y + h * 0.48, w * 0.52, h * 0.14, frame, 0.72);
  fillRect(buf, clip, x + w * 0.22, y + h * 0.16, w * 0.28, h * 0.12, { r: 232, g: 238, b: 246 }, 0.94);
}

/**
 * 드래그 영역 안에 소실선 기준 원근 크기를 자동 조절해 군중 또는 소품을 스탬핑한다.
 * `avoidBoxes`(말풍선/얼굴)와 겹치는 후보는 배치하지 않고 건너뛴 횟수를 기록한다.
 */
export function stampCrowdOrPropsInRegion(input: CutStampRegionInput): CutStampRegionResult {
  assertCutDimensions(input.width, input.height);
  const buf = createCutRgbaBuffer(input.width, input.height);
  const bounds = resolveRegionPixelBounds(input.width, input.height, input.region);
  const layer: CutBackgroundStampLayer = {
    id: `cut-stamp-${input.kind}`,
    name: CUT_STAMP_KIND_LABELS[input.kind],
    role: "background",
    folder: CUT_PSD_FOLDERS.backgroundCrowd,
    rgba: buf,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
    aiProvenance: undefined,
  };
  if (!bounds) return { layer, placedCount: 0, skippedByCollisionCount: 0 };

  const horizonRatio = Number.isFinite(input.horizonYRatio) ? Math.max(0.08, Math.min(0.92, input.horizonYRatio)) : 0.45;
  const horizonY = horizonRatio * input.height;
  const regionW = bounds.x1 - bounds.x0;
  const regionH = bounds.y1 - bounds.y0;
  const rng = seededPrng(input.seed ?? 2026);
  const avoidBoxes = input.avoidBoxes ?? [];
  const baseUnit = Math.max(18, Math.min(input.width, input.height) * 0.28);

  const cols = Math.max(2, Math.min(5, Math.round(regionW / Math.max(24, baseUnit * 0.95))));
  const rows = Math.max(1, Math.min(3, Math.round(regionH / Math.max(28, baseUnit * 1.15))));
  const candidates: Array<{ readonly footX: number; readonly footY: number; readonly variant: number }> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      candidates.push({
        footX: bounds.x0 + ((col + 0.25 + rng() * 0.5) / cols) * regionW,
        footY: bounds.y0 + ((row + 0.45 + rng() * 0.48) / rows) * regionH,
        variant: row * cols + col,
      });
    }
  }
  candidates.sort((a, b) => a.footY - b.footY);

  let placedCount = 0;
  let skippedByCollisionCount = 0;
  for (const cand of candidates) {
    const rawDepth = (cand.footY - horizonY) / Math.max(input.height * 0.5, 1);
    const depthScale = Math.max(0.32, Math.min(1.45, 0.45 + rawDepth * 0.85));
    const size = computeStampSize(input.kind, depthScale, baseUnit);
    const box: CutAvoidRect = { x: Math.round(cand.footX - size.w * 0.5), y: Math.round(cand.footY - size.h), w: size.w, h: size.h };
    if (avoidBoxes.some((avoid) => rectsOverlap(box, avoid))) {
      skippedByCollisionCount += 1;
      continue;
    }
    drawStampShape(buf, bounds, input.kind, box, clamp01((depthScale - 0.32) / 1.13), cand.variant);
    placedCount += 1;
  }

  return { layer, placedCount, skippedByCollisionCount };
}
