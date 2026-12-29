import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import { CUT_LIGHTING_PROFILES } from "./cut-layered-coloring-engine";
import {
  assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, DEFAULT_CUT_INK_HEX, parseHexRgb,
  type CutBlendMode, type CutLayerSourceMeta, type CutLightingMood, type CutProductionLayer,
  type CutProductionLayerRole, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";
import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { El } from "../studio-element-model";

export const CHARACTER_COLOR_PIN_SLOTS = ["A", "B", "C", "D", "E", "F"] as const;
export type CharacterColorPinSlot = (typeof CHARACTER_COLOR_PIN_SLOTS)[number];
export const MULTI_COLOR_OUTPUT_MODES = ["merged-single", "base-only", "base-shadow-2step", "base-shadow-highlight"] as const;
export type MultiColorOutputMode = (typeof MULTI_COLOR_OUTPUT_MODES)[number];
export const MULTI_COLOR_OUTPUT_MODE_LABELS: Readonly<Record<MultiColorOutputMode, string>> = Object.freeze({ "merged-single": "한 장 병합", "base-only": "밑색만", "base-shadow-2step": "밑색 + 2단 명암", "base-shadow-highlight": "밑색 + 명암 + 하이라이트" });
export interface CharacterColorPin { readonly slot: CharacterColorPinSlot; readonly xRatio: number; readonly yRatio: number; readonly colorHex: string; readonly secondaryHex?: string; readonly labelKo?: string; readonly radiusRatio?: number; }
export interface MultiCharacterPinColoringInput { readonly lineartRgba: CutRgbaBuffer; readonly pins: readonly CharacterColorPin[]; readonly outputMode: MultiColorOutputMode; readonly mood: CutLightingMood; readonly preserveSource?: CutLayerSourceMeta; }
export interface MultiCharacterPinColoringResult { readonly outputMode: MultiColorOutputMode; readonly mood: CutLightingMood; readonly appliedSlots: readonly CharacterColorPinSlot[]; readonly paintedPixelCount: number; readonly regionCount: number; readonly layers: readonly CutProductionLayer[]; }
export const CUSTOM_ART_STYLE_SQLITE_NAMESPACE = "studio-custom-art-style-library";
export const CUSTOM_ART_STYLE_SQLITE_KEY = "preset-entries";
export const CUSTOM_ART_STYLE_MAX_PRESETS = 24;
const STYLE_SCHEMA_VERSION = 1;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const DIRS: readonly (readonly [number, number])[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
export type CustomArtStyleDatabase = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
export interface CustomArtStylePreset { readonly id: string; readonly labelKo: string; readonly createdAtIso: string; readonly referenceCount: number; readonly lineWeightPx: number; readonly inkHex: string; readonly paletteHexes: readonly string[]; readonly contrastRatio: number; readonly saturationBias: number; readonly warmthBias: number; readonly grainStrength: number; }
export interface StyleOrCharacterSwapOptions { readonly targetFrameIds?: readonly string[]; readonly nextStrokeHex?: string; readonly nextBgHex?: string; readonly swapCharacterFrom?: string; readonly swapCharacterTo?: string; }
interface StoredStyleEnvelope { readonly schemaVersion: 1; readonly presets: readonly CustomArtStylePreset[]; }
interface RegionComp { readonly id: number; readonly size: number; readonly cx: number; readonly cy: number; readonly minX: number; readonly maxX: number; readonly touchesBorder: boolean; }

let presetIdSeq = 0;
const clampNum = (v: number, min: number, max: number, fb: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb);
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const clampByte = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v))) : 0);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;
const hexByte = (n: number): string => clampByte(n).toString(16).padStart(2, "0").toUpperCase();
const rgbToHex = (c: CutRgb): string => `#${hexByte(c.r)}${hexByte(c.g)}${hexByte(c.b)}`;
const normalizeHexStrict = (v: unknown): string | null => (typeof v === "string" && HEX_RE.test(v.trim()) ? rgbToHex(parseHexRgb(v.trim())) : null);
const setPx = (d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number): void => { d[i] = clampByte(r); d[i + 1] = clampByte(g); d[i + 2] = clampByte(b); d[i + 3] = clampByte(a); };
const makeLayer = (
  id: string, name: string, role: CutProductionLayerRole, rgba: CutRgbaBuffer, blendMode: CutBlendMode, clipBelow: boolean, source: CutLayerSourceMeta,
): CutProductionLayer => ({ id, name, role, folder: CUT_PSD_FOLDERS.characterColor, rgba, blendMode, opacity: 1, clipBelow, visible: true, source: { ...source } });

