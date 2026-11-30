/**
 * 필터 갤러리 · 선 뽑기 공통(선화·톤 변환 `sketch.lines-and-tones`, 색·선 아티스틱 `artistic.color-and-lines`).
 *   - centerLines: 휘도(0~1)의 소벨 기울기 크기가 문턱(휘도 0~255 기준 소벨 단위)을 넘고 기울기 방향(4방향으로 반올림)의 두
 *     이웃보다 작지 않은 픽셀(비최대 억제)을 한 픽셀 중심선으로 두고, 8-이웃 묶음의 픽셀 수가 minimum 보다 작은 묶음을 지운다.
 *     중심선 픽셀마다 그 방향 세 크기에 포물선을 맞춘 꼭짓점으로 픽셀 안 소수 자리(±0.5 칸)를 잰다.
 *   - lineCoverage: 픽셀마다 가장 가까운 중심선 픽셀(정확한 유클리드 거리 변환으로 찾은 자리)과 그 둘레 중심선 픽셀들의 소수 자리
 *     중 가장 가까운 곳까지 거리 d 로
 *     덮임 = clamp((굵기/2 − d) / 부드러움 + 0.5). 거리가 픽셀 격자에 묶이지 않아 선 가장자리가 매끄럽고, 부드러움이 0 이면 굵기/2 안을
 *     꽉 채운 선이다.
 *   - lineThreshold: 세기·밀도 0~100% 를 소벨 문턱 240 → 12 로 기하 보간한다.
 *   - blurLuma: 알파를 곱한 휘도를 소수 반지름 상자 흐림(두 정수 반지름 결과를 소수만큼 섞음)으로 흐린다.
 */
import { boxBlurPlane, sobel } from "./studio-filter-gallery-kernel-utils";

import type { StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const STRONG_THRESHOLD = 240, WEAK_THRESHOLD = 12;
const FAR = 1e20;

/** 중심선 마스크(1 = 선)와 중심선 픽셀의 소수 자리(픽셀 중심에서 x·y 어긋남). */
export interface CenterLines {
  readonly mask: Uint8Array;
  readonly offsetX: Float32Array;
  readonly offsetY: Float32Array;
}

/** 0~100% 를 소벨 문턱(240 → 12, 기하 보간)으로 바꾼다. 값이 클수록 약한 경계까지 잡는다. */
export function lineThreshold(percent: number): number {
  return STRONG_THRESHOLD * (WEAK_THRESHOLD / STRONG_THRESHOLD) ** (percent / 100);
}

/**
 * 알파를 곱한 휘도(0~1)를 반지름 radius(소수, px)의 상자로 passes 번 흐린 뒤 흐린 알파로 나눈다. 소수 반지름은 바닥·천장 정수 반지름
 * 결과를 소수만큼 섞는다. 알파가 0 인 곳은 1(흰색)로 둔다.
 */
export function blurLuma(image: StudioFilterGalleryImage, radius: number, passes: number): Float32Array {
  const { width, height, data } = image, count = width * height;
  const alpha = new Float32Array(count), luma = new Float32Array(count);
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const a = data[offset + 3]! / 255;
    alpha[index] = a;
    luma[index] = ((0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!) / 255) * a;
  }
  const low = Math.floor(radius), frac = radius - low;
  const blurred = (plane: Float32Array, r: number): Float32Array => {
    const copy = Float32Array.from(plane);
    for (let pass = 0; pass < passes; pass += 1) boxBlurPlane(copy, width, height, r);
    return copy;
  };
  const alphaLow = blurred(alpha, low), lumaLow = blurred(luma, low);
  const alphaHigh = frac > 0 ? blurred(alpha, low + 1) : alphaLow, lumaHigh = frac > 0 ? blurred(luma, low + 1) : lumaLow;
  const out = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const a = alphaLow[index]! + (alphaHigh[index]! - alphaLow[index]!) * frac;
    const l = lumaLow[index]! + (lumaHigh[index]! - lumaLow[index]!) * frac;
    out[index] = a > 1e-6 ? l / a : 1;
  }
  return out;
}

/** 중심선(비최대 억제)을 찾고 작은 묶음을 지운다. luma 는 0~1 이다. */
export function centerLines(luma: Float32Array, width: number, height: number, threshold: number, minimum: number): CenterLines {
  const scaled = new Float32Array(luma.length);
  for (let index = 0; index < luma.length; index += 1) scaled[index] = luma[index]! * 255;
  const { gx, gy, magnitude } = sobel(scaled, width, height);
  const mask = new Uint8Array(luma.length), offsetX = new Float32Array(luma.length), offsetY = new Float32Array(luma.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x, m = magnitude[index]!;
      if (m < threshold) continue;
      // 기울기 방향을 0°·45°·90°·135° 로 반올림해 그 방향 두 이웃과 비교한다.
      const octant = Math.round((Math.atan2(gy[index]!, gx[index]!) / Math.PI) * 4) & 3;
      const dx = octant === 0 || octant === 1 ? 1 : octant === 2 ? 0 : -1, dy = octant === 0 ? 0 : 1;
      const ax = x + dx, ay = y + dy, bx = x - dx, by = y - dy;
      const a = ax >= 0 && ax < width && ay >= 0 && ay < height ? magnitude[ay * width + ax]! : 0;
      const b = bx >= 0 && bx < width && by >= 0 && by < height ? magnitude[by * width + bx]! : 0;
      if (m < a || m < b) continue;
      mask[index] = 1;
      // 세 크기(b, m, a)에 맞춘 포물선의 꼭짓점: t = (b − a) / (2(b − 2m + a)), 그 방향으로 t 칸.
      const curvature = b - 2 * m + a, t = curvature < 0 ? Math.min(0.5, Math.max(-0.5, (b - a) / (2 * curvature))) : 0;
      offsetX[index] = t * dx;
      offsetY[index] = t * dy;
    }
  }
  if (minimum > 1) removeSmallComponents(mask, width, height, minimum);
  return { mask, offsetX, offsetY };
}

