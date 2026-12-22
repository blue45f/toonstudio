/**
 * 그리는 획의 라이브 표면 — 잉크가 바뀐 자리만 다시 그려 한 장의 캔버스에 쌓는다.
 *
 * 픽셀 계산은 정착 굽기와 같은 합성(`advanceStudioWetPaperRasterJob`)이다. 다른 점은 전체를 한 번에 그리지 않고 셀
 * 눈금에 고정한 블록(타일 묶음) 단위로 그린다는 것뿐이라, 같은 잉크라면 같은 그림이 나온다. 전선을 펴고 셀 사이를
 * 보간하려면 블록 바깥 셀이 셋 필요하므로 그만큼 더 읽는다.
 */

import { getStudioPaperPresetV1 } from "../studio-paper-media-profile";

import { wetLiveKey, wetLiveKeyX, wetLiveKeyY } from "./studio-wet-live-ink";
import {
  advanceStudioWetPaperRasterJob,
  parseStudioWetPaperPigmentColor,
  STUDIO_WET_PAPER_RASTER_LIMITS,
  studioWetPaperTransmittanceLut,
} from "./studio-wet-paper-composite";
import { clampNumber } from "./studio-wet-paper-math";
import { smoothStudioWetPaperWetFront, WET_PAPER_COVERAGE_DENSITY } from "./studio-wet-paper-solver";
import { WET_PAPER_TILE } from "./studio-wet-paper-state";

import type { StudioWetLiveSource } from "./studio-wet-live-ink";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";

export interface StudioWetLiveSurface {
  /** 바뀐 타일이 걸친 블록을 그릴 차례에 올린다. `urgent`면 다음 그리기에서 예산과 상관없이 먼저 그린다. */
  mark(source: StudioWetLiveSource, urgent?: boolean): void;
  /** 차례를 기다리는 블록을 `maxPixels`를 넘을 때까지 그리고, 그린 픽셀 수를 돌려준다. */
  paint(source: StudioWetLiveSource, maxPixels?: number): number;
  /** 차례를 기다리는 블록 수. */
  pending(): number;
  /** 지금까지 그린 표면. 아직 없거나 너무 넓어 만들 수 없으면 null 이다. */
  bake(): StudioWetPaperCanvasBake | null;
}

/** 전선 장(이항 필터 두 번)과 쌍선형 보간이 읽는 블록 바깥 셀 수. */
const MARGIN = 3;
/**
 * 붓 자리가 이보다 굵으면(문서 px) 굵기의 제곱근만큼 픽셀을 키운다. 젖은 획은 굵을수록 넓이가 제곱으로 늘어 정착 굽기의
 * 해상도로는 그리는 속도를 따라가지 못한다. 셀도 함께 커져 있어 전선과 번짐의 모양은 그대로다.
 */
const FINE_BRUSH_PX = 40;
/** 블록 한 변이 이 픽셀 수에 가깝도록 타일을 묶는다. */
const BLOCK_PIXELS = 64;
/** 라이브 캔버스 상한(약 32 MiB). 넘으면 표면을 내려놓고 베이스 워시로 그린다. */
const MAX_CANVAS_PIXELS = 8_388_608;
/** 캔버스를 넓힐 때 획이 나아가는 쪽에 더 두는 블록 수(넓힐 때마다 통째로 옮겨 적는다). */
const CANVAS_HEADROOM = 4;
/** 블록마다 재 둔 종이 높이의 상한(픽셀 수, 4바이트씩). */
const MAX_PAPER_PIXELS = 2_097_152;