function buildInkBarrier(lineart: CutRgbaBuffer): Uint8Array {
  const { width, height, data } = lineart; const barrier = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < barrier.length; p += 1, i += 4) if (data[i + 3]! >= 56 && (luma(data[i]!, data[i + 1]!, data[i + 2]!) < 215 || data[i + 3]! >= 140)) barrier[p] = 1;
  return barrier;
}

function labelNonBarrierRegions(barrier: Uint8Array, width: number, height: number) {
  const total = width * height; const labels = new Int32Array(total); const stack = new Int32Array(total); const components: RegionComp[] = [];
  let nextId = 1;
  for (let start = 0; start < total; start += 1) {
    if (labels[start] !== 0 || barrier[start] === 1) continue;
    let top = 0; labels[start] = nextId; stack[top++] = start;
    let [size, sumX, sumY, minX, maxX] = [0, 0, 0, width, 0]; let touchesBorder = false;
    while (top > 0) {
      const cur = stack[--top]!; const x = cur % width; const y = (cur - x) / width;
      size += 1; sumX += x; sumY += y; if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesBorder = true;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx; const ny = y + dy; const ni = ny * width + nx;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && labels[ni] === 0 && barrier[ni] === 0) { labels[ni] = nextId; stack[top++] = ni; }
      }
    }
    components.push({ id: nextId++, size, cx: sumX / size, cy: sumY / size, minX, maxX, touchesBorder });
  }
  return { labels, components };
}

function snapPinToOpen(barrier: Uint8Array, width: number, height: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x))); const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
  if (barrier[cy * width + cx] === 0) return cy * width + cx;
  for (let r = 1; r <= 4; r += 1) for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) {
    const nx = cx + dx; const ny = cy + dy;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && barrier[ny * width + nx] === 0) return ny * width + nx;
  }
  return -1;
}

function compositeOverlay(dst: Uint8ClampedArray, i: number, src: Uint8ClampedArray, mode: "multiply" | "screen"): void {
  const sa = src[i + 3]! / 255; const da = dst[i + 3]! / 255; const outA = sa + da * (1 - sa);
  if (sa <= 0 || outA <= 0) return;
  for (let c = 0; c < 3; c += 1) {
    const d = dst[i + c]!; const s = src[i + c]!;
    dst[i + c] = clampByte(da > 0 ? lerp(d, mode === "multiply" ? (d * s) / 255 : 255 - ((255 - d) * (255 - s)) / 255, sa) : s);
  }
  dst[i + 3] = clampByte(outA * 255);
}

