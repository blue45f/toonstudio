/** 등각 격자와 육각 격자의 선을 만든다. 격자에 붙이는 계산은 `studio-isometric-grid.ts`에 있다. */

import { hexagonalAxisAngles, isFiniteNumber, isometricAxisAngles, type IsometricGridConfig } from "../studio-isometric-grid";

/** 그리드가 그리는 평행선 다발 하나(무한 직선을 캔버스 안에서 표현하는 선분). */
export interface IsometricGridLine {
  axisIndex: 0 | 1 | 2;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** 축 하나당 렌더링할 평행선 최대 개수 — cellSize 가 매우 작을 때 성능 안전장치. */
export const MAX_LINES_PER_AXIS = 160;

/** 각도 슬라이더 프리셋 — 0°/90° 는 축 3개 중 2개가 겹치는 퇴화 케이스라 제외한다. */
export const ISOMETRIC_ANGLE_PRESETS_DEG: readonly number[] = [15, 30, 45, 60];

// ---------------------------------------------------------------------------
// 2) 오버레이 — 3개 축 방향으로 캔버스를 덮는 평행선 다발 좌표 계산.
// ---------------------------------------------------------------------------

/**
 * 아이소메트릭 그리드의 평행선 다발을 계산한다. 각 축(angleDeg, 180-angleDeg, 90°)마다
 * cellSize 간격으로 캔버스를 완전히 덮는 평행선들을 만든다 — origin 을 지나는 선이 항상
 * 그 축의 기준선(offset=0)이 된다.
 *
 * canvasWidth/canvasHeight<=0, cellSize<=0, 또는 origin/angleDeg 가 NaN/Infinity 면 [].
 * cellSize 가 매우 작아 한 축의 필요 선 개수가 MAX_LINES_PER_AXIS 를 넘으면, 캔버스를
 * 덮는 데 필요한 오프셋 범위의 중앙을 기준으로 그 개수만큼만 잘라 돌려준다(성능 안전장치).
 */
export function isometricGridLines(
  config: IsometricGridConfig,
  canvasWidth: number,
  canvasHeight: number,
  axes?: readonly [number, number, number],
): IsometricGridLine[] {
  const { angleDeg, cellSize, originX, originY } = config;
  if (canvasWidth <= 0 || canvasHeight <= 0) return [];
  if (!isFiniteNumber(cellSize) || cellSize <= 0) return [];
  if (!isFiniteNumber(originX) || !isFiniteNumber(originY)) return [];

  const angles = axes ?? isometricAxisAngles(angleDeg);
  if (angles.some((a) => !isFiniteNumber(a))) return [];

  const corners: Array<[number, number]> = [
    [0, 0],
    [canvasWidth, 0],
    [0, canvasHeight],
    [canvasWidth, canvasHeight],
  ];
  const margin = Math.max(canvasWidth, canvasHeight) * 0.25;

  const lines: IsometricGridLine[] = [];

  angles.forEach((angleForAxis, axisIndexRaw) => {
    const axisIndex = axisIndexRaw as 0 | 1 | 2;
    const rad = (angleForAxis * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    // 방향(dx,dy)에 수직인 단위 벡터 — 평행선들을 이 방향으로 cellSize 씩 밀어 배치한다.
    const nx = -dy;
    const ny = dx;

    let minOffset = Infinity;
    let maxOffset = -Infinity;
    let maxAbsT = 0;
    for (const [cx, cy] of corners) {
      const relX = cx - originX;
      const relY = cy - originY;
      const offset = relX * nx + relY * ny; // origin 기준 수직축 성분(어느 평행선에 속하는지).
      const t = relX * dx + relY * dy; // origin 기준 축 방향 성분(선을 얼마나 늘려야 하는지).
      if (offset < minOffset) minOffset = offset;
      if (offset > maxOffset) maxOffset = offset;
      if (Math.abs(t) > maxAbsT) maxAbsT = Math.abs(t);
    }
    // n ⊥ d 이므로 (ox,oy)=origin+k*cellSize*n 로 이동해도 t 투영값은 k 와 무관하게 동일하다
    // — 그래서 halfLen 은 축당 한 번만 계산하면 모든 k(모든 평행선)에 대해 그대로 유효하다.
    const halfLen = maxAbsT + margin;

    let start = Math.floor(minOffset / cellSize);
    let end = Math.ceil(maxOffset / cellSize);
    if (end - start + 1 > MAX_LINES_PER_AXIS) {
      const mid = Math.round((start + end) / 2);
      const half = Math.floor(MAX_LINES_PER_AXIS / 2);
      start = mid - half;
      end = start + MAX_LINES_PER_AXIS - 1;
    }

    for (let k = start; k <= end; k++) {
      const ox = originX + k * cellSize * nx;
      const oy = originY + k * cellSize * ny;
      lines.push({
        axisIndex,
        x1: ox - halfLen * dx,
        y1: oy - halfLen * dy,
        x2: ox + halfLen * dx,
        y2: oy + halfLen * dy,
      });
    }
  });

  return lines;
}

/** 같은 칸 간격으로 육각 격자 선을 만든다. */
export function hexagonalGridLines(
  config: IsometricGridConfig,
  canvasWidth: number,
  canvasHeight: number,
): IsometricGridLine[] {
  return isometricGridLines(config, canvasWidth, canvasHeight, hexagonalAxisAngles());
}
