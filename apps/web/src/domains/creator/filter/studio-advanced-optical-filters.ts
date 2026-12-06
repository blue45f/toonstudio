/**
 * 신규 광학·질감 필터 6종 및 비파괴 필터/그라디언트 맵 레이어 스택.
 *
 * 1. Relief HQ (고정밀 양각) — Scharr 3×3 경사 법선 + Phong 정반사/확산 입체 조명
 * 2. Oil Paint (유화 질감) — 4사분면 Kuwahara 이방성 붓 터치 + 캔버스 직조 미세 양각
 * 3. Directional Relight (방향성 재조명) — 휘도·알파 높이장 기반 키라이트/림라이트 재조명
 * 4. Bloom & Halation Glow (확산·할레이션 광채) — 니(Knee) 하이라이트 추출 + 적주황 필름 할레이션
 * 5. Crystallize (결정화) — 결정론 지터 보로노이(Voronoi) 다면체 평균 + 경계 베벨
 * 6. Inflate (팽창) — 3D 돔 방사 변위 + 양선형 재샘플링 + 볼록 하이라이트
 * 7. 비파괴 필터/그라디언트 맵 레이어 스택 (`StudioOpticalFilterStack`)
 *
 * 순수 TypedArray 연산(DOM·Konva 무의존)이며 동적 `import()` 로 지연 연결한다.
 */

import type { StudioImageDataLike } from "../studio-filters";

export type OpticalFilterKind =
  | "relief-hq"
  | "oil-paint-hq"
  | "directional-relight"
  | "bloom-halation-glow"
  | "crystallize"
  | "inflate"
  | "gradient-map";

export interface ReliefHqOptions {
  readonly azimuthDeg?: number;
  readonly elevationDeg?: number;
  readonly depth?: number;
  readonly preserveColor01?: number;
  readonly ambient01?: number;
}

export interface OilPaintHqOptions {
  readonly radiusPx?: number;
  readonly cleanliness01?: number;
  readonly bristleRelief01?: number;
}

export interface DirectionalRelightOptions {
  readonly azimuthDeg?: number;
  readonly elevationDeg?: number;
  readonly intensity01?: number;
  readonly keyColorHex?: string;
  readonly rimIntensity01?: number;
  readonly rimColorHex?: string;
  readonly ambient01?: number;
}

export interface BloomHalationGlowOptions {
  readonly threshold01?: number;
  readonly knee01?: number;
  readonly radiusPx?: number;
  readonly bloomIntensity01?: number;
  readonly halation01?: number;
}

export interface CrystallizeOptions {
  readonly cellSizePx?: number;
  readonly jitter01?: number;
  readonly facetBevel01?: number;
  readonly seed?: number;
}

export interface InflateOptions {
  readonly strength01?: number;
  readonly radiusRatio01?: number;
  readonly centerX01?: number;
  readonly centerY01?: number;
  readonly domeHighlight01?: number;
}

export interface GradientMapStop {
  readonly pos01: number;
  readonly colorHex: string;
}

export interface GradientMapLayerOptions {
  readonly stops: readonly GradientMapStop[];
  readonly mix01?: number;
}

export interface OpticalFilterLayerBase<K extends OpticalFilterKind, P> {
  readonly id: string;
  readonly kind: K;
  readonly labelKo: string;
  readonly enabled: boolean;
  readonly opacity01: number;
  readonly params: P;
  readonly mask01?: Float32Array;
}

export type OpticalFilterLayer =
  | OpticalFilterLayerBase<"relief-hq", ReliefHqOptions>
  | OpticalFilterLayerBase<"oil-paint-hq", OilPaintHqOptions>
  | OpticalFilterLayerBase<"directional-relight", DirectionalRelightOptions>
  | OpticalFilterLayerBase<"bloom-halation-glow", BloomHalationGlowOptions>
  | OpticalFilterLayerBase<"crystallize", CrystallizeOptions>
  | OpticalFilterLayerBase<"inflate", InflateOptions>
  | OpticalFilterLayerBase<"gradient-map", GradientMapLayerOptions>;

export interface StudioOpticalFilterStack {
  readonly layers: readonly OpticalFilterLayer[];
}

