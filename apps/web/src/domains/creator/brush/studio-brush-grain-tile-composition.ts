/**
 * 촉 × 질감 타일 — 도장 하나의 자국을 그릴 때 만든다.
 *
 * 파일 참조 경로(`composeStudioBrushR8TipPaperAlphaMap`)는 계획할 때 도장마다 촉 크기(대개 128칸)의 Float32 그림을
 * 만들어 획이 끝날 때까지 들고 있다. 그래서 16px 브러시도 도장 하나에 1.7~2ms 를 쓰고, 16MiB 예산 때문에 256번째
 * 도장에서 획이 거절된다. 여기서는 두 가지를 바꾼다.
 * - 자국은 입력만 적어 두고 `alphas`를 읽는 순간 만든다. 획이 길어도 계획이 들고 있는 그림은 없다.
 * - 해상도는 촉이 아니라 도장 크기에서 정한다. 작은 도장은 빨라지고 큰 도장은 질감이 촉 해상도에 뭉개지지 않는다.
 *
 * 캔버스에 고정한 질감은 종이다: 모든 획이 문서의 같은 자리에서 같은 무늬를 만난다. 획마다 위치를 섞으면 겹쳐 칠한 면에서
 * 무늬가 사라진다. 획에 고정한 질감만 획마다 다른 자리에서 시작한다.
 */