/** A~F 다중 인물 핀과 먹선 장벽 기반 영역 할당으로 번짐 없는 컷 채색 레이어를 생성한다. */
export function colorizeMultiCharacterWithPins(input: MultiCharacterPinColoringInput): MultiCharacterPinColoringResult {
  assertCutRgbaBuffer(input.lineartRgba);
  if (input.pins.length === 0) throw new RangeError("최소 1개 이상의 캐릭터 채색 핀이 필요해요.");
  if (!MULTI_COLOR_OUTPUT_MODES.includes(input.outputMode)) throw new RangeError(`지원하지 않는 채색 출력 모드예요: ${String(input.outputMode)}`);
  const { width, height } = input.lineartRgba; const total = width * height;
  const barrier = buildInkBarrier(input.lineartRgba);
  const { labels, components } = labelNonBarrierRegions(barrier, width, height);
  const pinCoords = input.pins.map((pin) => {
    const px = clamp01(pin.xRatio) * (width - 1); const py = clamp01(pin.yRatio) * (height - 1);
    const openIdx = snapPinToOpen(barrier, width, height, px, py);
    return {
      pin, px, py, openIdx, compId: openIdx >= 0 ? labels[openIdx]! : 0,
      rgb: parseHexRgb(pin.colorHex, { r: 75, g: 108, b: 150 }),
      secondaryRgb: pin.secondaryHex ? parseHexRgb(pin.secondaryHex) : null,
      weight: clampNum(pin.radiusRatio ?? 0.35, 0.05, 1, 0.35),
    };
  });
  const compPinIndices = new Map<number, number[]>();
  pinCoords.forEach((e, idx) => { if (e.compId > 0) compPinIndices.set(e.compId, [...(compPinIndices.get(e.compId) ?? []), idx]); });
  const ownerPin = new Int16Array(total).fill(-1); const useSecondary = new Uint8Array(total); const queue = new Int32Array(total);
  const compOwner = new Int16Array(components.length + 1).fill(-1);
  const compSecondary = new Uint8Array(components.length + 1);
  for (const comp of components) {
    const direct = compPinIndices.get(comp.id);
    if (direct?.length === 1) {
      compOwner[comp.id] = direct[0]!;
    } else if (direct && direct.length > 1) {
      let head = 0; let tail = 0;
      for (const pinIdx of direct) { const seed = pinCoords[pinIdx]!.openIdx; if (seed >= 0 && ownerPin[seed] === -1) { ownerPin[seed] = pinIdx; queue[tail++] = seed; } }
      while (head < tail) {
        const cur = queue[head++]!; const x = cur % width; const y = (cur - x) / width; const pinIdx = ownerPin[cur]!;
        for (const [dx, dy] of DIRS) {
          const nx = x + dx; const ny = y + dy; const ni = ny * width + nx;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && labels[ni] === comp.id && ownerPin[ni] === -1) { ownerPin[ni] = pinIdx; queue[tail++] = ni; }
        }
      }
    } else if (!comp.touchesBorder) {
      let bestIdx = 0; let bestScore = Number.POSITIVE_INFINITY;
      pinCoords.forEach((e, idx) => { const s = Math.hypot(comp.cx - e.px, comp.cy - e.py) / e.weight; if (s < bestScore) { bestScore = s; bestIdx = idx; } });
      compOwner[comp.id] = bestIdx;
      if (pinCoords[bestIdx]!.secondaryRgb !== null) compSecondary[comp.id] = 1;
    }
  }
  for (let p = 0; p < total; p += 1) {
    if (ownerPin[p] !== -1) continue;
    const cid = labels[p]!;
    if (cid > 0 && compOwner[cid]! >= 0) {
      ownerPin[p] = compOwner[cid]!;
      if (compSecondary[cid] === 1) useSecondary[p] = 1;
    }
  }
  const baseBuf = createCutRgbaBuffer(width, height); const paintedMask = new Uint8Array(total); let paintedPixelCount = 0;
  for (let p = 0, i = 0; p < total; p += 1, i += 4) {
    const idx = ownerPin[p]!; if (idx < 0) continue;
    const e = pinCoords[idx]!; const c = useSecondary[p] === 1 && e.secondaryRgb ? e.secondaryRgb : e.rgb;
    setPx(baseBuf.data, i, c.r, c.g, c.b, 255); paintedMask[p] = 1; paintedPixelCount += 1;
  }
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const p = y * width + x; if (barrier[p] !== 1) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx; const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height && paintedMask[ny * width + nx] === 1) {
        const n = ny * width + nx; baseBuf.data.set(baseBuf.data.subarray(n * 4, n * 4 + 4), p * 4); paintedMask[p] = 2; break;
      }
    }
  }
  const profile = CUT_LIGHTING_PROFILES[input.mood];
  const dirLen = Math.hypot(profile.lightDir.x, profile.lightDir.y) || 1;
  const [lx, ly] = [profile.lightDir.x / dirLen, profile.lightDir.y / dirLen];
  const bandPx = Math.max(2, Math.min(18, Math.round(Math.min(width, height) * 0.065)));
  const [deepPx, rimPx] = [Math.max(1, Math.round(bandPx * 0.45)), Math.max(1, Math.round(bandPx * 0.55))];
  const [shadow1Buf, shadow2Buf, highlightBuf] = [createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height), createCutRgbaBuffer(width, height)];
  const isOut = (px: number, py: number): boolean => px < 0 || py < 0 || px >= width || py >= height || paintedMask[py * width + px] === 0;
  const [a1, a2, aHi] = [Math.round(profile.shadowOpacity * 255), Math.round(clamp01(profile.shadowOpacity * 1.25) * 255), Math.round(profile.highlightOpacity * 255)];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const p = y * width + x; if (paintedMask[p] === 0) continue; const i = p * 4;
    if (isOut(Math.round(x - lx * bandPx), Math.round(y - ly * bandPx))) setPx(shadow1Buf.data, i, profile.shadowTint.r, profile.shadowTint.g, profile.shadowTint.b, a1);
    if (isOut(Math.round(x - lx * deepPx), Math.round(y - ly * deepPx))) setPx(shadow2Buf.data, i, profile.shadowTint.r * 0.72, profile.shadowTint.g * 0.72, profile.shadowTint.b * 0.78, a2);
    if (isOut(Math.round(x + lx * rimPx), Math.round(y + ly * rimPx))) setPx(highlightBuf.data, i, profile.highlightTint.r, profile.highlightTint.g, profile.highlightTint.b, aHi);
  }
  const src: CutLayerSourceMeta = input.preserveSource ? { ...input.preserveSource } : { isServerAi: false };
  const lineBuf = createCutRgbaBuffer(width, height); lineBuf.data.set(input.lineartRgba.data);
  const baseLayer = makeLayer("cut-pin-base", "다중 핀 밑색", "base-color", baseBuf, "normal", false, src);
  const shadow1Layer = makeLayer("cut-pin-shadow-1", "1단 셀 명암", "cel-shadow", shadow1Buf, "multiply", true, src);
  const shadow2Layer = makeLayer("cut-pin-shadow-2", "2단 깊은 명암", "cel-shadow", shadow2Buf, "multiply", true, src);
  const highlightLayer = makeLayer("cut-pin-highlight", "하이라이트", "highlight", highlightBuf, "screen", true, src);
  const lineartLayer = makeLayer("cut-pin-lineart", "선화", "lineart", lineBuf, "multiply", false, src);
  let layers: readonly CutProductionLayer[];
  if (input.outputMode === "merged-single") {
    const mergedBuf = createCutRgbaBuffer(width, height); mergedBuf.data.set(baseBuf.data);
    for (let i = 0; i < total * 4; i += 4) {
      compositeOverlay(mergedBuf.data, i, shadow1Buf.data, "multiply");
      compositeOverlay(mergedBuf.data, i, highlightBuf.data, "screen");
      compositeOverlay(mergedBuf.data, i, lineBuf.data, "multiply");
    }
    layers = [makeLayer("cut-pin-merged", "다중 핀 채색 통합", "base-color", mergedBuf, "normal", false, src)];
  } else {
    layers = input.outputMode === "base-only" ? [baseLayer, lineartLayer]
      : input.outputMode === "base-shadow-2step" ? [baseLayer, shadow1Layer, shadow2Layer, lineartLayer]
      : [baseLayer, shadow1Layer, highlightLayer, lineartLayer];
  }
  return {
    outputMode: input.outputMode, mood: input.mood, appliedSlots: [...new Set(input.pins.map((p) => p.slot))],
    paintedPixelCount, regionCount: components.filter((c) => !c.touchesBorder || compPinIndices.has(c.id)).length, layers,
  };
}

