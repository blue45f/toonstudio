import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS,
  type CutLightingMood, type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutSeasonId = "spring-blossom" | "summer-foliage" | "autumn-maple" | "winter-snow";

export const CUT_SEASON_IDS: readonly CutSeasonId[] = Object.freeze([
  "spring-blossom", "summer-foliage", "autumn-maple", "winter-snow",
]);

export const CUT_SEASON_LABELS: Readonly<Record<CutSeasonId, string>> = Object.freeze({
  "spring-blossom": "봄 벚꽃",
  "summer-foliage": "여름 녹음",
  "autumn-maple": "가을 단풍",
  "winter-snow": "겨울 눈",
});

export type CutDayPhaseId = "dawn" | "noon" | "dusk" | "night";

export const CUT_DAY_PHASE_IDS: readonly CutDayPhaseId[] = Object.freeze([
  "dawn", "noon", "dusk", "night",
]);

export const CUT_DAY_PHASE_LABELS: Readonly<Record<CutDayPhaseId, string>> = Object.freeze({
  dawn: "새벽", noon: "한낮", dusk: "노을", night: "밤",
});

interface DayPaletteSpec {
  readonly skyTop: CutRgb;
  readonly skyHorizon: CutRgb;
  readonly celestial: CutRgb;
  readonly celestialXRatio: number;
  readonly celestialYRatio: number;
  readonly lightScale: number;
  readonly ambientTint: CutRgb;
  readonly windowGlow: number;
  readonly linkedMood: CutLightingMood;
}

interface SeasonPaletteSpec {
  readonly skyTint: CutRgb;
  readonly skyTintMix: number;
  readonly ridge: CutRgb;
  readonly building: CutRgb;
  readonly foliageA: CutRgb;
  readonly foliageB: CutRgb;
  readonly ground: CutRgb;
  readonly roofCap: CutRgb | null;
  readonly fxPrimary: CutRgb;
  readonly fxSecondary: CutRgb;
}

const DAY_SPECS: Readonly<Record<CutDayPhaseId, DayPaletteSpec>> = Object.freeze({
  dawn: Object.freeze({
    skyTop: { r: 78, g: 102, b: 148 }, skyHorizon: { r: 244, g: 196, b: 184 },
    celestial: { r: 255, g: 226, b: 194 }, celestialXRatio: 0.24, celestialYRatio: 0.42,
    lightScale: 0.86, ambientTint: { r: 235, g: 198, b: 204 }, windowGlow: 0.35, linkedMood: "soft-romance",
  }),
  noon: Object.freeze({
    skyTop: { r: 92, g: 158, b: 228 }, skyHorizon: { r: 212, g: 234, b: 250 },
    celestial: { r: 255, g: 248, b: 214 }, celestialXRatio: 0.56, celestialYRatio: 0.2,
    lightScale: 1.0, ambientTint: { r: 244, g: 248, b: 252 }, windowGlow: 0.08, linkedMood: "neutral-day",
  }),
  dusk: Object.freeze({
    skyTop: { r: 74, g: 58, b: 112 }, skyHorizon: { r: 242, g: 142, b: 92 },
    celestial: { r: 255, g: 196, b: 122 }, celestialXRatio: 0.78, celestialYRatio: 0.48,
    lightScale: 0.78, ambientTint: { r: 244, g: 164, b: 122 }, windowGlow: 0.78, linkedMood: "warm-sunset",
  }),
  night: Object.freeze({
    skyTop: { r: 16, g: 26, b: 54 }, skyHorizon: { r: 44, g: 64, b: 108 },
    celestial: { r: 228, g: 238, b: 255 }, celestialXRatio: 0.72, celestialYRatio: 0.22,
    lightScale: 0.42, ambientTint: { r: 86, g: 116, b: 168 }, windowGlow: 1.0, linkedMood: "cool-night",
  }),
});

