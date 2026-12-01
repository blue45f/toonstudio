/**
 * 필터 갤러리 · 픽셀마다 반경이 다른 흐림 커널(아이리스 흐림·필드 흐림 공용).
 *
 *   - 누적합 표(summed-area table)로 상자 평균을 픽셀당 상수 시간에 낸다. 상자 반폭은 반경 ÷ √3 이고(기존 `gaussianPlane` 과
 *     같은 규약) 세 번 거듭해 가우시안에 가깝게 한다. 반폭의 소수 부분은 이웃한 두 정수 상자를 섞어 반경이 이어서 바뀐다.
 *     그림 밖은 넣지 않고 상자 안 실제 픽셀 수로 나눈다.
 *   - 투명한 픽셀의 숨은 색이 번지지 않도록 알파를 곱한 RGB·알파 평면을 흐린 뒤 나눈다. 채널을 하나씩 처리해 큰 그림에서도
 *     평면 몇 장만 쓴다. 무작위성은 없다.
 */
import type { StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const BOX_PASSES = 3;

/** (width+1)×(height+1) 누적합 표. table[(y+1)·(w+1) + (x+1)] = 0..x, 0..y 의 합. */
function summedArea(plane: Float32Array, width: number, height: number, table: Float64Array): void {
  const stride = width + 1;
  table.fill(0, 0, stride);
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    const base = (y + 1) * stride;
    table[base] = 0;
    for (let x = 0; x < width; x += 1) {
      row += plane[y * width + x]!;
      table[base + x + 1] = table[base - stride + x + 1]! + row;
    }
  }
}

/** 반폭 half(정수)인 상자 평균(그림 안 픽셀만). */
function boxMean(table: Float64Array, width: number, height: number, x: number, y: number, half: number): number {
  const stride = width + 1;
  const x0 = Math.max(0, x - half), x1 = Math.min(width - 1, x + half);
  const y0 = Math.max(0, y - half), y1 = Math.min(height - 1, y + half);
  const sum = table[(y1 + 1) * stride + x1 + 1]! - table[y0 * stride + x1 + 1]! - table[(y1 + 1) * stride + x0]! + table[y0 * stride + x0]!;
  return sum / ((x1 - x0 + 1) * (y1 - y0 + 1));
}

/** 픽셀마다 반폭이 다른 상자 흐림 한 번(소수 반폭은 두 정수 상자를 섞는다). */
function variableBoxBlur(
  plane: Float32Array, halfWidths: Float32Array, width: number, height: number, table: Float64Array, out: Float32Array,
): void {
  summedArea(plane, width, height, table);
  for (let y = 0, index = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, index += 1) {
      const half = halfWidths[index]!;
      if (half <= 0) {
        out[index] = plane[index]!;
        continue;
      }
      const lower = Math.floor(half), fraction = half - lower;
      const near = lower > 0 ? boxMean(table, width, height, x, y, lower) : plane[index]!;
      out[index] = fraction > 1e-6 ? near + (boxMean(table, width, height, x, y, lower + 1) - near) * fraction : near;
    }
  }
}

/** 흐림 반경(px)을 상자 반폭으로 바꾼다(세 번 거듭한 상자가 그 반경의 가우시안에 가깝도록). */
export function studioGalleryBoxHalfWidth(radiusPx: number): number {
  return radiusPx / Math.sqrt(3);
}

/**
 * halfWidths[픽셀] 반폭으로 그림을 제자리에서 흐린다(알파를 곱한 평면, 상자 세 번). 모든 반폭이 0 이하이면 아무것도 하지 않는다.
 */
export function applyStudioGalleryVariableBlur(image: StudioFilterGalleryImage, halfWidths: Float32Array): void {
  const { width, height, data } = image;
  const count = width * height;
  if (count === 0 || halfWidths.length !== count || !halfWidths.some((half) => half > 0)) return;

  const table = new Float64Array((width + 1) * (height + 1));
  const alpha = new Float32Array(count), plane = new Float32Array(count), scratch = new Float32Array(count);
  for (let index = 0; index < count; index += 1) alpha[index] = data[index * 4 + 3]!;
  const blurPlane = (target: Float32Array): void => {
    let source: Float32Array = target, out: Float32Array = scratch;
    for (let pass = 0; pass < BOX_PASSES; pass += 1) {
      variableBoxBlur(source, halfWidths, width, height, table, out);
      [source, out] = [out, source];
    }
    if (source !== target) target.set(source);
  };
  // 알파를 곱한 색 평면을 하나씩 흐려 결과 RGB 에 바로 쓰고, 마지막에 흐린 알파로 나눈다.
  const blurredAlpha = alpha.slice();
  blurPlane(blurredAlpha);
  for (let channel = 0; channel < 3; channel += 1) {
    for (let index = 0; index < count; index += 1) plane[index] = (data[index * 4 + channel]! * alpha[index]!) / 255;
    blurPlane(plane);
    for (let index = 0; index < count; index += 1) {
      const a = blurredAlpha[index]!;
      if (a > 1e-3) data[index * 4 + channel] = (plane[index]! * 255) / a;
    }
  }
  for (let index = 0; index < count; index += 1) data[index * 4 + 3] = blurredAlpha[index]!;
}
