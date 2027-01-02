import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import { CUT_LIGHTING_PROFILES } from "./cut-layered-coloring-engine";
import type { CutForegroundFxStyle } from "./cut-foreground-fx-and-batch";
import {
  assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, parseHexRgb,
  type CutBlendMode, type CutLightingMood, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutGenreFxId = "hunter-magic-aura" | "rofan-jewel-bokeh" | "wuxia-ink-slash" | "thriller-ink-fracture" | "impact-flash-frame";
export type CutTimeOfDayId = "morning" | "sunset" | "rainy-night" | "flashback";
export type CutRedPinSeverity = "critical" | "warn";
export type CutRedPinFixKind = "nudge-bubble-inside-frame" | "trim-bubble-density" | "expand-vertical-gutter" | "apply-killer-cut-fx" | "align-palette-tone";

export interface CutAvoidBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number; }
export interface CutGenreFxPreset {
  readonly id: CutGenreFxId; readonly labelKo: string; readonly descriptionKo: string;
  readonly glowHex: string; readonly secondaryHex: string; readonly defaultSfxText: string;
  readonly sfxPresetId: string; readonly defaultWindDeg: number;
  readonly blendMode: Exclude<CutBlendMode, "normal">; readonly opacity: number;
  readonly baseFxStyle: CutForegroundFxStyle; readonly linkedMood: CutLightingMood; readonly keywords: readonly string[];
}
export interface CutGenreVfxLayer extends CutProductionLayer {
  readonly presetId: CutGenreFxId; readonly glowHex: string; readonly windDeg: number; readonly aiProvenance: undefined;
}
export interface GenerateGenreVfxOptions {
  readonly seed?: number; readonly intensity?: number; readonly windDeg?: number;
  readonly vanishingXRatio?: number; readonly vanishingYRatio?: number;
  readonly avoidBoxes?: readonly CutAvoidBox[]; readonly avoidBoxSpace?: "pixel" | "ratio"; readonly avoidFeatherPx?: number;
}
export interface BakeEmissiveBounceInput {
  readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer; readonly highlightLayer: CutProductionLayer;
  readonly presetId?: CutGenreFxId; readonly glowHex?: string; readonly windDeg?: number; readonly intensity?: number;
}
export interface BakeEmissiveBounceResult {
  readonly celShadowLayer: CutProductionLayer; readonly highlightLayer: CutProductionLayer;
  readonly glowHex: string; readonly windDeg: number; readonly rimLightVector: { readonly x: number; readonly y: number };
  readonly affectedShadowPixels: number; readonly affectedHighlightPixels: number;
}
export interface KoreanSfxSuggestion {
  readonly presetId: string; readonly text: string; readonly fill: string; readonly stroke: string;
  readonly strokeWidth: number; readonly rotation: number; readonly skewX: number;
  readonly linkedGenreId: CutGenreFxId; readonly keywords: readonly string[];
}
export interface ProposeKoreanSfxInput {
  readonly frame: Pick<FrameEl, "id" | "x" | "y" | "width" | "height">;
  readonly existingElements?: readonly El[]; readonly avoidBoxes?: readonly CutAvoidBox[];
  readonly presetId?: CutGenreFxId; readonly emotionKeyword?: string; readonly id?: string;
  readonly attachFrameClip?: boolean;
}
export interface CutColorDot { readonly xRatio: number; readonly yRatio: number; readonly hex: string; }
export interface ColorizeWithColorDotsInput {
  readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer; readonly highlightLayer: CutProductionLayer;
  readonly dots: readonly CutColorDot[]; readonly mood?: CutLightingMood; readonly softness?: number; readonly preserveLuminance?: number;
}
export interface ColorizeWithColorDotsResult {
  readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer; readonly highlightLayer: CutProductionLayer;
  readonly appliedDotCount: number; readonly recoloredPixelCount: number;
}
export interface CutTimeOfDayPreset {
  readonly id: CutTimeOfDayId; readonly labelKo: string; readonly linkedMood: CutLightingMood;
  readonly temperatureRgb: CutRgb; readonly temperatureMix: number; readonly saturationFactor: number;
  readonly shadowTint: CutRgb; readonly shadowOpacity: number; readonly rimHex: string; readonly rimOpacity: number; readonly rimWindDeg: number;
}
export interface SnapTimeOfDayResult {
  readonly timeOfDay: CutTimeOfDayId; readonly labelKo: string;
  readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer; readonly rimLightVector: { readonly x: number; readonly y: number };
}
export interface CutRedPinIssue {
  readonly id: string; readonly frameId: string; readonly severity: CutRedPinSeverity;
  readonly messageKo: string; readonly fixActionLabelKo: string; readonly fixKind: CutRedPinFixKind;
}
export interface AuditEpisodeRedPinsOptions {
  readonly lockedPaletteHexes?: readonly string[]; readonly minVerticalGutterPx?: number;
  readonly maxBubblesPerFrame?: number; readonly killerCutMinHeightRatio?: number;
}