export const OPTICAL_FILTER_LABELS: Readonly<Record<OpticalFilterKind, string>> = Object.freeze({
  "relief-hq": "Relief HQ (고정밀 양각)",
  "oil-paint-hq": "Oil Paint (유화 질감)",
  "directional-relight": "Directional Relight (방향성 재조명)",
  "bloom-halation-glow": "Bloom & Halation Glow (광채·할레이션)",
  crystallize: "Crystallize (결정화)",
  inflate: "Inflate (팽창)",
  "gradient-map": "그라디언트 맵",
});

function clamp(v: number, lo: number, hi: number): number {
  return !Number.isFinite(v) ? lo : v < lo ? lo : v > hi ? hi : v;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function hexToRgbTuple(hex: string | undefined, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

function hash2d(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function luminanceAt(data: Uint8ClampedArray, w: number, h: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(w - 1, x));
  const cy = Math.max(0, Math.min(h - 1, y));
  const off = (cy * w + cx) * 4;
  const lum = (0.2126 * (data[off] ?? 0) + 0.7152 * (data[off + 1] ?? 0) + 0.0722 * (data[off + 2] ?? 0)) / 255;
  return lum * ((data[off + 3] ?? 0) / 255);
}

function sampleBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number,
): readonly [number, number, number, number] {
  const cx = clamp(fx, 0, w - 1);
  const cy = clamp(fy, 0, h - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  return [
    (data[i00] ?? 0) * w00 + (data[i10] ?? 0) * w10 + (data[i01] ?? 0) * w01 + (data[i11] ?? 0) * w11,
    (data[i00 + 1] ?? 0) * w00 + (data[i10 + 1] ?? 0) * w10 + (data[i01 + 1] ?? 0) * w01 + (data[i11 + 1] ?? 0) * w11,
    (data[i00 + 2] ?? 0) * w00 + (data[i10 + 2] ?? 0) * w10 + (data[i01 + 2] ?? 0) * w01 + (data[i11 + 2] ?? 0) * w11,
    (data[i00 + 3] ?? 0) * w00 + (data[i10 + 3] ?? 0) * w10 + (data[i01 + 3] ?? 0) * w01 + (data[i11 + 3] ?? 0) * w11,
  ];
}

/** 1. Relief HQ (고정밀 양각): Scharr 3×3 경사 법선 + Phong 조명. */
export function applyReliefHqFilter(source: StudioImageDataLike, options: ReliefHqOptions = {}): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  if (width <= 0 || height <= 0) return { width, height, data: out };

  const az = (clamp(options.azimuthDeg ?? 315, 0, 360) * Math.PI) / 180;
  const el = (clamp(options.elevationDeg ?? 45, 5, 89) * Math.PI) / 180;
  const depth = clamp(options.depth ?? 3.5, 0.2, 16);
  const preserveColor = clamp(options.preserveColor01 ?? 0.65, 0, 1);
  const ambient = clamp(options.ambient01 ?? 0.35, 0, 0.9);

  const lx = Math.cos(az) * Math.cos(el);
  const ly = Math.sin(az) * Math.cos(el);
  const lz = Math.sin(el);
  const hx = lx;
  const hy = ly;
  const hz = lz + 1;
  const hLen = Math.hypot(hx, hy, hz) || 1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const gx =
        (3 * luminanceAt(data, width, height, x + 1, y - 1) +
          10 * luminanceAt(data, width, height, x + 1, y) +
          3 * luminanceAt(data, width, height, x + 1, y + 1) -
          3 * luminanceAt(data, width, height, x - 1, y - 1) -
          10 * luminanceAt(data, width, height, x - 1, y) -
          3 * luminanceAt(data, width, height, x - 1, y + 1)) /
        16;
      const gy =
        (3 * luminanceAt(data, width, height, x - 1, y + 1) +
          10 * luminanceAt(data, width, height, x, y + 1) +
          3 * luminanceAt(data, width, height, x + 1, y + 1) -
          3 * luminanceAt(data, width, height, x - 1, y - 1) -
          10 * luminanceAt(data, width, height, x, y - 1) -
          3 * luminanceAt(data, width, height, x + 1, y - 1)) /
        16;
      const nx = -gx * depth;
      const ny = -gy * depth;
      const nz = 1;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const unx = nx / nLen;
      const uny = ny / nLen;
      const unz = nz / nLen;

      const diff = Math.max(0, unx * lx + uny * ly + unz * lz);
      const spec = Math.max(0, (unx * hx + uny * hy + unz * hz) / hLen) ** 18;
      const shade = clamp(ambient + (1 - ambient) * diff + spec * 0.35, 0, 1.45);
      const off = (y * width + x) * 4;
      const r = data[off] ?? 0;
      const g = data[off + 1] ?? 0;
      const b = data[off + 2] ?? 0;
      const neutral = 128 * shade;
      out[off] = clampByte((r * shade) * preserveColor + neutral * (1 - preserveColor));
      out[off + 1] = clampByte((g * shade) * preserveColor + neutral * (1 - preserveColor));
      out[off + 2] = clampByte((b * shade) * preserveColor + neutral * (1 - preserveColor));
      out[off + 3] = data[off + 3] ?? 0;
    }
  }
  return { width, height, data: out };
}

