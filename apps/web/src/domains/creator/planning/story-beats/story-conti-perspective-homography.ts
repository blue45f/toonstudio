/**
 * 스마트폰 비스듬히 촬영된 손그림 종이 콘티 페이지의 4코너 사다리꼴(Keystone) 외곽 정점 검출 및
 * 8×8 부분 피벗 가우스 소거 기반 3×3 사영 호모그래피(Projective Homography) 역변환 수직·수평 복원 커널.
 *
 * - 2D 강체 회전(라돈 보정)만으로 풀리지 않는 원근 투시 사다리꼴 왜곡을 무할당 TypedArray 쌍선형 역투영으로 평탄화한다.
 */
import type { SketchGrayGrid } from "../studio-sketch-storyboard";

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/** 시계 방향 4정점: 좌상(tl) -> 우상(tr) -> 우하(br) -> 좌하(bl). */
export interface ContiPageQuad {
  readonly tl: Point2D;
  readonly tr: Point2D;
  readonly br: Point2D;
  readonly bl: Point2D;
}

export interface DetectedKeystoneQuadReport {
  readonly quad: ContiPageQuad;
  readonly keystoneAsymmetryRatio: number;
  readonly inkPixelCount: number;
  readonly hasSignificantKeystone: boolean;
}

export interface KeystoneRectifyResult {
  readonly grid: SketchGrayGrid;
  readonly detectedQuad: ContiPageQuad;
  readonly keystoneAsymmetryRatio: number;
  readonly applied: boolean;
}

const PAPER_WHITE_LUMA = 252;

/**
 * 먹선(`val <= inkThreshold`) 외곽 엔벨로프에서 4방향 극단 정점(좌상·우상·우하·좌하)과
 * 상하·좌우 변 길이 비대칭률(`keystoneAsymmetryRatio`)을 검출한다.
 */
export function detectContiPageKeystoneQuad(
  grid: SketchGrayGrid,
  inkThreshold = 200,
): DetectedKeystoneQuadReport {
  const { width: w, height: h, data } = grid;
  const fallbackQuad: ContiPageQuad = {
    tl: { x: 0, y: 0 },
    tr: { x: Math.max(1, w - 1), y: 0 },
    br: { x: Math.max(1, w - 1), y: Math.max(1, h - 1) },
    bl: { x: 0, y: Math.max(1, h - 1) },
  };
  if (w < 24 || h < 24) {
    return {
      quad: fallbackQuad,
      keystoneAsymmetryRatio: 0,
      inkPixelCount: 0,
      hasSignificantKeystone: false,
    };
  }

  const invW = 1 / Math.max(1, w - 1);
  const invH = 1 / Math.max(1, h - 1);

  let bestTlScore = -Infinity;
  let bestTrScore = -Infinity;
  let bestBrScore = -Infinity;
  let bestBlScore = -Infinity;
  let tlX = 0;
  let tlY = 0;
  let trX = w - 1;
  let trY = 0;
  let brX = w - 1;
  let brY = h - 1;
  let blX = 0;
  let blY = h - 1;
  let inkCount = 0;

  for (let y = 1; y < h - 1; y += 1) {
    const ny = y * invH;
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x += 1) {
      if ((data[rowOff + x] ?? 255) > inkThreshold) continue;
      inkCount += 1;
      const nx = x * invW;

      const sTl = -nx - ny;
      if (sTl > bestTlScore) {
        bestTlScore = sTl;
        tlX = x;
        tlY = y;
      }
      const sTr = nx - ny;
      if (sTr > bestTrScore) {
        bestTrScore = sTr;
        trX = x;
        trY = y;
      }
      const sBr = nx + ny;
      if (sBr > bestBrScore) {
        bestBrScore = sBr;
        brX = x;
        brY = y;
      }
      const sBl = -nx + ny;
      if (sBl > bestBlScore) {
        bestBlScore = sBl;
        blX = x;
        blY = y;
      }
    }
  }

  if (inkCount < 32) {
    return {
      quad: fallbackQuad,
      keystoneAsymmetryRatio: 0,
      inkPixelCount: inkCount,
      hasSignificantKeystone: false,
    };
  }

  const topSpan = Math.hypot(trX - tlX, trY - tlY);
  const bottomSpan = Math.hypot(brX - blX, brY - blY);
  const leftSpan = Math.hypot(blX - tlX, blY - tlY);
  const rightSpan = Math.hypot(brX - trX, brY - trY);

  if (Math.min(topSpan, bottomSpan) < w * 0.22 || Math.min(leftSpan, rightSpan) < h * 0.22) {
    return {
      quad: fallbackQuad,
      keystoneAsymmetryRatio: 0,
      inkPixelCount: inkCount,
      hasSignificantKeystone: false,
    };
  }

  const horizAsym = Math.abs(topSpan - bottomSpan) / Math.max(1e-6, Math.max(topSpan, bottomSpan));
  const vertAsym = Math.abs(leftSpan - rightSpan) / Math.max(1e-6, Math.max(leftSpan, rightSpan));
  const asymmetry = Number(Math.max(horizAsym, vertAsym).toFixed(4));

  return {
    quad: {
      tl: { x: tlX, y: tlY },
      tr: { x: trX, y: trY },
      br: { x: brX, y: brY },
      bl: { x: blX, y: blY },
    },
    keystoneAsymmetryRatio: asymmetry,
    inkPixelCount: inkCount,
    hasSignificantKeystone: asymmetry >= 0.045,
  };
}