import { deferStudioBrushTipAlphaMap, studioBrushTipAlphasAt } from "./studio-brush-deferred-alpha-map";
import { STUDIO_BRUSH_GRAIN_TILE_CELLS, type StudioBrushGrainTileTexels } from "./studio-brush-grain-tile";
import { resolveStudioBrushGrainMovementAnchor } from "./studio-brush-grain-movement";
import { isStudioValueDeeplyFrozen, mixedUnit } from "./studio-brush-r8-grain-runtime";
import { applyStudioBrushTextureV1, studioBrushTextureIsPlainMultiplyV1 } from "./studio-brush-texture-combine";
import { STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE, type StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

const MAP_TEXELS_PER_PIXEL = 2, SMALLEST_MAP_SIZE = 16;
const TEXTURE_KEY_CACHE = new WeakMap<object, string>();
function textureKeyOf(t: object): string {
  if (!isStudioValueDeeplyFrozen(t)) return JSON.stringify(t);
  let k = TEXTURE_KEY_CACHE.get(t);
  if (k === undefined) { k = JSON.stringify(t); TEXTURE_KEY_CACHE.set(t, k); }
  return k;
}

export interface StudioBrushGrainTileDab {
  readonly tip: StudioBrushTipAlphaMap;
  readonly tile: StudioBrushGrainTileTexels;
  readonly grain: NormalizedStudioBrushGrainSettings;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly strokeSeed: number;
  readonly erasing: boolean;
}

/** 문서 1px 에 두 칸 이상을 쓰는 가장 작은 2의 거듭제곱. 촉 그림의 상한(256칸)을 넘지 않는다. */
export function studioBrushDabMapSize(radiusX: number, radiusY: number): number {
  const wanted = 2 * Math.max(radiusX, radiusY) * MAP_TEXELS_PER_PIXEL;
  let size = SMALLEST_MAP_SIZE;
  while (size < wanted && size < STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max) size *= 2;
  return size;
}

function wrap(index: number, size: number): number {
  const rest = index % size;
  return rest < 0 ? rest + size : rest;
}

function composeAlphas(dab: StudioBrushGrainTileDab, size: number): Float32Array {
  const { grain, radiusX, radiusY, tile: { texels, width, height } } = dab;
  const tip = studioBrushTipAlphasAt(dab.tip, size);
  const anchor = resolveStudioBrushGrainMovementAnchor(grain, dab.centerX, dab.centerY, dab.strokeOriginX, dab.strokeOriginY);
  const anchorX = anchor.space === "stroke-fixed" ? anchor.strokeOriginX ?? 0 : 0;
  const anchorY = anchor.space === "stroke-fixed" ? anchor.strokeOriginY ?? 0 : 0;
  const phaseSeed = grain.space === "stroke-fixed" ? ((dab.strokeSeed >>> 0) ^ grain.seed) >>> 0 : null;
  const phaseU = phaseSeed === null ? 0 : mixedUnit(phaseSeed, 0x9e37_79b9) * width;
  const phaseV = phaseSeed === null ? 0 : mixedUnit(phaseSeed, 0x243f_6a88) * height;
  // 자국의 칸 → 타일의 텍셀은 아핀 사상이라 칸마다 더하고 곱하기만 하면 된다.
  const texelsPerPixel = width / (grain.scale * STUDIO_BRUSH_GRAIN_TILE_CELLS);
  const cosine = Math.cos(dab.angleRadians) * texelsPerPixel, sine = Math.sin(dab.angleRadians) * texelsPerPixel;
  const stepX = 2 * radiusX / size, stepY = 2 * radiusY / size;
  const firstX = stepX / 2 - radiusX, firstY = stepY / 2 - radiusY;
  const originU = (dab.centerX - anchorX) * texelsPerPixel + firstX * cosine - firstY * sine + phaseU - 0.5;
  const originV = (dab.centerY - anchorY) * texelsPerPixel + firstX * sine + firstY * cosine + phaseV - 0.5;
  const contrastGain = 1 + grain.contrast * 4, amount = grain.amount;
  const texture = grain.texture && !(studioBrushTextureIsPlainMultiplyV1(grain.texture) && grain.texture.depth === amount)
    ? grain.texture
    : null;
  const colStepU = stepX * cosine, colStepV = stepX * sine, rowStepU = -stepY * sine, rowStepV = stepY * cosine;
  const inv255 = 1 / 255, texelsLen = texels.length, alphas = new Float32Array(size * size);
  for (let row = 0; row < size; row += 1) {
    const rowU = originU + row * rowStepU, rowV = originV + row * rowStepV, rowOff = row * size;
    for (let column = 0; column < size; column += 1) {
      const index = rowOff + column, tipAlpha = tip[index]! >= 1 ? 1 : tip[index]!;
      if (!(tipAlpha > 0)) continue;
      const u = rowU + column * colStepU, v = rowV + column * colStepV;
      const left = Math.floor(u), top = Math.floor(v), tx = u - left, ty = v - top;
      const x0 = wrap(left, width), x1 = x0 + 1 === width ? 0 : x0 + 1;
      const y0 = wrap(top, height) * width, y1 = y0 + width === texelsLen ? 0 : y0 + width;
      const upper = texels[y0 + x0]! * (1 - tx) + texels[y0 + x1]! * tx, lower = texels[y1 + x0]! * (1 - tx) + texels[y1 + x1]! * tx;
      const raw = ((upper * (1 - ty) + lower * ty) * inv255 - 0.5) * contrastGain + 0.5;
      const pattern = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      alphas[index] = texture ? applyStudioBrushTextureV1(texture, tipAlpha, pattern, dab.strokeSeed, 0, null, dab.erasing) : tipAlpha * (1 - amount * (1 - pattern));
    }
  }
  return alphas;
}

/** 그림을 정하는 입력을 모두 이은 이름. 도장 캐시와 획 비교가 이 이름만 본다. */
function revisionOf(dab: StudioBrushGrainTileDab, size: number): string | undefined {
  if (dab.tip.revision === undefined) return undefined;
  const { grain } = dab, strokeFixed = grain.space === "stroke-fixed";
  return `tip-grain-tile-v1|${dab.tip.revision}|${dab.tile.key}|${size}|${dab.centerX}|${dab.centerY}|${dab.radiusX}|${dab.radiusY}|${dab.angleRadians}|${grain.scale}|${grain.amount}|${grain.contrast}|${grain.movement ?? 0}|${strokeFixed ? `${dab.strokeOriginX},${dab.strokeOriginY},${grain.seed}` : "canvas"}|${strokeFixed || grain.texture ? dab.strokeSeed : ""}|${grain.texture ? textureKeyOf(grain.texture) : ""}|${dab.erasing ? "erase" : ""}`;
}

/** 도장 하나의 자국. 만드는 데 드는 일은 `alphas`를 읽을 때까지 미룬다. */
export function deferStudioBrushGrainTileAlphaMap(dab: StudioBrushGrainTileDab): StudioBrushTipAlphaMap {
  const size = studioBrushDabMapSize(dab.radiusX, dab.radiusY);
  return deferStudioBrushTipAlphaMap(dab.tip, size, () => revisionOf(dab, size), () => composeAlphas(dab, size));
}
