import {
  assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, DEFAULT_CUT_INK_HEX,
  parseHexRgb, resolveCharacterPalette,
  type CutColoringOptions, type CutLayerSourceMeta, type CutLightingMood,
  type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

interface MoodLightingProfile {
  readonly shadowTint: CutRgb;
  readonly shadowOpacity: number;
  readonly highlightTint: CutRgb;
  readonly highlightOpacity: number;
  readonly lightDir: { readonly x: number; readonly y: number };
}

export const CUT_LIGHTING_PROFILES: Readonly<Record<CutLightingMood, MoodLightingProfile>> = Object.freeze({
  "neutral-day": { shadowTint: { r: 162, g: 168, b: 196 }, shadowOpacity: 0.42, highlightTint: { r: 255, g: 252, b: 244 }, highlightOpacity: 0.45, lightDir: { x: -0.6, y: -0.8 } },
  "warm-sunset": { shadowTint: { r: 128, g: 82, b: 112 }, shadowOpacity: 0.52, highlightTint: { r: 255, g: 196, b: 132 }, highlightOpacity: 0.62, lightDir: { x: 0.86, y: -0.5 } },
  "cool-night": { shadowTint: { r: 68, g: 84, b: 138 }, shadowOpacity: 0.62, highlightTint: { r: 168, g: 210, b: 255 }, highlightOpacity: 0.48, lightDir: { x: -0.45, y: -0.89 } },
  "dramatic-rim": { shadowTint: { r: 58, g: 52, b: 82 }, shadowOpacity: 0.72, highlightTint: { r: 255, g: 242, b: 214 }, highlightOpacity: 0.78, lightDir: { x: 0.92, y: -0.38 } },
  "soft-romance": { shadowTint: { r: 214, g: 176, b: 198 }, shadowOpacity: 0.34, highlightTint: { r: 255, g: 238, b: 246 }, highlightOpacity: 0.58, lightDir: { x: -0.3, y: -0.95 } },
});

export interface CutLayeredColoringResult {
  readonly mood: CutLightingMood;
  readonly baseColorLayer: CutProductionLayer;
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly layers: readonly [CutProductionLayer, CutProductionLayer, CutProductionLayer];
  readonly closedRegionCount: number;
  readonly exteriorPixelCount: number;
}

export interface CutDecomposedWebtoonLayersResult {
  readonly lineartLayer: CutProductionLayer;
  readonly baseColorLayer: CutProductionLayer;
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly layers: readonly [CutProductionLayer, CutProductionLayer, CutProductionLayer, CutProductionLayer];
}

function buildBarrierMask(lineart: CutRgbaBuffer): Uint8Array {
  const { width, height, data } = lineart;
  const mask = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
    const a = data[i + 3]!;
    if (a < 56) continue;
    const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    if (lum < 215 || a >= 140) mask[p] = 1;
  }
  return mask;
}

function morphPass(src: Uint8Array, width: number, height: number, radius: number, dilate: boolean): Uint8Array {
  if (radius <= 0) return src;
  const dst = new Uint8Array(src.length);
  const rSq = radius * radius;
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      let val = dilate ? 0 : 1;
      outer: for (let yy = y0; yy <= y1; yy += 1) {
        const dy = yy - y;
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx += 1) {
          const dx = xx - x;
          if (dx * dx + dy * dy > rSq + 1) continue;
          const v = src[row + xx]!;
          if (dilate && v === 1) { val = 1; break outer; }
          if (!dilate && v === 0) { val = 0; break outer; }
        }
      }
      dst[y * width + x] = val;
    }
  }
  return dst;
}