/**
 * 목표 직사각형 `dstQuad` (u, v) -> 원본 사다리꼴 `srcQuad` (x, y)로 사영하는
 * 3×3 역방향 호모그래피 행렬 `outH9` (`h22 = 1`)을 8×8 부분 피벗 가우스 소거로 정확히 해독한다.
 */
export function solveProjectiveHomographyToQuad(
  dstRectQuad: ContiPageQuad,
  srcKeystoneQuad: ContiPageQuad,
  outH9: Float64Array,
): boolean {
  // 8x9 증광 행렬 선할당
  const aug = new Float64Array(8 * 9);
  const dstPts = [dstRectQuad.tl, dstRectQuad.tr, dstRectQuad.br, dstRectQuad.bl];
  const srcPts = [srcKeystoneQuad.tl, srcKeystoneQuad.tr, srcKeystoneQuad.br, srcKeystoneQuad.bl];

  for (let i = 0; i < 4; i += 1) {
    const u = dstPts[i]!.x;
    const v = dstPts[i]!.y;
    const x = srcPts[i]!.x;
    const y = srcPts[i]!.y;

    const r0 = (i * 2) * 9;
    aug[r0] = u;
    aug[r0 + 1] = v;
    aug[r0 + 2] = 1;
    aug[r0 + 3] = 0;
    aug[r0 + 4] = 0;
    aug[r0 + 5] = 0;
    aug[r0 + 6] = -u * x;
    aug[r0 + 7] = -v * x;
    aug[r0 + 8] = x;

    const r1 = (i * 2 + 1) * 9;
    aug[r1] = 0;
    aug[r1 + 1] = 0;
    aug[r1 + 2] = 0;
    aug[r1 + 3] = u;
    aug[r1 + 4] = v;
    aug[r1 + 5] = 1;
    aug[r1 + 6] = -u * y;
    aug[r1 + 7] = -v * y;
    aug[r1 + 8] = y;
  }

  for (let col = 0; col < 8; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col * 9 + col] ?? 0);
    for (let row = col + 1; row < 8; row += 1) {
      const val = Math.abs(aug[row * 9 + col] ?? 0);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-10) return false;

    if (pivotRow !== col) {
      for (let k = col; k < 9; k += 1) {
        const tmp = aug[col * 9 + k] ?? 0;
        aug[col * 9 + k] = aug[pivotRow * 9 + k] ?? 0;
        aug[pivotRow * 9 + k] = tmp;
      }
    }

    const pivotVal = aug[col * 9 + col] ?? 1;
    for (let k = col; k < 9; k += 1) {
      aug[col * 9 + k] = (aug[col * 9 + k] ?? 0) / pivotVal;
    }

    for (let row = 0; row < 8; row += 1) {
      if (row === col) continue;
      const factor = aug[row * 9 + col] ?? 0;
      if (Math.abs(factor) < 1e-12) continue;
      for (let k = col; k < 9; k += 1) {
        aug[row * 9 + k] = (aug[row * 9 + k] ?? 0) - factor * (aug[col * 9 + k] ?? 0);
      }
    }
  }

  for (let i = 0; i < 8; i += 1) {
    const val = aug[i * 9 + 8] ?? 0;
    if (!Number.isFinite(val)) return false;
    outH9[i] = val;
  }
  outH9[8] = 1;
  return true;
}