/** 블록 눈금 위의 캔버스 자리(끝 좌표는 포함하지 않는다). */
interface Sheet { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/** 표면이 처음 그릴 때 정해지고 끝까지 바뀌지 않는 것. */
interface Shape {
  readonly tilesPerBlock: number;
  readonly scale: number;
  readonly blockPx: number;
  readonly luts: readonly [Float64Array, Float64Array, Float64Array];
  readonly preset: ReturnType<typeof getStudioPaperPresetV1>;
}

export interface WetLiveCanvas { readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D }

/** 빈 캔버스 하나. 캔버스를 만들 수 없는 환경이면 null 이다. */
export function createWetLiveCanvas(width: number, height: number): WetLiveCanvas | null {
  const doc = (globalThis as { document?: Document }).document;
  const canvas = doc?.createElement("canvas");
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  return context && typeof context.createImageData === "function" ? { canvas, context } : null;
}

/** 굽기가 다루지 않는 색(반투명·거의 흰 안료)이면 null 이다. */
export function createStudioWetLiveSurface(color: unknown): StudioWetLiveSurface | null {
  const pigment = parseStudioWetPaperPigmentColor(color);
  if (!pigment) return null;
  const { red, green, blue } = pigment;
  const urgent = new Set<number>();
  const waiting = new Set<number>();
  const paperBlocks = new Map<number, Float32Array>();
  let paperPixels = 0;
  let shape: Shape | null = null;
  let sheet: Sheet | null = null;
  let surface: WetLiveCanvas | null = null;
  let block: ImageData | null = null;
  let current: StudioWetPaperCanvasBake | null = null;
  let abandoned = false;

  function shapeOf(source: StudioWetLiveSource): Shape {
    if (shape) return shape;
    const { maxScale, targetPixelPx } = STUDIO_WET_PAPER_RASTER_LIMITS;
    const brushPx = source.cellPx * source.program.cellsAcross;
    const pixelPx = targetPixelPx * Math.sqrt(Math.max(1, brushPx / FINE_BRUSH_PX));
    const scale = Math.round(clampNumber(source.cellPx / pixelPx, 1, maxScale));
    const tilesPerBlock = Math.max(1, Math.min(4, Math.round(BLOCK_PIXELS / (scale * WET_PAPER_TILE))));
    const density = source.program.referenceDensity;
    shape = {
      tilesPerBlock,
      scale,
      blockPx: tilesPerBlock * WET_PAPER_TILE * scale,
      luts: [
        studioWetPaperTransmittanceLut(red, density),
        studioWetPaperTransmittanceLut(green, density),
        studioWetPaperTransmittanceLut(blue, density),
      ],
      preset: getStudioPaperPresetV1(source.program.sheet.heightPresetId),
    };
    return shape;
  }

  /** 기다리는 블록이 모두 들어가도록 캔버스를 넓힌다. 상한을 넘거나 캔버스를 만들 수 없으면 false. */
  function reserve(source: StudioWetLiveSource, { blockPx, scale }: Shape): boolean {
    let x0 = sheet?.x0 ?? Infinity;
    let y0 = sheet?.y0 ?? Infinity;
    let x1 = sheet?.x1 ?? -Infinity;
    let y1 = sheet?.y1 ?? -Infinity;
    for (const keys of [urgent, waiting]) {
      for (const key of keys) {
        const x = wetLiveKeyX(key);
        const y = wetLiveKeyY(key);
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x >= x1) x1 = x + 1;
        if (y >= y1) y1 = y + 1;
      }
    }
    if (sheet && x0 === sheet.x0 && y0 === sheet.y0 && x1 === sheet.x1 && y1 === sheet.y1) return true;
    const roomX = Math.max(CANVAS_HEADROOM, Math.ceil((x1 - x0) / 4));
    const roomY = Math.max(CANVAS_HEADROOM, Math.ceil((y1 - y0) / 4));
    const roomy: Sheet = {
      x0: x0 === sheet?.x0 ? x0 : x0 - roomX,
      y0: y0 === sheet?.y0 ? y0 : y0 - roomY,
      x1: x1 === sheet?.x1 ? x1 : x1 + roomX,
      y1: y1 === sheet?.y1 ? y1 : y1 + roomY,
    };
    const next = [roomy, { x0, y0, x1, y1 }]
      .find((candidate) => (candidate.x1 - candidate.x0) * (candidate.y1 - candidate.y0) * blockPx * blockPx <= MAX_CANVAS_PIXELS);
    const created = next && createWetLiveCanvas((next.x1 - next.x0) * blockPx, (next.y1 - next.y0) * blockPx);
    if (!next || !created) return false;
    if (surface && sheet) {
      created.context.drawImage(surface.canvas, (sheet.x0 - next.x0) * blockPx, (sheet.y0 - next.y0) * blockPx);
    }
    surface = created;
    sheet = next;
    block = created.context.createImageData(blockPx, blockPx);
    const pixelPx = source.cellPx / scale;
    current = Object.freeze({
      image: created.canvas,
      x: source.originXPx + next.x0 * blockPx * pixelPx,
      y: source.originYPx + next.y0 * blockPx * pixelPx,
      width: created.canvas.width * pixelPx,
      height: created.canvas.height * pixelPx,
    });
    return true;
  }