function floodFillLabels(barrier: Uint8Array, width: number, height: number) {
  const total = width * height;
  const labels = new Int32Array(total);
  const stack = new Int32Array(total);
  const floodFrom = (seeds: readonly number[], label: number): { size: number; avgY: number } => {
    let top = 0;
    for (const idx of seeds) {
      if (labels[idx] === 0 && barrier[idx] !== 1) { labels[idx] = label; stack[top++] = idx; }
    }
    let size = 0;
    let sumY = 0;
    while (top > 0) {
      const cur = stack[--top]!;
      size += 1;
      const x = cur % width;
      const y = (cur - x) / width;
      sumY += y;
      if (x > 0 && labels[cur - 1] === 0 && barrier[cur - 1] !== 1) { labels[cur - 1] = label; stack[top++] = cur - 1; }
      if (x + 1 < width && labels[cur + 1] === 0 && barrier[cur + 1] !== 1) { labels[cur + 1] = label; stack[top++] = cur + 1; }
      if (y > 0 && labels[cur - width] === 0 && barrier[cur - width] !== 1) { labels[cur - width] = label; stack[top++] = cur - width; }
      if (y + 1 < height && labels[cur + width] === 0 && barrier[cur + width] !== 1) { labels[cur + width] = label; stack[top++] = cur + width; }
    }
    return { size, avgY: sumY / Math.max(1, size) };
  };
  const border: number[] = [];
  for (let x = 0; x < width; x += 1) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y += 1) border.push(y * width, y * width + (width - 1));
  const exteriorCount = floodFrom(border, -1).size;
  const regionStats: { id: number; size: number; avgY: number }[] = [];
  let nextId = 1;
  for (let start = 0; start < total; start += 1) {
    if (labels[start] !== 0 || barrier[start] === 1) continue;
    const filled = floodFrom([start], nextId);
    regionStats.push({ id: nextId, size: filled.size, avgY: filled.avgY });
    nextId += 1;
  }
  return { labels, regionStats, exteriorCount };
}

function assignPaletteColor(avgY: number, height: number, size: number, index: number, palette: readonly CutRgb[]): CutRgb {
  if (size < 20) return palette[4]!;
  const yRatio = avgY / Math.max(1, height);
  if (yRatio < 0.24) return palette[0]!;
  if (yRatio < 0.38) return palette[1]!;
  if (yRatio < 0.66) return index % 2 === 0 ? palette[2]! : palette[4]!;
  return palette[3]!;
}

/**
 * 결정적 `$0` 로컬 3층 분리 채색 엔진.
 * 갭 클로징(형태학적 닫힘) → 닫힌 영역 플러드 필 → `밑색(normal)` + `셀 명암(multiply, clipBelow)` + `하이라이트(screen, clipBelow)`.
 */
