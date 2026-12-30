import {
  assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, DEFAULT_CUT_INK_HEX, parseHexRgb,
  type CutBlendMode, type CutProductionLayer, type CutProductionLayerRole, type CutPsdFolderName,
  type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

/** 2D 퍼펫 워프 제어 핀(정규화 0..1 이미지 좌표). */
export interface PuppetWarpPin {
  readonly id: string; readonly fromX: number; readonly fromY: number;
  readonly toX: number; readonly toY: number; readonly stiffness?: number;
}
export interface PuppetWarpOptions {
  readonly layerName?: string; readonly folder?: CutPsdFolderName; readonly role?: CutProductionLayerRole;
}
export interface PuppetWarpResult {
  readonly rgba: CutRgbaBuffer; readonly warpedLayer: CutProductionLayer;
  readonly movedPinCount: number; readonly summaryKo: string;
}

/** 참조 선화 기반 틈새 막기 스마트 채우기 시드 및 입출력. */
export interface SmartFillSeed { readonly xRatio: number; readonly yRatio: number; readonly colorHex: string; }
export interface SmartGapFillInput {
  readonly lineartRgba: CutRgbaBuffer; readonly seeds: readonly SmartFillSeed[];
  readonly gapClosePx: number; readonly expandTrapPx: number;
}
export interface SmartGapFillResult {
  readonly fillLayer: CutProductionLayer; readonly filledPixelCount: number;
  readonly closedGapPx: number; readonly summaryKo: string;
}

/** 스크린톤 패턴 4종 식별자 및 한글 라벨. */
export const SCREENTONE_PATTERN_IDS = ["dot", "line", "crosshatch", "noise"] as const;
export type ScreentonePatternId = (typeof SCREENTONE_PATTERN_IDS)[number];

export const SCREENTONE_PATTERN_LABELS: Readonly<Record<ScreentonePatternId, string>> = Object.freeze({
  dot: "망점 톤", line: "평행선 톤", crosshatch: "크로스해칭", noise: "모래 노이즈 톤",
});

export interface LtConversionInput {
  readonly rgba: CutRgbaBuffer; readonly pattern: ScreentonePatternId;
  readonly lpi: number; readonly angleDeg: number; readonly toneLevels: 2 | 3;
  readonly lineThreshold?: number; readonly inkHex?: string;
}
export interface LtConversionResult {
  readonly lineartLayer: CutProductionLayer; readonly shadowToneLayer: CutProductionLayer;
  readonly midtoneLayer?: CutProductionLayer; readonly layers: readonly CutProductionLayer[];
  readonly inkPixelCount: number; readonly tonePixelCount: number; readonly summaryKo: string;
}

const DEFAULT_INK_RGB: CutRgb = Object.freeze({ r: 30, g: 28, b: 36 });
const DEFAULT_FILL_RGB: CutRgb = Object.freeze({ r: 94, g: 132, b: 196 });
const WARP_WEIGHT_EPS = 1e-5;
const EIGHT_DX: readonly number[] = [-1, 0, 1, -1, 1, -1, 0, 1];
const EIGHT_DY: readonly number[] = [-1, -1, -1, 0, 0, 1, 1, 1];

const clampInt = (v: number, min: number, max: number): number =>
  (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : min);
const clampByte = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v))) : 0);

function writePixel(data: Uint8ClampedArray, offset: number, rgb: CutRgb, alpha: number): void {
  data[offset] = rgb.r; data[offset + 1] = rgb.g; data[offset + 2] = rgb.b; data[offset + 3] = alpha;
}

function createLocalLayer(
  id: string, name: string, role: CutProductionLayerRole, rgba: CutRgbaBuffer,
  opts?: { readonly folder?: CutPsdFolderName; readonly blendMode?: CutBlendMode; readonly opacity?: number },
): CutProductionLayer {
  return {
    id, name, role, rgba,
    folder: opts?.folder ?? CUT_PSD_FOLDERS.characterColor,
    blendMode: opts?.blendMode ?? "normal",
    opacity: opts?.opacity ?? 1,
    clipBelow: false, visible: true, source: { isServerAi: false },
  };
}