/** 2. Oil Paint (유화 질감): 4사분면 Kuwahara 이방성 붓 터치 + 미세 직조 양각. */
export function applyOilPaintFilter(source: StudioImageDataLike, options: OilPaintHqOptions = {}): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  if (width <= 0 || height <= 0) return { width, height, data: out };

  const radius = Math.max(1, Math.min(6, Math.round(options.radiusPx ?? 3)));
  const bristle = clamp(options.bristleRelief01 ?? 0.28, 0, 1);
  const quadBounds = [
    [-radius, 0, -radius, 0],
    [0, radius, -radius, 0],
    [-radius, 0, 0, radius],
    [0, radius, 0, radius],
  ] as const;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let bestVar = Infinity;
      let bestR = 0;
      let bestG = 0;
      let bestB = 0;
      for (const [dx0, dx1, dy0, dy1] of quadBounds) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumL = 0;
        let sumL2 = 0;
        let count = 0;
        for (let dy = dy0; dy <= dy1; dy += 1) {
          const ny = Math.max(0, Math.min(height - 1, y + dy));
          for (let dx = dx0; dx <= dx1; dx += 1) {
            const nx = Math.max(0, Math.min(width - 1, x + dx));
            const off = (ny * width + nx) * 4;
            const r = data[off] ?? 0;
            const g = data[off + 1] ?? 0;
            const b = data[off + 2] ?? 0;
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            sumR += r;
            sumG += g;
            sumB += b;
            sumL += lum;
            sumL2 += lum * lum;
            count += 1;
          }
        }
        const meanL = sumL / count;
        const variance = sumL2 / count - meanL * meanL;
        if (variance < bestVar) {
          bestVar = variance;
          bestR = sumR / count;
          bestG = sumG / count;
          bestB = sumB / count;
        }
      }
      const weave = (Math.sin((x + y) * 0.85) * 0.5 + Math.cos((x - y) * 0.6) * 0.5) * 14 * bristle;
      const off = (y * width + x) * 4;
      out[off] = clampByte(bestR + weave);
      out[off + 1] = clampByte(bestG + weave);
      out[off + 2] = clampByte(bestB + weave);
      out[off + 3] = data[off + 3] ?? 0;
    }
  }
  return { width, height, data: out };
}

