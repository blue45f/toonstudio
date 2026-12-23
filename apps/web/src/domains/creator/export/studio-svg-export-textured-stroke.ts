/**
 * 질감이 든 획을 SVG에 그림 한 장으로 싣는다.
 *
 * 도장마다 질감이 다르면 `<use>`로 나눠 쓸 그림이 없어 도장 수만큼 PNG가 붙는다. 그래서 화면과 같은 순서로 자국을 겹친
 * 결과 한 장만 싣는다. 캔버스를 쓰지 않아 내보내기 Worker에서도 돌고, 같은 획은 같은 바이트를 낸다.
 */

import { parseStudioBrushTextureStampColor } from "../brush/studio-brush-textured-stamp";
import { encodeStudioBrushTipAlphaMapBase64 } from "../brush/studio-brush-tip-stamp";

import { fmtCoverageNumber, fmtDabOpacity } from "./studio-svg-export-geometry";
import { countSvgRasterMarkup, encodeSvgRasterPng, type SvgRaster } from "./studio-svg-export-png";

import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import type { ExportCtx } from "./studio-svg-export-types";

/** 문서 1px에 쓰는 칸 수. 자국 그림도 이 밀도 이상으로 만든다(`studioBrushDabMapSize`). */
const CELLS_PER_PIXEL = 2;
/** 획 하나가 겹치는 동안 쓰는 실수의 개수. 칸마다 색이 하나면 하나, 여럿이면 넷이 든다. 넘는 획은 칸을 넓힌다. */
const WORKING_VALUE_LIMIT = 2 ** 23;
const MAX_SAMPLES_PER_CELL = 8;

export interface StudioTexturedStrokeImage extends SvgRaster {
  readonly cells: Uint8Array;
  /** 왼쪽 위 모서리와 칸 하나의 크기(문서 px). */
  readonly x: number;
  readonly y: number;
  readonly cellSize: number;
}

/** 칸 하나에서 읽는 점의 수(한 축). 두 점은 네모의 가장자리를 고르게 하고, 납작한 도장은 촘촘한 축만 더 읽는다. */
function samplesPerCell(texels: number): number {
  return Math.min(MAX_SAMPLES_PER_CELL, Math.max(2, Math.ceil(texels)));
}

