export interface ImpastoReliefGridBounds { readonly cell: number; readonly originX: number; readonly originY: number; readonly gridWidth: number; readonly gridHeight: number; readonly bristleCount: number; readonly hairStride: number; readonly hairOffset: number; }
export interface ImpastoOrderedReliefRun { readonly points: readonly number[]; readonly strength: number; readonly width: number; readonly trackIndex: number; readonly runIndex: number; }

// 높이는 칸의 중심(origin + (i + 0.5) * cell)에서만 읽는다. 경계가 중심과
// 거의 일치할 때는 좌표 차감의 반올림 오차를 감안해 안쪽 거리 판정에 맡긴다.
const CELL_BOUNDARY_MARGIN = 1e-6;

export function firstImpastoCell(minimum: number, origin: number, cell: number): number {
  return Math.max(0, Math.ceil((minimum - origin) / cell - 0.5 - CELL_BOUNDARY_MARGIN));
}

export function lastImpastoCell(maximum: number, origin: number, cell: number, count: number): number {
  return Math.min(count - 1, Math.floor((maximum - origin) / cell - 0.5 + CELL_BOUNDARY_MARGIN));
}

const IMPASTO_GRID_CHUNK_CELLS = 32;
const IMPASTO_GRID_MAX_CELLS = 40_000;

export function resolvePaddedImpastoGrid(t: ImpastoReliefGridBounds, _prev: ImpastoReliefGridBounds | null, _ok: boolean): ImpastoReliefGridBounds {
  const { cell, gridWidth, gridHeight } = t;
  if (!(cell > 0) || !Number.isFinite(cell)) return t;
  const ix0 = Math.round(t.originX / cell);
  const iy0 = Math.round(t.originY / cell);
  const mod = (n: number): number => ((n % IMPASTO_GRID_CHUNK_CELLS) + IMPASTO_GRID_CHUNK_CELLS) % IMPASTO_GRID_CHUNK_CELLS;
  const padLeft = mod(ix0);
  const padTop = mod(iy0);
  const padRight = (IMPASTO_GRID_CHUNK_CELLS - mod(ix0 + gridWidth)) % IMPASTO_GRID_CHUNK_CELLS;
  const padBottom = (IMPASTO_GRID_CHUNK_CELLS - mod(iy0 + gridHeight)) % IMPASTO_GRID_CHUNK_CELLS;
  const paddedW = gridWidth + padLeft + padRight;
  const paddedH = gridHeight + padTop + padBottom;
  if (paddedW * paddedH <= IMPASTO_GRID_MAX_CELLS) {
    return {
      cell,
      originX: t.originX - padLeft * cell,
      originY: t.originY - padTop * cell,
      gridWidth: paddedW,
      gridHeight: paddedH,
      bristleCount: t.bristleCount,
      hairStride: t.hairStride,
      hairOffset: t.hairOffset,
    };
  }
  return t;
}
export function blitImpastoLayerSlice(src: Float32Array, from: ImpastoReliefGridBounds, to: ImpastoReliefGridBounds, sx: number, sy: number): Float32Array {
  const dst = new Float32Array(to.gridWidth * to.gridHeight), x0 = Math.max(0, -sx), x1 = Math.min(from.gridWidth, to.gridWidth - sx);
  if (x0 >= x1) return dst;
  const dx0 = x0 + sx, span = x1 - x0, y0 = Math.max(0, -sy), y1 = Math.min(from.gridHeight, to.gridHeight - sy);
  for (let y = y0; y < y1; y += 1) dst.set(src.subarray(y * from.gridWidth + x0, y * from.gridWidth + x0 + span), (y + sy) * to.gridWidth + dx0);
  return dst;
}
export function weldOrderedReliefRuns(runs: readonly ImpastoOrderedReliefRun[]): readonly ImpastoOrderedReliefRun[] {
  const welded: ImpastoOrderedReliefRun[] = [];
  let buf: number[] | null = null, first: ImpastoOrderedReliefRun | null = null, prev: ImpastoOrderedReliefRun | null = null, members = 0;
  const flush = (): void => {
    if (!buf || !first || !prev) return;
    welded.push(members === 1 ? prev : { points: buf, strength: (first.strength + prev.strength) / 2, width: (first.width + prev.width) / 2, trackIndex: prev.trackIndex, runIndex: prev.runIndex });
    buf = null; first = null; prev = null; members = 0;
  };
  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i]!;
    if (prev && prev.trackIndex === r.trackIndex && prev.runIndex === r.runIndex - 1) { for (let k = 2; k < r.points.length; k += 1) buf!.push(r.points[k]!); prev = r; members += 1; continue; }
    flush(); buf = [...r.points]; first = r; prev = r; members = 1;
  }
  flush(); return welded;
}