/** 캐릭터 시트가 없을 때 이전 컷의 핀 색상을 다음 컷 실루엣 중심으로 자동 승계한다. */
export function inheritCharacterPinsToNextCut(prevPins: readonly CharacterColorPin[], nextLineartRgba: CutRgbaBuffer): readonly CharacterColorPin[] {
  assertCutRgbaBuffer(nextLineartRgba);
  if (prevPins.length === 0) return [];
  const { width, height } = nextLineartRgba;
  const interiors = labelNonBarrierRegions(buildInkBarrier(nextLineartRgba), width, height).components
    .filter((c) => !c.touchesBorder && c.size >= Math.max(4, Math.floor(width * height * 0.0005))).sort((a, b) => a.minX - b.minX);
  const clusters: { minX: number; maxX: number; sumX: number; sumY: number; size: number }[] = [];
  const gap = Math.max(2, Math.round(width * 0.02));
  for (const c of interiors) {
    const t = clusters.find((k) => c.minX <= k.maxX + gap && c.maxX >= k.minX - gap);
    if (t) { t.minX = Math.min(t.minX, c.minX); t.maxX = Math.max(t.maxX, c.maxX); t.sumX += c.cx * c.size; t.sumY += c.cy * c.size; t.size += c.size; }
    else clusters.push({ minX: c.minX, maxX: c.maxX, sumX: c.cx * c.size, sumY: c.cy * c.size, size: c.size });
  }
  const cands = clusters.length >= prevPins.length
    ? clusters.map((c) => ({ xRatio: c.sumX / c.size / Math.max(1, width - 1), yRatio: c.sumY / c.size / Math.max(1, height - 1) }))
    : interiors.map((c) => ({ xRatio: c.cx / Math.max(1, width - 1), yRatio: c.cy / Math.max(1, height - 1) }));
  const used = new Set<number>();
  return prevPins.map((pin) => {
    let bestIdx = -1; let bestDist = Number.POSITIVE_INFINITY;
    cands.forEach((cand, idx) => { if (!used.has(idx)) { const d = Math.hypot(cand.xRatio - clamp01(pin.xRatio), cand.yRatio - clamp01(pin.yRatio)); if (d < bestDist) { bestDist = d; bestIdx = idx; } } });
    if (bestIdx >= 0) used.add(bestIdx);
    const chosen = bestIdx >= 0 ? cands[bestIdx]! : { xRatio: pin.xRatio, yRatio: pin.yRatio };
    return { ...pin, xRatio: roundTo(clamp01(chosen.xRatio), 4), yRatio: roundTo(clamp01(chosen.yRatio), 4) };
  });
}

