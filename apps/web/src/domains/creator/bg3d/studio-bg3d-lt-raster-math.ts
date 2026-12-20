/**
 * LT 래스터 단계가 함께 쓰는 작은 수치 도구. DOM·캔버스 없이 타입 배열만 다룬다.
 * `studio-bg3d-lt-render.ts` 와 선 반응 계산 모듈(`studio-bg3d-lt-line-response.ts`)이 순환 import 없이
 * 같은 정의를 쓰도록 분리했다.
 */

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function byteAt(
  rgba: Uint8Array | Uint8ClampedArray,
  pixelIndex: number,
  channel: number
): number {
  return rgba[pixelIndex * 4 + channel] ?? 0;
}

export function clampedIndex(x: number, y: number, width: number, height: number): number {
  return Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x));
}

/** Separable clamped-edge box blur with one image-sized allocation. */
export function boxBlur(
  field: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  if (radius < 1) return field;
  const output = new Float32Array(field.length);
  const span = radius * 2 + 1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      sum += field[row + Math.min(width - 1, Math.max(0, offset))];
    }
    for (let x = 0; x < width; x += 1) {
      output[row + x] = sum / span;
      const removeX = Math.min(width - 1, Math.max(0, x - radius));
      const addX = Math.min(width - 1, Math.max(0, x + radius + 1));
      sum += field[row + addX] - field[row + removeX];
    }
  }

  const column = new Float32Array(height);
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      sum += output[Math.min(height - 1, Math.max(0, offset)) * width + x];
    }
    for (let y = 0; y < height; y += 1) {
      column[y] = sum / span;
      const removeY = Math.min(height - 1, Math.max(0, y - radius));
      const addY = Math.min(height - 1, Math.max(0, y + radius + 1));
      sum += output[addY * width + x] - output[removeY * width + x];
    }
    for (let y = 0; y < height; y += 1) output[y * width + x] = column[y];
  }
  return output;
}

/** Detect coverage once; fully opaque frames keep the original unweighted hot path. */
export function hasLtTransparency(rgba: Uint8Array | Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true;
  return false;
}

/**
 * Box average of visible luminance, sum(Y * alpha) / sum(alpha), for LT radii 1–2.
 * Slide a row at a time, keeping only the last 3 or 5 horizontal rows plus column totals.
 * Round each premultiplied row like boxBlur so opaque neighborhoods agree even across tiles.
 */
export function alphaWeightedBoxBlur(
  field: Float32Array,
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  radius: number
): Float32Array {
  if (radius < 1) return field;
  const span = radius * 2 + 1;
  const output = new Float32Array(field.length);
  const rows = new Float32Array(span * width);
  const weights = new Uint16Array(span * width);
  const sums = new Float64Array(width);
  const totals = new Uint16Array(width);
  for (let y = -radius; y < height + radius; y += 1) {
    const row = Math.min(height - 1, Math.max(0, y)) * width;
    const slot = ((y + radius) % span) * width;
    let sum = 0;
    let weight = 0;
    for (let dx = -radius; dx <= radius; dx += 1) {
      const index = row + Math.min(width - 1, Math.max(0, dx));
      const alpha = rgba[index * 4 + 3]!;
      sum += field[index]! * alpha;
      weight += alpha;
    }
    for (let x = 0; x < width; x += 1) {
      const index = slot + x;
      const value = Math.fround(sum / (255 * span));
      sums[x] = sums[x]! + value - rows[index]!;
      totals[x] = totals[x]! + weight - weights[index]!;
      rows[index] = value;
      weights[index] = weight;
      if (y >= radius && totals[x]! > 0) output[(y - radius) * width + x] = sums[x]! * (255 * span) / totals[x]!;
      const remove = row + Math.max(0, x - radius);
      const add = row + Math.min(width - 1, x + radius + 1);
      const a = rgba[add * 4 + 3]!;
      const b = rgba[remove * 4 + 3]!;
      sum += field[add]! * a - field[remove]! * b;
      weight += a - b;
    }
  }
  return output;
}

/** Hermite smoothstep of `(value - threshold) / softness`, clamped to [0, 1]. */
export function smoothResponse(value: number, threshold: number, softness: number): number {
  const normalized = clamp01((value - threshold) / Math.max(0.000_001, softness));
  return normalized * normalized * (3 - 2 * normalized);
}
