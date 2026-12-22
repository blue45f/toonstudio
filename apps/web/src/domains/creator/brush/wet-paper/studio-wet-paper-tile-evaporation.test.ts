import { describe, expect, it } from "vitest";

import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import { createWetPaperTileFiller } from "./studio-wet-paper-paper";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";
import {
  createWetPaperState,
  planWetPaperGrid,
  prepareWetPaperStep,
  swapWetPaperBuffers,
  wakeWetPaperTile,
  WET_PAPER_TILE,
} from "./studio-wet-paper-state";
import { stepWetPaperWater } from "./studio-wet-paper-water";

import type { WetPaperState } from "./studio-wet-paper-state";

const PROGRAM = STUDIO_WET_PAPER_BAKE_PROGRAMS["curtis-watercolor-backrun"];
const KERNEL = createWetPaperKernel(PROGRAM);
const FILL = createWetPaperTileFiller(PROGRAM.sheet);

/** 멀리 떨어진 두 타일에 같은 양의 물을 올린 종이. */
function twoPuddles(): { state: WetPaperState; left: number; right: number } {
  const grid = planWetPaperGrid({
    minX: 0, minY: 0, maxX: 200, maxY: 60, meanCoreRadius: 10, maxRadius: 10,
    strokeLength: 200, depositAreaPx: 2_000, eventCount: 2,
  }, PROGRAM.cellsAcross);
  if (!grid) throw new Error("격자가 없습니다.");
  const state = createWetPaperState(grid);
  const middle = Math.floor(grid.tilesY / 2);
  const left = middle * grid.tilesX + 4;
  const right = middle * grid.tilesX + grid.tilesX - 5;
  for (const tile of [left, right]) {
    const tileX = tile % grid.tilesX;
    const tileY = (tile - tileX) / grid.tilesX;
    wakeWetPaperTile(state, tileX, tileY, FILL);
    for (let y = tileY * WET_PAPER_TILE; y < (tileY + 1) * WET_PAPER_TILE; y += 1) {
      for (let x = tileX * WET_PAPER_TILE; x < (tileX + 1) * WET_PAPER_TILE; x += 1) state.wsCur[y * grid.width + x] = 0.3;
    }
    state.tileWet[tile] = 1;
  }
  return { state, left, right };
}

function step(state: WetPaperState, scale: number, tiles?: Float32Array): number {
  prepareWetPaperStep(state, FILL);
  const evaporated = stepWetPaperWater(state, KERNEL, scale, tiles);
  swapWetPaperBuffers(state);
  state.stepIndex += 1;
  return evaporated;
}

/** 격자 왼쪽 절반과 오른쪽 절반에 남은 물. */
function halves(state: WetPaperState): { left: number; right: number } {
  const { width, height, cells } = state.grid;
  const total = { left: 0, right: 0 };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      let water = (state.wsCur[i] ?? 0) + (state.sCur[i] ?? 0);
      for (let q = 0; q < 9; q += 1) water += state.fCur[q * cells + i] ?? 0;
      total[x < width / 2 ? "left" : "right"] += water;
    }
  }
  return total;
}

describe("젖은 종이 물 패스의 타일별 건조 배율", () => {
  it("배율을 주지 않으면 전체 배율만 쓰던 때와 바이트가 같다", () => {
    const plain = twoPuddles();
    const scaled = twoPuddles();
    const ones = new Float32Array(scaled.state.grid.tilesX * scaled.state.grid.tilesY).fill(1);
    for (let index = 0; index < 6; index += 1) {
      expect(step(plain.state, 1.7)).toBe(step(scaled.state, 1.7, ones));
    }
    expect(Buffer.from(plain.state.wsCur.buffer)).toEqual(Buffer.from(scaled.state.wsCur.buffer));
    expect(Buffer.from(plain.state.fCur.buffer)).toEqual(Buffer.from(scaled.state.fCur.buffer));
  });

  it("배율이 큰 쪽만 먼저 마르고 다른 쪽 물은 그대로다", () => {
    const even = twoPuddles();
    const uneven = twoPuddles();
    const { tilesX, tilesY } = uneven.state.grid;
    const scales = Float32Array.from({ length: tilesX * tilesY }, (_, tile) => (tile % tilesX < tilesX / 2 ? 6 : 1));
    for (let index = 0; index < 5; index += 1) {
      step(even.state, 1);
      step(uneven.state, 1, scales);
    }
    const before = halves(even.state);
    const after = halves(uneven.state);
    expect(after.left).toBeLessThan(before.left * 0.8);
    expect(after.right).toBe(before.right);
  });
});