/**
 * 사다리꼴 원근 투시가 걸린 손그림 콘티 격자를 정준 직사각형 여백 안으로 사영 역투영해 수직·수평 칸 테두리를 복원한다.
 */
export function rectifyKeystoneContiSketchGrid(
  grid: SketchGrayGrid,
  explicitQuad?: ContiPageQuad,
): KeystoneRectifyResult {
  const detected = detectContiPageKeystoneQuad(grid);
  const srcQuad = explicitQuad ?? detected.quad;
  const shouldApply = explicitQuad !== undefined || detected.hasSignificantKeystone;

  if (!shouldApply) {
    return {
      grid,
      detectedQuad: srcQuad,
      keystoneAsymmetryRatio: detected.keystoneAsymmetryRatio,
      applied: false,
    };
  }

  const { width: w, height: h, data: src } = grid;
  const padX = Math.max(8, Math.round(w * 0.1));
  const padY = Math.max(8, Math.round(h * 0.08));
  const dstRect: ContiPageQuad = {
    tl: { x: padX, y: padY },
    tr: { x: w - 1 - padX, y: padY },
    br: { x: w - 1 - padX, y: h - 1 - padY },
    bl: { x: padX, y: h - 1 - padY },
  };

  const hMat = new Float64Array(9);
  if (!solveProjectiveHomographyToQuad(dstRect, srcQuad, hMat)) {
    return {
      grid,
      detectedQuad: srcQuad,
      keystoneAsymmetryRatio: detected.keystoneAsymmetryRatio,
      applied: false,
    };
  }

  const h0 = hMat[0] ?? 1;
  const h1 = hMat[1] ?? 0;
  const h2 = hMat[2] ?? 0;
  const h3 = hMat[3] ?? 0;
  const h4 = hMat[4] ?? 1;
  const h5 = hMat[5] ?? 0;
  const h6 = hMat[6] ?? 0;
  const h7 = hMat[7] ?? 0;

  const out = new Uint8ClampedArray(w * h);
  for (let v = 0; v < h; v += 1) {
    const rowOff = v * w;
    const baseNumX = h1 * v + h2;
    const baseNumY = h4 * v + h5;
    const baseDen = h7 * v + 1;

    for (let u = 0; u < w; u += 1) {
      const den = h6 * u + baseDen;
      if (Math.abs(den) < 1e-7) {
        out[rowOff + u] = PAPER_WHITE_LUMA;
        continue;
      }
      const sx = (h0 * u + baseNumX) / den;
      const sy = (h3 * u + baseNumY) / den;

      if (sx < 0 || sx > w - 1 || sy < 0 || sy > h - 1) {
        out[rowOff + u] = PAPER_WHITE_LUMA;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;

      const v00 = src[y0 * w + x0] ?? PAPER_WHITE_LUMA;
      const v10 = src[y0 * w + x1] ?? PAPER_WHITE_LUMA;
      const v01 = src[y1 * w + x0] ?? PAPER_WHITE_LUMA;
      const v11 = src[y1 * w + x1] ?? PAPER_WHITE_LUMA;

      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      out[rowOff + u] = Math.round(top + (bot - top) * fy);
    }
  }

  return {
    grid: { width: w, height: h, data: out },
    detectedQuad: srcQuad,
    keystoneAsymmetryRatio: detected.keystoneAsymmetryRatio,
    applied: true,
  };
}