/** 3. Directional Relight (방향성 재조명): 2.5D 높이장 키라이트 + 림라이트. */
export function applyDirectionalRelightFilter(
  source: StudioImageDataLike,
  options: DirectionalRelightOptions = {},
): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  if (width <= 0 || height <= 0) return { width, height, data: out };

  const az = (clamp(options.azimuthDeg ?? 40, 0, 360) * Math.PI) / 180;
  const el = (clamp(options.elevationDeg ?? 38, 5, 89) * Math.PI) / 180;
  const intensity = clamp(options.intensity01 ?? 0.85, 0, 2);
  const rimIntensity = clamp(options.rimIntensity01 ?? 0.45, 0, 1.5);
  const ambient = clamp(options.ambient01 ?? 0.42, 0.05, 1);
  const [kr, kg, kb] = hexToRgbTuple(options.keyColorHex, [255, 224, 184]);
  const [rr, rg, rb] = hexToRgbTuple(options.rimColorHex, [120, 185, 255]);

  const lx = Math.cos(az) * Math.cos(el);
  const ly = Math.sin(az) * Math.cos(el);
  const lz = Math.sin(el);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const gx = luminanceAt(data, width, height, x + 1, y) - luminanceAt(data, width, height, x - 1, y);
      const gy = luminanceAt(data, width, height, x, y + 1) - luminanceAt(data, width, height, x, y - 1);
      const nx = -gx * 3.2;
      const ny = -gy * 3.2;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const unx = nx / len;
      const uny = ny / len;
      const unz = nz / len;

      const keyDot = Math.max(0, unx * lx + uny * ly + unz * lz) * intensity;
      const rim = Math.max(0, 1 - unz) ** 1.4 * Math.max(0, -unx * lx - uny * ly + 0.5) * rimIntensity;
      const off = (y * width + x) * 4;
      const r = data[off] ?? 0;
      const g = data[off + 1] ?? 0;
      const b = data[off + 2] ?? 0;

      out[off] = clampByte(r * (ambient + keyDot * (kr / 255)) + rr * rim);
      out[off + 1] = clampByte(g * (ambient + keyDot * (kg / 255)) + rg * rim);
      out[off + 2] = clampByte(b * (ambient + keyDot * (kb / 255)) + rb * rim);
      out[off + 3] = data[off + 3] ?? 0;
    }
  }
  return { width, height, data: out };
}

/** 4. Bloom & Halation Glow (확산·할레이션 광채). */
export function applyBloomHalationGlowFilter(
  source: StudioImageDataLike,
  options: BloomHalationGlowOptions = {},
): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  const total = width * height;
  if (total === 0) return { width, height, data: out };

  const threshold = clamp(options.threshold01 ?? 0.55, 0, 0.98);
  const knee = clamp(options.knee01 ?? 0.25, 0.02, 1);
  const radius = Math.max(1, Math.min(8, Math.round(options.radiusPx ?? 3)));
  const bloomStrength = clamp(options.bloomIntensity01 ?? 0.75, 0, 2);
  const halation = clamp(options.halation01 ?? 0.45, 0, 1.5);

  const brR = new Float32Array(total);
  const brG = new Float32Array(total);
  const brB = new Float32Array(total);

  for (let i = 0; i < total; i += 1) {
    const off = i * 4;
    const r = (data[off] ?? 0) / 255;
    const g = (data[off + 1] ?? 0) / 255;
    const b = (data[off + 2] ?? 0) / 255;
    const a = (data[off + 3] ?? 0) / 255;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) * a;
    const t = clamp((lum - threshold + knee * 0.5) / knee, 0, 1);
    const w = t * t * (3 - 2 * t);
    brR[i] = r * w;
    brG[i] = g * w;
    brB[i] = b * w;
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sR = 0;
      let sG = 0;
      let sB = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = Math.max(0, Math.min(height - 1, y + dy));
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = Math.max(0, Math.min(width - 1, x + dx));
          const idx = ny * width + nx;
          sR += brR[idx] ?? 0;
          sG += brG[idx] ?? 0;
          sB += brB[idx] ?? 0;
          count += 1;
        }
      }
      const mR = (sR / count) * bloomStrength;
      const mG = (sG / count) * bloomStrength;
      const mB = (sB / count) * bloomStrength;
      const haloWarm = (mR * 0.55 + mG * 0.35) * halation;

      const off = (y * width + x) * 4;
      const baseR = (data[off] ?? 0) / 255;
      const baseG = (data[off + 1] ?? 0) / 255;
      const baseB = (data[off + 2] ?? 0) / 255;
      out[off] = clampByte((1 - (1 - baseR) * (1 - clamp(mR + haloWarm, 0, 1))) * 255);
      out[off + 1] = clampByte((1 - (1 - baseG) * (1 - clamp(mG + haloWarm * 0.35, 0, 1))) * 255);
      out[off + 2] = clampByte((1 - (1 - baseB) * (1 - clamp(mB, 0, 1))) * 255);
      out[off + 3] = data[off + 3] ?? 0;
    }
  }
  return { width, height, data: out };
}