const SEASON_SPECS: Readonly<Record<CutSeasonId, SeasonPaletteSpec>> = Object.freeze({
  "spring-blossom": Object.freeze({
    skyTint: { r: 252, g: 214, b: 228 }, skyTintMix: 0.22,
    ridge: { r: 132, g: 146, b: 164 }, building: { r: 116, g: 108, b: 122 },
    foliageA: { r: 248, g: 186, b: 208 }, foliageB: { r: 255, g: 222, b: 234 },
    ground: { r: 174, g: 158, b: 156 }, roofCap: null,
    fxPrimary: { r: 255, g: 210, b: 226 }, fxSecondary: { r: 255, g: 238, b: 244 },
  }),
  "summer-foliage": Object.freeze({
    skyTint: { r: 166, g: 226, b: 218 }, skyTintMix: 0.14,
    ridge: { r: 74, g: 126, b: 102 }, building: { r: 96, g: 106, b: 114 },
    foliageA: { r: 58, g: 142, b: 84 }, foliageB: { r: 98, g: 178, b: 106 },
    ground: { r: 128, g: 146, b: 120 }, roofCap: null,
    fxPrimary: { r: 255, g: 242, b: 196 }, fxSecondary: { r: 192, g: 224, b: 255 },
  }),
  "autumn-maple": Object.freeze({
    skyTint: { r: 244, g: 184, b: 138 }, skyTintMix: 0.24,
    ridge: { r: 136, g: 98, b: 86 }, building: { r: 108, g: 90, b: 88 },
    foliageA: { r: 206, g: 82, b: 56 }, foliageB: { r: 238, g: 154, b: 68 },
    ground: { r: 162, g: 118, b: 88 }, roofCap: null,
    fxPrimary: { r: 255, g: 162, b: 92 }, fxSecondary: { r: 255, g: 208, b: 122 },
  }),
  "winter-snow": Object.freeze({
    skyTint: { r: 214, g: 232, b: 252 }, skyTintMix: 0.28,
    ridge: { r: 148, g: 166, b: 188 }, building: { r: 88, g: 100, b: 118 },
    foliageA: { r: 134, g: 148, b: 166 }, foliageB: { r: 236, g: 244, b: 254 },
    ground: { r: 228, g: 236, b: 246 }, roofCap: { r: 242, g: 247, b: 255 },
    fxPrimary: { r: 242, g: 248, b: 255 }, fxSecondary: { r: 206, g: 226, b: 252 },
  }),
});

const FIXED_BUILDINGS = Object.freeze([
  { x0: 0.04, x1: 0.16, hRatio: 0.24 }, { x0: 0.19, x1: 0.31, hRatio: 0.17 },
  { x0: 0.62, x1: 0.74, hRatio: 0.21 }, { x0: 0.77, x1: 0.93, hRatio: 0.29 },
]);
const FIXED_TREE_X_RATIOS: readonly number[] = Object.freeze([0.14, 0.39, 0.56, 0.85]);
const WINDOW_LIT_RGB: CutRgb = Object.freeze({ r: 255, g: 222, b: 152 });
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

function mixRgb(a: CutRgb, b: CutRgb, t: number): CutRgb {
  const k = clamp01(t);
  return { r: Math.round(a.r + (b.r - a.r) * k), g: Math.round(a.g + (b.g - a.g) * k), b: Math.round(a.b + (b.b - a.b) * k) };
}

function tintByDay(rgb: CutRgb, day: DayPaletteSpec): CutRgb {
  const scaled = { r: Math.min(255, rgb.r * day.lightScale), g: Math.min(255, rgb.g * day.lightScale), b: Math.min(255, rgb.b * day.lightScale) };
  return mixRgb(scaled, day.ambientTint, day.lightScale < 0.6 ? 0.26 : 0.14);
}

function setOpaquePixel(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const idx = (y * buf.width + x) * 4;
  buf.data[idx] = rgb.r; buf.data[idx + 1] = rgb.g; buf.data[idx + 2] = rgb.b; buf.data[idx + 3] = 255;
}

function blendPixel(buf: CutRgbaBuffer, x: number, y: number, rgb: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const idx = (y * buf.width + x) * 4;
  const dstA = buf.data[idx + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const inv = dstA * (1 - srcA);
  buf.data[idx] = Math.round((rgb.r * srcA + buf.data[idx]! * inv) / outA);
  buf.data[idx + 1] = Math.round((rgb.g * srcA + buf.data[idx + 1]! * inv) / outA);
  buf.data[idx + 2] = Math.round((rgb.b * srcA + buf.data[idx + 2]! * inv) / outA);
  buf.data[idx + 3] = Math.round(outA * 255);
}

function fillSoftDisc(buf: CutRgbaBuffer, cx: number, cy: number, radius: number, rgb: CutRgb, alpha: number): void {
  const r = Math.max(1, radius);
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(buf.height - 1, Math.ceil(cy + r)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(buf.width - 1, Math.ceil(cx + r)); x += 1) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= r) blendPixel(buf, x, y, rgb, alpha * (1 - dist / r));
    }
  }
}

function fillRotatedPetal(
  buf: CutRgbaBuffer, cx: number, cy: number, rx: number, ry: number, angle: number, rgb: CutRgb, alpha: number,
): void {
  const span = Math.ceil(Math.max(rx, ry) + 1);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  for (let dy = -span; dy <= span; dy += 1) {
    for (let dx = -span; dx <= span; dx += 1) {
      const u = dx * cosA + dy * sinA;
      const v = -dx * sinA + dy * cosA;
      const d = (u / rx) ** 2 + (v / ry) ** 2;
      if (d <= 1) blendPixel(buf, Math.round(cx + dx), Math.round(cy + dy), rgb, alpha * clamp01((1 - d) * 2.5));
    }
  }
}

