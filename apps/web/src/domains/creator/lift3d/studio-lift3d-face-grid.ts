/**
 * Studio Lift 3D — 2×2 셀 기반 사각형 격자 및 대각 꼬집힘(pinch) 제거 유틸.
 */

import { tryWasmRefineLift3dMaskAndQuads } from "../wasm64/scene3d-accelerator/scene3d-wasm64-bvh-lt-ops";

export interface Lift3dFaceGrid {
  readonly present: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly droppedPinches: number;
}

/** 이웃한 사각형이 4개면 내부, 1~3개면 테두리, 0개면 쓰지 않는 정점이다. */
export function faceDegree(grid: Lift3dFaceGrid, x: number, y: number): number {
  const cell = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < grid.width && j < grid.height ? (grid.present[j * grid.width + i] ?? 0) : 0;
  return cell(x - 1, y - 1) + cell(x, y - 1) + cell(x - 1, y) + cell(x, y);
}

/** 2×2 셀이 모두 피사체인 자리에만 사각형이 선다. */
export function facePresenceFromCells(
  cells: Uint8Array,
  gridWidth: number,
  gridHeight: number,
): Uint8Array {
  const width = gridWidth - 1;
  const height = gridHeight - 1;
  const present = new Uint8Array(Math.max(0, width * height));
  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const a = cells[j * gridWidth + i]!;
      const b = cells[j * gridWidth + i + 1]!;
      const c = cells[(j + 1) * gridWidth + i + 1]!;
      const d = cells[(j + 1) * gridWidth + i]!;
      present[j * width + i] = a === 1 && b === 1 && c === 1 && d === 1 ? 1 : 0;
    }
  }
  return present;
}

/** 대각으로만 이어진 사각형 하나를 떨어뜨려 위상을 지킨다. 떨어뜨린 개수를 돌려준다. */
export function removeFacePinches(present: Uint8Array, gridWidth: number, gridHeight: number): number {
  const width = gridWidth - 1;
  let droppedPinches = 0;
  for (let y = 1; y < gridHeight - 1; y += 1) {
    for (let x = 1; x < gridWidth - 1; x += 1) {
      const nw = present[(y - 1) * width + (x - 1)]!;
      const ne = present[(y - 1) * width + x]!;
      const sw = present[y * width + (x - 1)]!;
      const se = present[y * width + x]!;
      if (nw === 1 && se === 1 && ne === 0 && sw === 0) {
        present[y * width + x] = 0;
        droppedPinches += 1;
      } else if (ne === 1 && sw === 1 && nw === 0 && se === 0) {
        present[y * width + (x - 1)] = 0;
        droppedPinches += 1;
      }
    }
  }
  return droppedPinches;
}

export function faceGridFromPresence(
  present: Uint8Array,
  gridWidth: number,
  gridHeight: number,
): Lift3dFaceGrid {
  return {
    present,
    width: gridWidth - 1,
    height: gridHeight - 1,
    droppedPinches: removeFacePinches(present, gridWidth, gridHeight),
  };
}

export function buildFaceGrid(cells: Uint8Array, gridWidth: number, gridHeight: number): Lift3dFaceGrid {
  const wasm = tryWasmRefineLift3dMaskAndQuads(cells, gridWidth, gridHeight, { buildQuads: true });
  if (wasm?.quads) {
    return { present: wasm.quads, width: gridWidth - 1, height: gridHeight - 1, droppedPinches: wasm.droppedPinches };
  }
  return faceGridFromPresence(facePresenceFromCells(cells, gridWidth, gridHeight), gridWidth, gridHeight);
}
