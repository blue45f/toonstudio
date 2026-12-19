/**
 * 스마트폰 촬영 손그림 콘티의 책상 그림자·조명 얼룩을 O(1) 적분 영상(Integral Image / Summed-Area Table) 기반
 * 적응형 Sauvola 지역 임계값 알고리즘으로 평탄화해 연필·펜 컷 테두리 검출률을 극대화하는 전처리 커널.
 *
 * - 루프 내부 객체 할당 0건(사전 할당 Float64Array · Uint8ClampedArray 전용).
 */
import type { SketchGrayGrid } from "../studio-sketch-storyboard";

export interface SauvolaNormalizeOptions {
  readonly windowRadiusPx?: number;
  readonly k?: number;
  readonly dynamicRangeR?: number;
}

/**
 * 불균일한 조명이 드리운 그레이스케일 스케치 격자(`SketchGrayGrid`)에서 배경 그림자를 백지(252)로 평탄화하고
 * 실제 연필·잉크 획만 선명한 농도(18~120)로 복원한다.
 */
export function normalizeContiSketchGridSauvola(
  grid: SketchGrayGrid,
  options?: SauvolaNormalizeOptions,
): SketchGrayGrid {
  const { width: w, height: h, data } = grid;
  if (w < 4 || h < 4 || data.length < w * h) return grid;

  const stride = w + 1;
  const satSize = stride * (h + 1);
  const satSum = new Float64Array(satSize);
  const satSq = new Float64Array(satSize);

  for (let y = 0; y < h; y += 1) {
    let rowSum = 0;
    let rowSq = 0;
    const dstRow = (y + 1) * stride;
    const prevRow = y * stride;
    const srcRow = y * w;
    for (let x = 0; x < w; x += 1) {
      const val = data[srcRow + x] ?? 255;
      rowSum += val;
      rowSq += val * val;
      satSum[dstRow + x + 1] = (satSum[prevRow + x + 1] ?? 0) + rowSum;
      satSq[dstRow + x + 1] = (satSq[prevRow + x + 1] ?? 0) + rowSq;
    }
  }

  const radius = Math.max(4, Math.min(64, Math.round(options?.windowRadiusPx ?? Math.min(w, h) * 0.08)));
  const k = options?.k ?? 0.16;
  const dynR = options?.dynamicRangeR ?? 128;
  const out = new Uint8ClampedArray(w * h);

  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h, y + radius + 1);
    const r0 = y0 * stride;
    const r1 = y1 * stride;

    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      const area = Math.max(1, (x1 - x0) * (y1 - y0));

      const sum =
        (satSum[r1 + x1] ?? 0) -
        (satSum[r0 + x1] ?? 0) -
        (satSum[r1 + x0] ?? 0) +
        (satSum[r0 + x0] ?? 0);
      const sqSum =
        (satSq[r1 + x1] ?? 0) -
        (satSq[r0 + x1] ?? 0) -
        (satSq[r1 + x0] ?? 0) +
        (satSq[r0 + x0] ?? 0);

      const mean = sum / area;
      const variance = Math.max(0, sqSum / area - mean * mean);
      const std = Math.sqrt(variance);
      // Sauvola 임계식: 지역 분산이 낮은 그림자 영역에서는 임계값이 낮아져 그림자가 종이(백색)로 제거됨
      const threshold = mean * (1 + k * (std / dynR - 1));
      const pixel = data[y * w + x] ?? 255;

      if (pixel <= threshold - 3) {
        const contrastRatio = Math.max(0, Math.min(1, pixel / Math.max(12, threshold)));
        out[y * w + x] = Math.round(18 + contrastRatio * 74);
      } else {
        out[y * w + x] = 252;
      }
    }
  }

  return { width: w, height: h, data: out };
}