/** 5. Crystallize (결정화): 결정론 보로노이 다면체 셀 + 경계 베벨. */
export function applyCrystallizeFilter(source: StudioImageDataLike, options: CrystallizeOptions = {}): StudioImageDataLike {
  const { width, height, data } = source;
  const total = width * height;
  const out = new Uint8ClampedArray(data.length);
  if (total === 0) return { width, height, data: out };

  const cellSize = Math.max(3, Math.min(48, Math.round(options.cellSizePx ?? 8)));
  const jitter = clamp(options.jitter01 ?? 0.78, 0, 0.95);
  const bevel = clamp(options.facetBevel01 ?? 0.16, 0, 0.6);
  const seed = Math.round(options.seed ?? 2026);
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(height / cellSize));
  const cellCount = cols * rows;

  const siteX = new Float32Array(cellCount);
  const siteY = new Float32Array(cellCount);
  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      const idx = cy * cols + cx;
      const rx = 0.5 + (hash2d(cx, cy, seed) - 0.5) * jitter;
      const ry = 0.5 + (hash2d(cx + 17, cy + 31, seed + 7) - 0.5) * jitter;
      siteX[idx] = Math.min(width - 1, (cx + rx) * cellSize);
      siteY[idx] = Math.min(height - 1, (cy + ry) * cellSize);
    }
  }

  const nearestCell = new Int32Array(total);
  const borderWeight = new Float32Array(total);
  const sumR = new Float32Array(cellCount);
  const sumG = new Float32Array(cellCount);
  const sumB = new Float32Array(cellCount);
  const sumA = new Float32Array(cellCount);
  const counts = new Int32Array(cellCount);

  for (let y = 0; y < height; y += 1) {
    const gy = Math.min(rows - 1, Math.floor(y / cellSize));
    for (let x = 0; x < width; x += 1) {
      const gx = Math.min(cols - 1, Math.floor(x / cellSize));
      let d1 = Infinity;
      let d2 = Infinity;
      let best = gy * cols + gx;
      for (let oy = -1; oy <= 1; oy += 1) {
        const ny = gy + oy;
        if (ny < 0 || ny >= rows) continue;
        for (let ox = -1; ox <= 1; ox += 1) {
          const nx = gx + ox;
          if (nx < 0 || nx >= cols) continue;
          const cid = ny * cols + nx;
          const dist = Math.hypot(x - siteX[cid]!, y - siteY[cid]!);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            best = cid;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
      const pIdx = y * width + x;
      nearestCell[pIdx] = best;
      borderWeight[pIdx] = d2 - d1 < 1.2 ? 1 : 0;
      const off = pIdx * 4;
      sumR[best] += data[off] ?? 0;
      sumG[best] += data[off + 1] ?? 0;
      sumB[best] += data[off + 2] ?? 0;
      sumA[best] += data[off + 3] ?? 0;
      counts[best] += 1;
    }
  }

  for (let p = 0; p < total; p += 1) {
    const cid = nearestCell[p]!;
    const c = Math.max(1, counts[cid]!);
    const edgeShade = 1 - borderWeight[p]! * bevel;
    const off = p * 4;
    out[off] = clampByte((sumR[cid]! / c) * edgeShade);
    out[off + 1] = clampByte((sumG[cid]! / c) * edgeShade);
    out[off + 2] = clampByte((sumB[cid]! / c) * edgeShade);
    out[off + 3] = clampByte(sumA[cid]! / c);
  }
  return { width, height, data: out };
}

/** 6. Inflate (팽창): 3D 볼록 돔 변위 + 양선형 보간 + 돔 하이라이트. */
export function applyInflateFilter(source: StudioImageDataLike, options: InflateOptions = {}): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  if (width <= 0 || height <= 0) return { width, height, data: out };

  const strength = clamp(options.strength01 ?? 0.55, -0.9, 1.5);
  const cx = clamp(options.centerX01 ?? 0.5, 0, 1) * (width - 1);
  const cy = clamp(options.centerY01 ?? 0.5, 0, 1) * (height - 1);
  const radius = Math.max(2, Math.min(width, height) * 0.5 * clamp(options.radiusRatio01 ?? 0.85, 0.1, 1.5));
  const highlight = clamp(options.domeHighlight01 ?? 0.18, 0, 0.6);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const off = (y * width + x) * 4;
      if (dist >= radius || dist <= 1e-4) {
        out[off] = data[off] ?? 0;
        out[off + 1] = data[off + 1] ?? 0;
        out[off + 2] = data[off + 2] ?? 0;
        out[off + 3] = data[off + 3] ?? 0;
        continue;
      }
      const nr = dist / radius;
      const dome = Math.sqrt(Math.max(0, 1 - nr * nr));
      const scale = 1 - strength * 0.45 * dome;
      const [r, g, b, a] = sampleBilinear(data, width, height, cx + dx * scale, cy + dy * scale);
      const rimSpec = Math.max(0, -(dx / radius) * 0.6 - (dy / radius) * 0.6 + dome * 0.5) * highlight * 255;
      out[off] = clampByte(r + rimSpec);
      out[off + 1] = clampByte(g + rimSpec);
      out[off + 2] = clampByte(b + rimSpec);
      out[off + 3] = clampByte(a);
    }
  }
  return { width, height, data: out };
}