export function generateLocalCutLayeredColoring(lineart: CutRgbaBuffer, options?: CutColoringOptions): CutLayeredColoringResult {
  assertCutRgbaBuffer(lineart);
  const { width, height } = lineart;
  const mood: CutLightingMood = options?.mood ?? "neutral-day";
  const profile = CUT_LIGHTING_PROFILES[mood];
  const gapCloseRadius = Number.isFinite(options?.gapCloseRadius) ? Math.max(0, Math.min(5, Math.round(options!.gapCloseRadius!))) : 2;
  const resolved = resolveCharacterPalette(options?.palette);
  const paletteRgb: readonly CutRgb[] = [
    parseHexRgb(resolved.hair), parseHexRgb(resolved.skin), parseHexRgb(resolved.primaryOutfit),
    parseHexRgb(resolved.secondaryOutfit), parseHexRgb(resolved.accent),
  ];
  const closedBarrier = gapCloseRadius > 0
    ? morphPass(morphPass(buildBarrierMask(lineart), width, height, gapCloseRadius, true), width, height, gapCloseRadius, false)
    : buildBarrierMask(lineart);
  const filled = floodFillLabels(closedBarrier, width, height);
  const regionColorMap = new Map<number, CutRgb>();
  filled.regionStats.forEach((stat, idx) => regionColorMap.set(stat.id, assignPaletteColor(stat.avgY, height, stat.size, idx, paletteRgb)));

  const baseBuf = createCutRgbaBuffer(width, height);
  const paintedMask = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < width * height; p += 1, i += 4) {
    const label = filled.labels[p]!;
    if (label <= 0) continue;
    const rgb = regionColorMap.get(label)!;
    baseBuf.data[i] = rgb.r; baseBuf.data[i + 1] = rgb.g; baseBuf.data[i + 2] = rgb.b; baseBuf.data[i + 3] = 255;
    paintedMask[p] = 1;
  }
  // 선화 밑으로 1px 번짐 채우기를 넣어 경계 틈을 방지한다.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (paintedMask[p] === 1 || filled.labels[p] === -1) continue;
      for (const n of [x > 0 ? p - 1 : -1, x + 1 < width ? p + 1 : -1, y > 0 ? p - width : -1, y + 1 < height ? p + width : -1]) {
        if (n >= 0 && paintedMask[n] === 1) {
          const ni = n * 4; const i = p * 4;
          baseBuf.data[i] = baseBuf.data[ni]!; baseBuf.data[i + 1] = baseBuf.data[ni + 1]!; baseBuf.data[i + 2] = baseBuf.data[ni + 2]!; baseBuf.data[i + 3] = 255;
          paintedMask[p] = 2;
          break;
        }
      }
    }
  }

  const shadowBuf = createCutRgbaBuffer(width, height);
  const highlightBuf = createCutRgbaBuffer(width, height);
  const dirLen = Math.hypot(profile.lightDir.x, profile.lightDir.y) || 1;
  const lx = (options?.shadowOffset ? -options.shadowOffset.x : profile.lightDir.x) / dirLen;
  const ly = (options?.shadowOffset ? -options.shadowOffset.y : profile.lightDir.y) / dirLen;
  const bandPx = Math.max(2, Math.min(18, Math.round(Math.min(width, height) * 0.065)));
  const rimPx = Math.max(1, Math.round(bandPx * 0.55));
  const shadowAlpha = Math.round(clamp01(options?.shadowStrength ?? profile.shadowOpacity) * 255);
  const highlightAlpha = Math.round(clamp01(options?.highlightStrength ?? profile.highlightOpacity) * 255);
  const isOutside = (px: number, py: number): boolean => px < 0 || py < 0 || px >= width || py >= height || paintedMask[py * width + px] === 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (paintedMask[p] === 0) continue;
      const i = p * 4;
      if (isOutside(Math.round(x - lx * bandPx), Math.round(y - ly * bandPx))) {
        shadowBuf.data[i] = profile.shadowTint.r; shadowBuf.data[i + 1] = profile.shadowTint.g; shadowBuf.data[i + 2] = profile.shadowTint.b; shadowBuf.data[i + 3] = shadowAlpha;
      }
      if (isOutside(Math.round(x + lx * rimPx), Math.round(y + ly * rimPx))) {
        highlightBuf.data[i] = profile.highlightTint.r; highlightBuf.data[i + 1] = profile.highlightTint.g; highlightBuf.data[i + 2] = profile.highlightTint.b; highlightBuf.data[i + 3] = highlightAlpha;
      }
    }
  }
  const baseColorLayer: CutProductionLayer = { id: "cut-color-base", name: "밑색", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: baseBuf, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } };
  const celShadowLayer: CutProductionLayer = { id: "cut-color-shadow", name: "셀 명암", role: "cel-shadow", folder: CUT_PSD_FOLDERS.characterColor, rgba: shadowBuf, blendMode: "multiply", opacity: 1, clipBelow: true, visible: true, source: { isServerAi: false } };
  const highlightLayer: CutProductionLayer = { id: "cut-color-highlight", name: "하이라이트", role: "highlight", folder: CUT_PSD_FOLDERS.characterColor, rgba: highlightBuf, blendMode: "screen", opacity: 1, clipBelow: true, visible: true, source: { isServerAi: false } };
  return { mood, baseColorLayer, celShadowLayer, highlightLayer, layers: [baseColorLayer, celShadowLayer, highlightLayer], closedRegionCount: filled.regionStats.length, exteriorPixelCount: filled.exteriorCount };
}

/**
 * 단일 AI 채색 이미지를 휘도·채도·에지 마스크 기준으로
 * `선화 / 밑색 / 셀 명암(multiply) / 하이라이트(screen)` 4개 편집 레이어로 역분해한다.
 */
