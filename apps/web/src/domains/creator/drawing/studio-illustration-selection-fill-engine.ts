/**
 * Clip Studio Paint 5.1.5 선택 영역 마스크(`selectexpand`, `selectreduce`, `selectblur`,
 * `selectcolor`, `editclearoutofselectarea`) 및 틈새 닫기·영역 확장 참조 채우기 엔진.
 */

import { computeExactSquaredDistanceField } from "../fill/studio-lineart-gap-closing";

const clamp = (v: number, min: number, max: number): number => (!Number.isFinite(v) ? min : v < min ? min : v > max ? max : v);
const clampByte = (v: number): number => (!Number.isFinite(v) ? 0 : v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

function squareMorphSeparable(mask: Uint8Array, width: number, height: number, r: number, dilate: boolean): Uint8Array<ArrayBuffer> {
  const temp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  const deque = new Int32Array(Math.max(width, height));
  const run1d = (src: Uint8Array, dst: Uint8Array, len: number, base: number, step: number): void => {
    let head = 0, tail = 0;
    for (let i = 0; i < len + r; i += 1) {
      if (i < len) {
        const val = src[base + i * step] ?? 0;
        while (tail > head && (dilate ? (src[base + deque[tail - 1]! * step] ?? 0) <= val : (src[base + deque[tail - 1]! * step] ?? 0) >= val)) tail -= 1;
        deque[tail++] = i;
      }
      const outIdx = i - r;
      if (outIdx >= 0) {
        const lo = outIdx - r;
        while (head < tail && deque[head]! < lo) head += 1;
        dst[base + outIdx * step] = (!dilate && (lo < 0 || outIdx + r >= len)) ? 0 : (src[base + deque[head]! * step] ?? 0);
      }
    }
  };
  for (let y = 0; y < height; y += 1) run1d(mask, temp, width, y * width, 1);
  for (let x = 0; x < width; x += 1) run1d(temp, out, height, x, width);
  return out;
}

function diskHalfWidths(r: number): Int32Array {
  const rSq = r * r, half = new Int32Array(r + 1);
  for (let dy = 0; dy <= r; dy += 1) half[dy] = Math.floor(Math.sqrt(rSq - dy * dy));
  return half;
}

function inspectMask(mask: Uint8Array): { binary: boolean; hasAny: boolean; hasZero: boolean } {
  let binary = true, hasAny = false, hasZero = false;
  for (let i = 0; i < mask.length; i += 1) {
    const v = mask[i]!;
    if (v === 0) hasZero = true;
    else { hasAny = true; if (v !== 255) binary = false; }
  }
  return { binary, hasAny, hasZero };
}

export function expandCspSelectionMask(
  mask: Uint8Array, width: number, height: number, radiusPx: number, cornerType: "round" | "square" = "round",
): Uint8Array<ArrayBuffer> {
  const r = clamp(Math.round(radiusPx), 1, 32);
  if (width <= 0 || height <= 0) return new Uint8Array(mask.length);
  if (cornerType === "square") return squareMorphSeparable(mask, width, height, r, true);
  const { binary, hasAny } = inspectMask(mask), out = new Uint8Array(mask.length);
  if (!hasAny) return out;
  if (binary) {
    const distSq = computeExactSquaredDistanceField(mask, width, height), rSq = r * r;
    for (let i = 0; i < width * height; i += 1) if (distSq[i]! <= rSq) out[i] = 255;
    return out;
  }
  const half = diskHalfWidths(r);
  for (let y = 0; y < height; y += 1) {
    const dyMin = Math.max(-r, -y), dyMax = Math.min(r, height - 1 - y), row = y * width;
    for (let x = 0; x < width; x += 1) {
      let maxV = 0;
      for (let dy = dyMin; dy <= dyMax; dy += 1) {
        const hw = half[Math.abs(dy)]!, nRow = (y + dy) * width;
        for (let nx = Math.max(0, x - hw), x1 = Math.min(width - 1, x + hw); nx <= x1; nx += 1) {
          const v = mask[nRow + nx]!; if (v > maxV) maxV = v;
        }
      }
      out[row + x] = maxV;
    }
  }
  return out;
}

export function shrinkCspSelectionMask(
  mask: Uint8Array, width: number, height: number, radiusPx: number, cornerType: "round" | "square" = "round",
): Uint8Array<ArrayBuffer> {
  const r = clamp(Math.round(radiusPx), 1, 32);
  if (width <= 0 || height <= 0) return new Uint8Array(mask.length);
  if (cornerType === "square") return squareMorphSeparable(mask, width, height, r, false);
  const { binary, hasAny, hasZero } = inspectMask(mask), out = new Uint8Array(mask.length);
  if (!hasAny || width <= r * 2 || height <= r * 2) return out;
  if (binary) {
    let distSq: Float32Array | null = null;
    if (hasZero) {
      const inv = new Uint8Array(width * height);
      for (let i = 0; i < width * height; i += 1) if (mask[i] === 0) inv[i] = 255;
      distSq = computeExactSquaredDistanceField(inv, width, height);
    }
    const rSq = r * r;
    for (let y = r; y < height - r; y += 1) {
      const row = y * width;
      for (let x = r; x < width - r; x += 1) if (!distSq || distSq[row + x]! > rSq) out[row + x] = 255;
    }
    return out;
  }
  const half = diskHalfWidths(r);
  for (let y = r; y < height - r; y += 1) {
    const row = y * width;
    for (let x = r; x < width - r; x += 1) {
      let minV = 255;
      for (let dy = -r; dy <= r && minV > 0; dy += 1) {
        const hw = half[Math.abs(dy)]!, nRow = (y + dy) * width;
        for (let nx = x - hw; nx <= x + hw; nx += 1) { const v = mask[nRow + nx]!; if (v < minV) minV = v; }
      }
      out[row + x] = minV;
    }
  }
  return out;
}

export function borderCspSelectionMask(
  mask: Uint8Array,
  width: number,
  height: number,
  borderWidthPx: number,
): Uint8Array {
  const half = Math.max(1, Math.round(borderWidthPx * 0.5));
  const dilated = expandCspSelectionMask(mask, width, height, half, "round");
  const eroded = shrinkCspSelectionMask(mask, width, height, half, "round");
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) {
    out[i] = Math.max(0, dilated[i]! - eroded[i]!);
  }
  return out;
}

