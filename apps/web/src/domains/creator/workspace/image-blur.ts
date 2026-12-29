import { tryWasmBoxBlurRgbF32 } from "../wasm64/runtime-bridge/studio-wasm64-production-drawing-bridge";

const MAX_RETAINED_COL_SUMS = 8192 * 3;
let colSumScratch = new Float64Array(0);

function acquireColSums(needed: number): Float64Array {
  if (needed <= MAX_RETAINED_COL_SUMS) {
    if (colSumScratch.length < needed) colSumScratch = new Float64Array(needed);
    return colSumScratch;
  }
  return new Float64Array(needed);
}

/**
 * 분리형(separable) 박스블러 — r/g/b 채널의 로컬 평균(또는 번짐)을 dst(Float32)에 채운다.
 * clarity(중간톤 언샤프용 로컬 평균)와 glow(밝은 레이어 번짐)가 공유하는 순수 함수. 알파는 안 쓴다.
 * 가로→세로 2패스, 표본 좌표는 0..(len-1)로 클램프하므로 반경보다 작은 이미지도 안전하다.
 * src는 원본 픽셀(Uint8ClampedArray) 또는 중간 버퍼(Float32Array), dst는 같은 길이의 Float32 버퍼.
 * scratch가 주어지고 길이가 충분하면 가로 패스 중간 버퍼를 재사용한다.
 */
export function boxBlurRgb(
  src: Uint8ClampedArray | Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  r: number,
  scratch?: Float32Array,
): void {
  if (width > 0 && height > 0 && src.length === width * height * 4 && dst.length === src.length && r >= 0) {
    if (tryWasmBoxBlurRgbF32(src, dst, width, height, Math.floor(r))) return;
  }
  const tmp = scratch && scratch.length >= src.length ? scratch : new Float32Array(src.length); // 가로 패스 중간 결과(r/g/b만 의미 있음)
  const win = 2 * r + 1;
  const inv = 1 / win;
  const rowStride = width * 4;

  // --- 가로 패스: 각 행에서 [x-r, x+r] 합을 슬라이딩 ---
  for (let y = 0; y < height; y++) {
    const row = y * rowStride;
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      // 초기 윈도(왼쪽 끝은 0번 픽셀로 클램프).
      for (let k = -r; k <= r; k++) {
        const sx = k < 0 ? 0 : k >= width ? width - 1 : k;
        sum += src[row + sx * 4 + ch]!;
      }
      tmp[row + ch] = sum * inv;
      for (let x = 1; x < width; x++) {
        const addX = x + r >= width ? width - 1 : x + r;
        const subX = x - r - 1 < 0 ? 0 : x - r - 1;
        sum += src[row + addX * 4 + ch]! - src[row + subX * 4 + ch]!;
        tmp[row + x * 4 + ch] = sum * inv;
      }
    }
  }

  // --- 세로 패스: 행 순서 슬라이딩 합으로 캐시 지역성 확보 (픽셀별 f64 덧셈 순서 동일) ---
  if (width <= 0 || height <= 0) return;
  const colSums = acquireColSums(width * 3);
  colSums.fill(0, 0, width * 3);
  for (let k = -r; k <= r; k++) {
    const sy = k < 0 ? 0 : k >= height ? height - 1 : k;
    const srcRow = sy * rowStride;
    for (let x = 0; x < width; x++) {
      const p = srcRow + x * 4;
      const c = x * 3;
      colSums[c] = colSums[c]! + tmp[p]!;
      colSums[c + 1] = colSums[c + 1]! + tmp[p + 1]!;
      colSums[c + 2] = colSums[c + 2]! + tmp[p + 2]!;
    }
  }
  for (let x = 0; x < width; x++) {
    const p = x * 4;
    const c = x * 3;
    dst[p] = colSums[c]! * inv;
    dst[p + 1] = colSums[c + 1]! * inv;
    dst[p + 2] = colSums[c + 2]! * inv;
  }
  for (let y = 1; y < height; y++) {
    const addY = y + r >= height ? height - 1 : y + r;
    const subY = y - r - 1 < 0 ? 0 : y - r - 1;
    const addRow = addY * rowStride;
    const subRow = subY * rowStride;
    const dstRow = y * rowStride;
    for (let x = 0; x < width; x++) {
      const x4 = x * 4;
      const c = x * 3;
      const s0 = colSums[c]! + (tmp[addRow + x4]! - tmp[subRow + x4]!);
      const s1 = colSums[c + 1]! + (tmp[addRow + x4 + 1]! - tmp[subRow + x4 + 1]!);
      const s2 = colSums[c + 2]! + (tmp[addRow + x4 + 2]! - tmp[subRow + x4 + 2]!);
      colSums[c] = s0;
      colSums[c + 1] = s1;
      colSums[c + 2] = s2;
      dst[dstRow + x4] = s0 * inv;
      dst[dstRow + x4 + 1] = s1 * inv;
      dst[dstRow + x4 + 2] = s2 * inv;
    }
  }
}