function createStylePresetId(): string {
  presetIdSeq += 1;
  const cryptoApi = (globalThis as { readonly crypto?: { readonly randomUUID?: () => string } }).crypto;
  return cryptoApi?.randomUUID ? `art-style-${cryptoApi.randomUUID()}` : `art-style-${Date.now().toString(36)}-${presetIdSeq.toString(36)}`;
}

/** 1~3장의 참고 이미지에서 선 굵기·먹선색·6색 팔레트·대비·채도·온기·질감을 추출해 화풍 프리셋을 만든다. */
export function learnCustomArtStyleFromReferences(buffers: readonly CutRgbaBuffer[], labelKo: string): CustomArtStylePreset {
  if (buffers.length < 1 || buffers.length > 3) throw new RangeError("참고 이미지는 1~3장 사이로 등록해야 해요.");
  const cleanLabel = labelKo.trim().slice(0, 80);
  if (!cleanLabel) throw new RangeError("화풍 프리셋 이름이 비어 있어요.");
  let [inkR, inkG, inkB, inkCount, runSum, runCount, satSum, warmSum, nonInkCount, grainSum, grainCount] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const lumHist = new Uint32Array(256);
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (const buf of buffers) {
    assertCutRgbaBuffer(buf); const { width, height, data } = buf;
    for (let y = 0; y < height; y += 1) {
      let curRun = 0;
      const flushRun = () => { if (curRun > 0 && curRun <= 24) { runSum += curRun; runCount += 1; } curRun = 0; };
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4; const a = data[i + 3]!; if (a < 64) { flushRun(); continue; }
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]; const lum = luma(r, g, b);
        lumHist[clampByte(lum)] = (lumHist[clampByte(lum)] ?? 0) + 1;
        if (lum < 90 && a >= 128) { inkR += r; inkG += g; inkB += b; inkCount += 1; curRun += 1; }
        else {
          flushRun();
          const maxC = Math.max(r, g, b); satSum += maxC > 0 ? (maxC - Math.min(r, g, b)) / maxC : 0;
          warmSum += (r - b) / 255; nonInkCount += 1;
          if (x > 0 && x + 1 < width) { grainSum += Math.abs(lum - (luma(data[i - 4]!, data[i - 3]!, data[i - 2]!) + luma(data[i + 4]!, data[i + 5]!, data[i + 6]!)) * 0.5); grainCount += 1; }
        }
        const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        const s = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
        s.count += 1; s.r += r; s.g += g; s.b += b; buckets.set(key, s);
      }
      flushRun();
    }
  }
  const totalOpaque = lumHist.reduce((acc, v) => acc + v, 0);
  const pctLum = (p: number): number => {
    if (totalOpaque === 0) return p > 0.5 ? 240 : 30;
    let seen = 0; for (let l = 0; l < 256; l += 1) { seen += lumHist[l]!; if (seen >= totalOpaque * p) return l; }
    return 255;
  };
  const inkHex = inkCount > 0 ? rgbToHex({ r: inkR / inkCount, g: inkG / inkCount, b: inkB / inkCount }) : DEFAULT_CUT_INK_HEX;
  const palette: string[] = [];
  for (const b of [...buckets.values()].sort((a, b) => b.count - a.count)) {
    const hex = rgbToHex({ r: b.r / b.count, g: b.g / b.count, b: b.b / b.count });
    if (!palette.includes(hex)) palette.push(hex); if (palette.length >= 6) break;
  }
  for (const fb of [inkHex, "#F5EFE6", "#C8B8A2", "#6E85A3", "#D97C6C", "#3A4252"]) if (palette.length < 6 && !palette.includes(fb)) palette.push(fb);
  while (palette.length < 6) palette.push(inkHex);
  return {
    id: createStylePresetId(), labelKo: cleanLabel, createdAtIso: new Date().toISOString(), referenceCount: buffers.length,
    lineWeightPx: roundTo(clampNum(runCount > 0 ? runSum / runCount : 1.6, 0.4, 12, 1.6), 2), inkHex, paletteHexes: palette.slice(0, 6),
    contrastRatio: roundTo(clampNum((pctLum(0.95) / 255 + 0.05) / (pctLum(0.05) / 255 + 0.05), 1, 21, 4.5), 2),
    saturationBias: roundTo(clampNum(nonInkCount > 0 ? (satSum / nonInkCount - 0.4) / 0.6 : 0, -1, 1, 0), 3),
    warmthBias: roundTo(clampNum(nonInkCount > 0 ? warmSum / nonInkCount : 0, -1, 1, 0), 3),
    grainStrength: roundTo(clampNum(grainCount > 0 ? grainSum / grainCount / 64 : 0.08, 0, 1, 0.08), 3),
  };
}

