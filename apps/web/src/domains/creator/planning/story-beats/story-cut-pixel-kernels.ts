/**
 * 모폴로지 1px 틈새 닫기 기반 Trapped-Ball 선화 영역 셀 채색(8밴드 Kubelka-Munk 분광 조명·음영) ·
 * OKLab 지각 색차(DeltaE_OK) 외곽 시드 전경/배경 분리 ·
 * 자유 올가미 다각형 마스크 래스터라이저 · 이중선형 클로즈업 리샘플링 커널.
 */
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { writeKubelkaMunkMixedRgbBytes } from "./story-spectral-and-spline-kernels";

export type { KernelRgbaBuffer };

export interface RgbByte {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface NormalizedPoint2D {
  readonly x: number;
  readonly y: number;
}

function srgbToLinear(byteVal: number): number {
  const c = byteVal / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function writeSrgbToOklab(r: number, g: number, b: number, out: Float32Array, offset: number): void {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out[offset] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[offset + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[offset + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/**
 * 모폴로지 1px 틈새 닫기 + 경계 시드 연결 요소 분할(Trapped-Ball 방식) +
 * 8밴드 Kubelka-Munk 분광 안료 혼합으로 선화 내부 닫힌 영역과 배경을 분리해 셀 채색한다.
 */
export function colorizeRgbaLineartRegions(options: {
  readonly source: KernelRgbaBuffer;
  readonly inkThreshold: number;
  readonly skyTop: RgbByte;
  readonly skyBottom: RgbByte;
  readonly ground: RgbByte;
  readonly hair: RgbByte;
  readonly skin: RgbByte;
  readonly outfit: RgbByte;
  readonly accent: RgbByte;
  readonly lightFromRight: boolean;
}): Uint8Array {
  const { width: w, height: h, pixels } = options.source;
  const count = w * h;
  const lum = new Float32Array(count);
  const inkAlpha = new Float32Array(count);
  const barrier = new Uint8Array(count);

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const a = (pixels[p + 3] ?? 255) / 255;
    lum[i] =
      ((pixels[p] ?? 255) * 0.2126 +
        (pixels[p + 1] ?? 255) * 0.7152 +
        (pixels[p + 2] ?? 255) * 0.0722) *
        a +
      255 * (1 - a);
  }

  const thresh = Math.max(24, Math.min(225, options.inkThreshold));
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const l = lum[idx] ?? 255;
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;
      const ym = y > 0 ? y - 1 : 0;
      const yp = y + 1 < h ? y + 1 : h - 1;
      const edge = Math.hypot((lum[y * w + xp] ?? l) - (lum[y * w + xm] ?? l), (lum[yp * w + x] ?? l) - (lum[ym * w + x] ?? l));
      const rawInk = l <= thresh ? Math.min(1, (thresh - l + 28) / 64) : edge >= 46 ? Math.min(0.85, edge / 140) : 0;
      inkAlpha[idx] = rawInk;
      if (rawInk >= 0.28) barrier[idx] = 1;
    }
  }

  const closedBarrier = new Uint8Array(barrier);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      if (
        barrier[idx] === 0 &&
        ((barrier[idx - 1] === 1 && barrier[idx + 1] === 1) ||
          (barrier[idx - w] === 1 && barrier[idx + w] === 1))
      ) {
        closedBarrier[idx] = 1;
      }
    }
  }

