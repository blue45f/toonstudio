/**
 * 브러시 파일이 들고 온 무늬를 질감 타일로 옮긴다.
 *
 * 내 그림(`studio-brush-grain-image-tile`)과 달리 밝기를 고르거나 펴지 않는다. 파일의 깊이·대비 값은 원래 밝기에 맞춰져 있다.
 * 무늬는 이미 사방으로 이어지므로 자르지도 않는다. 저장할 자리가 모자랄 때만 다음을 바꾼다.
 *
 * - 화면에서 줄여 쓰는 무늬는 화면 1px에 한 칸이면 충분하다. 절반씩 줄여, 크기만 조금 다른 브러시들이 타일을 함께 쓴다.
 * - 한도(65,536칸)보다 넓은 무늬는 성긴 칸으로 통째로 옮긴다. 고운 결이 뭉개질 만큼이면 가운데를 제 크기로 잘라 잇는다.
 */

import { STUDIO_GRAIN_PICTURE_SIZE, tileStudioGrainPicture } from "./studio-brush-grain-image-repeat";
import {
  STUDIO_BRUSH_GRAIN_PICTURE_LIMITS as LIMITS,
  STUDIO_BRUSH_GRAIN_TILE_CELLS,
  type StudioBrushGrainPictureTile,
} from "./studio-brush-grain-tile";
import { averageStudioGray, encodeStudioBrushGrainPicture } from "./studio-brush-grain-tile-fit";

export interface StudioBrushGrainPattern {
  readonly width: number;
  readonly height: number;
  /** 0(검정)..255(흰색). */
  readonly luminance: ArrayLike<number>;
}

export interface StudioBrushGrainPatternTile {
  readonly tile: StudioBrushGrainPictureTile;
  /** 이 타일이 제 크기로 보이는 `grain.scale`. */
  readonly scale: number;
}

/** 타일 한 장의 가장 좁은 폭(px). `grain.scale`의 가장 작은 값 0.25가 이 폭이다. */
const NARROWEST_TILE = 8;
/** 성긴 칸으로 옮긴 무늬에 남아야 하는 대비. 화면에서 칸 사이를 이으며 한 번 더 흐려지므로 넉넉히 남긴다. */
const KEPT_CONTRAST = 0.85;

function spreadOf(values: Float64Array): number {
  let sum = 0, squares = 0;
  for (const value of values) {
    sum += value;
    squares += value * value;
  }
  return Math.sqrt(Math.max(0, squares / values.length - (sum / values.length) ** 2));
}

/** 가운데 정사각형을 잘라 이음매 없이 잇는다. */
function cutCentre(values: Float64Array, columns: number, rows: number): ReturnType<typeof tileStudioGrainPicture> {
  const side = STUDIO_GRAIN_PICTURE_SIZE, first = ((rows - side) >> 1) * columns + ((columns - side) >> 1);
  const centre = new Float64Array(side * side);
  for (let row = 0; row < side; row += 1) centre.set(values.subarray(first + row * columns, first + row * columns + side), row * side);
  return tileStudioGrainPicture(centre, side);
}

/** `shrink`px을 한 칸으로 옮긴다. `patternWidth`는 타일 한 장이 덮는 무늬의 폭(px)이다. */
function tileOf(
  { width, height, luminance }: StudioBrushGrainPattern, shrink: number, copies: number,
): { readonly tile: StudioBrushGrainPictureTile; readonly patternWidth: number } {
  const columns = Math.max(1, Math.round(width * copies / shrink)), rows = Math.max(1, Math.round(height / shrink));
  const fine = averageStudioGray(luminance, width, height, columns, rows, copies);
  const ratio = Math.min(1, Math.sqrt(LIMITS.texels / (columns * rows)), LIMITS.side / Math.max(columns, rows));
  if (ratio === 1) return { tile: encodeStudioBrushGrainPicture(columns, rows, fine), patternWidth: width * copies };
  const across = Math.max(1, Math.floor(columns * ratio)), down = Math.max(1, Math.floor(rows * ratio));
  const coarse = averageStudioGray(fine, columns, rows, across, down);
  if (Math.min(columns, rows) < STUDIO_GRAIN_PICTURE_SIZE || spreadOf(coarse) >= KEPT_CONTRAST * spreadOf(fine)) {
    return { tile: encodeStudioBrushGrainPicture(across, down, coarse), patternWidth: width };
  }
  const cut = cutCentre(fine, columns, rows);
  return { tile: encodeStudioBrushGrainPicture(cut.width, cut.height, cut.values), patternWidth: cut.width * shrink };
}

/** 무늬 한 장을 여러 브러시가 다른 크기로 쓴다. `pixelSize`는 무늬 1px이 화면에서 차지하는 폭(px)이다. */
export function studioBrushGrainPatternTiler(pattern: StudioBrushGrainPattern): (pixelSize: number) => StudioBrushGrainPatternTile {
  const made = new Map<string, ReturnType<typeof tileOf>>();
  return (pixelSize) => {
    const shrink = 2 ** Math.max(0, Math.floor(Math.log2(1 / pixelSize)));
    const copies = Math.max(1, Math.ceil(NARROWEST_TILE / (pattern.width * pixelSize)));
    const name = `${shrink}:${copies}`, known = made.get(name) ?? tileOf(pattern, shrink, copies);
    made.set(name, known);
    return { tile: known.tile, scale: known.patternWidth * pixelSize / STUDIO_BRUSH_GRAIN_TILE_CELLS };
  };
}
