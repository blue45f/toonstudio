import { describe, expect, it } from "vitest";

import {
  moveWetLiveState,
  planWetLiveWindow,
  wetLiveWindowGrid,
  WET_LIVE_WINDOW_LIMITS,
} from "./studio-wet-live-window";
import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import { createWetPaperTileFiller } from "./studio-wet-paper-paper";
import { stepWetPaperPigment } from "./studio-wet-paper-pigment";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import {
  createWetPaperState,
  prepareWetPaperStep,
  swapWetPaperBuffers,
  wakeWetPaperTile,
  WET_PAPER_TILE,
} from "./studio-wet-paper-state";
import { stepWetPaperWater } from "./studio-wet-paper-water";

import type { WetLiveTileRect, WetLiveWindow } from "./studio-wet-live-window";
import type { WetPaperState } from "./studio-wet-paper-state";

const PROGRAM = STUDIO_WET_PAPER_BAKE_PROGRAMS["moxi-sumi-dispersion"];
const KERNEL = createWetPaperKernel(PROGRAM);
const FILL = createWetPaperTileFiller(PROGRAM.sheet);
const CELL_PX = 4;

/** 문서의 타일 (tileX, tileY)에 물과 먹을 고르게 올린다. */
function pour(state: WetPaperState, window: WetLiveWindow, tileX: number, tileY: number): void {
  const localX = tileX - window.tileX;
  const localY = tileY - window.tileY;
  wakeWetPaperTile(state, localX, localY, FILL);
  for (let y = localY * WET_PAPER_TILE; y < (localY + 1) * WET_PAPER_TILE; y += 1) {
    for (let x = localX * WET_PAPER_TILE; x < (localX + 1) * WET_PAPER_TILE; x += 1) {
      const i = y * state.grid.width + x;
      state.wsCur[i] = 1.4;
      state.gCur[i] = 0.5;
      state.gCur[state.grid.cells + i] = 0.4;
    }
  }
  state.tileWet[localY * state.grid.tilesX + localX] = 1;
}

function run(state: WetPaperState, steps: number): void {
  for (let index = 0; index < steps; index += 1) {
    prepareWetPaperStep(state, FILL);
    stepWetPaperWater(state, KERNEL, 1);
    stepWetPaperPigment(state, KERNEL);
    swapWetPaperBuffers(state);
    state.stepIndex += 1;
  }
}

/** 창과 상관없이 문서의 타일 자리로 읽은 물·안료. */
function readTiles(state: WetPaperState, window: WetLiveWindow, rect: WetLiveTileRect): number[] {
  const values: number[] = [];
  const { width, cells } = state.grid;
  for (let y = (rect.y0 - window.tileY) * WET_PAPER_TILE; y < (rect.y1 - window.tileY) * WET_PAPER_TILE; y += 1) {
    for (let x = (rect.x0 - window.tileX) * WET_PAPER_TILE; x < (rect.x1 - window.tileX) * WET_PAPER_TILE; x += 1) {
      const i = y * width + x;
      for (const plane of [state.wsCur, state.rhoCur, state.sCur, state.wetMax, state.gCur, state.dep, state.fix, state.height]) {
        values.push(plane[i] ?? Number.NaN);
      }
      values.push(state.gCur[cells + i] ?? Number.NaN, state.dep[cells + i] ?? Number.NaN, state.dryStep[i] ?? Number.NaN);
    }
  }
  return values;
}

const holds = (window: WetLiveWindow, rect: WetLiveTileRect): boolean =>
  rect.x0 >= window.tileX + 1 && rect.y0 >= window.tileY + 1
  && rect.x1 <= window.tileX + window.tilesX - 1 && rect.y1 <= window.tileY + window.tilesY - 1;
const within = (window: WetLiveWindow): boolean =>
  window.tilesX <= WET_LIVE_WINDOW_LIMITS.maxTilesPerSide && window.tilesY <= WET_LIVE_WINDOW_LIMITS.maxTilesPerSide
  && window.tilesX * window.tilesY <= WET_LIVE_WINDOW_LIMITS.maxTiles;