  const regionMap = new Int32Array(count);
  const queue = new Int32Array(count);
  let qHead = 0;
  let qTail = 0;
  const pushBg = (idx: number) => {
    if (closedBarrier[idx] === 0 && regionMap[idx] === 0) {
      regionMap[idx] = 1;
      queue[qTail] = idx;
      qTail += 1;
    }
  };
  for (let x = 0; x < w; x += 1) {
    pushBg(x);
    pushBg((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y += 1) {
    pushBg(y * w);
    pushBg(y * w + (w - 1));
  }
  while (qHead < qTail) {
    const curr = queue[qHead] ?? 0;
    qHead += 1;
    const cx = curr % w;
    const cy = (curr - cx) / w;
    if (cx > 0) pushBg(curr - 1);
    if (cx + 1 < w) pushBg(curr + 1);
    if (cy > 0) pushBg(curr - w);
    if (cy + 1 < h) pushBg(curr + w);
  }

  let nextLabel = 2;
  const compSumY: number[] = [0, 0];
  const compSumX: number[] = [0, 0];
  const compArea: number[] = [0, 0];

  for (let start = 0; start < count; start += 1) {
    if (closedBarrier[start] !== 0 || regionMap[start] !== 0) continue;
    const label = nextLabel;
    nextLabel += 1;
    qHead = 0;
    qTail = 0;
    regionMap[start] = label;
    queue[qTail] = start;
    qTail += 1;
    let sumY = 0;
    let sumX = 0;
    while (qHead < qTail) {
      const curr = queue[qHead] ?? 0;
      qHead += 1;
      const cx = curr % w;
      const cy = (curr - cx) / w;
      sumX += cx;
      sumY += cy;
      if (cx > 0 && closedBarrier[curr - 1] === 0 && regionMap[curr - 1] === 0) {
        regionMap[curr - 1] = label;
        queue[qTail] = curr - 1;
        qTail += 1;
      }
      if (cx + 1 < w && closedBarrier[curr + 1] === 0 && regionMap[curr + 1] === 0) {
        regionMap[curr + 1] = label;
        queue[qTail] = curr + 1;
        qTail += 1;
      }
      if (cy > 0 && closedBarrier[curr - w] === 0 && regionMap[curr - w] === 0) {
        regionMap[curr - w] = label;
        queue[qTail] = curr - w;
        qTail += 1;
      }
      if (cy + 1 < h && closedBarrier[curr + w] === 0 && regionMap[curr + w] === 0) {
        regionMap[curr + w] = label;
        queue[qTail] = curr + w;
        qTail += 1;
      }
    }
    compSumY.push(sumY);
    compSumX.push(sumX);
    compArea.push(qTail);
  }

  const horizonY = Math.round(h * 0.68);
  const out = new Uint8Array(count * 4);
  const kmScratch = new Uint8Array(3);
  const coolShadow: RgbByte = { r: 34, g: 52, b: 118 };

  for (let y = 0; y < h; y += 1) {
    const t = Math.min(1, y / Math.max(1, horizonY));
    const bgR = y >= horizonY ? options.ground.r : Math.round(options.skyTop.r + (options.skyBottom.r - options.skyTop.r) * t);
    const bgG = y >= horizonY ? options.ground.g : Math.round(options.skyTop.g + (options.skyBottom.g - options.skyTop.g) * t);
    const bgB = y >= horizonY ? options.ground.b : Math.round(options.skyTop.b + (options.skyBottom.b - options.skyTop.b) * t);
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const reg = regionMap[idx] ?? 0;
      let fillR = bgR;
      let fillG = bgG;
      let fillB = bgB;
      if (reg >= 2) {
        const area = Math.max(1, compArea[reg] ?? 1);
        const meanY = (compSumY[reg] ?? 0) / area / Math.max(1, h);
        const meanX = (compSumX[reg] ?? 0) / area;
        const base =
          area < count * 0.008
            ? options.accent
            : meanY < 0.34
              ? options.hair
              : meanY < 0.54
                ? options.skin
                : options.outfit;
        const relX = (x - meanX) / Math.max(6, Math.sqrt(area));
        const litState = options.lightFromRight
          ? relX > 0.32 ? 1 : relX < -0.25 ? -1 : 0
          : relX < -0.32 ? 1 : relX > 0.25 ? -1 : 0;
        if (litState > 0) {
          writeKubelkaMunkMixedRgbBytes(base, options.accent, 0.26, kmScratch, 0);
          fillR = kmScratch[0] ?? base.r;
          fillG = kmScratch[1] ?? base.g;
          fillB = kmScratch[2] ?? base.b;
        } else if (litState < 0) {
          writeKubelkaMunkMixedRgbBytes(base, coolShadow, 0.24, kmScratch, 0);
          fillR = kmScratch[0] ?? base.r;
          fillG = kmScratch[1] ?? base.g;
          fillB = kmScratch[2] ?? base.b;
        } else {
          fillR = base.r;
          fillG = base.g;
          fillB = base.b;
        }
      }
      const ia = inkAlpha[idx] ?? 0;
      const dst = idx * 4;
      out[dst] = Math.round(fillR * (1 - ia) + 22 * ia);
      out[dst + 1] = Math.round(fillG * (1 - ia) + 26 * ia);
      out[dst + 2] = Math.round(fillB * (1 - ia) + 36 * ia);
      out[dst + 3] = 255;
    }
  }
  return out;
}

/**
 * OKLab 지각 색차(DeltaE_OK) 기반 테두리 시드 플러드필로 배경(0)과 전경(255) 알파 마스크를 분리한다.
 */
export function segmentForegroundMaskOklab(source: KernelRgbaBuffer, deltaEThreshold = 0.095): Uint8Array {
  const { width: w, height: h, pixels } = source;
  const count = w * h;
  const labs = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    writeSrgbToOklab(pixels[p] ?? 0, pixels[p + 1] ?? 0, pixels[p + 2] ?? 0, labs, i * 3);
  }