/** 7. 그라디언트 맵 레이어: 다중 정지점 휘도 보간. */
export function applyGradientMapFilterLayer(
  source: StudioImageDataLike,
  options: GradientMapLayerOptions,
): StudioImageDataLike {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  const stops = [...options.stops].sort((a, b) => a.pos01 - b.pos01);
  if (stops.length === 0) return { width, height, data: new Uint8ClampedArray(data) };
  const mix = clamp(options.mix01 ?? 1, 0, 1);

  for (let i = 0; i < width * height; i += 1) {
    const off = i * 4;
    const r = data[off] ?? 0;
    const g = data[off + 1] ?? 0;
    const b = data[off + 2] ?? 0;
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    let lo = stops[0]!;
    let hi = stops[stops.length - 1]!;
    for (let s = 0; s < stops.length - 1; s += 1) {
      if (lum >= stops[s]!.pos01 && lum <= stops[s + 1]!.pos01) {
        lo = stops[s]!;
        hi = stops[s + 1]!;
        break;
      }
    }
    const span = hi.pos01 - lo.pos01;
    const t = span > 1e-5 ? clamp((lum - lo.pos01) / span, 0, 1) : 0;
    const [r0, g0, b0] = hexToRgbTuple(lo.colorHex, [0, 0, 0]);
    const [r1, g1, b1] = hexToRgbTuple(hi.colorHex, [255, 255, 255]);
    const mr = r0 + (r1 - r0) * t;
    const mg = g0 + (g1 - g0) * t;
    const mb = b0 + (b1 - b0) * t;
    out[off] = clampByte(r * (1 - mix) + mr * mix);
    out[off + 1] = clampByte(g * (1 - mix) + mg * mix);
    out[off + 2] = clampByte(b * (1 - mix) + mb * mix);
    out[off + 3] = data[off + 3] ?? 0;
  }
  return { width, height, data: out };
}

export function createDefaultOpticalFilterLayer(kind: OpticalFilterKind, id?: string): OpticalFilterLayer {
  const layerId = id ?? `optical-${kind}`;
  const labelKo = OPTICAL_FILTER_LABELS[kind];
  switch (kind) {
    case "relief-hq": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { azimuthDeg: 315, elevationDeg: 45, depth: 3.5, preserveColor01: 0.65 } };
    case "oil-paint-hq": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { radiusPx: 3, bristleRelief01: 0.28 } };
    case "directional-relight": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { azimuthDeg: 40, elevationDeg: 38, intensity01: 0.85, rimIntensity01: 0.45 } };
    case "bloom-halation-glow": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { threshold01: 0.55, radiusPx: 3, bloomIntensity01: 0.75, halation01: 0.45 } };
    case "crystallize": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { cellSizePx: 8, jitter01: 0.78, facetBevel01: 0.16 } };
    case "inflate": return { id: layerId, kind, labelKo, enabled: true, opacity01: 1, params: { strength01: 0.55, radiusRatio01: 0.85, domeHighlight01: 0.18 } };
    case "gradient-map":
      return {
        id: layerId,
        kind,
        labelKo,
        enabled: true,
        opacity01: 1,
        params: {
          stops: [
            { pos01: 0, colorHex: "#1e1b2e" },
            { pos01: 0.55, colorHex: "#d96b52" },
            { pos01: 1, colorHex: "#fff2d6" },
          ],
          mix01: 0.85,
        },
      };
  }
}