function validatePresetStrict(raw: unknown): CustomArtStylePreset | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : ""; const labelKo = typeof o.labelKo === "string" ? o.labelKo.trim() : "";
  const createdAtIso = typeof o.createdAtIso === "string" ? o.createdAtIso.trim() : ""; const inkHex = normalizeHexStrict(o.inkHex);
  if (!id || id.length > 120 || !labelKo || labelKo.length > 80 || !createdAtIso || createdAtIso.length > 40 || !inkHex) return null;
  if (!Array.isArray(o.paletteHexes) || o.paletteHexes.length !== 6) return null;
  const paletteHexes = o.paletteHexes.map((hex) => normalizeHexStrict(hex));
  if (paletteHexes.some((h) => h === null)) return null;
  const [rc, lw, cr, sb, wb, gs] = [o.referenceCount, o.lineWeightPx, o.contrastRatio, o.saturationBias, o.warmthBias, o.grainStrength].map((v) => (typeof v === "number" ? v : Number.NaN));
  if (!Number.isInteger(rc) || rc! < 1 || rc! > 3 || ![lw, cr, sb, wb, gs].every(Number.isFinite)) return null;
  if (lw! < 0.2 || lw! > 20 || cr! < 1 || cr! > 21 || sb! < -1 || sb! > 1 || wb! < -1 || wb! > 1 || gs! < 0 || gs! > 1) return null;
  return { id, labelKo, createdAtIso, referenceCount: rc!, lineWeightPx: roundTo(lw!, 2), inkHex, paletteHexes: paletteHexes as string[], contrastRatio: roundTo(cr!, 2), saturationBias: roundTo(sb!, 3), warmthBias: roundTo(wb!, 3), grainStrength: roundTo(gs!, 3) };
}

const openStyleDb = async (): Promise<CustomArtStyleDatabase> => requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());

function decodeStoredPresets(raw: string | null): readonly CustomArtStylePreset[] {
  if (raw === null) return [];
  if (raw.length > 1024 * 1024) throw new Error("화풍 라이브러리 저장 한도를 초과했어요.");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("화풍 라이브러리 SQLite 데이터가 손상됐어요.");
  const env = parsed as Record<string, unknown>;
  if (env.schemaVersion !== STYLE_SCHEMA_VERSION || !Array.isArray(env.presets) || env.presets.length > CUSTOM_ART_STYLE_MAX_PRESETS) throw new Error("화풍 라이브러리 SQLite 형식이 올바르지 않아요.");
  const out: CustomArtStylePreset[] = []; const ids = new Set<string>();
  for (const item of env.presets) {
    const clean = validatePresetStrict(item);
    if (!clean || ids.has(clean.id) || JSON.stringify(clean) !== JSON.stringify(item)) throw new Error("화풍 라이브러리 항목이 손상됐어요.");
    ids.add(clean.id); out.push(clean);
  }
  return out;
}

export async function loadCustomArtStylePresets(database?: CustomArtStyleDatabase): Promise<readonly CustomArtStylePreset[]> {
  return decodeStoredPresets(await (database ?? await openStyleDb()).kvGet(CUSTOM_ART_STYLE_SQLITE_NAMESPACE, CUSTOM_ART_STYLE_SQLITE_KEY));
}