  function paperOf(key: number, pixels: number): Float32Array {
    const known = paperBlocks.get(key);
    const paper = known ?? new Float32Array(pixels).fill(Number.NaN);
    if (known) paperBlocks.delete(key);
    else paperPixels += pixels;
    paperBlocks.set(key, paper);
    for (const oldest of paperBlocks.keys()) {
      if (paperPixels <= MAX_PAPER_PIXELS || oldest === key) break;
      paperBlocks.delete(oldest);
      paperPixels -= pixels;
    }
    return paper;
  }

  function paintBlock(source: StudioWetLiveSource, { tilesPerBlock, scale, blockPx, luts, preset }: Shape, key: number): number {
    if (!sheet || !surface || !block) return 0;
    const { cellPx, originXPx, originYPx, program } = source;
    const blockCells = tilesPerBlock * WET_PAPER_TILE;
    const side = blockCells + 2 * MARGIN;
    const x = wetLiveKeyX(key);
    const y = wetLiveKeyY(key);
    const cellX = x * blockCells - MARGIN;
    const cellY = y * blockCells - MARGIN;
    const density = new Float32Array(side * side);
    const coverage = new Uint8Array(side * side);
    source.readCells(cellX, cellY, side, side, density, coverage);
    let covered = false;
    for (let index = 0; index < coverage.length; index += 1) {
      if ((density[index] as number) > WET_PAPER_COVERAGE_DENSITY) coverage[index] = 1;
      if (coverage[index] === 1) covered = true;
    }
    // 잉크가 닿지 않은 이웃 블록은 비어 있는 그대로 둔다.
    if (!covered) return 0;
    block.data.fill(0);
    advanceStudioWetPaperRasterJob({
      raster: {
        width: blockPx, height: blockPx, pixelPx: cellPx / scale, rgba: block.data,
        originXPx: originXPx + x * blockCells * cellPx, originYPx: originYPx + y * blockCells * cellPx,
      },
      nextRow: 0,
      result: {
        width: side, height: side, originXPx: originXPx + cellX * cellPx, originYPx: originYPx + cellY * cellPx,
        density, coverage, edge: smoothStudioWetPaperWetFront(coverage, side, side),
        sheet: program.sheet, grainDetail: program.grainDetail,
      },
      scale, lutRed: luts[0], lutGreen: luts[1], lutBlue: luts[2], preset,
      insetPx: MARGIN * scale,
      paper: paperOf(key, blockPx * blockPx),
    }, blockPx);
    surface.context.putImageData(block, (x - sheet.x0) * blockPx, (y - sheet.y0) * blockPx);
    return blockPx * blockPx;
  }

  return {
    mark(source, isUrgent = false) {
      const { tilesPerBlock } = shapeOf(source);
      source.drainChangedTiles((tileX, tileY) => {
        if (abandoned) return;
        // 여유 셀로 이 타일을 읽는 이웃 블록까지 다시 그린다.
        for (let y = Math.floor((tileY - 1) / tilesPerBlock); y <= Math.floor((tileY + 1) / tilesPerBlock); y += 1) {
          for (let x = Math.floor((tileX - 1) / tilesPerBlock); x <= Math.floor((tileX + 1) / tilesPerBlock); x += 1) {
            const key = wetLiveKey(x, y);
            if (isUrgent) {
              waiting.delete(key);
              urgent.add(key);
            } else if (!urgent.has(key)) waiting.add(key);
          }
        }
      });
    },
    paint(source, maxPixels = Infinity) {
      if (abandoned || urgent.size + waiting.size === 0) return 0;
      const known = shapeOf(source);
      if (!reserve(source, known)) {
        abandoned = true;
        current = null;
        surface = null;
        urgent.clear();
        waiting.clear();
        return 0;
      }
      let painted = 0;
      for (const key of urgent) painted += paintBlock(source, known, key);
      urgent.clear();
      for (const key of waiting) {
        if (painted >= maxPixels) break;
        waiting.delete(key);
        painted += paintBlock(source, known, key);
      }
      return painted;
    },
    pending: () => urgent.size + waiting.size,
    bake: () => current,
  };
}