export const GENRE_FX_PRESET_IDS: readonly CutGenreFxId[] = Object.freeze([
  "hunter-magic-aura", "rofan-jewel-bokeh", "wuxia-ink-slash", "thriller-ink-fracture", "impact-flash-frame",
]);
export const GENRE_FX_PRESETS: Readonly<Record<CutGenreFxId, CutGenreFxPreset>> = Object.freeze({
  "hunter-magic-aura": { id: "hunter-magic-aura", labelKo: "헌터 검기·마법진", descriptionKo: "곡선 검기 궤적, 투시 마법진, 번개 아크", glowHex: "#22D3EE", secondaryHex: "#E0F2FE", defaultSfxText: "파직!", sfxPresetId: "sfx-pajik", defaultWindDeg: -28, blendMode: "screen", opacity: 0.92, baseFxStyle: "action-speedlines", linkedMood: "cool-night", keywords: ["각성", "검기", "마법", "스킬", "번개", "파직", "헌터", "마나"] },
  "rofan-jewel-bokeh": { id: "rofan-jewel-bokeh", labelKo: "로판 보석·꽃잎 빛망울", descriptionKo: "보석 빛망울, 금박 코너 장식, 꽃잎 역광 보케", glowHex: "#F5C77E", secondaryHex: "#F7B8C8", defaultSfxText: "두근", sfxPresetId: "sfx-dugun", defaultWindDeg: 24, blendMode: "screen", opacity: 0.88, baseFxStyle: "romance-bokeh-petals", linkedMood: "soft-romance", keywords: ["설렘", "두근", "사랑", "꽃", "보석", "미소", "심장", "로판", "황궁"] },
  "wuxia-ink-slash": { id: "wuxia-ink-slash", labelKo: "무협 수묵 참격", descriptionKo: "소실점 속도선, 수묵 충격 붓질, 타격 스파크", glowHex: "#F97316", secondaryHex: "#1F1B24", defaultSfxText: "스윽—", sfxPresetId: "sfx-seueuk", defaultWindDeg: -15, blendMode: "overlay", opacity: 0.9, baseFxStyle: "action-speedlines", linkedMood: "dramatic-rim", keywords: ["검", "참격", "베다", "바람", "스윽", "무협", "내공", "섬광", "휘두르"] },
  "thriller-ink-fracture": { id: "thriller-ink-fracture", labelKo: "스릴러 먹물·균열", descriptionKo: "먹물 번짐, 유리 균열선, 왜곡 비네트", glowHex: "#DC2626", secondaryHex: "#14151D", defaultSfxText: "쩌억!", sfxPresetId: "sfx-jjeook", defaultWindDeg: 72, blendMode: "multiply", opacity: 0.86, baseFxStyle: "tension-vignette-ink", linkedMood: "cool-night", keywords: ["균열", "깨지", "쩌억", "공포", "비밀", "어둠", "위험", "스릴러", "배신"] },
  "impact-flash-frame": { id: "impact-flash-frame", labelKo: "임팩트 흑백 섬광", descriptionKo: "순간 흑백 대비 방사형 충격파 프레임", glowHex: "#F8FAFC", secondaryHex: "#0F172A", defaultSfxText: "콰앙!", sfxPresetId: "sfx-kwang", defaultWindDeg: 0, blendMode: "overlay", opacity: 0.95, baseFxStyle: "action-speedlines", linkedMood: "dramatic-rim", keywords: ["콰앙", "쾅", "충격", "폭발", "격돌", "타격", "펀치", "임팩트"] },
});
export const KOREAN_SFX_SUGGESTIONS: readonly KoreanSfxSuggestion[] = Object.freeze([
  { presetId: "sfx-kwang", text: "콰앙!", fill: "#FFFFFF", stroke: "#0F172A", strokeWidth: 7, rotation: -8, skewX: -12, linkedGenreId: "impact-flash-frame", keywords: ["콰앙", "쾅", "충격", "폭발", "강타", "타격", "액션"] },
  { presetId: "sfx-seueuk", text: "스윽—", fill: "#F8FAFC", stroke: "#1F1B24", strokeWidth: 5, rotation: -5, skewX: -16, linkedGenreId: "wuxia-ink-slash", keywords: ["스윽", "검", "바람", "참격", "회피", "무협", "미끄"] },
  { presetId: "sfx-dugun", text: "두근", fill: "#FDE7EE", stroke: "#9D174D", strokeWidth: 4, rotation: 6, skewX: -4, linkedGenreId: "rofan-jewel-bokeh", keywords: ["두근", "설렘", "사랑", "심장", "로맨스", "로판", "떨림"] },
  { presetId: "sfx-pajik", text: "파직!", fill: "#E0F2FE", stroke: "#0369A1", strokeWidth: 6, rotation: 10, skewX: -10, linkedGenreId: "hunter-magic-aura", keywords: ["파직", "번개", "전류", "마법", "각성", "헌터", "스킬"] },
  { presetId: "sfx-jjeook", text: "쩌억!", fill: "#FEE2E2", stroke: "#7F1D1D", strokeWidth: 6, rotation: -12, skewX: 8, linkedGenreId: "thriller-ink-fracture", keywords: ["쩌억", "균열", "유리", "깨짐", "공포", "스릴러", "긴장"] },
]);
export const CUT_TIME_OF_DAY_IDS: readonly CutTimeOfDayId[] = Object.freeze(["morning", "sunset", "rainy-night", "flashback"]);
export const CUT_TIME_OF_DAY_PRESETS: Readonly<Record<CutTimeOfDayId, CutTimeOfDayPreset>> = Object.freeze({
  morning: { id: "morning", labelKo: "아침 햇살", linkedMood: "neutral-day", temperatureRgb: { r: 248, g: 242, b: 224 }, temperatureMix: 0.14, saturationFactor: 1.06, shadowTint: { r: 146, g: 168, b: 204 }, shadowOpacity: 0.42, rimHex: "#FFF4C8", rimOpacity: 0.68, rimWindDeg: -38 },
  sunset: { id: "sunset", labelKo: "노을 역광", linkedMood: "warm-sunset", temperatureRgb: { r: 255, g: 164, b: 102 }, temperatureMix: 0.28, saturationFactor: 1.12, shadowTint: { r: 118, g: 68, b: 102 }, shadowOpacity: 0.56, rimHex: "#FFB366", rimOpacity: 0.85, rimWindDeg: -16 },
  "rainy-night": { id: "rainy-night", labelKo: "비 오는 밤", linkedMood: "cool-night", temperatureRgb: { r: 78, g: 118, b: 168 }, temperatureMix: 0.34, saturationFactor: 0.78, shadowTint: { r: 44, g: 58, b: 104 }, shadowOpacity: 0.68, rimHex: "#67E8F9", rimOpacity: 0.82, rimWindDeg: -62 },
  flashback: { id: "flashback", labelKo: "회상 세피아", linkedMood: "soft-romance", temperatureRgb: { r: 214, g: 186, b: 146 }, temperatureMix: 0.46, saturationFactor: 0.42, shadowTint: { r: 132, g: 108, b: 86 }, shadowOpacity: 0.46, rimHex: "#FDE6C4", rimOpacity: 0.58, rimWindDeg: -115 },
});

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const tryParseHex = (hex: string | undefined): CutRgb | null => {
  if (typeof hex !== "string") return null;
  const trimmed = hex.trim();
  return HEX_COLOR_RE.test(trimmed) ? parseHexRgb(trimmed) : null;
};
const rngOf = (seed: number) => { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 0x100000000); };
const rgbToHex = (c: CutRgb) => `#${[c.r, c.g, c.b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const mixByte = (a: number, b: number, t: number) => Math.round(a + (b - a) * clamp01(t));
const rgbDist = (a: CutRgb, b: CutRgb) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / 441.67;
const overlapArea = (a: CutAvoidBox, b: CutAvoidBox) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const cloneLayer = (layer: CutProductionLayer, data: Uint8ClampedArray, extra?: Partial<CutProductionLayer>): CutProductionLayer =>
  ({ ...layer, ...extra, source: layer.source, rgba: { width: layer.rgba.width, height: layer.rgba.height, data } });

function buildAvoidMask(w: number, h: number, opts?: GenerateGenreVfxOptions): Float32Array | null {
  if (!opts?.avoidBoxes?.length) return null;
  const isRatio = opts.avoidBoxSpace === "ratio";
  const feather = Math.max(2, opts.avoidFeatherPx ?? Math.round(Math.min(w, h) * 0.04));
  const scaled = opts.avoidBoxes.map((b) => ({
    x0: isRatio ? b.x * w : b.x, y0: isRatio ? b.y * h : b.y,
    x1: isRatio ? (b.x + b.width) * w : b.x + b.width, y1: isRatio ? (b.y + b.height) * h : b.y + b.height,
  }));
  const mask = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    let f = 1;
    for (const b of scaled) {
      const d = Math.hypot(Math.max(b.x0 - x, 0, x - (b.x1 - 1)), Math.max(b.y0 - y, 0, y - (b.y1 - 1)));
      if (d <= 0) { f = 0; break; }
      if (d < feather) { const u = d / feather; f = Math.min(f, u * u * (3 - 2 * u)); }
    }
    mask[y * w + x] = f;
  }
  return mask;
}

function plotPx(buf: CutRgbaBuffer, mask: Float32Array | null, x: number, y: number, c: CutRgb, alpha: number): void {
  const xi = Math.round(x); const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= buf.width || yi >= buf.height) return;
  const p = yi * buf.width + xi; const srcA = clamp01(alpha * (mask ? mask[p]! : 1));
  if (srcA <= 0.002) return;
  const i = p * 4; const dstA = buf.data[i + 3]! / 255; const outA = srcA + dstA * (1 - srcA);
  buf.data[i] = Math.round((c.r * srcA + buf.data[i]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 1] = Math.round((c.g * srcA + buf.data[i + 1]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 2] = Math.round((c.b * srcA + buf.data[i + 2]! * dstA * (1 - srcA)) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

function drawSeg(buf: CutRgbaBuffer, mask: Float32Array | null, x0: number, y0: number, x1: number, y1: number, c: CutRgb, alpha: number, radius = 0.8): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0))); const r = Math.ceil(radius);
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps; const cx = x0 + (x1 - x0) * t; const cy = y0 + (y1 - y0) * t;
    for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) {
      const d = Math.hypot(dx, dy);
      if (d <= radius) plotPx(buf, mask, cx + dx, cy + dy, c, alpha * (1 - d / Math.max(1, radius + 0.4)));
    }
  }
}

/** 5종 한국 웹툰 장르 특수효과 레이어를 `01 전경 연출` 폴더용으로 결정적 생성한다. */
export function generateGenreVfxLayer(width: number, height: number, presetId: CutGenreFxId, options?: GenerateGenreVfxOptions): CutGenreVfxLayer {
  const preset = GENRE_FX_PRESETS[presetId];
  const buf = createCutRgbaBuffer(width, height); const mask = buildAvoidMask(width, height, options);
  const rng = rngOf(options?.seed ?? 73);
  const power = Number.isFinite(options?.intensity) ? Math.max(0.2, Math.min(1.5, options!.intensity!)) : 1;
  const windDeg = Number.isFinite(options?.windDeg) ? options!.windDeg! : preset.defaultWindDeg;
  const vx = width * clamp01(options?.vanishingXRatio ?? 0.5); const vy = height * clamp01(options?.vanishingYRatio ?? 0.46);
  const glow = parseHexRgb(preset.glowHex); const sec = parseHexRgb(preset.secondaryHex); const minSide = Math.min(width, height);

  if (presetId === "hunter-magic-aura") {
    const rx = minSide * 0.36; const ry = rx * 0.36; const my = height * 0.58;
    for (let s = 0; s < 140; s += 1) {
      const a = (s / 140) * Math.PI * 2;
      plotPx(buf, mask, vx + Math.cos(a) * rx, my + Math.sin(a) * ry, glow, 0.85 * power);
      plotPx(buf, mask, vx + Math.cos(a) * rx * 0.72, my + Math.sin(a) * ry * 0.72, sec, 0.72 * power);
      if (s % 12 === 0) drawSeg(buf, mask, vx + Math.cos(a) * rx * 0.72, my + Math.sin(a) * ry * 0.72, vx + Math.cos(a) * rx, my + Math.sin(a) * ry, glow, 0.65 * power, 0.9);
    }
    for (let k = 0; k < 6; k += 1) {
      const a0 = (k / 6) * Math.PI * 2; const a1 = ((k + 2) / 6) * Math.PI * 2;
      drawSeg(buf, mask, vx + Math.cos(a0) * rx * 0.7, my + Math.sin(a0) * ry * 0.7, vx + Math.cos(a1) * rx * 0.7, my + Math.sin(a1) * ry * 0.7, glow, 0.48 * power, 0.8);
    }
    for (let s = 0; s <= 90; s += 1) {
      const t = s / 90; const u = 1 - t;
      const sx = u * u * width * 0.1 + 2 * u * t * width * 0.56 + t * t * width * 0.92;
      const sy = u * u * height * 0.76 + 2 * u * t * height * 0.16 + t * t * height * 0.34;
      const rad = 0.9 + Math.sin(t * Math.PI) * minSide * 0.055;
      drawSeg(buf, mask, sx, sy, sx + 1, sy, glow, 0.65 * power, rad);
      drawSeg(buf, mask, sx, sy, sx + 1, sy, sec, 0.88 * power, Math.max(0.7, rad * 0.38));
    }
    for (let b = 0; b < 3; b += 1) {
      let lx = width * (0.2 + b * 0.24); let ly = height * (0.2 + rng() * 0.35);
      for (let seg = 0; seg < 6; seg += 1) {
        const nx = lx + (rng() - 0.35) * width * 0.14; const ny = ly + (rng() - 0.5) * height * 0.16;
        drawSeg(buf, mask, lx, ly, nx, ny, sec, 0.85 * power, 1.1);
        drawSeg(buf, mask, lx, ly, nx, ny, glow, 0.5 * power, 2.2);
        lx = nx; ly = ny;
      }
    }
  } else if (presetId === "rofan-jewel-bokeh") {
    const pad = Math.max(3, Math.round(minSide * 0.08)); const arm = minSide * 0.2;
    for (const [cx, cy, dx, dy] of [[pad, pad, 1, 1], [width - pad, pad, -1, 1], [pad, height - pad, 1, -1], [width - pad, height - pad, -1, -1]] as const) {
      drawSeg(buf, mask, cx, cy, cx + dx * arm, cy, glow, 0.78 * power, 1.2);
      drawSeg(buf, mask, cx, cy, cx, cy + dy * arm, glow, 0.78 * power, 1.2);
      drawSeg(buf, mask, cx + dx * 3, cy + dy * 3, cx + dx * arm * 0.55, cy + dy * 3, glow, 0.5 * power, 0.8);
    }
    const count = Math.max(12, Math.min(28, Math.round((width * height) / 1100)));
    for (let k = 0; k < count; k += 1) {
      const ox = rng() * width; const oy = rng() * height; const r = Math.max(2, minSide * (0.025 + rng() * 0.055));
      const col = k % 3 === 0 ? sec : glow; const ri = Math.ceil(r);
      for (let dy = -ri; dy <= ri; dy += 1) for (let dx = -ri; dx <= ri; dx += 1) {
        const d = k % 2 === 0 ? (Math.abs(dx) + Math.abs(dy)) / 1.3 : Math.hypot(dx, dy);
        if (d <= r) plotPx(buf, mask, ox + dx, oy + dy, col, (1 - d / r) * (k % 2 === 0 ? 0.65 : 0.42) * power);
      }
    }
  } else if (presetId === "wuxia-ink-slash") {
    const rays = Math.max(20, Math.min(54, Math.round((width + height) / 12))); const maxR = Math.hypot(width, height) * 0.65;
    for (let k = 0; k < rays; k += 1) {
      const ang = (k / rays) * Math.PI * 2 + (rng() - 0.5) * 0.08; const inR = maxR * (0.28 + rng() * 0.24);
      drawSeg(buf, mask, vx + Math.cos(ang) * inR, vy + Math.sin(ang) * inR, vx + Math.cos(ang) * maxR, vy + Math.sin(ang) * maxR, sec, 0.72 * power, 0.7 + rng() * 0.9);
    }
    for (let s = 0; s <= 100; s += 1) {
      const t = s / 100; const u = 1 - t;
      const sx = u * u * width * 0.06 + 2 * u * t * width * 0.5 + t * t * width * 0.94;
      const sy = u * u * height * 0.68 + 2 * u * t * height * 0.34 + t * t * height * 0.22;
      drawSeg(buf, mask, sx, sy, sx + 1, sy, sec, 0.88 * power, 1 + Math.sin(t * Math.PI) * minSide * 0.065 * (0.7 + 0.3 * Math.sin(t * 24)));
    }
    for (let k = 0; k < 14; k += 1) {
      const ang = (windDeg * Math.PI) / 180 + (rng() - 0.5) * 1.4; const len = minSide * (0.08 + rng() * 0.2);
      drawSeg(buf, mask, vx, vy, vx + Math.cos(ang) * len, vy + Math.sin(ang) * len, glow, 0.9 * power, 1.1);
    }
  } else if (presetId === "thriller-ink-fracture") {
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const ang = Math.atan2(y - vy, x - vx);
      const nd = Math.hypot((x - vx) / Math.max(1, width * 0.5), (y - vy) / Math.max(1, height * 0.5)) * (1 + 0.14 * Math.sin(ang * 5 + 0.8) + 0.08 * Math.cos(ang * 9));
      if (nd > 0.62) plotPx(buf, mask, x, y, sec, clamp01((nd - 0.62) / 0.65) * 0.82 * power);
    }
    for (let k = 0; k < 9; k += 1) {
      let cx = width * 0.38; let cy = height * 0.42; let ang = (k / 9) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      for (let seg = 0; seg < 4; seg += 1) {
        const len = minSide * (0.1 + rng() * 0.12); const nx = cx + Math.cos(ang) * len; const ny = cy + Math.sin(ang) * len;
        drawSeg(buf, mask, cx, cy, nx, ny, sec, 0.9 * power, 1.15);
        drawSeg(buf, mask, cx + 1, cy, nx + 1, ny, glow, 0.45 * power, 0.7);
        cx = nx; cy = ny; ang += (rng() - 0.5) * 0.75;
      }
    }
  } else {
    const maxR = Math.hypot(width, height) * 0.75;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const nd = Math.hypot(x - vx, y - vy) / Math.max(1, maxR);
      if (nd < 0.18) { plotPx(buf, mask, x, y, glow, 0.92 * power); continue; }
      const isDark = Math.floor(((Math.atan2(y - vy, x - vx) + Math.PI) / (Math.PI * 2)) * 32) % 2 === 0 && nd > 0.24;
      plotPx(buf, mask, x, y, isDark ? sec : glow, (isDark ? 0.88 : 0.7) * clamp01(nd * 1.15) * power);
    }
  }
  return {
    id: `cut-genre-fx-${presetId}`, name: preset.labelKo, role: "foreground-fx", folder: CUT_PSD_FOLDERS.foregroundFx,
    rgba: buf, blendMode: preset.blendMode, opacity: preset.opacity, clipBelow: false, visible: true,
    source: { isServerAi: false }, presetId, glowHex: preset.glowHex, windDeg, aiProvenance: undefined,
  };
}

/** 발광 VFX 색상·바람 벡터 방향으로 `셀 명암(multiply)`·`하이라이트(screen)`에 반사광/림라이트를 직결 베이킹한다. */
export function bakeEmissiveBounceAndRimLight(input: BakeEmissiveBounceInput): BakeEmissiveBounceResult {
  const { baseColorLayer, celShadowLayer, highlightLayer } = input;
  assertCutRgbaBuffer(baseColorLayer.rgba); assertCutRgbaBuffer(celShadowLayer.rgba); assertCutRgbaBuffer(highlightLayer.rgba);
  const { width, height, data: base } = baseColorLayer.rgba;
  if (celShadowLayer.rgba.width !== width || celShadowLayer.rgba.height !== height || highlightLayer.rgba.width !== width || highlightLayer.rgba.height !== height) {
    throw new RangeError("반사광 베이킹 대상 레이어들의 해상도가 같아야 해요.");
  }
  const preset = input.presetId ? GENRE_FX_PRESETS[input.presetId] : undefined;
  const glowHex = input.glowHex ?? preset?.glowHex ?? "#22D3EE"; const glow = parseHexRgb(glowHex);
  const windDeg = Number.isFinite(input.windDeg) ? input.windDeg! : (preset?.defaultWindDeg ?? -28);
  const intensity = Number.isFinite(input.intensity) ? Math.max(0, Math.min(1.5, input.intensity!)) : 0.72;
  const wx = Math.cos((windDeg * Math.PI) / 180); const wy = Math.sin((windDeg * Math.PI) / 180);
  const nextShadow = new Uint8ClampedArray(celShadowLayer.rgba.data); const nextHighlight = new Uint8ClampedArray(highlightLayer.rgba.data);
  const rimStep = Math.max(2, Math.min(14, Math.round(Math.min(width, height) * 0.055)));
  const isOut = (px: number, py: number) => px < 0 || py < 0 || px >= width || py >= height || base[(py * width + px) * 4 + 3]! <= 16;
  const rimTint: CutRgb = { r: mixByte(glow.r, 255, 0.34), g: mixByte(glow.g, 255, 0.34), b: mixByte(glow.b, 255, 0.34) };
  let affectedShadowPixels = 0; let affectedHighlightPixels = 0;

  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4;
    if (base[i + 3]! <= 16 || intensity <= 0) continue;
    const facing = clamp01(((width > 1 ? x / (width - 1) - 0.5 : 0) * wx + (height > 1 ? y / (height - 1) - 0.5 : 0) * wy + 0.55) * 0.9);
    if (isOut(Math.round(x + wx * rimStep), Math.round(y + wy * rimStep)) || isOut(Math.round(x + wx * rimStep * 0.5), Math.round(y + wy * rimStep * 0.5))) {
      const curA = nextHighlight[i + 3]! / 255; const mix = curA > 0 ? clamp01(0.55 + intensity * 0.35) : 1;
      nextHighlight[i] = mixByte(nextHighlight[i]!, rimTint.r, mix); nextHighlight[i + 1] = mixByte(nextHighlight[i + 1]!, rimTint.g, mix); nextHighlight[i + 2] = mixByte(nextHighlight[i + 2]!, rimTint.b, mix);
      nextHighlight[i + 3] = Math.min(255, Math.round(Math.max(curA, clamp01(0.45 + intensity * 0.42)) * 255));
      affectedHighlightPixels += 1;
    }
    const shA = nextShadow[i + 3]!;
    if (shA > 0 || isOut(Math.round(x - wx * rimStep * 1.15), Math.round(y - wy * rimStep * 1.15))) {
      const t = clamp01(intensity * (0.28 + facing * 0.36));
      const tr = mixByte(base[i]! * 0.52, glow.r, 0.52); const tg = mixByte(base[i + 1]! * 0.52, glow.g, 0.52); const tb = mixByte(base[i + 2]! * 0.52, glow.b, 0.52);
      nextShadow[i] = mixByte(shA > 0 ? nextShadow[i]! : tr, tr, t); nextShadow[i + 1] = mixByte(shA > 0 ? nextShadow[i + 1]! : tg, tg, t); nextShadow[i + 2] = mixByte(shA > 0 ? nextShadow[i + 2]! : tb, tb, t);
      nextShadow[i + 3] = shA > 0 ? shA : Math.round(clamp01(0.32 + intensity * 0.25) * 255);
      affectedShadowPixels += 1;
    }
  }
  return {
    celShadowLayer: cloneLayer(celShadowLayer, nextShadow, { blendMode: "multiply", clipBelow: true }),
    highlightLayer: cloneLayer(highlightLayer, nextHighlight, { blendMode: "screen", clipBelow: true }),
    glowHex, windDeg, rimLightVector: { x: Number(wx.toFixed(4)), y: Number(wy.toFixed(4)) }, affectedShadowPixels, affectedHighlightPixels,
  };
}

/** 장르 프리셋·감정 키워드에 맞는 한국어 SFX(`TextEl`)를 회피 좌표 탐색 후 반환한다. */
export function proposeKoreanSfxElement(input: ProposeKoreanSfxInput): TextEl & { readonly name: string; readonly frameClipId?: string } {
  const { frame } = input; const kw = (input.emotionKeyword ?? "").trim().toLowerCase();
  const sfx = (input.presetId ? KOREAN_SFX_SUGGESTIONS.find((s) => s.linkedGenreId === input.presetId) : undefined)
    ?? (kw ? KOREAN_SFX_SUGGESTIONS.find((s) => s.keywords.some((w) => kw.includes(w.toLowerCase()))) : undefined)
    ?? KOREAN_SFX_SUGGESTIONS[0]!;
  const fontSize = Math.max(26, Math.min(76, Math.round(Math.min(frame.width, frame.height) * 0.14)));
  const boxW = Math.min(Math.max(80, Math.round(frame.width * 0.84)), Math.round(sfx.text.length * fontSize * 0.92 + 16));
  const boxH = Math.round(fontSize * 1.28); const pad = Math.max(8, Math.round(Math.min(frame.width, frame.height) * 0.04));
  const obstacles: CutAvoidBox[] = [...(input.avoidBoxes ?? [])];
  for (const el of input.existingElements ?? []) {
    if (el.hidden) continue;
    if (el.type === "bubble") obstacles.push({ x: el.x, y: el.y, width: el.width, height: el.height });
    else if (el.type === "text") obstacles.push({ x: el.x, y: el.y, width: el.width, height: Math.max(24, (el.fontSize ?? 24) * 1.35) });
  }
  const heroZone: CutAvoidBox = { x: frame.x + frame.width * 0.3, y: frame.y + frame.height * 0.2, width: frame.width * 0.4, height: frame.height * 0.42 };
  const maxX = Math.max(frame.x + pad, frame.x + frame.width - pad - boxW); const maxY = Math.max(frame.y + pad, frame.y + frame.height - pad - boxH);
  let bestX = maxX; let bestY = frame.y + pad; let bestCost = Number.POSITIVE_INFINITY;
  for (let row = 0; row <= 4; row += 1) for (let col = 0; col <= 4; col += 1) {
    const cx = frame.x + pad + ((maxX - (frame.x + pad)) * col) / 4; const cy = frame.y + pad + ((maxY - (frame.y + pad)) * row) / 4;
    const cand: CutAvoidBox = { x: cx, y: cy, width: boxW, height: boxH };
    const cost = obstacles.reduce((a, o) => a + overlapArea(cand, o), 0) * 10 + overlapArea(cand, heroZone) * 0.22 + (1 - Math.abs(col - 2) / 2) * 120 + (1 - Math.abs(row - 2) / 2) * 60;
    if (cost < bestCost) { bestCost = cost; bestX = cx; bestY = cy; }
  }
  return {
    id: input.id ?? `cut-sfx-${frame.id}-${sfx.presetId}`, type: "text", name: `효과음 ${sfx.text}`,
    ...(input.attachFrameClip === false ? {} : { frameClipId: frame.id }),
    text: sfx.text, x: Math.round(bestX), y: Math.round(bestY), width: boxW, fontSize, fill: sfx.fill, stroke: sfx.stroke,
    strokeWidth: sfx.strokeWidth, paintOrder: "stroke", rotation: sfx.rotation, skewX: sfx.skewX, fontStyle: "bold",
    align: "center", sfxPresetId: sfx.presetId, shadowColor: sfx.stroke, shadowBlur: 6, shadowOpacity: 0.45,
  };
}

/** 색 점 배열(최소 1~3점)을 거리+경계 약한 가중으로 `밑색`에 부드럽게 전파하고 명암·하이라이트 톤을 맞춘다. */
export function colorizeWithColorDots(input: ColorizeWithColorDotsInput): ColorizeWithColorDotsResult {
  const { baseColorLayer, celShadowLayer, highlightLayer, dots } = input;
  assertCutRgbaBuffer(baseColorLayer.rgba); assertCutRgbaBuffer(celShadowLayer.rgba); assertCutRgbaBuffer(highlightLayer.rgba);
  const { width, height, data: src } = baseColorLayer.rgba;
  if (celShadowLayer.rgba.width !== width || celShadowLayer.rgba.height !== height || highlightLayer.rgba.width !== width || highlightLayer.rgba.height !== height) {
    throw new RangeError("색 점 채색 대상 레이어들의 해상도가 같아야 해요.");
  }
  if (!dots.length) {
    return {
      baseColorLayer: cloneLayer(baseColorLayer, new Uint8ClampedArray(src)),
      celShadowLayer: cloneLayer(celShadowLayer, new Uint8ClampedArray(celShadowLayer.rgba.data)),
      highlightLayer: cloneLayer(highlightLayer, new Uint8ClampedArray(highlightLayer.rgba.data)),
      appliedDotCount: 0, recoloredPixelCount: 0,
    };
  }
  const parsedDots = dots.map((dot) => {
    const px = Math.min(width - 1, Math.max(0, Math.round(clamp01(dot.xRatio) * (width - 1))));
    const py = Math.min(height - 1, Math.max(0, Math.round(clamp01(dot.yRatio) * (height - 1))));
    const si = (py * width + px) * 4;
    return { px, py, rgb: parseHexRgb(dot.hex), srcRgb: { r: src[si]!, g: src[si + 1]!, b: src[si + 2]! } };
  });
  const softness = Number.isFinite(input.softness) ? Math.max(0.01, Math.min(0.5, input.softness!)) : 0.08;
  const normScale = Math.max(1, Math.hypot(width, height) * softness);
  const lumKeep = clamp01(input.preserveLuminance ?? 0.28);
  const nextBase = new Uint8ClampedArray(src); const nextShadow = new Uint8ClampedArray(celShadowLayer.rgba.data); const nextHighlight = new Uint8ClampedArray(highlightLayer.rgba.data);
  const profile = CUT_LIGHTING_PROFILES[input.mood ?? "neutral-day"];
  const avgDot: CutRgb = parsedDots.reduce((a, d) => ({ r: a.r + d.rgb.r / parsedDots.length, g: a.g + d.rgb.g / parsedDots.length, b: a.b + d.rgb.b / parsedDots.length }), { r: 0, g: 0, b: 0 });
  const shTarget: CutRgb = { r: mixByte(profile.shadowTint.r, avgDot.r * 0.52, 0.28), g: mixByte(profile.shadowTint.g, avgDot.g * 0.52, 0.28), b: mixByte(profile.shadowTint.b, avgDot.b * 0.52, 0.28) };
  const hiTarget: CutRgb = { r: mixByte(profile.highlightTint.r, mixByte(avgDot.r, 255, 0.62), 0.25), g: mixByte(profile.highlightTint.g, mixByte(avgDot.g, 255, 0.62), 0.25), b: mixByte(profile.highlightTint.b, mixByte(avgDot.b, 255, 0.62), 0.25) };
  let recoloredPixelCount = 0;

  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4; if (src[i + 3]! <= 12) continue;
    const cur: CutRgb = { r: src[i]!, g: src[i + 1]!, b: src[i + 2]! };
    const rI = (y * width + Math.min(width - 1, x + 1)) * 4; const dI = (Math.min(height - 1, y + 1) * width + x) * 4;
    const edge = Math.max(rgbDist(cur, { r: src[rI]!, g: src[rI + 1]!, b: src[rI + 2]! }), rgbDist(cur, { r: src[dI]!, g: src[dI + 1]!, b: src[dI + 2]! }));
    const power = edge > 0.08 ? 4.4 : 3.0; let wSum = 0; let rr = 0; let gg = 0; let bb = 0;
    for (const dot of parsedDots) {
      const w = (1 / (1 + rgbDist(cur, dot.srcRgb) * 1.4)) / (Math.pow(Math.hypot(x - dot.px, y - dot.py) / normScale, power) + 0.002);
      wSum += w; rr += dot.rgb.r * w; gg += dot.rgb.g * w; bb += dot.rgb.b * w;
    }
    const lf = 1 - lumKeep + lumKeep * (0.65 + ((0.299 * cur.r + 0.587 * cur.g + 0.114 * cur.b) / 255) * 0.7);
    nextBase[i] = Math.min(255, Math.round((rr / wSum) * lf)); nextBase[i + 1] = Math.min(255, Math.round((gg / wSum) * lf)); nextBase[i + 2] = Math.min(255, Math.round((bb / wSum) * lf));
    if (nextShadow[i + 3]! > 0) { nextShadow[i] = mixByte(nextShadow[i]!, shTarget.r, 0.55); nextShadow[i + 1] = mixByte(nextShadow[i + 1]!, shTarget.g, 0.55); nextShadow[i + 2] = mixByte(nextShadow[i + 2]!, shTarget.b, 0.55); }
    if (nextHighlight[i + 3]! > 0) { nextHighlight[i] = mixByte(nextHighlight[i]!, hiTarget.r, 0.5); nextHighlight[i + 1] = mixByte(nextHighlight[i + 1]!, hiTarget.g, 0.5); nextHighlight[i + 2] = mixByte(nextHighlight[i + 2]!, hiTarget.b, 0.5); }
    recoloredPixelCount += 1;
  }
  return {
    baseColorLayer: cloneLayer(baseColorLayer, nextBase, { blendMode: "normal", clipBelow: false }),
    celShadowLayer: cloneLayer(celShadowLayer, nextShadow, { blendMode: "multiply", clipBelow: true }),
    highlightLayer: cloneLayer(highlightLayer, nextHighlight, { blendMode: "screen", clipBelow: true }),
    appliedDotCount: parsedDots.length, recoloredPixelCount,
  };
}

/** 선화는 그대로 보존하고 4가지 시간대 칩으로 밑색 색온도·명암·림라이트를 1클릭 스냅한다. */
export function snapCutTimeOfDayLighting(
  layers: { readonly baseColorLayer: CutProductionLayer; readonly celShadowLayer: CutProductionLayer; readonly highlightLayer: CutProductionLayer; readonly lineartLayer?: CutProductionLayer },
  timeOfDay: CutTimeOfDayId,
): SnapTimeOfDayResult {
  const preset = CUT_TIME_OF_DAY_PRESETS[timeOfDay];
  const { baseColorLayer, celShadowLayer, highlightLayer } = layers;
  assertCutRgbaBuffer(baseColorLayer.rgba); assertCutRgbaBuffer(celShadowLayer.rgba); assertCutRgbaBuffer(highlightLayer.rgba);
  const { width, height, data: src } = baseColorLayer.rgba;
  if (celShadowLayer.rgba.width !== width || celShadowLayer.rgba.height !== height || highlightLayer.rgba.width !== width || highlightLayer.rgba.height !== height) {
    throw new RangeError("시간대 광원 스냅 대상 레이어들의 해상도가 같아야 해요.");
  }
  const nextBase = new Uint8ClampedArray(src); const nextShadow = new Uint8ClampedArray(celShadowLayer.rgba.data);
  const shScale = preset.shadowOpacity;
  for (let i = 0; i < src.length; i += 4) {
    if (src[i + 3]! <= 12) continue;
    const lum = 0.299 * src[i]! + 0.587 * src[i + 1]! + 0.114 * src[i + 2]!;
    nextBase[i] = Math.max(0, Math.min(255, mixByte(lum + (src[i]! - lum) * preset.saturationFactor, preset.temperatureRgb.r, preset.temperatureMix)));
    nextBase[i + 1] = Math.max(0, Math.min(255, mixByte(lum + (src[i + 1]! - lum) * preset.saturationFactor, preset.temperatureRgb.g, preset.temperatureMix)));
    nextBase[i + 2] = Math.max(0, Math.min(255, mixByte(lum + (src[i + 2]! - lum) * preset.saturationFactor, preset.temperatureRgb.b, preset.temperatureMix)));
    if (nextShadow[i + 3]! > 0) { nextShadow[i] = preset.shadowTint.r; nextShadow[i + 1] = preset.shadowTint.g; nextShadow[i + 2] = preset.shadowTint.b; nextShadow[i + 3] = Math.min(255, Math.round(nextShadow[i + 3]! * shScale)); }
  }
  const shiftedBase = cloneLayer(baseColorLayer, nextBase);
  const shiftedShadow = cloneLayer(celShadowLayer, nextShadow, { blendMode: "multiply", clipBelow: true });
  const baked = bakeEmissiveBounceAndRimLight({ baseColorLayer: shiftedBase, celShadowLayer: shiftedShadow, highlightLayer, glowHex: preset.rimHex, windDeg: preset.rimWindDeg, intensity: preset.rimOpacity });
  return { timeOfDay, labelKo: preset.labelKo, baseColorLayer: shiftedBase, celShadowLayer: baked.celShadowLayer, highlightLayer: baked.highlightLayer, rimLightVector: baked.rimLightVector };
}

const bubbleInFrame = (b: BubbleEl, f: FrameEl) =>
  b.x + b.width * 0.5 >= f.x - 24 && b.x + b.width * 0.5 <= f.x + f.width + 24 && b.y + b.height * 0.5 >= f.y - 24 && b.y + b.height * 0.5 <= f.y + f.height + 24;

/** 에피소드 요소와 잠금 팔레트를 점검해 수정 가능한 빨간 핀 이슈 목록을 반환한다. */
export function auditEpisodeRedPins(elements: readonly El[], options?: AuditEpisodeRedPinsOptions): readonly CutRedPinIssue[] {
  const minGutter = options?.minVerticalGutterPx ?? 80; const maxBubbles = options?.maxBubblesPerFrame ?? 4;
  const killerRatio = options?.killerCutMinHeightRatio ?? 1.35;
  const lockedRgbs = (options?.lockedPaletteHexes ?? []).map((hex) => tryParseHex(hex)).filter((c): c is CutRgb => c !== null);
  const frames = elements.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x);
  const bubbles = elements.filter((el): el is BubbleEl => el.type === "bubble" && !el.hidden);
  const issues: CutRedPinIssue[] = [];
  frames.forEach((frame, idx) => {
    const owned = bubbles.filter((b) => bubbleInFrame(b, frame));
    const overflows = owned.filter((b) => b.x < frame.x - 2 || b.y < frame.y - 2 || b.x + b.width > frame.x + frame.width + 2 || b.y + b.height > frame.y + frame.height + 2);
    if (overflows.length > 0) issues.push({ id: `pin-overflow-${frame.id}`, frameId: frame.id, severity: "critical", messageKo: `말풍선 ${overflows.length}개가 컷 경계 밖으로 나갔어요.`, fixActionLabelKo: "컷 안으로 맞추기", fixKind: "nudge-bubble-inside-frame" });
    if (owned.length >= maxBubbles) issues.push({ id: `pin-density-${frame.id}`, frameId: frame.id, severity: "warn", messageKo: `한 컷에 말풍선이 ${owned.length}개 몰려 읽기 답답해요.`, fixActionLabelKo: "대사 간격 정리", fixKind: "trim-bubble-density" });
    const next = frames[idx + 1];
    if (next && Math.min(frame.x + frame.width, next.x + next.width) > Math.max(frame.x, next.x)) {
      const gutter = next.y - (frame.y + frame.height);
      if (gutter < minGutter) issues.push({ id: `pin-gutter-${frame.id}`, frameId: frame.id, severity: gutter < 36 ? "critical" : "warn", messageKo: `아래 컷과 세로 간격이 ${Math.round(gutter)}px로 좁아요.`, fixActionLabelKo: "세로 여백 넓히기", fixKind: "expand-vertical-gutter" });
    }
    const isKiller = frame.height / Math.max(1, frame.width) >= killerRatio || owned.some((b) => b.variant === "shout" || b.variant === "explosive" || b.variant === "angry");
    const hasFx = elements.some((el) => {
      if (el.hidden) return false;
      const isFx = el.type === "focusLines" || el.type === "speedLines" || (el.type === "text" && Boolean(el.sfxPresetId)) || el.layerRole === "effect";
      if (!isFx) return false;
      if (el.frameClipId === frame.id) return true;
      if (el.type === "draw") return false;
      return el.x >= frame.x - 10 && el.x <= frame.x + frame.width + 10 && el.y >= frame.y - 10 && el.y <= frame.y + frame.height + 10;
    });
    if (isKiller && !hasFx) issues.push({ id: `pin-fx-${frame.id}`, frameId: frame.id, severity: "warn", messageKo: "강조 컷에 속도선이나 효과음이 빠져 있어요.", fixActionLabelKo: "장르 효과 넣기", fixKind: "apply-killer-cut-fx" });
    if (lockedRgbs.length > 0 && frame.bgColor) {
      const bg = tryParseHex(frame.bgColor);
      if (bg) {
        const lum = (0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b) / 255;
        if (lum > 0.12 && lum < 0.93 && Math.min(...lockedRgbs.map((c) => rgbDist(bg, c))) > 0.25) issues.push({ id: `pin-palette-${frame.id}`, frameId: frame.id, severity: "warn", messageKo: `컷 배경색(${rgbToHex(bg)})이 잠금 팔레트와 달라요.`, fixActionLabelKo: "잠금 색조 맞추기", fixKind: "align-palette-tone" });
      }
    }
  });
  return issues;
}