function renderBackdrop(
  buf: CutRgbaBuffer, season: SeasonPaletteSpec, day: DayPaletteSpec, dayId: CutDayPhaseId, rand: () => number,
): void {
  const { width: w, height: h } = buf;
  const horizonY = Math.round(h * 0.68);
  const skyTop = mixRgb(day.skyTop, season.skyTint, season.skyTintMix * 0.55);
  const skyHorizon = mixRgb(day.skyHorizon, season.skyTint, season.skyTintMix);
  const ridgeColor = tintByDay(season.ridge, day);
  const buildingColor = tintByDay(season.building, day);
  const roofColor = season.roofCap ? tintByDay(season.roofCap, day) : null;
  const groundTop = tintByDay(season.ground, day);
  const groundBot = tintByDay(mixRgb(season.ground, { r: 36, g: 38, b: 48 }, 0.34), day);

  for (let y = 0; y < h; y += 1) {
    const color = y < horizonY
      ? mixRgb(skyTop, skyHorizon, clamp01(y / Math.max(1, horizonY)))
      : mixRgb(groundTop, groundBot, clamp01((y - horizonY) / Math.max(1, h - horizonY)));
    for (let x = 0; x < w; x += 1) setOpaquePixel(buf, x, y, color);
  }
  const orbR = Math.max(4, Math.min(w, h) * 0.08);
  fillSoftDisc(buf, w * day.celestialXRatio, h * day.celestialYRatio, orbR * 2.2, day.celestial, dayId === "night" ? 0.24 : 0.38);
  fillSoftDisc(buf, w * day.celestialXRatio, h * day.celestialYRatio, orbR, day.celestial, 0.92);
  if (dayId === "night") {
    const stars = Math.max(12, Math.min(48, Math.round((w * h) / 1400)));
    for (let i = 0; i < stars; i += 1) {
      blendPixel(buf, Math.floor(rand() * w), Math.floor(rand() * (horizonY * 0.72)), day.celestial, 0.45 + rand() * 0.45);
    }
  }
  for (let x = 0; x < w; x += 1) {
    const u = x / Math.max(1, w);
    const topY = Math.round(horizonY - h * (0.09 + 0.055 * Math.sin(u * Math.PI * 2.6 + 0.6) + 0.025 * Math.cos(u * Math.PI * 5.8)));
    for (let y = Math.max(0, topY); y < horizonY; y += 1) setOpaquePixel(buf, x, y, ridgeColor);
  }
  for (const b of FIXED_BUILDINGS) {
    const bx0 = Math.round(b.x0 * w);
    const bx1 = Math.round(b.x1 * w);
    const by0 = Math.max(0, horizonY - Math.round(b.hRatio * h));
    for (let y = by0; y < horizonY; y += 1) {
      for (let x = bx0; x <= bx1; x += 1) setOpaquePixel(buf, x, y, buildingColor);
    }
    if (roofColor) {
      for (let y = Math.max(0, by0 - 3); y <= by0 + 1; y += 1) {
        for (let x = bx0; x <= bx1; x += 1) setOpaquePixel(buf, x, y, roofColor);
      }
    }
    const cols = Math.max(1, Math.floor((bx1 - bx0) / Math.max(8, w * 0.04)));
    const rows = Math.max(1, Math.floor((horizonY - by0) / Math.max(10, h * 0.06)));
    const winRgb = mixRgb(skyHorizon, WINDOW_LIT_RGB, day.windowGlow);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const wx = bx0 + Math.round(((c + 0.5) / cols) * (bx1 - bx0));
        const wy = by0 + Math.round(((r + 0.5) / rows) * (horizonY - by0));
        blendPixel(buf, wx, wy, winRgb, 0.35 + day.windowGlow * 0.55);
        blendPixel(buf, wx + 1, wy, winRgb, 0.35 + day.windowGlow * 0.55);
      }
    }
  }
  const crownA = tintByDay(season.foliageA, day);
  const crownB = tintByDay(season.foliageB, day);
  const trunkRgb = tintByDay({ r: 78, g: 64, b: 56 }, day);
  const crownR = Math.max(6, Math.min(w, h) * 0.085);
  for (const txRatio of FIXED_TREE_X_RATIOS) {
    const tx = Math.round(txRatio * w);
    for (let y = horizonY - Math.round(crownR * 1.4); y < horizonY + 3; y += 1) {
      setOpaquePixel(buf, tx, y, trunkRgb); setOpaquePixel(buf, tx + 1, y, trunkRgb);
    }
    fillSoftDisc(buf, tx, horizonY - crownR * 1.65, crownR * 1.15, crownA, 0.96);
    fillSoftDisc(buf, tx - crownR * 0.45, horizonY - crownR * 1.4, crownR * 0.72, crownB, 0.85);
  }
}