function samplePremultipliedBilinear(
  src: Uint8ClampedArray, width: number, height: number, rawX: number, rawY: number, dst: Uint8ClampedArray, outOff: number,
): void {
  const sx = Math.max(0, Math.min(width - 1, rawX));
  const sy = Math.max(0, Math.min(height - 1, rawY));
  const x0 = Math.floor(sx); const y0 = Math.floor(sy);
  const x1 = Math.min(width - 1, x0 + 1); const y1 = Math.min(height - 1, y0 + 1);
  const fx = sx - x0; const fy = sy - y0;
  const wts: readonly number[] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
  const ids: readonly number[] = [(y0 * width + x0) * 4, (y0 * width + x1) * 4, (y1 * width + x0) * 4, (y1 * width + x1) * 4];
  let pr = 0; let pg = 0; let pb = 0; let alpha = 0;
  for (let k = 0; k < 4; k += 1) {
    const idx = ids[k] ?? 0;
    const wa = (wts[k] ?? 0) * (src[idx + 3] ?? 0);
    alpha += wa; pr += wa * (src[idx] ?? 0); pg += wa * (src[idx + 1] ?? 0); pb += wa * (src[idx + 2] ?? 0);
  }
  if (alpha <= 0.5) return;
  const invA = 1 / alpha;
  dst[outOff] = clampByte(pr * invA); dst[outOff + 1] = clampByte(pg * invA);
  dst[outOff + 2] = clampByte(pb * invA); dst[outOff + 3] = clampByte(alpha);
}

/**
 * 역거리 RBF 가중치(`w_i = stiffness_i / (d_i^2 + eps)`)와 이중선형 보간으로
 * 2D 퍼펫 워프를 로컬에서 결정적으로 적용한다. 입력 버퍼는 변경하지 않는다.
 */
export function applyPuppetWarpToRgba(
  source: CutRgbaBuffer, pins: readonly PuppetWarpPin[], options?: PuppetWarpOptions,
): PuppetWarpResult {
  assertCutRgbaBuffer(source);
  const { width, height, data } = source;
  const out = createCutRgbaBuffer(width, height);
  const makeLayer = (): CutProductionLayer => createLocalLayer(
    "cut-puppet-warp", options?.layerName?.trim() || "퍼펫 워프 보정", options?.role ?? "base-color", out, { folder: options?.folder },
  );

  if (pins.length === 0) {
    out.data.set(data);
    return { rgba: out, warpedLayer: makeLayer(), movedPinCount: 0, summaryKo: "제어 핀이 없어 원본 레이어를 그대로 복제했어요." };
  }

  const count = pins.length;
  const toXArr = new Float64Array(count); const toYArr = new Float64Array(count);
  const dxArr = new Float64Array(count); const dyArr = new Float64Array(count);
  const stiffArr = new Float64Array(count);
  let movedPinCount = 0;

  for (let i = 0; i < count; i += 1) {
    const pin = pins[i];
    if (!pin) continue;
    const tx = clamp01(pin.toX); const ty = clamp01(pin.toY);
    const dx = clamp01(pin.fromX) - tx; const dy = clamp01(pin.fromY) - ty;
    toXArr[i] = tx; toYArr[i] = ty; dxArr[i] = dx; dyArr[i] = dy;
    const s = pin.stiffness;
    stiffArr[i] = typeof s === "number" && Number.isFinite(s) && s > 0 ? Math.max(0.05, Math.min(20, s)) : 1;
    if (Math.hypot(dx, dy) > 1e-4) movedPinCount += 1;
  }

  if (movedPinCount === 0) {
    out.data.set(data);
    return { rgba: out, warpedLayer: makeLayer(), movedPinCount: 0, summaryKo: `핀 ${count}개의 이동량이 없어 원본 레이어를 유지했어요.` };
  }

  const invW = 1 / width; const invH = 1 / height;
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) * invH;
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) * invW;
      let sumW = 0; let sumDx = 0; let sumDy = 0;
      for (let i = 0; i < count; i += 1) {
        const du = u - (toXArr[i] ?? 0); const dv = v - (toYArr[i] ?? 0);
        const w = (stiffArr[i] ?? 1) / (du * du + dv * dv + WARP_WEIGHT_EPS);
        sumW += w; sumDx += w * (dxArr[i] ?? 0); sumDy += w * (dyArr[i] ?? 0);
      }
      const norm = sumW > 0 ? 1 / sumW : 0;
      const srcX = (u + sumDx * norm) * width - 0.5;
      const srcY = (v + sumDy * norm) * height - 0.5;
      if (!Number.isFinite(srcX) || !Number.isFinite(srcY) || srcX < -0.5 || srcX > width - 0.5 || srcY < -0.5 || srcY > height - 0.5) continue;
      samplePremultipliedBilinear(data, width, height, srcX, srcY, out.data, (row + x) * 4);
    }
  }
  return {
    rgba: out, warpedLayer: makeLayer(), movedPinCount,
    summaryKo: `핀 ${count}개 중 ${movedPinCount}개를 반영해 로컬 퍼펫 워프를 적용했어요.`,
  };
}

