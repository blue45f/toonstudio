/**
 * 콘텐츠 인식 채우기 타일 그리드 구축·문맥 가중 SSD 후보 탐색 헬퍼.
 * DOM/Canvas에 의존하지 않는 순수 픽셀 계산 계층이다.
 */

import {
  getCachedFastKernelsExtRuntimeSlot,
  requestFastKernelsPrewarmAsync,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";

/** 사실상 선택되지 않은 것으로 볼 알파 문턱(0..1 스케일, 1/255 미만은 반올림 잡음 취급). */
export const MASK_ALPHA_EPS = 1 / 255;
/** 타일 코어의 "완전히 알려짐" 판정 여유(부동소수 오차 방어). */
const RESOLVED_EPS = 1e-6;
/**
 * 후보 탐색용 문맥(컨텍스트) 여백(px) — 타일 코어 바깥으로 이만큼 더 보고 SSD를 잰다.
 * 타일이 선택 영역에 완전히 파묻혀 자체 신호가 0이어도(모든 픽셀이 선택됨), 이미 알려진 이웃
 * 타일의 실제 픽셀이 이 여백 안에 들어와 방향성 있는 매칭이 가능해진다 — BFS가 "이웃 중 하나라도
 * 알려진 타일만 처리 대상으로 큐에 넣는다"는 불변을 지키므로, 어떤 타일이 처리될 시점엔 최소 한
 * 변의 여백은 항상 진짜(이미 확정된) 데이터다.
 */
const CONTEXT_MARGIN_PX = 3;
/** 후보 오프셋 최대 링(타일 단위) — 8방향 × 이 반경까지 미리 정의한 오프셋만 본다(전수탐색 아님). */
const MAX_RING_RADIUS_TILES = 6;
/** 타일 하나당 실제로 SSD를 계산해 볼 최대 후보 수(성능 상한 — 범위밖/미해결 후보는 이 수에 안 낀다). */
const MAX_CANDIDATES_PER_TILE = 16;
/** 타일 그리드 총 개수 상한 — 이보다 크면 tilePx를 자동으로 키운다(거대 선택에서 프리즈 방지). */
const MAX_TOTAL_TILES = 20000;
/** 자동 확대의 tilePx 상한 — 이 이상은 매칭 품질이 더 떨어지더라도 응답성을 우선한다. */
const MAX_ADAPTIVE_TILE_PX = 128;

/** 8방향 단위 벡터(타일 격자 단위) — 결정적 순서(동점 시 이 순서가 타이브레이크 기준이 된다). */
const RING_DIRECTIONS: readonly [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

type TileOffset = { dx: number; dy: number };

/** 반경 1..MAX_RING_RADIUS_TILES × 8방향을 반경 오름차순으로 나열한 고정 후보 목록(모듈 1회 생성). */
const CANDIDATE_OFFSETS: readonly TileOffset[] = (() => {
  const offsets: TileOffset[] = [];
  for (let r = 1; r <= MAX_RING_RADIUS_TILES; r += 1) {
    for (const [dx, dy] of RING_DIRECTIONS) offsets.push({ dx: dx * r, dy: dy * r });
  }
  return offsets;
})();

export type PxRect = { x: number; y: number; w: number; h: number };

/**
 * 선택 영역(구멍)의 bbox를 한 타일만큼 패딩해 감싼 타일 그리드. 그리드 **바깥**은 항상 "알려짐"으로
 * 취급한다 — 패딩이 그리드 가장자리 링을 전부 비-구멍 타일로 만든다는 것을 보장하므로(선택 알파의
 * bbox 자체가 이미 "알파>0인 모든 픽셀"을 포함하니, 그 bbox보다 한 타일 바깥은 알파가 0이어야 한다).
 */
export type FillGrid = {
  bx: number;
  by: number;
  bx2: number;
  by2: number;
  cols: number;
  rows: number;
  tilePx: number;
  /** 타일별 "구멍(채워야 함)" 여부 — 0/1, 그리드 생성 시 한 번만 계산되고 이후 불변. */
  holeTile: Uint8Array;
  /** 타일별 "이미 처리 완료(신뢰 가능)" 여부 — 0/1, BFS 진행에 따라 갱신. */
  filled: Uint8Array;
};

/**
 * 선택 알파 bbox(+패딩) → 타일 그리드. 알파>EPS 픽셀이 하나도 없으면 null(채울 게 없음, no-op 신호).
 * 패딩은 tilePx 그대로(최소 한 타일 두께의 "확실히 알려진" 링을 보장해 BFS 시작 프론티어를 만든다).
 * 타일 총수가 MAX_TOTAL_TILES를 넘을 만큼 선택이 크면 tilePx를 자동으로 키운다.
 */
export function computeContentAwareFillGrid(
  maskAlpha: Float32Array,
  width: number,
  height: number,
  requestedTilePx: number
): FillGrid | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (maskAlpha[row + x]! > MASK_ALPHA_EPS) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // 선택 없음.

  let tilePx = requestedTilePx;
  const computeBounds = () => {
    const bx = Math.max(0, minX - tilePx);
    const by = Math.max(0, minY - tilePx);
    const bx2 = Math.min(width, maxX + 1 + tilePx);
    const by2 = Math.min(height, maxY + 1 + tilePx);
    const cols = Math.max(1, Math.ceil((bx2 - bx) / tilePx));
    const rows = Math.max(1, Math.ceil((by2 - by) / tilePx));
    return { bx, by, bx2, by2, cols, rows };
  };

  let bounds = computeBounds();
  if (bounds.cols * bounds.rows > MAX_TOTAL_TILES) {
    const scale = Math.sqrt((bounds.cols * bounds.rows) / MAX_TOTAL_TILES);
    tilePx = Math.min(MAX_ADAPTIVE_TILE_PX, Math.round(tilePx * scale));
    bounds = computeBounds();
  }

  const total = bounds.cols * bounds.rows;
  const grid: FillGrid = {
    bx: bounds.bx,
    by: bounds.by,
    bx2: bounds.bx2,
    by2: bounds.by2,
    cols: bounds.cols,
    rows: bounds.rows,
    tilePx,
    holeTile: new Uint8Array(total),
    filled: new Uint8Array(total),
  };

  for (let tr = 0; tr < grid.rows; tr += 1) {
    for (let tc = 0; tc < grid.cols; tc += 1) {
      const rect = tileRectPx(grid, tc, tr);
      grid.holeTile[tr * grid.cols + tc] = rectHasSelection(maskAlpha, width, rect) ? 1 : 0;
    }
  }
  return grid;
}

/** 그리드 절대 좌표 타일 rect — 마지막 행/열은 bbox 끝에서 잘려 tilePx보다 작을 수 있다. */
export function tileRectPx(grid: FillGrid, tc: number, tr: number): PxRect {
  const x = grid.bx + tc * grid.tilePx;
  const y = grid.by + tr * grid.tilePx;
  return { x, y, w: Math.min(grid.tilePx, grid.bx2 - x), h: Math.min(grid.tilePx, grid.by2 - y) };
}

/** 타일 rect 안에 알파>EPS 픽셀이 하나라도 있는지(=채워야 하는 "구멍" 타일인지). */
function rectHasSelection(maskAlpha: Float32Array, width: number, rect: PxRect): boolean {
  for (let y = 0; y < rect.h; y += 1) {
    const row = (rect.y + y) * width;
    for (let x = 0; x < rect.w; x += 1) {
      if (maskAlpha[row + rect.x + x]! > MASK_ALPHA_EPS) return true;
    }
  }
  return false;
}

/**
 * 절대 픽셀 좌표 (px,py)의 "알려짐(신뢰 가능)" 가중치(0..1).
 * 호출자는 항상 이미지 경계 안의 좌표만 넘겨야 한다(경계 확인은 호출부 책임).
 */
function resolvedWeightAt(grid: FillGrid, width: number, maskAlpha: Float32Array, px: number, py: number): number {
  const idx = py * width + px;
  if (px < grid.bx || py < grid.by || px >= grid.bx2 || py >= grid.by2) {
    return 1 - maskAlpha[idx]!;
  }
  const tc = Math.floor((px - grid.bx) / grid.tilePx);
  const tr = Math.floor((py - grid.by) / grid.tilePx);
  const tIdx = tr * grid.cols + tc;
  if (grid.holeTile[tIdx] === 0 || grid.filled[tIdx] === 1) return 1;
  return 1 - maskAlpha[idx]!;
}

/** 타일(코어, 문맥 여백 제외) 전체가 지금 시점에 "완전히 알려짐"인지 — 코너 4개+중심 5점 샘플링. */
function isRectFullyResolved(grid: FillGrid, width: number, maskAlpha: Float32Array, rect: PxRect): boolean {
  const samples: [number, number][] = [
    [rect.x, rect.y],
    [rect.x + rect.w - 1, rect.y],
    [rect.x, rect.y + rect.h - 1],
    [rect.x + rect.w - 1, rect.y + rect.h - 1],
    [rect.x + Math.floor(rect.w / 2), rect.y + Math.floor(rect.h / 2)],
  ];
  for (const [px, py] of samples) {
    if (resolvedWeightAt(grid, width, maskAlpha, px, py) < 1 - RESOLVED_EPS) return false;
  }
  return true;
}

/** 그리드 타일 인덱스(tc,tr) 기준 "알려짐" — BFS가 다음 처리 대상을 고를 때 쓰는 타일 단위 판정. */
export function isTileKnownIdx(grid: FillGrid, tc: number, tr: number): boolean {
  if (tc < 0 || tr < 0 || tc >= grid.cols || tr >= grid.rows) return true; // 그리드 밖 = 패딩이 보장하는 앎.
  const idx = tr * grid.cols + tc;
  return grid.holeTile[idx] === 0 || grid.filled[idx] === 1;
}

/** rect를 문맥 여백만큼 확장(이미지 경계 클램프) — marginLeft/Top을 후보 쪽 위치 계산에도 그대로 쓴다. */
export function expandWithContext(rect: PxRect, width: number, height: number) {
  const marginLeft = Math.min(CONTEXT_MARGIN_PX, rect.x);
  const marginTop = Math.min(CONTEXT_MARGIN_PX, rect.y);
  const marginRight = Math.min(CONTEXT_MARGIN_PX, width - (rect.x + rect.w));
  const marginBottom = Math.min(CONTEXT_MARGIN_PX, height - (rect.y + rect.h));
  return {
    x: rect.x - marginLeft,
    y: rect.y - marginTop,
    w: rect.w + marginLeft + marginRight,
    h: rect.h + marginTop + marginBottom,
    marginLeft,
    marginTop,
  };
}

/**
 * 타깃 타일(rect)과 후보 코어(candCore, rect와 동일 크기)의 문맥 여백 포함 가중 평균 SSD.
 * 타깃 쪽 resolvedWeightAt로 가중하고 후보 쪽 문맥 좌표도 이미지 경계 안인지 검사한다.
 */
export function contextWeightedSsd(
  work: Uint8ClampedArray,
  width: number,
  height: number,
  maskAlpha: Float32Array,
  grid: FillGrid,
  rect: PxRect,
  candCore: PxRect
): number {
  const ctx = expandWithContext(rect, width, height);
  const candX = candCore.x - ctx.marginLeft;
  const candY = candCore.y - ctx.marginTop;

  let sum = 0;
  let weightSum = 0;
  for (let y = 0; y < ctx.h; y += 1) {
    const ty = ctx.y + y;
    const cy = candY + y;
    if (cy < 0 || cy >= height) continue; // 후보 쪽 문맥 행이 이미지 밖 — 이 행 전체를 건너뛴다.
    for (let x = 0; x < ctx.w; x += 1) {
      const tx = ctx.x + x;
      const w = resolvedWeightAt(grid, width, maskAlpha, tx, ty);
      if (w <= 0) continue;
      const cx = candX + x;
      if (cx < 0 || cx >= width) continue; // 후보 쪽 문맥 열이 이미지 밖 — 배열 경계 밖/오염된 행 읽기 방지.
      const tIdx = (ty * width + tx) * 4;
      const cIdx = (cy * width + cx) * 4;
      const dr = work[tIdx]! - work[cIdx]!;
      const dg = work[tIdx + 1]! - work[cIdx + 1]!;
      const db = work[tIdx + 2]! - work[cIdx + 2]!;
      sum += w * (dr * dr + dg * dg + db * db);
      weightSum += w;
    }
  }
  return weightSum > 0 ? sum / weightSum : 0;
}

/** CANDIDATE_OFFSETS와 선택적 Rust WASM64 패치 SSD 탐색으로 최적 후보 코어 rect를 고른다. */
export function pickBestCandidateCore(
  work: Uint8ClampedArray,
  width: number,
  height: number,
  maskAlpha: Float32Array,
  grid: FillGrid,
  rect: PxRect
): PxRect | null {
  const fastRt = getCachedFastKernelsExtRuntimeSlot();
  if (fastRt && fastRt.backend !== "js") {
    const total = width * height;
    const binMask = new Uint8Array(total);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (resolvedWeightAt(grid, width, maskAlpha, x, y) <= 0) binMask[y * width + x] = 1;
      }
    }
    const halfX = Math.floor(rect.w / 2);
    const halfY = Math.floor(rect.h / 2);
    const patchR = Math.max(2, Math.min(8, Math.max(halfX, halfY) + 1));
    const tx = Math.min(width - 1, rect.x + halfX);
    const ty = Math.min(height - 1, rect.y + halfY);
    const match = fastRt.tileSsdInpaintMatchRgba(work, binMask, width, height, tx, ty, patchR, Math.min(256, Math.max(grid.tilePx * 4, 24)));
    if (match.found) {
      const cx = Math.max(0, Math.min(width - rect.w, match.bestX - halfX));
      const cy = Math.max(0, Math.min(height - rect.h, match.bestY - halfY));
      const cand: PxRect = { x: cx, y: cy, w: rect.w, h: rect.h };
      if (isRectFullyResolved(grid, width, maskAlpha, cand)) return cand;
    }
  } else {
    requestFastKernelsPrewarmAsync();
  }
  let best: PxRect | null = null;
  let bestSsd = Infinity;
  let evaluated = 0;
  for (const off of CANDIDATE_OFFSETS) {
    if (evaluated >= MAX_CANDIDATES_PER_TILE) break;
    const cx = rect.x + off.dx * grid.tilePx;
    const cy = rect.y + off.dy * grid.tilePx;
    if (cx < 0 || cy < 0 || cx + rect.w > width || cy + rect.h > height) continue;
    const candCore: PxRect = { x: cx, y: cy, w: rect.w, h: rect.h };
    if (!isRectFullyResolved(grid, width, maskAlpha, candCore)) continue;
    evaluated += 1;
    const ssd = contextWeightedSsd(work, width, height, maskAlpha, grid, rect, candCore);
    if (ssd < bestSsd) {
      bestSsd = ssd;
      best = candCore;
    }
  }
  return best;
}