/** 8-이웃 묶음의 픽셀 수가 minimum 보다 작은 묶음을 0 으로 지운다. */
export function removeSmallComponents(mask: Uint8Array, width: number, height: number, minimum: number): void {
  const label = new Int32Array(mask.length).fill(-1), stack: number[] = [], members: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] !== 1 || label[start] !== -1) continue;
    members.length = 0;
    stack.push(start);
    label[start] = start;
    while (stack.length > 0) {
      const index = stack.pop()!, x = index % width, y = (index - x) / width;
      members.push(index);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] === 1 && label[next] === -1) {
            label[next] = start;
            stack.push(next);
          }
        }
      }
    }
    if (members.length < minimum) for (const index of members) mask[index] = 0;
  }
}

/**
 * 1차원 제곱 거리 변환과 가장 가까운 자리(Felzenszwalb·Huttenlocher 2012): d[q] = min_p (q − p)² + f[p], site[q] = 그 p.
 * v 는 하한 포락선 포물선의 꼭짓점, z 는 포물선 사이 경계다.
 */
function nearest1d(f: Float64Array, n: number, d: Float64Array, site: Int32Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * (q - v[k]!));
    while (s <= z[k]!) {
      k -= 1;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * (q - v[k]!));
    }
    k += 1;
    v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1]! < q) k += 1;
    const delta = q - v[k]!;
    d[q] = delta * delta + f[v[k]!]!;
    site[q] = v[k]!;
  }
}

/** 픽셀마다 가장 가까운 중심선 픽셀 번호(없으면 −1)와 그 픽셀 중심까지 제곱 거리. 열 방향 → 행 방향 1차원 변환 두 번. */
function nearestLinePixel(mask: Uint8Array, width: number, height: number): { readonly site: Int32Array; readonly squared: Float64Array } {
  const size = Math.max(width, height), count = width * height;
  const f = new Float64Array(size), d = new Float64Array(size), site = new Int32Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  const columnDistance = new Float64Array(count), columnRow = new Int32Array(count);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) f[y] = mask[y * width + x] === 1 ? 0 : FAR;
    nearest1d(f, height, d, site, v, z);
    for (let y = 0; y < height; y += 1) {
      columnDistance[y * width + x] = d[y]!;
      columnRow[y * width + x] = site[y]!;
    }
  }
  const nearest = new Int32Array(count).fill(-1), squared = new Float64Array(count).fill(FAR);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) f[x] = columnDistance[row + x]!;
    nearest1d(f, width, d, site, v, z);
    for (let x = 0; x < width; x += 1) {
      if (d[x]! >= FAR / 2) continue;
      const column = site[x]!;
      nearest[row + x] = columnRow[row + column]! * width + column;
      squared[row + x] = d[x]!;
    }
  }
  return { site: nearest, squared };
}

/** 중심선에서 굵기 lineWidth(px)·부드러움 softness(px)의 선 덮임(0~1). */
export function lineCoverage(lines: CenterLines, width: number, height: number, lineWidth: number, softness: number): Float32Array {
  const { site: nearest, squared } = nearestLinePixel(lines.mask, width, height);
  const coverage = new Float32Array(width * height), half = lineWidth / 2;
  // 소수 자리는 픽셀 중심에서 √2/2 안이라, 가장 가까운 중심선 픽셀 중심이 굵기/2 + 부드러움/2 + 1 보다 멀면 덮임이 0 이다.
  const reach = half + softness / 2 + 1, reachSquared = reach * reach;
  for (let y = 0, index = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, index += 1) {
      const site = nearest[index]!;
      if (site < 0 || squared[index]! > reachSquared) continue;
      // 가장 가까운 중심선 픽셀과 그 둘레 중심선 픽셀들의 소수 자리 중 가장 가까운 곳까지(한 픽셀만 보면 이웃 픽셀의 소수 자리가
      // 더 가까운 곳에서 선이 구슬처럼 끊긴다).
      const sx = site % width, sy = (site - sx) / width;
      let d = Infinity;
      for (let ny = Math.max(0, sy - 1); ny <= Math.min(height - 1, sy + 1); ny += 1) {
        for (let nx = Math.max(0, sx - 1); nx <= Math.min(width - 1, sx + 1); nx += 1) {
          const neighbour = ny * width + nx;
          if (lines.mask[neighbour] !== 1) continue;
          const ex = x - (nx + lines.offsetX[neighbour]!), ey = y - (ny + lines.offsetY[neighbour]!);
          d = Math.min(d, Math.sqrt(ex * ex + ey * ey));
        }
      }
      coverage[index] = softness > 1e-6 ? Math.min(1, Math.max(0, (half - d) / softness + 0.5)) : d <= half ? 1 : 0;
    }
  }
  return coverage;
}