async function mutateStyleLibrary(update: (p: readonly CustomArtStylePreset[]) => readonly CustomArtStylePreset[], database?: CustomArtStyleDatabase): Promise<readonly CustomArtStylePreset[]> {
  const target = database ?? await openStyleDb();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const raw = await target.kvGet(CUSTOM_ART_STYLE_SQLITE_NAMESPACE, CUSTOM_ART_STYLE_SQLITE_KEY);
    const next = update(decodeStoredPresets(raw));
    const payload: StoredStyleEnvelope = { schemaVersion: STYLE_SCHEMA_VERSION, presets: next };
    if (await target.kvCompareAndSet(CUSTOM_ART_STYLE_SQLITE_NAMESPACE, CUSTOM_ART_STYLE_SQLITE_KEY, raw, JSON.stringify(payload))) return next;
  }
  throw new Error("화풍 라이브러리가 동시에 변경됐어요. 다시 시도해 주세요.");
}

export async function saveCustomArtStylePreset(preset: CustomArtStylePreset, database?: CustomArtStyleDatabase): Promise<readonly CustomArtStylePreset[]> {
  const clean = validatePresetStrict(preset);
  if (!clean) throw new RangeError("화풍 프리셋 값이 올바르지 않아요. 색상 HEX와 수치를 확인해 주세요.");
  return mutateStyleLibrary((prev) => [clean, ...prev.filter((p) => p.id !== clean.id)].slice(0, CUSTOM_ART_STYLE_MAX_PRESETS), database);
}

export async function deleteCustomArtStylePreset(id: string, database?: CustomArtStyleDatabase): Promise<readonly CustomArtStylePreset[]> {
  return mutateStyleLibrary((prev) => prev.filter((p) => p.id !== id), database);
}

/** 두 커스텀 화풍 프리셋을 비율(0..1)로 자연스럽게 혼합한다. */
export function blendCustomArtStylePresets(primary: CustomArtStylePreset, secondary: CustomArtStylePreset, ratio01: number): CustomArtStylePreset {
  const t = clamp01(ratio01);
  const lerpHex = (aH: string, bH: string): string => { const a = parseHexRgb(aH); const b = parseHexRgb(bH); return rgbToHex({ r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) }); };
  return {
    id: createStylePresetId(), createdAtIso: new Date().toISOString(),
    labelKo: `${primary.labelKo} × ${secondary.labelKo} (${Math.round((1 - t) * 100)}:${Math.round(t * 100)})`.slice(0, 80),
    referenceCount: Math.min(3, Math.max(primary.referenceCount, secondary.referenceCount)),
    lineWeightPx: roundTo(lerp(primary.lineWeightPx, secondary.lineWeightPx, t), 2), inkHex: lerpHex(primary.inkHex, secondary.inkHex),
    paletteHexes: Array.from({ length: 6 }, (_, i) => lerpHex(primary.paletteHexes[i] ?? primary.inkHex, secondary.paletteHexes[i] ?? secondary.inkHex)),
    contrastRatio: roundTo(lerp(primary.contrastRatio, secondary.contrastRatio, t), 2), saturationBias: roundTo(lerp(primary.saturationBias, secondary.saturationBias, t), 3),
    warmthBias: roundTo(lerp(primary.warmthBias, secondary.warmthBias, t), 3), grainStrength: roundTo(lerp(primary.grainStrength, secondary.grainStrength, t), 3),
  };
}