export function decomposeAiColoredImageToWebtoonLayers(
  colored: CutRgbaBuffer,
  options?: {
    readonly mood?: CutLightingMood; readonly source?: CutLayerSourceMeta;
    readonly edgeThreshold?: number; readonly shadowLuminance?: number;
    readonly highlightLuminance?: number; readonly inkColor?: string;
  },
): CutDecomposedWebtoonLayersResult {
  assertCutRgbaBuffer(colored);
  const { width, height, data } = colored;
  const profile = CUT_LIGHTING_PROFILES[options?.mood ?? "neutral-day"];
  const source: CutLayerSourceMeta = options?.source ?? { isServerAi: true, provider: "server", model: "unknown", transport: "server" };
  const edgeThreshold = Number.isFinite(options?.edgeThreshold) ? Math.max(0, Math.min(255, options!.edgeThreshold!)) : 48;
  const shadowLum = Number.isFinite(options?.shadowLuminance) ? Math.max(0, Math.min(255, options!.shadowLuminance!)) : 96;
  const highlightLum = Number.isFinite(options?.highlightLuminance) ? Math.max(0, Math.min(255, options!.highlightLuminance!)) : 208;
  const inkRgb = parseHexRgb(options?.inkColor ?? DEFAULT_CUT_INK_HEX, { r: 30, g: 28, b: 36 });
  const lum = new Float32Array(width * height);
  for (let p = 0, i = 0; p < width * height; p += 1, i += 4) lum[p] = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  const [lineBuf, baseBuf, shadowBuf, highlightBuf] = [createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height)];

  for (let y = 0; y < height; y += 1) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      const i = p * 4;
      const a = data[i + 3]!;
      if (a <= 4) continue;
      const r = data[i]!; const g = data[i + 1]!; const b = data[i + 2]!;
      const maxC = Math.max(r, g, b);
      const sat = maxC > 0 ? (maxC - Math.min(r, g, b)) / maxC : 0;
      const xm = Math.max(0, x - 1); const xp = Math.min(width - 1, x + 1);
      const edge = Math.hypot(lum[y * width + xp]! - lum[y * width + xm]!, lum[yp * width + x]! - lum[ym * width + x]!);
      const l = lum[p]!;
      const lift = l < shadowLum ? 1.18 : l > highlightLum ? 0.92 : 1;
      baseBuf.data[i] = Math.min(255, Math.round(r * lift)); baseBuf.data[i + 1] = Math.min(255, Math.round(g * lift)); baseBuf.data[i + 2] = Math.min(255, Math.round(b * lift)); baseBuf.data[i + 3] = a;
      if (edge >= edgeThreshold && (l < 150 || sat < 0.35)) {
        lineBuf.data[i] = inkRgb.r; lineBuf.data[i + 1] = inkRgb.g; lineBuf.data[i + 2] = inkRgb.b;
        lineBuf.data[i + 3] = Math.round(clamp01((edge - edgeThreshold * 0.5) / 140) * a);
      } else if (l < shadowLum) {
        shadowBuf.data[i] = profile.shadowTint.r; shadowBuf.data[i + 1] = profile.shadowTint.g; shadowBuf.data[i + 2] = profile.shadowTint.b;
        shadowBuf.data[i + 3] = Math.round(clamp01((shadowLum - l) / Math.max(1, shadowLum)) * 0.85 * a);
      } else if (l > highlightLum) {
        highlightBuf.data[i] = profile.highlightTint.r; highlightBuf.data[i + 1] = profile.highlightTint.g; highlightBuf.data[i + 2] = profile.highlightTint.b;
        highlightBuf.data[i + 3] = Math.round(clamp01((l - highlightLum) / Math.max(1, 255 - highlightLum)) * 0.9 * a);
      }
    }
  }
  const lineartLayer: CutProductionLayer = { id: "cut-ai-lineart", name: "선화", role: "lineart", folder: CUT_PSD_FOLDERS.characterColor, rgba: lineBuf, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source };
  const baseColorLayer: CutProductionLayer = { id: "cut-ai-base", name: "밑색", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: baseBuf, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source };
  const celShadowLayer: CutProductionLayer = { id: "cut-ai-shadow", name: "셀 명암", role: "cel-shadow", folder: CUT_PSD_FOLDERS.characterColor, rgba: shadowBuf, blendMode: "multiply", opacity: 1, clipBelow: true, visible: true, source };
  const highlightLayer: CutProductionLayer = { id: "cut-ai-highlight", name: "하이라이트", role: "highlight", folder: CUT_PSD_FOLDERS.characterColor, rgba: highlightBuf, blendMode: "screen", opacity: 1, clipBelow: true, visible: true, source };
  return { lineartLayer, baseColorLayer, celShadowLayer, highlightLayer, layers: [baseColorLayer, celShadowLayer, highlightLayer, lineartLayer] };
}