  const isBg = new Uint8Array(count);
  const queue = new Int32Array(count);
  let qHead = 0;
  let qTail = 0;
  const seed = (idx: number) => {
    if (isBg[idx] === 0) {
      isBg[idx] = 1;
      if ((pixels[idx * 4 + 3] ?? 255) > 0) {
        queue[qTail] = idx;
        qTail += 1;
      }
    }
  };
  for (let x = 0; x < w; x += 1) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y += 1) {
    seed(y * w);
    seed(y * w + (w - 1));
  }

  const maxDistSq = deltaEThreshold * deltaEThreshold;
  const stepDistSq = (deltaEThreshold * 0.58) ** 2;

  while (qHead < qTail) {
    const curr = queue[qHead] ?? 0;
    qHead += 1;
    const cx = curr % w;
    const cy = (curr - cx) / w;
    const cL = labs[curr * 3] ?? 0;
    const cA = labs[curr * 3 + 1] ?? 0;
    const cB = labs[curr * 3 + 2] ?? 0;
    const anchorIdx = (cy < h / 2 ? 0 : h - 1) * w + cx;
    const rL = labs[anchorIdx * 3] ?? cL;
    const rA = labs[anchorIdx * 3 + 1] ?? cA;
    const rB = labs[anchorIdx * 3 + 2] ?? cB;
    const nbs = [cx > 0 ? curr - 1 : -1, cx + 1 < w ? curr + 1 : -1, cy > 0 ? curr - w : -1, cy + 1 < h ? curr + w : -1];
    for (let n = 0; n < 4; n += 1) {
      const nb = nbs[n] ?? -1;
      if (nb < 0 || isBg[nb] !== 0) continue;
      const nL = labs[nb * 3] ?? 0;
      const nA = labs[nb * 3 + 1] ?? 0;
      const nB = labs[nb * 3 + 2] ?? 0;
      if (
        (nL - cL) ** 2 + (nA - cA) ** 2 + (nB - cB) ** 2 <= stepDistSq &&
        (nL - rL) ** 2 + (nA - rA) ** 2 + (nB - rB) ** 2 <= maxDistSq
      ) {
        isBg[nb] = 1;
        queue[qTail] = nb;
        qTail += 1;
      }
    }
  }

  const fgMask = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) fgMask[i] = isBg[i] === 1 ? 0 : 255;
  return fgMask;
}

export function buildPolygonMaskAlpha(
  width: number,
  height: number,
  points: readonly NormalizedPoint2D[],
): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (points.length < 3) return mask;
  for (let y = 0; y < height; y += 1) {
    const ny = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) / width;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
        const pi = points[i]!;
        const pj = points[j]!;
        if (pi.y > ny !== pj.y > ny && nx < ((pj.x - pi.x) * (ny - pi.y)) / (pj.y - pi.y || 1e-7) + pi.x) {
          inside = !inside;
        }
      }
      if (inside) mask[y * width + x] = 255;
    }
  }
  return mask;
}

export function cropAndUpscaleRgbaRegion(
  source: KernelRgbaBuffer,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const out = new Uint8Array(w * h * 4);
  const rx0 = Math.max(0, Math.min(w - 2, rect.x * w));
  const ry0 = Math.max(0, Math.min(h - 2, rect.y * h));
  const rw = Math.max(2, Math.min(w - rx0, rect.width * w));
  const rh = Math.max(2, Math.min(h - ry0, rect.height * h));

  for (let dy = 0; dy < h; dy += 1) {
    const sy = ry0 + (dy / Math.max(1, h - 1)) * (rh - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(h - 1, y0 + 1);
    const wy = sy - y0;
    for (let dx = 0; dx < w; dx += 1) {
      const sx = rx0 + (dx / Math.max(1, w - 1)) * (rw - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(w - 1, x0 + 1);
      const wx = sx - x0;
      const p00 = (y0 * w + x0) * 4;
      const p10 = (y0 * w + x1) * 4;
      const p01 = (y1 * w + x0) * 4;
      const p11 = (y1 * w + x1) * 4;
      const dst = (dy * w + dx) * 4;
      for (let c = 0; c < 4; c += 1) {
        const top = (pixels[p00 + c] ?? 0) * (1 - wx) + (pixels[p10 + c] ?? 0) * wx;
        const bot = (pixels[p01 + c] ?? 0) * (1 - wx) + (pixels[p11 + c] ?? 0) * wx;
        out[dst + c] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }
  return { width: w, height: h, pixels: out };
}