export function createOpticalFilterStack(layers: readonly OpticalFilterLayer[] = []): StudioOpticalFilterStack {
  return Object.freeze({ layers: Object.freeze([...layers]) });
}

export function addOpticalFilterLayer(stack: StudioOpticalFilterStack, layer: OpticalFilterLayer): StudioOpticalFilterStack {
  return createOpticalFilterStack([...stack.layers, layer]);
}

export function toggleOpticalFilterLayer(stack: StudioOpticalFilterStack, id: string): StudioOpticalFilterStack {
  return createOpticalFilterStack(stack.layers.map((layer) => (layer.id === id ? { ...layer, enabled: !layer.enabled } : layer)));
}

export function removeOpticalFilterLayer(stack: StudioOpticalFilterStack, id: string): StudioOpticalFilterStack {
  return createOpticalFilterStack(stack.layers.filter((layer) => layer.id !== id));
}

export function reorderOpticalFilterLayer(stack: StudioOpticalFilterStack, fromIndex: number, toIndex: number): StudioOpticalFilterStack {
  if (fromIndex < 0 || fromIndex >= stack.layers.length || toIndex < 0 || toIndex >= stack.layers.length || fromIndex === toIndex) {
    return stack;
  }
  const next = [...stack.layers];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) next.splice(toIndex, 0, moved);
  return createOpticalFilterStack(next);
}

function runSingleOpticalLayer(src: StudioImageDataLike, layer: OpticalFilterLayer): StudioImageDataLike {
  switch (layer.kind) {
    case "relief-hq": return applyReliefHqFilter(src, layer.params);
    case "oil-paint-hq": return applyOilPaintFilter(src, layer.params);
    case "directional-relight": return applyDirectionalRelightFilter(src, layer.params);
    case "bloom-halation-glow": return applyBloomHalationGlowFilter(src, layer.params);
    case "crystallize": return applyCrystallizeFilter(src, layer.params);
    case "inflate": return applyInflateFilter(src, layer.params);
    case "gradient-map": return applyGradientMapFilterLayer(src, layer.params);
  }
}

/** 비파괴 광학·그라디언트 맵 스택을 순서대로 평가한다(원본 불변). */
export function evaluateOpticalFilterStack(
  source: StudioImageDataLike,
  stack: StudioOpticalFilterStack,
): { readonly imageData: StudioImageDataLike; readonly appliedLayerIds: readonly string[] } {
  let current: StudioImageDataLike = {
    width: source.width,
    height: source.height,
    data: new Uint8ClampedArray(source.data),
  };
  const appliedLayerIds: string[] = [];

  for (const layer of stack.layers) {
    if (!layer.enabled || layer.opacity01 <= 0) continue;
    const next = runSingleOpticalLayer(current, layer);
    const opacity = clamp(layer.opacity01, 0, 1);
    const mask = layer.mask01;
    if (opacity < 1 || mask) {
      const total = current.width * current.height;
      for (let i = 0; i < total; i += 1) {
        const w = opacity * (mask ? clamp(mask[i] ?? 0, 0, 1) : 1);
        const off = i * 4;
        next.data[off] = clampByte((current.data[off] ?? 0) * (1 - w) + (next.data[off] ?? 0) * w);
        next.data[off + 1] = clampByte((current.data[off + 1] ?? 0) * (1 - w) + (next.data[off + 1] ?? 0) * w);
        next.data[off + 2] = clampByte((current.data[off + 2] ?? 0) * (1 - w) + (next.data[off + 2] ?? 0) * w);
        next.data[off + 3] = clampByte((current.data[off + 3] ?? 0) * (1 - w) + (next.data[off + 3] ?? 0) * w);
      }
    }
    current = next;
    appliedLayerIds.push(layer.id);
  }

  return { imageData: current, appliedLayerIds };
}