function buildInkBarrierMask(lineart: CutRgbaBuffer): Uint8Array {
  const { width, height, data } = lineart;
  const mask = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
    const a = data[i + 3] ?? 0;
    if (a < 56) continue;
    const luma = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
    if (luma < 215 || (a >= 140 && luma < 240)) mask[p] = 1;
  }
  return mask;
}

/** 분리형 1D 슬라이딩 윈도우 팽창(O(W*H))으로 틈새를 체비쇼프 반경 r만큼 닫는다. */
function dilateBinaryBox(src: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return src;
  const horiz = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let count = 0;
    for (let x = 0; x <= Math.min(width - 1, radius); x += 1) count += src[row + x] ?? 0;
    for (let x = 0; x < width; x += 1) {
      horiz[row + x] = count > 0 ? 1 : 0;
      if (x + radius + 1 < width) count += src[row + x + radius + 1] ?? 0;
      if (x - radius >= 0) count -= src[row + x - radius] ?? 0;
    }
  }
  const dst = new Uint8Array(width * height);
  for (let x = 0; x < width; x += 1) {
    let count = 0;
    for (let y = 0; y <= Math.min(height - 1, radius); y += 1) count += horiz[y * width + x] ?? 0;
    for (let y = 0; y < height; y += 1) {
      dst[y * width + x] = count > 0 ? 1 : 0;
      if (y + radius + 1 < height) count += horiz[(y + radius + 1) * width + x] ?? 0;
      if (y - radius >= 0) count -= horiz[(y - radius) * width + x] ?? 0;
    }
  }
  return dst;
}

function findConnectedOpenStart(
  startIdx: number, width: number, height: number, rawBarrier: Uint8Array, closedBarrier: Uint8Array, maxDepth: number,
): number {
  if (closedBarrier[startIdx] === 0) return startIdx;
  const visited = new Set<number>([startIdx]);
  let frontier: number[] = [startIdx];
  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
    const next: number[] = [];
    for (const cur of frontier) {
      const x = cur % width; const y = (cur - x) / width;
      for (const n of [x > 0 ? cur - 1 : -1, x + 1 < width ? cur + 1 : -1, y > 0 ? cur - width : -1, y + 1 < height ? cur + width : -1]) {
        if (n < 0 || visited.has(n) || rawBarrier[n] === 1) continue;
        if (closedBarrier[n] === 0) return n;
        visited.add(n); next.push(n);
      }
    }
    frontier = next;
  }
  return -1;
}

