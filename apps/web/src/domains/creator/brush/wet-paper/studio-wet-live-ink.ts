/**
 * 라이브 표면이 읽는 잉크의 경계와, 잉크가 있는 타일만 담는 저장소.
 *
 * 번지는 획(물·안료 시뮬레이션)과 갈필(물 없이 바로 앉는 침착)은 잉크를 만드는 방법이 다르지만, 그리는 쪽에 필요한
 * 것은 같다: 셀 눈금의 어느 타일이 바뀌었고, 그 셀들의 광학 밀도와 덮임이 얼마인가.
 */

import { WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { StudioWetPaperBakeProgram } from "./studio-wet-paper-programs";

export interface StudioWetLiveSource {
  readonly program: StudioWetPaperBakeProgram;
  /** 셀 한 변의 문서 px. 획이 끝날 때까지 바뀌지 않는다. */
  readonly cellPx: number;
  /** 셀 (0, 0)의 왼쪽 위 모서리 문서 좌표. 셀 번호는 음수일 수 있다. */
  readonly originXPx: number;
  readonly originYPx: number;
  /** 지난번 뒤로 바뀐 타일(셀 (0, 0)에서 시작하는 4×4 셀 묶음)을 알리고 비운다. */
  drainChangedTiles(visit: (tileX: number, tileY: number) => void): void;
  /** 셀 사각형의 광학 밀도를 `density`에 더하고, 물이 닿았던 셀은 `wet`에 1로 적는다. */
  readCells(cellX: number, cellY: number, columns: number, rows: number, density: Float32Array, wet: Uint8Array): void;
}

const KEY_SPAN = 2 ** 26;
const KEY_ZERO = KEY_SPAN / 2;

/** 눈금 좌표 한 쌍을 Map 키 하나로 묶는다(±3,300만 칸). */
export const wetLiveKey = (x: number, y: number): number => (y + KEY_ZERO) * KEY_SPAN + x + KEY_ZERO;
export const wetLiveKeyX = (key: number): number => (key % KEY_SPAN) - KEY_ZERO;
export const wetLiveKeyY = (key: number): number => Math.floor(key / KEY_SPAN) - KEY_ZERO;

/** 타일 하나의 셀 16개(행 우선). */
export interface WetLiveInkTile {
  readonly density: Float32Array;
  readonly wet: Uint8Array;
}

export interface WetLiveInkTiles {
  /** 그 자리 타일. 없으면 빈 타일을 만든다. */
  at(tileX: number, tileY: number): WetLiveInkTile;
  keys(): Iterable<number>;
  clear(): void;
  readCells: StudioWetLiveSource["readCells"];
}

export function createWetLiveInkTiles(): WetLiveInkTiles {
  const tiles = new Map<number, WetLiveInkTile>();
  return {
    at(tileX, tileY) {
      const key = wetLiveKey(tileX, tileY);
      const known = tiles.get(key);
      if (known) return known;
      const created = {
        density: new Float32Array(WET_PAPER_TILE * WET_PAPER_TILE),
        wet: new Uint8Array(WET_PAPER_TILE * WET_PAPER_TILE),
      };
      tiles.set(key, created);
      return created;
    },
    keys: () => tiles.keys(),
    clear: () => tiles.clear(),
    readCells(cellX, cellY, columns, rows, density, wet) {
      if (tiles.size === 0) return;
      const tileX1 = Math.floor((cellX + columns - 1) / WET_PAPER_TILE);
      const tileY1 = Math.floor((cellY + rows - 1) / WET_PAPER_TILE);
      for (let tileY = Math.floor(cellY / WET_PAPER_TILE); tileY <= tileY1; tileY += 1) {
        for (let tileX = Math.floor(cellX / WET_PAPER_TILE); tileX <= tileX1; tileX += 1) {
          const tile = tiles.get(wetLiveKey(tileX, tileY));
          if (!tile) continue;
          for (let at = 0; at < WET_PAPER_TILE * WET_PAPER_TILE; at += 1) {
            const x = tileX * WET_PAPER_TILE + (at % WET_PAPER_TILE) - cellX;
            const y = tileY * WET_PAPER_TILE + Math.floor(at / WET_PAPER_TILE) - cellY;
            if (x < 0 || y < 0 || x >= columns || y >= rows) continue;
            density[y * columns + x] = (density[y * columns + x] as number) + (tile.density[at] as number);
            if (tile.wet[at] === 1) wet[y * columns + x] = 1;
          }
        }
      }
    },
  };
}