/** 자국을 그린 순서대로 겹친 그림. 그릴 자리가 없거나 색을 읽을 수 없으면 null. */
export function compositeStudioTexturedMarks(
  marks: readonly StudioDynamicBrushCoverageMark[],
  alphaScale: number,
): StudioTexturedStrokeImage | null {
  const colors = marks.map((mark) => parseStudioBrushTextureStampColor(mark.color));
  const [first] = colors;
  if (!first) return null;
  let single = true, left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [index, mark] of marks.entries()) {
    const color = colors[index];
    if (!color || !mark.texture) return null;
    single &&= color[0] === first[0] && color[1] === first[1] && color[2] === first[2];
    const cosine = Math.abs(Math.cos(mark.angleRadians)), sine = Math.abs(Math.sin(mark.angleRadians));
    const halfWidth = mark.radiusX * cosine + mark.radiusY * sine, halfHeight = mark.radiusX * sine + mark.radiusY * cosine;
    left = Math.min(left, mark.x - halfWidth);
    right = Math.max(right, mark.x + halfWidth);
    top = Math.min(top, mark.y - halfHeight);
    bottom = Math.max(bottom, mark.y + halfHeight);
  }
  if (!(right > left && bottom > top) || !Number.isFinite((right - left) * (bottom - top))) return null;
  const channels = single ? 1 : 4;
  const cellSize = Math.max(1 / CELLS_PER_PIXEL, Math.sqrt((right - left) * (bottom - top) * channels / WORKING_VALUE_LIMIT));
  const firstColumn = Math.floor(left / cellSize), firstRow = Math.floor(top / cellSize);
  const width = Math.ceil(right / cellSize) - firstColumn, height = Math.ceil(bottom / cellSize) - firstRow;
  // 색이 하나면 알파만, 여럿이면 알파를 곱한 색까지 [빨강, 초록, 파랑, 알파]로 겹친다.
  const layers = new Float32Array(width * height * channels);

  for (const [index, mark] of marks.entries()) {
    const color = colors[index]!, alpha = Math.min(1, Math.max(0, mark.alpha * alphaScale)) * color[3] / 255;
    if (!(alpha > 0)) continue;
    const { x, y, radiusX, radiusY, angleRadians } = mark, { size, alphas } = mark.texture!.alphaMap, last = size - 1;
    const cosine = Math.cos(angleRadians), sine = Math.sin(angleRadians);
    const texelsAcross = size / (2 * radiusX), texelsDown = size / (2 * radiusY);
    // 칸의 평균을 자국의 두 축을 따라 읽는다. 한 점만 읽으면 1px 남짓한 납작한 도장에서 무늬가 거칠어진다.
    const readsAcross = samplesPerCell(texelsAcross * cellSize), readsDown = samplesPerCell(texelsDown * cellSize);
    const share = alpha / (readsAcross * readsDown);
    const halfWidth = Math.abs(radiusX * cosine) + Math.abs(radiusY * sine), halfHeight = Math.abs(radiusX * sine) + Math.abs(radiusY * cosine);
    const fromColumn = Math.max(0, Math.floor((x - halfWidth) / cellSize) - firstColumn);
    const toColumn = Math.min(width, Math.ceil((x + halfWidth) / cellSize) - firstColumn);
    const fromRow = Math.max(0, Math.floor((y - halfHeight) / cellSize) - firstRow);
    const toRow = Math.min(height, Math.ceil((y + halfHeight) / cellSize) - firstRow);
    for (let row = fromRow; row < toRow; row += 1) {
      const dy = (firstRow + row + 0.5) * cellSize - y;
      for (let column = fromColumn; column < toColumn; column += 1) {
        const dx = (firstColumn + column + 0.5) * cellSize - x;
        const centerAcross = dx * cosine + dy * sine, centerDown = dy * cosine - dx * sine;
        let sum = 0;
        for (let readDown = 0; readDown < readsDown; readDown += 1) {
          const down = centerDown + ((readDown + 0.5) / readsDown - 0.5) * cellSize;
          if (Math.abs(down) >= radiusY) continue;
          const v = Math.min(last, Math.max(0, (down + radiusY) * texelsDown - 0.5)), upper = Math.floor(v), fall = v - upper;
          const near = upper * size, far = upper < last ? near + size : near;
          for (let readAcross = 0; readAcross < readsAcross; readAcross += 1) {
            const across = centerAcross + ((readAcross + 0.5) / readsAcross - 0.5) * cellSize;
            if (Math.abs(across) >= radiusX) continue;
            const u = Math.min(last, Math.max(0, (across + radiusX) * texelsAcross - 0.5)), start = Math.floor(u), shift = u - start;
            const next = start < last ? start + 1 : start;
            const above = alphas[near + start]! + (alphas[near + next]! - alphas[near + start]!) * shift;
            const below = alphas[far + start]! + (alphas[far + next]! - alphas[far + start]!) * shift;
            sum += above + (below - above) * fall;
          }
        }
        if (!(sum > 0)) continue;
        const cell = (row * width + column) * channels, cover = sum * share, kept = 1 - cover;
        if (single) {
          layers[cell] = layers[cell]! * kept + cover;
        } else {
          for (let channel = 0; channel < 3; channel += 1) layers[cell + channel] = layers[cell + channel]! * kept + color[channel]! * cover;
          layers[cell + 3] = layers[cell + 3]! * kept + cover;
        }
      }
    }
  }

  const cells = new Uint8Array(layers.length);
  if (single) {
    for (let index = 0; index < layers.length; index += 1) cells[index] = Math.min(255, Math.round(layers[index]! * 255));
  } else {
    for (let index = 0; index < layers.length; index += 4) {
      const ink = layers[index + 3]!;
      if (!(ink > 0)) continue;
      for (let channel = 0; channel < 3; channel += 1) cells[index + channel] = Math.min(255, Math.round(layers[index + channel]! / ink));
      cells[index + 3] = Math.min(255, Math.round(ink * 255));
    }
  }
  return {
    x: firstColumn * cellSize, y: firstRow * cellSize, cellSize, width, height, cells,
    ...(single ? { color: [first[0], first[1], first[2]] as const } : {}),
  };
}

export function serializeStudioTexturedStroke(
  ctx: ExportCtx,
  marks: readonly StudioDynamicBrushCoverageMark[],
  strokeOpacity: number,
  boundedFlow: boolean,
  materialAttributes: string,
): string | null {
  const image = compositeStudioTexturedMarks(marks, boundedFlow ? 1 : strokeOpacity);
  const png = image && encodeSvgRasterPng(image);
  if (!image || !png) return null;
  return countSvgRasterMarkup(ctx,
    `<g${boundedFlow ? ` opacity="${fmtDabOpacity(strokeOpacity)}"` : ""}><image data-brush-coverage="textured-stroke"${materialAttributes}`
    + ` x="${fmtCoverageNumber(image.x)}" y="${fmtCoverageNumber(image.y)}"`
    + ` width="${fmtCoverageNumber(image.width * image.cellSize)}" height="${fmtCoverageNumber(image.height * image.cellSize)}"`
    + ` preserveAspectRatio="none" href="data:image/png;base64,${encodeStudioBrushTipAlphaMapBase64(png)}"/></g>`);
}