function expandOwnerLayers(
  owner: Int32Array, queue: Int32Array, initialTail: number, width: number, height: number,
  steps: number, targetBarrier: 0 | 1, rawBarrier: Uint8Array,
): number {
  let head = 0; let tail = initialTail;
  for (let step = 0; step < steps; step += 1) {
    const layerEnd = tail;
    while (head < layerEnd) {
      const cur = queue[head++] ?? 0;
      const seedId = owner[cur] ?? 0;
      const x = cur % width; const y = (cur - x) / width;
      for (let k = 0; k < 8; k += 1) {
        const nx = x + (EIGHT_DX[k] ?? 0); const ny = y + (EIGHT_DY[k] ?? 0);
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (owner[next] === 0 && rawBarrier[next] === targetBarrier) { owner[next] = seedId; queue[tail++] = next; }
      }
    }
  }
  return tail;
}

/**
 * 참조 선화의 열린 틈새를 닫고(0..8px) 반복형 BFS로 채운 뒤
 * 원본 비잉크 경계 복원 + 선화 밑 트랩 확장(0..2px)으로 흰 테두리 없는 밑색 레이어를 만든다.
 */
export function fillFromReferenceLineartWithGapClose(input: SmartGapFillInput): SmartGapFillResult {
  assertCutRgbaBuffer(input.lineartRgba);
  const { width, height } = input.lineartRgba;
  const total = width * height;
  const closedGapPx = clampInt(input.gapClosePx, 0, 8);
  const expandTrapPx = clampInt(input.expandTrapPx, 0, 2);
  const fillBuf = createCutRgbaBuffer(width, height);
  const makeLayer = (): CutProductionLayer => createLocalLayer("cut-smart-gap-fill", "참조 틈새 막기 채우기", "base-color", fillBuf);

  if (input.seeds.length === 0) {
    return { fillLayer: makeLayer(), filledPixelCount: 0, closedGapPx, summaryKo: "채우기 시드가 없어 빈 밑색 레이어를 반환했어요." };
  }

  const rawBarrier = buildInkBarrierMask(input.lineartRgba);
  const dilateRadius = Math.ceil(closedGapPx / 2);
  const closedBarrier = dilateRadius > 0 ? dilateBinaryBox(rawBarrier, width, height, dilateRadius) : rawBarrier;
  const owner = new Int32Array(total);
  const queue = new Int32Array(total);
  const seedColors: CutRgb[] = input.seeds.map((seed) => parseHexRgb(seed.colorHex, DEFAULT_FILL_RGB));
  let tail = 0;

  for (let s = 0; s < input.seeds.length; s += 1) {
    const seed = input.seeds[s];
    if (!seed) continue;
    const sx = Math.max(0, Math.min(width - 1, Math.floor(clamp01(seed.xRatio) * width)));
    const sy = Math.max(0, Math.min(height - 1, Math.floor(clamp01(seed.yRatio) * height)));
    const seedIdx = sy * width + sx;
    if (rawBarrier[seedIdx] === 1) continue;
    const startIdx = dilateRadius > 0 ? findConnectedOpenStart(seedIdx, width, height, rawBarrier, closedBarrier, dilateRadius) : seedIdx;
    if (startIdx < 0 || owner[startIdx] !== 0) continue;

    let head = tail;
    const seedId = s + 1;
    owner[startIdx] = seedId; queue[tail++] = startIdx;
    while (head < tail) {
      const cur = queue[head++] ?? 0;
      const x = cur % width; const y = (cur - x) / width;
      if (x > 0 && owner[cur - 1] === 0 && closedBarrier[cur - 1] === 0) { owner[cur - 1] = seedId; queue[tail++] = cur - 1; }
      if (x + 1 < width && owner[cur + 1] === 0 && closedBarrier[cur + 1] === 0) { owner[cur + 1] = seedId; queue[tail++] = cur + 1; }
      if (y > 0 && owner[cur - width] === 0 && closedBarrier[cur - width] === 0) { owner[cur - width] = seedId; queue[tail++] = cur - width; }
      if (y + 1 < height && owner[cur + width] === 0 && closedBarrier[cur + width] === 0) { owner[cur + width] = seedId; queue[tail++] = cur + width; }
    }
  }

  if (dilateRadius > 0 && tail > 0) tail = expandOwnerLayers(owner, queue, tail, width, height, dilateRadius, 0, rawBarrier);
  if (expandTrapPx > 0 && tail > 0) expandOwnerLayers(owner, queue, tail, width, height, expandTrapPx, 1, rawBarrier);

  let filledPixelCount = 0;
  for (let p = 0, i = 0; p < total; p += 1, i += 4) {
    const seedId = owner[p] ?? 0;
    if (seedId <= 0) continue;
    writePixel(fillBuf.data, i, seedColors[seedId - 1] ?? DEFAULT_FILL_RGB, 255);
    filledPixelCount += 1;
  }

  return {
    fillLayer: makeLayer(), filledPixelCount, closedGapPx,
    summaryKo: `틈새 닫기 ${closedGapPx}px·선화 밑 확장 ${expandTrapPx}px로 ${filledPixelCount}px 영역을 채웠어요.`,
  };
}