/** 구도·알파 실루엣·원본 출처(layer.source)를 유지한 채 커스텀 화풍의 색감·대비·먹선톤만 입힌다. */
export function applyCustomArtStylePreservingComposition(layers: readonly CutProductionLayer[], preset: CustomArtStylePreset): readonly CutProductionLayer[] {
  const clean = validatePresetStrict(preset); if (!clean) throw new RangeError("적용할 화풍 프리셋이 올바르지 않아요.");
  const inkRgb = parseHexRgb(clean.inkHex); const paletteRgbs = clean.paletteHexes.map((hex) => parseHexRgb(hex));
  const gain = clampNum(0.85 + (clean.contrastRatio / 21) * 0.45, 0.85, 1.3, 1);
  return layers.map((layer) => {
    assertCutRgbaBuffer(layer.rgba); const { width, height, data } = layer.rgba; const out = createCutRgbaBuffer(width, height);
    for (let p = 0, i = 0; p < width * height; p += 1, i += 4) {
      const a = data[i + 3]!; if (a === 0) continue;
      let [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (layer.role === "lineart" || layer.role === "rough-sketch") { r = lerp(r, inkRgb.r, 0.75); g = lerp(g, inkRgb.g, 0.75); b = lerp(b, inkRgb.b, 0.75); }
      else {
        let nearest = paletteRgbs[0]!; let bestDist = Number.POSITIVE_INFINITY;
        for (const c of paletteRgbs) { const d = Math.hypot(r - c.r, g - c.g, b - c.b); if (d < bestDist) { bestDist = d; nearest = c; } }
        r = lerp(r, nearest.r, 0.35); g = lerp(g, nearest.g, 0.35); b = lerp(b, nearest.b, 0.35);
        const lum = luma(r, g, b); const sat = 1 + clean.saturationBias * 0.45;
        const grain = clean.grainStrength > 0.02 ? (((p * 2654435761) >>> 24) / 255 - 0.5) * clean.grainStrength * 28 : 0;
        r = ((lum + (r - lum) * sat + clean.warmthBias * 24) - 128) * gain + 128 + grain;
        g = ((lum + (g - lum) * sat + clean.warmthBias * 6) - 128) * gain + 128 + grain;
        b = ((lum + (b - lum) * sat - clean.warmthBias * 24) - 128) * gain + 128 + grain;
      }
      setPx(out.data, i, r, g, b, a);
    }
    return { ...layer, rgba: out, source: { ...layer.source } };
  });
}

/** 장면 컷 전역 또는 선택 프레임에 선색·배경색·등장인물 교체를 일괄 전파한다. */
export function propagateStyleOrCharacterSwapAcrossElements(elements: readonly El[], options: StyleOrCharacterSwapOptions): readonly El[] {
  const strokeHex = options.nextStrokeHex ? normalizeHexStrict(options.nextStrokeHex) : null;
  const bgHex = options.nextBgHex ? normalizeHexStrict(options.nextBgHex) : null;
  const from = options.swapCharacterFrom?.trim() ?? ""; const to = options.swapCharacterTo?.trim() ?? "";
  const doSwap = from.length > 0 && to.length > 0 && from !== to;
  const targetSet = options.targetFrameIds ? new Set(options.targetFrameIds) : null;
  const targetFrames = elements.filter((el): el is Extract<El, { type: "frame" }> => el.type === "frame" && (!targetSet || targetSet.has(el.id)));
  const swapText = (text: string): string => (doSwap ? text.split(from).join(to) : text);
  const mapRec = (rec?: Readonly<Record<string, string | null | undefined>>) =>
    rec ? Object.fromEntries(Object.entries(rec).map(([k, val]) => [k === from ? to : swapText(k), typeof val === "string" ? swapText(val) : val])) : undefined;
  const isTargeted = (el: El): boolean => {
    if (!targetSet) return true;
    if (el.type === "frame") return targetSet.has(el.id);
    if (el.frameClipId && targetSet.has(el.frameClipId)) return true;
    if (!("x" in el) || !("y" in el)) return false;
    const cx = el.x + ("width" in el ? el.width * 0.5 : 0); const cy = el.y + ("height" in el ? el.height * 0.5 : 0);
    return targetFrames.some((f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height);
  };
  return elements.map((el) => {
    if (!isTargeted(el)) return el;
    if (el.type === "frame") {
      const beat = el.storyBeat; const cont = beat?.continuity;
      const nextBeat = doSwap && beat ? {
        ...beat, summary: swapText(beat.summary),
        ...(cont ? { continuity: { ...cont, ...(cont.characterNames ? { characterNames: cont.characterNames.map((n) => (n === from ? to : swapText(n))) } : {}), ...(cont.costumes ? { costumes: mapRec(cont.costumes) } : {}), ...(cont.props ? { props: mapRec(cont.props) } : {}) } } : {}),
      } : beat;
      return { ...el, ...(strokeHex ? { stroke: strokeHex } : {}), ...(bgHex ? { bg: bgHex, bgColor: bgHex } : {}), ...(nextBeat !== beat ? { storyBeat: nextBeat } : {}) };
    }
    if (el.type === "bubble") return { ...el, ...(strokeHex ? { stroke: strokeHex } : {}), ...(doSwap ? { text: swapText(el.text), ...(el.name ? { name: swapText(el.name) } : {}) } : {}) };
    return el.type === "text" && doSwap ? { ...el, text: swapText(el.text) } : el;
  });
}