export function featherCspSelectionMask(
  mask: Uint8Array, width: number, height: number, radiusPx: number,
): Uint8Array {
  const r = clamp(Math.round(radiusPx), 1, 16), win = r * 2 + 1;
  const temp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  if (width <= 0 || height <= 0) return out;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = (mask[row] ?? 0) * r;
    for (let dx = 0; dx <= r; dx += 1) sum += mask[row + Math.min(dx, width - 1)] ?? 0;
    temp[row] = clampByte(sum / win);
    for (let x = 1; x < width; x += 1) {
      sum += (mask[row + Math.min(x + r, width - 1)] ?? 0) - (mask[row + Math.max(x - r - 1, 0)] ?? 0);
      temp[row + x] = clampByte(sum / win);
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = (temp[x] ?? 0) * r;
    for (let dy = 0; dy <= r; dy += 1) sum += temp[Math.min(dy, height - 1) * width + x] ?? 0;
    out[x] = clampByte(sum / win);
    for (let y = 1; y < height; y += 1) {
      sum += (temp[Math.min(y + r, height - 1) * width + x] ?? 0) - (temp[Math.max(y - r - 1, 0) * width + x] ?? 0);
      out[y * width + x] = clampByte(sum / win);
    }
  }
  return out;
}

export function selectCspColorGamut(rgba: Uint8ClampedArray, width: number, height: number, targetRgb: readonly [number, number, number], tolerance: number): Uint8Array {
  const mask = new Uint8Array(width * height), tol = clamp(tolerance, 0, 255);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    if ((rgba[idx + 3] ?? 0) === 0) continue;
    if (Math.max(Math.abs((rgba[idx] ?? 0) - targetRgb[0]), Math.abs((rgba[idx + 1] ?? 0) - targetRgb[1]), Math.abs((rgba[idx + 2] ?? 0) - targetRgb[2])) <= tol) mask[i] = 255;
  }
  return mask;
}
export function eraseOutsideCspSelection(rgba: Uint8ClampedArray, selectionMask: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < selectionMask.length; i += 1) out[i * 4 + 3] = clampByte((out[i * 4 + 3] ?? 0) * ((selectionMask[i] ?? 0) / 255));
  return out;
}
/** 참조 레이어 + 틈새 닫기(`FillCloseGap`) + 영역 확대(`FillExpandLength`) 스마트 채우기. */
export function floodFillCspWithCloseGapAndExpand(params: {
  readonly targetRgba: Uint8ClampedArray; readonly referenceLineRgba?: Uint8ClampedArray;
  readonly width: number; readonly height: number; readonly seedX: number; readonly seedY: number;
  readonly fillColor: readonly [number, number, number, number];
  readonly colorMargin?: number; readonly closeGapPx?: number; readonly expandPx?: number;
}): { readonly rgba: Uint8ClampedArray; readonly filledMask: Uint8Array; readonly filledPixelCount: number } {
  const { width, height } = params, pixelCount = width * height;
  const out = new Uint8ClampedArray(params.targetRgba), filledMask = new Uint8Array(pixelCount);
  const sx = clamp(Math.round(params.seedX), 0, width - 1), sy = clamp(Math.round(params.seedY), 0, height - 1);
  const margin = clamp(params.colorMargin ?? 24, 0, 255);
  const closeGap = clamp(Math.round(params.closeGapPx ?? 0), 0, 12), expandPx = clamp(Math.round(params.expandPx ?? 0), 0, 8);
  let barrier = new Uint8Array(pixelCount);
  if (params.referenceLineRgba) {
    for (let i = 0; i < pixelCount; i += 1) {
      const idx = i * 4, a = params.referenceLineRgba[idx + 3] ?? 0;
      const lum = 0.299 * (params.referenceLineRgba[idx] ?? 255) + 0.587 * (params.referenceLineRgba[idx + 1] ?? 255) + 0.114 * (params.referenceLineRgba[idx + 2] ?? 255);
      if (a > 64 && lum < 160) barrier[i] = 255;
    }
    if (closeGap > 0) barrier = shrinkCspSelectionMask(expandCspSelectionMask(barrier, width, height, closeGap, "round"), width, height, Math.max(1, closeGap - 1), "round");
  }
  const seedIdx = sy * width + sx;
  if (barrier[seedIdx] === 255) return { rgba: out, filledMask, filledPixelCount: 0 };
  const sr = params.targetRgba[seedIdx * 4] ?? 0, sg = params.targetRgba[seedIdx * 4 + 1] ?? 0, sb = params.targetRgba[seedIdx * 4 + 2] ?? 0, sa = params.targetRgba[seedIdx * 4 + 3] ?? 0;
  const visited = new Uint8Array(pixelCount), queue = new Int32Array(pixelCount);
  let head = 0, tail = 0; queue[tail++] = seedIdx; visited[seedIdx] = 1;
  const tryEnqueue = (next: number): void => {
    if (visited[next] === 1 || barrier[next] === 255) return;
    const nIdx = next * 4;
    if (Math.max(Math.abs((params.targetRgba[nIdx] ?? 0) - sr), Math.abs((params.targetRgba[nIdx + 1] ?? 0) - sg), Math.abs((params.targetRgba[nIdx + 2] ?? 0) - sb), Math.abs((params.targetRgba[nIdx + 3] ?? 0) - sa)) <= margin) { visited[next] = 1; queue[tail++] = next; }
  };
  while (head < tail) {
    const curr = queue[head++]!; filledMask[curr] = 255;
    const cx = curr % width, cy = (curr - cx) / width;
    if (cx > 0) tryEnqueue(curr - 1);
    if (cx + 1 < width) tryEnqueue(curr + 1);
    if (cy > 0) tryEnqueue(curr - width);
    if (cy + 1 < height) tryEnqueue(curr + width);
  }
  const finalMask = expandPx > 0 ? expandCspSelectionMask(filledMask, width, height, expandPx, "round") : filledMask;
  let filledPixelCount = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    if (finalMask[i] === 0) continue;
    filledPixelCount += 1; const idx = i * 4;
    out[idx] = params.fillColor[0]; out[idx + 1] = params.fillColor[1]; out[idx + 2] = params.fillColor[2]; out[idx + 3] = params.fillColor[3];
  }
  return { rgba: out, filledMask: finalMask, filledPixelCount };
}
