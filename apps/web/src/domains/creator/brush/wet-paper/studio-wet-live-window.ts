/**
 * 그리는 중인 젖은 획이 쓰는 계산 창.
 *
 * 정착 굽기는 획이 끝난 뒤 전체 범위를 알고 격자를 잡지만, 그리는 동안에는 획이 어디까지 갈지 모른다. 그래서
 * 문서 원점에 고정한 4×4 셀 타일 눈금 위에 창을 두고, 획이 나아가면 창을 넓히거나(상한까지) 획 쪽으로 옮긴다.
 * 눈금이 고정이라 창이 바뀌어도 셀이 문서의 같은 자리에 있고, 종이(문서 좌표의 순수 함수)와 이미 스며든 잉크가
 * 그대로 이어진다. 창의 바깥 타일 한 겹은 정착 격자와 같은 영구 벽이다.
 */

import { createWetPaperState, WET_PAPER_LINK_CLASSES, WET_PAPER_SPECIES, WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { WetPaperGrid, WetPaperState } from "./studio-wet-paper-state";

/** 타일 눈금 위의 창(벽 한 겹 포함). */
export interface WetLiveWindow {
  readonly tileX: number;
  readonly tileY: number;
  readonly tilesX: number;
  readonly tilesY: number;
}

/** 타일 눈금 위의 사각형(끝 좌표는 포함하지 않는다). */
export interface WetLiveTileRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** 정착 격자와 같은 상한: 한 변 512셀, 모두 65,536셀(셀당 약 250 B). */
export const WET_LIVE_WINDOW_LIMITS = Object.freeze({ maxTilesPerSide: 128, maxTiles: 4_096 });

const WALL = 1;
/** 창을 바꿀 때 그쪽으로 더 두는 여유(타일). 창을 바꾸면 상태를 통째로 복사하므로 자주 바꾸지 않게 한다. */
const HEADROOM = 8;

export function wetLiveWindowGrid(window: WetLiveWindow, cellPx: number): WetPaperGrid {
  const width = window.tilesX * WET_PAPER_TILE;
  const height = window.tilesY * WET_PAPER_TILE;
  return Object.freeze({
    width,
    height,
    cells: width * height,
    tilesX: window.tilesX,
    tilesY: window.tilesY,
    originXPx: window.tileX * WET_PAPER_TILE * cellPx,
    originYPx: window.tileY * WET_PAPER_TILE * cellPx,
    cellPx,
  });
}

interface Span { readonly start: number; readonly size: number }

/** 한 축에서 지금 창과 필요한 구간을 모두 담는 범위. 벗어난 쪽에만 여유를 둔다. */
function growSpan(start: number, size: number, need0: number, need1: number): Span {
  const extra = Math.max(HEADROOM, Math.ceil(size / 4));
  const from = need0 < start + WALL ? need0 - WALL - extra : start;
  const to = need1 > start + size - WALL ? need1 + WALL + extra : start + size;
  return { start: from, size: to - from };
}

/** 필요한 구간을 담으면서 지금 창에서 가장 덜 움직이는 자리. 움직이는 쪽에 여유를 둔다. */
function slideSpan(current: Span, size: number, need0: number, need1: number): Span {
  const room = Math.max(0, Math.min(HEADROOM * 2, size - 2 * WALL - (need1 - need0)));
  const lowest = need1 + WALL - size;
  const highest = need0 - WALL;
  if (need1 > current.start + current.size - WALL) return { start: Math.min(highest, Math.max(current.start, lowest + room)), size };
  if (need0 < current.start + WALL) return { start: Math.max(lowest, Math.min(current.start, highest - room)), size };
  return { start: Math.min(highest, Math.max(lowest, current.start)), size };
}

/**
 * `need`(타일)가 벽 안쪽에 들어오는 창을 정한다. 지금 창으로 충분하면 같은 객체를 돌려주고, 아니면 지금 창을 담은 채
 * 넓히며, 상한을 넘으면 크기를 상한에 맞추고 필요한 자리로 옮긴다(지나온 쪽이 창 밖으로 나간다).
 */
export function planWetLiveWindow(current: WetLiveWindow | null, need: WetLiveTileRect): WetLiveWindow {
  const { maxTiles, maxTilesPerSide } = WET_LIVE_WINDOW_LIMITS;
  if (!current) {
    return {
      tileX: need.x0 - WALL - HEADROOM,
      tileY: need.y0 - WALL - HEADROOM,
      tilesX: need.x1 - need.x0 + 2 * (WALL + HEADROOM),
      tilesY: need.y1 - need.y0 + 2 * (WALL + HEADROOM),
    };
  }
  if (
    need.x0 >= current.tileX + WALL && need.x1 <= current.tileX + current.tilesX - WALL
    && need.y0 >= current.tileY + WALL && need.y1 <= current.tileY + current.tilesY - WALL
  ) return current;
  const x = growSpan(current.tileX, current.tilesX, need.x0, need.x1);
  const y = growSpan(current.tileY, current.tilesY, need.y0, need.y1);
  let tilesX = Math.min(maxTilesPerSide, x.size);
  let tilesY = Math.min(maxTilesPerSide, y.size);
  if (tilesX * tilesY > maxTiles) {
    // 두 변을 같은 비율로 줄이되, 필요한 자리와 여유는 남긴다.
    const shrink = Math.sqrt(maxTiles / (tilesX * tilesY));
    tilesX = Math.max(need.x1 - need.x0 + 2 * WALL, Math.floor(tilesX * shrink));
    tilesY = Math.max(need.y1 - need.y0 + 2 * WALL, Math.min(Math.floor(tilesY * shrink), Math.floor(maxTiles / tilesX)));
    tilesX = Math.min(tilesX, Math.floor(maxTiles / tilesY));
  }
  const alongX = tilesX === x.size ? x : slideSpan({ start: current.tileX, size: current.tilesX }, tilesX, need.x0, need.x1);
  const alongY = tilesY === y.size ? y : slideSpan({ start: current.tileY, size: current.tilesY }, tilesY, need.y0, need.y1);
  return { tileX: alongX.start, tileY: alongY.start, tilesX, tilesY };
}

/** 새 창의 벽 안쪽과 겹치는 타일 범위(문서 눈금). */
export function wetLiveWindowOverlap(from: WetLiveWindow, to: WetLiveWindow): WetLiveTileRect {
  return {
    x0: Math.max(from.tileX, to.tileX + WALL),
    y0: Math.max(from.tileY, to.tileY + WALL),
    x1: Math.min(from.tileX + from.tilesX, to.tileX + to.tilesX - WALL),
    y1: Math.min(from.tileY + from.tilesY, to.tileY + to.tilesY - WALL),
  };
}

type Plane = Float32Array | Int32Array | Uint8Array;

/** 눈금 자리가 같은 값끼리 옮긴다. `unit`은 타일 한 변의 칸 수(셀 평면 4, 타일 평면 1), `layers`는 겹친 평면 수. */
export function copyWetLivePlane(
  source: Plane,
  target: Plane,
  from: WetLiveWindow,
  to: WetLiveWindow,
  unit: number,
  layers = 1,
): void {
  const overlap = wetLiveWindowOverlap(from, to);
  const count = (overlap.x1 - overlap.x0) * unit;
  if (count <= 0) return;
  const sourceWidth = from.tilesX * unit;
  const targetWidth = to.tilesX * unit;
  const sourceLayer = sourceWidth * from.tilesY * unit;
  const targetLayer = targetWidth * to.tilesY * unit;
  for (let layer = 0; layer < layers; layer += 1) {
    for (let row = overlap.y0 * unit; row < overlap.y1 * unit; row += 1) {
      const start = layer * sourceLayer + (row - from.tileY * unit) * sourceWidth + (overlap.x0 - from.tileX) * unit;
      const at = layer * targetLayer + (row - to.tileY * unit) * targetWidth + (overlap.x0 - to.tileX) * unit;
      target.set(source.subarray(start, start + count), at);
    }
  }
}

/**
 * 겹친 자리의 종이·물·안료를 새 창으로 옮긴 상태를 만든다. 다음 버퍼와 링크 플럭스는 스텝마다 다시 쓰이고, 멈춘
 * 타일에서는 0이므로 옮기지 않는다.
 */
export function moveWetLiveState(state: WetPaperState, from: WetLiveWindow, to: WetLiveWindow): WetPaperState {
  const next = createWetPaperState(wetLiveWindowGrid(to, state.grid.cellPx));
  const cell = (source: Plane, target: Plane, layers = 1) => copyWetLivePlane(source, target, from, to, WET_PAPER_TILE, layers);
  const tile = (source: Plane, target: Plane) => copyWetLivePlane(source, target, from, to, 1);
  cell(state.fCur, next.fCur, 9);
  cell(state.rhoCur, next.rhoCur);
  cell(state.wsCur, next.wsCur);
  cell(state.sCur, next.sCur);
  cell(state.wetMax, next.wetMax);
  cell(state.gCur, next.gCur, WET_PAPER_SPECIES);
  cell(state.dep, next.dep, WET_PAPER_SPECIES);
  cell(state.fix, next.fix, WET_PAPER_SPECIES);
  cell(state.dryStep, next.dryStep);
  cell(state.height, next.height);
  cell(state.fiber, next.fiber);
  cell(state.capacity, next.capacity);
  cell(state.invCapacity, next.invCapacity);
  cell(state.absorb, next.absorb);
  cell(state.kappa, next.kappa, WET_PAPER_LINK_CLASSES);
  tile(state.tileAwake, next.tileAwake);
  tile(state.tileWet, next.tileWet);
  tile(state.tilePaper, next.tilePaper);
  tile(state.tileQuiet, next.tileQuiet);
  next.stepIndex = state.stepIndex;
  next.waterIn = state.waterIn;
  next.waterEvaporated = state.waterEvaporated;
  next.pigmentIn = state.pigmentIn;
  return next;
}