function hashGrid01(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

function evaluateScreentoneMask(pattern: ScreentonePatternId, rx: number, ry: number, density: number): boolean {
  const d = clamp01(density);
  const fx = rx - Math.floor(rx) - 0.5;
  const fy = ry - Math.floor(ry) - 0.5;
  if (pattern === "dot") return Math.hypot(fx, fy) <= Math.sqrt(d / Math.PI) * 1.05;
  if (pattern === "line") return Math.abs(fy) <= d * 0.48;
  if (pattern === "crosshatch") {
    const half = (1 - Math.sqrt(Math.max(0, 1 - d))) * 0.5;
    return Math.abs(fx) <= half || Math.abs(fy) <= half;
  }
  return hashGrid01(Math.floor(rx * 2.2), Math.floor(ry * 2.2)) < d;
}

/**
 * RGBA 버퍼에서 Sobel 선화와 회전 스크린톤(2단계·3단계) 레이어를 분리한다.
 * `layers`는 아래→위 Z순서(`[midtone?, shadowTone, lineart]`)로 반환된다.
 */
export function convertRgbaToLinesAndScreentones(input: LtConversionInput): LtConversionResult {
  assertCutRgbaBuffer(input.rgba);
  const { width, height, data } = input.rgba;
  const total = width * height;
  const { pattern } = input;
  const lpi = Number.isFinite(input.lpi) ? Math.max(10, Math.min(120, input.lpi)) : 60;
  const angleDeg = Number.isFinite(input.angleDeg) ? input.angleDeg : 45;
  const toneLevels: 2 | 3 = input.toneLevels === 3 ? 3 : 2;
  const lineThreshold = Number.isFinite(input.lineThreshold) ? Math.max(8, Math.min(240, input.lineThreshold ?? 48)) : 48;
  const inkRgb = parseHexRgb(input.inkHex ?? DEFAULT_CUT_INK_HEX, DEFAULT_INK_RGB);

  const lum = new Float32Array(total);
  for (let p = 0, i = 0; p < total; p += 1, i += 4) {
    const a = (data[i + 3] ?? 0) / 255;
    lum[p] = 0.299 * ((data[i] ?? 0) * a + 255 * (1 - a))
      + 0.587 * ((data[i + 1] ?? 0) * a + 255 * (1 - a))
      + 0.114 * ((data[i + 2] ?? 0) * a + 255 * (1 - a));
  }

  const lineBuf = createCutRgbaBuffer(width, height);
  const shadowBuf = createCutRgbaBuffer(width, height);
  const midtoneBuf = toneLevels === 3 ? createCutRgbaBuffer(width, height) : undefined;
  const cellPx = Math.max(2.5, Math.min(30, 300 / lpi));
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad); const sinA = Math.sin(rad);
  const shadowCutoff = toneLevels === 3 ? 115 : 168;
  const midtoneCutoff = 205;
  let inkPixelCount = 0; let tonePixelCount = 0;

  for (let y = 0; y < height; y += 1) {
    const ym = Math.max(0, y - 1); const yp = Math.min(height - 1, y + 1); const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const xm = Math.max(0, x - 1); const xp = Math.min(width - 1, x + 1);
      const p = row + x; const i = p * 4;
      const srcAlpha = data[i + 3] ?? 0; const l = lum[p] ?? 255;
      const gx = -(lum[ym * width + xm] ?? 255) + (lum[ym * width + xp] ?? 255)
        - 2 * (lum[row + xm] ?? 255) + 2 * (lum[row + xp] ?? 255)
        - (lum[yp * width + xm] ?? 255) + (lum[yp * width + xp] ?? 255);
      const gy = -(lum[ym * width + xm] ?? 255) - 2 * (lum[ym * width + x] ?? 255) - (lum[ym * width + xp] ?? 255)
        + (lum[yp * width + xm] ?? 255) + 2 * (lum[yp * width + x] ?? 255) + (lum[yp * width + xp] ?? 255);
      const grad = Math.hypot(gx, gy) * 0.25;
      const isDarkOutline = srcAlpha >= 24 && l <= 32;

      if (grad >= lineThreshold || isDarkOutline) {
        const edgeAlpha = grad >= lineThreshold ? clamp01(0.45 + (grad - lineThreshold) / Math.max(24, 180 - lineThreshold)) : 0;
        const inkAlpha = clampByte(Math.max(edgeAlpha, isDarkOutline ? clamp01((44 - l) / 44) : 0) * 255);
        if (inkAlpha > 0) { writePixel(lineBuf.data, i, inkRgb, inkAlpha); inkPixelCount += 1; }
      }

      if (srcAlpha < 16) continue;
      const rx = (x * cosA + y * sinA) / cellPx; const ry = (-x * sinA + y * cosA) / cellPx;
      if (l < shadowCutoff) {
        const density = toneLevels === 3
          ? clamp01(0.42 + ((shadowCutoff - l) / shadowCutoff) * 0.48)
          : clamp01(0.28 + ((shadowCutoff - l) / shadowCutoff) * 0.58);
        if (evaluateScreentoneMask(pattern, rx, ry, density)) {
          writePixel(shadowBuf.data, i, inkRgb, clampByte(srcAlpha * 0.92)); tonePixelCount += 1;
        }
      } else if (midtoneBuf && l < midtoneCutoff) {
        const density = clamp01(0.18 + ((midtoneCutoff - l) / (midtoneCutoff - shadowCutoff)) * 0.3);
        if (evaluateScreentoneMask(pattern, rx, ry, density)) {
          writePixel(midtoneBuf.data, i, inkRgb, clampByte(srcAlpha * 0.72)); tonePixelCount += 1;
        }
      }
    }
  }

  const label = SCREENTONE_PATTERN_LABELS[pattern];
  const lineartLayer = createLocalLayer("cut-lt-lineart", "LT 추출 선화", "lineart", lineBuf);
  const shadowToneLayer = createLocalLayer("cut-lt-shadow-tone", `암부 ${label}`, "cel-shadow", shadowBuf, { blendMode: "multiply", opacity: 0.9 });
  const midtoneLayer = midtoneBuf
    ? createLocalLayer("cut-lt-midtone", `중간 ${label}`, "cel-shadow", midtoneBuf, { blendMode: "multiply", opacity: 0.72 })
    : undefined;
  const layers: readonly CutProductionLayer[] = midtoneLayer ? [midtoneLayer, shadowToneLayer, lineartLayer] : [shadowToneLayer, lineartLayer];

  return {
    lineartLayer, shadowToneLayer, ...(midtoneLayer ? { midtoneLayer } : {}), layers, inkPixelCount, tonePixelCount,
    summaryKo: `선화 ${inkPixelCount}px과 ${label}(${Math.round(lpi)}LPI·${Math.round(angleDeg)}°·${toneLevels}단계) ${tonePixelCount}px을 분리했어요.`,
  };
}