describe("그리는 획을 따라가는 젖은 종이 창", () => {
  it("넓힌 창에서 이어 푼 결과가 처음부터 넓은 창에서 푼 결과와 같다", () => {
    const small: WetLiveWindow = { tileX: 10, tileY: -6, tilesX: 18, tilesY: 16 };
    const large: WetLiveWindow = { tileX: 2, tileY: -14, tilesX: 40, tilesY: 30 };
    const inner: WetLiveTileRect = { x0: 11, y0: -5, x1: 27, y1: 9 };
    const grown = createWetPaperState(wetLiveWindowGrid(small, CELL_PX));
    pour(grown, small, 18, 2);
    run(grown, 6);
    const moved = moveWetLiveState(grown, small, large);
    run(moved, 14);
    const straight = createWetPaperState(wetLiveWindowGrid(large, CELL_PX));
    pour(straight, large, 18, 2);
    run(straight, 20);
    expect(readTiles(moved, large, inner)).toEqual(readTiles(straight, large, inner));
    expect(readTiles(moved, large, inner).some((value) => value > 0)).toBe(true);
    expect(moved.grid.originXPx).toBe(large.tileX * WET_PAPER_TILE * CELL_PX);
  });

  it("옮긴 창은 겹친 자리의 잉크를 그대로 두고, 새 벽 자리에는 아무것도 남기지 않는다", () => {
    const from: WetLiveWindow = { tileX: 0, tileY: 0, tilesX: 20, tilesY: 12 };
    const to: WetLiveWindow = { tileX: 8, tileY: 0, tilesX: 20, tilesY: 12 };
    const state = createWetPaperState(wetLiveWindowGrid(from, CELL_PX));
    pour(state, from, 8, 5);
    pour(state, from, 14, 6);
    const kept: WetLiveTileRect = { x0: 9, y0: 1, x1: 19, y1: 11 };
    const before = readTiles(state, from, kept);
    const moved = moveWetLiveState(state, from, to);
    expect(readTiles(moved, to, kept)).toEqual(before);
    const wall = readTiles(moved, to, { x0: 8, y0: 0, x1: 9, y1: 12 });
    // 벽의 종이 높이 기본값(0.5)만 남는다.
    expect(new Set(wall)).toEqual(new Set([0, 0.5]));
    expect(moved.tileWet[5 * to.tilesX]).toBe(0);
  });

  it("획이 창 안에 있으면 그대로 쓰고, 벗어나면 넓히고, 상한을 넘으면 잉크 쪽으로 옮긴다", () => {
    const first = planWetLiveWindow(null, { x0: 5, y0: 5, x1: 12, y1: 11 });
    expect(holds(first, { x0: 5, y0: 5, x1: 12, y1: 11 })).toBe(true);
    expect(planWetLiveWindow(first, { x0: 6, y0: 6, x1: 13, y1: 12 })).toBe(first);

    const right: WetLiveTileRect = { x0: 40, y0: 5, x1: 47, y1: 11 };
    const wide = planWetLiveWindow(first, right);
    expect(holds(wide, right)).toBe(true);
    // 넓힌 창은 지금 창을 모두 담는다.
    expect(holds(wide, { x0: first.tileX + 1, y0: first.tileY + 1, x1: first.tileX + first.tilesX - 1, y1: first.tileY + first.tilesY - 1 })).toBe(true);

    let window = first;
    let moves = 0;
    for (let step = 0; step < 400; step += 1) {
      // 오른쪽 아래로 끝없이 내려가는 대각선 획.
      const need: WetLiveTileRect = { x0: 5 + step, y0: 5 + step, x1: 12 + step, y1: 11 + step };
      const next = planWetLiveWindow(window, need);
      if (next !== window) moves += 1;
      window = next;
      expect(holds(window, need)).toBe(true);
      expect(within(window)).toBe(true);
    }
    // 창을 옮길 때마다 상태를 통째로 복사하므로 몇 타일마다 옮기면 안 된다.
    expect(moves).toBeLessThan(60);
  });

  it("가로로 긴 획은 정사각형 창보다 멀리까지 한 창에 담는다", () => {
    let window = planWetLiveWindow(null, { x0: 0, y0: 0, x1: 8, y1: 8 });
    const start: WetLiveTileRect = { x0: 0, y0: 0, x1: 8, y1: 8 };
    for (let x = 0; x < 100; x += 1) window = planWetLiveWindow(window, { x0: x, y0: 0, x1: x + 8, y1: 8 });
    expect(holds(window, start)).toBe(true);
    expect(within(window)).toBe(true);
  });
});
