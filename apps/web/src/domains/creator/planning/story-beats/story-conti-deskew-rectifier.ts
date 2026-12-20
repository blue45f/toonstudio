/**
 * 스마트폰 촬영 손그림 콘티 페이지의 기울어짐(±12°)을 O(1) 무할당 라돈(Radon) 투영 분산 최대화로 추정하고
 * 역방향 양선형 보간(Bilinear Inverse Warp)으로 수평·수직 컷 테두리를 정렬하는 전처리 커널.
 */
import type { SketchGrayGrid } from "../studio-sketch-storyboard";

export interface ContiDeskewResult {
  readonly grid: SketchGrayGrid;
  readonly estimatedSkewDeg: number;
  readonly confidenceRatio: number;
  readonly applied: boolean;
}

const MAX_SKEW_DEG = 12;

/**
 * 그레이스케일 콘티 격자의 먹선 농도 에너지를 후보 각도 `[-12°, +12°]`로 투영해
 * 가로·세로 컷 테두리 정렬 첨예도(분산 에너지)가 최대가 되는 회전 각도(시계 방향 도 단위)를 산출한다.
 */
export function estimateContiPageSkewAngleDeg(grid: SketchGrayGrid): {
  readonly angleDeg: number;
  readonly confidenceRatio: number;
} {
  const { width: w, height: h, data } = grid;
  if (w < 16 || h < 16 || data.length < w * h) {
    return { angleDeg: 0, confidenceRatio: 1 };
  }

  const stride = Math.max(1, Math.floor(Math.max(w, h) / 180));
  const sw = Math.ceil(w / stride);
  const sh = Math.ceil(h / stride);
  const sampleCount = sw * sh;
  const relX = new Float32Array(sampleCount);
  const relY = new Float32Array(sampleCount);
  const inkWeight = new Float32Array(sampleCount);

  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  let activeSamples = 0;

  for (let sy = 0; sy < sh; sy += 1) {
    const y = Math.min(h - 1, sy * stride);
    const rowOff = y * w;
    for (let sx = 0; sx < sw; sx += 1) {
      const x = Math.min(w - 1, sx * stride);
      const lum = data[rowOff + x] ?? 255;
      const ink = Math.max(0, 224 - lum);
      if (ink < 18) continue;
      relX[activeSamples] = x - cx;
      relY[activeSamples] = y - cy;
      inkWeight[activeSamples] = ink;
      activeSamples += 1;
    }
  }

  if (activeSamples < 24) {
    return { angleDeg: 0, confidenceRatio: 1 };
  }

  const diag = Math.ceil(Math.hypot(w, h)) + 4;
  const halfDiag = diag * 0.5;
  const histH = new Float64Array(diag);
  const histV = new Float64Array(diag);

  const evalAngleEnergy = (deg: number): number => {
    histH.fill(0);
    histV.fill(0);
    const rad = (deg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    for (let i = 0; i < activeSamples; i += 1) {
      const dx = relX[i] ?? 0;
      const dy = relY[i] ?? 0;
      const wt = inkWeight[i] ?? 0;
      const uHoriz = -dx * sinA + dy * cosA + halfDiag;
      const vVert = dx * cosA + dy * sinA + halfDiag;
      const bh = Math.floor(uHoriz);
      const bv = Math.floor(vVert);
      if (bh >= 0 && bh < diag) histH[bh] = (histH[bh] ?? 0) + wt;
      if (bv >= 0 && bv < diag) histV[bv] = (histV[bv] ?? 0) + wt;
    }

    let energy = 0;
    for (let b = 1; b < diag - 1; b += 1) {
      const dh = (histH[b] ?? 0) - 0.5 * ((histH[b - 1] ?? 0) + (histH[b + 1] ?? 0));
      const dv = (histV[b] ?? 0) - 0.5 * ((histV[b - 1] ?? 0) + (histV[b + 1] ?? 0));
      energy += dh * dh + 0.75 * dv * dv;
    }
    return energy;
  };

  const zeroEnergy = Math.max(1e-6, evalAngleEnergy(0));
  let bestDeg = 0;
  let bestEnergy = zeroEnergy;

  // 1단계: [-12°, +12°] 1.0° 간격 전역 탐색
  for (let deg = -MAX_SKEW_DEG; deg <= MAX_SKEW_DEG; deg += 1) {
    if (deg === 0) continue;
    const e = evalAngleEnergy(deg);
    if (e > bestEnergy) {
      bestEnergy = e;
      bestDeg = deg;
    }
  }

  // 2단계: 최적 각도 주변 ±1.0° 구간 0.1° 정밀 탐색
  const fineStart = Math.max(-MAX_SKEW_DEG, bestDeg - 1);
  const fineEnd = Math.min(MAX_SKEW_DEG, bestDeg + 1);
  for (let step = 0; step <= 20; step += 1) {
    const deg = Number((fineStart + ((fineEnd - fineStart) * step) / 20).toFixed(2));
    const e = evalAngleEnergy(deg);
    if (e > bestEnergy) {
      bestEnergy = e;
      bestDeg = deg;
    }
  }

  const confidenceRatio = Number((bestEnergy / zeroEnergy).toFixed(3));
  if (Math.abs(bestDeg) < 0.35 || confidenceRatio < 1.04) {
    return { angleDeg: 0, confidenceRatio };
  }
  return { angleDeg: Number(bestDeg.toFixed(2)), confidenceRatio };
}

/**
 * 추정된 기울기(`skewDeg`)를 역회전 양선형 보간으로 수평 복원한다(종이 외곽 여백은 백지 `252`로 패딩).
 */
export function rectifyTiltedContiSketchGrid(
  grid: SketchGrayGrid,
  overrideSkewDeg?: number,
): ContiDeskewResult {
  const { width: w, height: h, data } = grid;
  const est =
    overrideSkewDeg !== undefined
      ? { angleDeg: overrideSkewDeg, confidenceRatio: 2 }
      : estimateContiPageSkewAngleDeg(grid);

  if (Math.abs(est.angleDeg) < 0.35 || w < 8 || h < 8) {
    return {
      grid,
      estimatedSkewDeg: 0,
      confidenceRatio: est.confidenceRatio,
      applied: false,
    };
  }

  const rad = (est.angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const out = new Uint8ClampedArray(w * h);

  for (let y = 0; y < h; y += 1) {
    const dy = y - cy;
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const sx = cx + dx * cosA - dy * sinA;
      const sy = cy + dx * sinA + dy * cosA;

      if (sx < 0 || sx >= w - 1 || sy < 0 || sy >= h - 1) {
        out[rowOff + x] = 252;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const r0 = y0 * w + x0;
      const r1 = (y0 + 1) * w + x0;

      const p00 = data[r0] ?? 252;
      const p10 = data[r0 + 1] ?? 252;
      const p01 = data[r1] ?? 252;
      const p11 = data[r1 + 1] ?? 252;

      const top = p00 + (p10 - p00) * fx;
      const bot = p01 + (p11 - p01) * fx;
      out[rowOff + x] = Math.round(top + (bot - top) * fy);
    }
  }

  return {
    grid: { width: w, height: h, data: out },
    estimatedSkewDeg: est.angleDeg,
    confidenceRatio: est.confidenceRatio,
    applied: true,
  };
}