function renderWeatherFx(
  buf: CutRgbaBuffer, seasonId: CutSeasonId, season: SeasonPaletteSpec, dayId: CutDayPhaseId, rand: () => number,
): void {
  const { width: w, height: h } = buf;
  const count = Math.max(16, Math.min(48, Math.round((w * h) / 1100)));
  if (seasonId === "summer-foliage") {
    if (dayId === "night") {
      for (let i = 0; i < count; i += 1) {
        const x0 = rand() * w;
        const y0 = rand() * h;
        const len = Math.max(6, h * (0.06 + rand() * 0.06));
        for (let s = 0; s < len; s += 1) {
          blendPixel(buf, Math.round(x0 - s * 0.24), Math.round(y0 + s), season.fxSecondary, 0.55 * (1 - s / len));
        }
      }
      return;
    }
    for (let y = 0; y < h; y += 1) {
      const fade = clamp01(1 - y / Math.max(1, h));
      for (let x = 0; x < w; x += 1) {
        const band = Math.sin(((x / Math.max(1, w)) * 0.72 + (y / Math.max(1, h)) * 0.28) * Math.PI * 5 + 0.35);
        if (band > 0.42) blendPixel(buf, x, y, season.fxPrimary, (band - 0.42) * 0.5 * fade);
      }
    }
    for (let i = 0; i < Math.round(count * 0.5); i += 1) fillSoftDisc(buf, rand() * w, rand() * h * 0.85, 2 + rand() * 4, season.fxPrimary, 0.4);
    return;
  }
  for (let i = 0; i < count; i += 1) {
    const color = i % 2 === 0 ? season.fxPrimary : season.fxSecondary;
    if (seasonId === "winter-snow") {
      fillSoftDisc(buf, rand() * w, rand() * h, Math.max(1.8, Math.min(w, h) * (0.012 + rand() * 0.018)), color, 0.65 + rand() * 0.25);
    } else {
      const rx = Math.max(2.2, Math.min(w, h) * (seasonId === "autumn-maple" ? 0.022 : 0.018) * (0.7 + rand() * 0.8));
      fillRotatedPetal(buf, rand() * w, rand() * h, rx, rx * 0.58, rand() * Math.PI * 2, color, 0.7 + rand() * 0.25);
    }
  }
}

export function generateSeasonEnvironmentLayers(input: {
  readonly width: number;
  readonly height: number;
  readonly season: CutSeasonId;
  readonly dayPhase: CutDayPhaseId;
  readonly baseThemeNameKo?: string;
  readonly seed?: number;
}): {
  readonly backdropLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly weatherFxLayer: CutProductionLayer & { readonly aiProvenance: undefined };
  readonly linkedMood: CutLightingMood;
  readonly summaryKo: string;
} {
  assertCutDimensions(input.width, input.height);
  const season = SEASON_SPECS[input.season];
  const day = DAY_SPECS[input.dayPhase];
  const themeName = input.baseThemeNameKo?.trim() || "기본 거리";
  const seasonLabel = CUT_SEASON_LABELS[input.season];
  const dayLabel = CUT_DAY_PHASE_LABELS[input.dayPhase];
  const rand = seededRandom(input.seed ?? 42);
  const backdropBuf = createCutRgbaBuffer(input.width, input.height);
  const weatherBuf = createCutRgbaBuffer(input.width, input.height);
  renderBackdrop(backdropBuf, season, day, input.dayPhase, rand);
  renderWeatherFx(weatherBuf, input.season, season, input.dayPhase, rand);
  return {
    backdropLayer: {
      id: `cut-season-backdrop-${input.season}-${input.dayPhase}`,
      name: `${themeName} · ${seasonLabel} · ${dayLabel} 배경`,
      role: "background", folder: CUT_PSD_FOLDERS.backgroundCrowd, rgba: backdropBuf,
      blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
      source: { isServerAi: false }, aiProvenance: undefined,
    },
    weatherFxLayer: {
      id: `cut-season-fx-${input.season}-${input.dayPhase}`,
      name: `${seasonLabel} · ${dayLabel} 대기 연출`,
      role: "foreground-fx", folder: CUT_PSD_FOLDERS.foregroundFx, rgba: weatherBuf,
      blendMode: "screen", opacity: 0.85, clipBelow: false, visible: true,
      source: { isServerAi: false }, aiProvenance: undefined,
    },
    linkedMood: day.linkedMood,
    summaryKo: `${themeName}에 ${seasonLabel}과 ${dayLabel} 조명을 적용해 배경·대기 레이어를 생성했어요.`,
  };
}
