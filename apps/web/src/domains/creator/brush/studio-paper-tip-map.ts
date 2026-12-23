/**
 * 촉 × 종이 결 — 자국 하나를 그릴 때 만든다.
 *
 * 먼저 쓰던 합성(`composeStudioPaperTipAlphaMap`)은 계획할 때 자국마다 그림을 만들어 두어, 메모리 한도 때문에 256번째 도장에서
 * 멈추고 그 뒤로는 종이 결이 사라졌다. 여기서는 입력만 적어 두므로 획이 아무리 길어도 끝까지 같은 종이 위를 지난다.
 *
 * 종이의 높이는 도장이 아니라 문서의 자리에 달려 있다. 이웃한 도장들이 같은 자리를 수십 번 다시 구하지 않도록 높이를 자리마다
 * 한 번만 구해 조각으로 기억하고, 자국은 그 값을 필압에 맞는 양으로 바꾸기만 한다.
 */

import { deferStudioBrushTipAlphaMap, studioBrushTipAlphasAt } from "./studio-brush-deferred-alpha-map";
import { STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE, type StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";
import {
  createStudioPaperContactToothDabKernel,
  prepareStudioPaperContactToothDabKernel,
  resolveStudioPaperContactHeightAt,
  resolveStudioPaperContactMultiplierForHeight,
  type StudioPaperGranulationTile,
} from "./studio-paper-granulation-runtime";

import type { StudioPaperMediumV1 } from "./studio-paper-media-profile";

export interface StudioPaperTipMapInput {
  readonly tip: StudioBrushTipAlphaMap;
  readonly tile: StudioPaperGranulationTile;
  readonly scale: number;
  readonly medium: StudioPaperMediumV1;
  /** 이 도장의 필압. 접촉면이 골짜기로 얼마나 내려가는지 정한다. */
  readonly pressure: number;
  /** 골짜기에도 남기는 가장 적은 양. */
  readonly gainFloor: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
}

const SMALLEST_MAP_SIZE = 16;
/** 종이의 가장 작은 결보다 촘촘한 칸 수(문서 1px마다). */
const FINEST_CELLS_PER_PIXEL = 2;
/** 높이를 기억하는 조각의 한 변(칸). */
const BLOCK_SIZE = 64;
/** 기억하는 조각 수. 8MiB이고 가장 촘촘할 때 1,400×1,400px쯤을 덮는다. */
const BLOCK_LIMIT = 2_048;

/** 문서 1px에 한 칸 이상을 쓰는 2의 거듭제곱. 촉 그림이 더 고우면 두 칸까지 따라간다. */
export function studioPaperTipMapSize(tipSize: number, radiusX: number, radiusY: number): number {
  const sizeAt = (cellsPerPixel: number) => {
    let size = SMALLEST_MAP_SIZE;
    while (size < 2 * Math.max(radiusX, radiusY) * cellsPerPixel && size < STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max) size *= 2;
    return size;
  };
  return Math.max(sizeAt(1), Math.min(tipSize, sizeAt(2)));
}

const BLOCKS = new Map<string, Uint8Array>();

/** 종이 높이 조각 하나(0..255). 먼저 만든 것부터 버린다. */
function heightBlock(tile: StudioPaperGranulationTile, scale: number, cellsPerPixel: number, column: number, row: number): Uint8Array {
  const name = `${tile.key}|${scale}|${cellsPerPixel}|${column}|${row}`, known = BLOCKS.get(name);
  if (known) return known;
  const heights = new Uint8Array(BLOCK_SIZE * BLOCK_SIZE);
  for (let index = 0; index < heights.length; index += 1) {
    const x = (column * BLOCK_SIZE + index % BLOCK_SIZE + 0.5) / cellsPerPixel;
    const y = (row * BLOCK_SIZE + Math.floor(index / BLOCK_SIZE) + 0.5) / cellsPerPixel;
    heights[index] = Math.round(resolveStudioPaperContactHeightAt(tile, x, y, scale) * 255);
  }
  if (BLOCKS.size >= BLOCK_LIMIT) BLOCKS.delete(BLOCKS.keys().next().value!);
  BLOCKS.set(name, heights);
  return heights;
}

let area = new Uint8Array(0);

/** 자국이 덮는 네모의 높이를 조각에서 모은다. 다음에 부르면 덮어쓴다. */
function heightsIn(
  tile: StudioPaperGranulationTile, scale: number, cellsPerPixel: number, left: number, top: number, columns: number, rows: number,
): Uint8Array {
  if (area.length < columns * rows) area = new Uint8Array(columns * rows);
  const right = left + columns, bottom = top + rows;
  for (let row = Math.floor(top / BLOCK_SIZE); row * BLOCK_SIZE < bottom; row += 1) {
    for (let column = Math.floor(left / BLOCK_SIZE); column * BLOCK_SIZE < right; column += 1) {
      const block = heightBlock(tile, scale, cellsPerPixel, column, row), blockLeft = column * BLOCK_SIZE, blockTop = row * BLOCK_SIZE;
      const from = Math.max(left, blockLeft), to = Math.min(right, blockLeft + BLOCK_SIZE);
      for (let y = Math.max(top, blockTop); y < Math.min(bottom, blockTop + BLOCK_SIZE); y += 1) {
        const line = (y - blockTop) * BLOCK_SIZE - blockLeft;
        area.set(block.subarray(line + from, line + to), (y - top) * columns + from - left);
      }
    }
  }
  return area;
}

const KERNEL = createStudioPaperContactToothDabKernel();
const GAINS = new Float32Array(256);

/** 높이마다 남는 양. 한 도장 안에서는 필압이 같아 높이에만 달려 있다. */
function gainsOf({ tile, scale, medium, pressure, gainFloor }: StudioPaperTipMapInput): Float32Array {
  prepareStudioPaperContactToothDabKernel(tile, scale, medium, pressure, KERNEL);
  for (let height = 0; height < GAINS.length; height += 1) {
    GAINS[height] = Math.max(gainFloor, resolveStudioPaperContactMultiplierForHeight(KERNEL, height / 255));
  }
  return GAINS;
}

function composeAlphas(dab: StudioPaperTipMapInput, size: number): Float32Array {
  const { centerX, centerY, radiusX, radiusY } = dab;
  const tip = studioBrushTipAlphasAt(dab.tip, size), alphas = new Float32Array(size * size);
  const stepX = 2 * radiusX / size, stepY = 2 * radiusY / size;
  // 자국의 칸이 넓으면 종이도 그만큼 성기게 읽는다. 큰 붓이 쓰지도 않을 높이를 구하지 않는다.
  let cellsPerPixel = FINEST_CELLS_PER_PIXEL;
  while (cellsPerPixel * Math.max(stepX, stepY) > 4) cellsPerPixel /= 2;
  const cosine = Math.cos(dab.angleRadians), sine = Math.sin(dab.angleRadians);
  const halfWidth = radiusX * Math.abs(cosine) + radiusY * Math.abs(sine), halfHeight = radiusX * Math.abs(sine) + radiusY * Math.abs(cosine);
  const left = Math.floor((centerX - halfWidth) * cellsPerPixel), top = Math.floor((centerY - halfHeight) * cellsPerPixel);
  const columns = Math.floor((centerX + halfWidth) * cellsPerPixel) - left + 1;
  const rows = Math.floor((centerY + halfHeight) * cellsPerPixel) - top + 1;
  const heights = heightsIn(dab.tile, dab.scale, cellsPerPixel, left, top, columns, rows), gains = gainsOf(dab);
  // 자국의 칸 → 종이의 칸은 아핀 사상이라 칸마다 더하기만 하면 된다.
  const firstX = stepX / 2 - radiusX, firstY = stepY / 2 - radiusY;
  const originU = (centerX + firstX * cosine - firstY * sine) * cellsPerPixel - left;
  const originV = (centerY + firstX * sine + firstY * cosine) * cellsPerPixel - top;
  const acrossU = stepX * cosine * cellsPerPixel, acrossV = stepX * sine * cellsPerPixel;
  for (let row = 0; row < size; row += 1) {
    let u = originU - row * stepY * sine * cellsPerPixel, v = originV + row * stepY * cosine * cellsPerPixel;
    for (let index = row * size; index < (row + 1) * size; index += 1) {
      const alpha = tip[index]!;
      if (alpha > 0) {
        const inked = alpha * gains[heights[Math.floor(v) * columns + Math.floor(u)]!]!;
        alphas[index] = inked >= 1 ? 1 : inked;
      }
      u += acrossU;
      v += acrossV;
    }
  }
  return alphas;
}

function revisionOf(dab: StudioPaperTipMapInput, size: number): string | undefined {
  return dab.tip.revision === undefined ? undefined : [
    "tip-paper-v3", dab.tip.revision, dab.tile.key, dab.scale, size, dab.medium, dab.pressure, dab.gainFloor,
    dab.centerX, dab.centerY, dab.radiusX, dab.radiusY, dab.angleRadians,
  ].join("|");
}

/** 종이 결을 입힌 자국. 만드는 데 드는 일은 `alphas`를 읽을 때까지 미룬다. */
export function deferStudioPaperTipAlphaMap(dab: StudioPaperTipMapInput): StudioBrushTipAlphaMap {
  const size = studioPaperTipMapSize(dab.tip.size, dab.radiusX, dab.radiusY);
  return deferStudioBrushTipAlphaMap(dab.tip, size, () => revisionOf(dab, size), () => composeAlphas(dab, size));
}
