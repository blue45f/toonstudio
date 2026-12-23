/**
 * 페이지에 곧게 놓이는 그림. 폭 있는 선으로 나타낼 수 없는 획을 담는다(`clip-ribbon-convert.ts`).
 *
 * 이미지 요소로 만들기 전까지는 다른 획과 똑같이 다룬다. 뒤따르는 지우개가 지나간 자리는 지워지고, 레이어를 가리는 모양에 가려지며, 다른 레이어를 자르는
 * 모양이 되기도 한다. 선은 잘라서 나누지만 그림은 화소의 알파를 줄인다.
 */
import type { ClipPicture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-picture";
import type { ImageEl } from "../studio-element-model";
import { withClipOpacity, type ClipElementMeta } from "./clip-element-meta";
import type { StudioClipRgbaEncoder } from "./clip-image-convert";
import type { ClipCover, ClipPlane, ClipPlaneGrid } from "./clip-plane";

export interface ClipPagePicture extends ClipPicture {
  /** 왼쪽 위의 자리(페이지 px). */
  readonly x: number;
  readonly y: number;
  /** 화소 한 변의 길이(페이지 px). */
  readonly pixel: number;
}

/** 0.001 단위로 맞춘다. */
const toMilli = (value: number): number => Math.round(value * 1000) / 1000;

/** 화소마다 적은 값(0~255)만큼만 남긴다. 남는 것이 없으면 null이다. */
function fadePicture(picture: ClipPagePicture, shown: Uint8Array): ClipPagePicture | null {
  const data = picture.data.slice();
  let isEmpty = true;
  for (let index = 0; index < shown.length; index += 1) {
    const at = index * 4 + 3;
    const alpha = Math.round((data[at]! * shown[index]!) / 255);
    data[at] = alpha;
    if (alpha > 0) isEmpty = false;
  }
  return isEmpty ? null : { ...picture, data };
}

/** 그림에서 가려진 곳을 뺀다. 모두 가려졌으면 null이다. 캔버스 밖은 가장 가까운 칸을 따른다. */
export function coverClipPicture(picture: ClipPagePicture, { grid, plane }: ClipCover): ClipPagePicture | null {
  const { x, y, pixel, width, height } = picture;
  const cellOf = (origin: number, index: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor((origin + (index + 0.5) * pixel) * grid.density)));
  const columns = Array.from({ length: width }, (_value, column) => cellOf(x, column, grid.width));
  const shown = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const from = cellOf(y, row, grid.height) * grid.width;
    for (let column = 0; column < width; column += 1) shown[row * width + column] = plane[from + columns[column]!]!;
  }
  return fadePicture(picture, shown);
}

/**
 * 그림에서 `paint`가 칠한 곳을 지운다. 모두 지워졌으면 null이다. `paint`가 받는 칸은 그림의 화소와 하나씩 맞고, 왼쪽 위가 (0, 0)이다.
 */
export function eraseClipPicture(picture: ClipPagePicture, paint: (plane: ClipPlane, grid: ClipPlaneGrid) => void): ClipPagePicture | null {
  const { width, height, pixel } = picture;
  const erased = new Uint8Array(width * height);
  paint(erased, { step: 1, width, height, density: 1 / pixel });
  return fadePicture(picture, erased.map((value) => 255 - value));
}

/** 그림이 덮는 정도를 칸에 칠한다. 칸 하나에 화소가 여럿 들면 평균한다. */
export function paintClipPicture(plane: ClipPlane, grid: ClipPlaneGrid, { x, y, pixel, width, height, data }: ClipPagePicture, opacity: number): void {
  /** 칸에 드는 화소의 처음과 끝(끝은 들지 않는다). */
  const pixelsOf = (cell: number, origin: number): readonly [number, number] => {
    const [low, high] = [(cell / grid.density - origin) / pixel, ((cell + 1) / grid.density - origin) / pixel];
    if (high - low < 1) return [Math.floor((low + high) / 2), Math.floor((low + high) / 2) + 1];
    return [Math.round(low), Math.round(high)];
  };
  const right = Math.min(grid.width, Math.ceil((x + width * pixel) * grid.density));
  const bottom = Math.min(grid.height, Math.ceil((y + height * pixel) * grid.density));
  for (let row = Math.max(0, Math.floor(y * grid.density)); row < bottom; row += 1) {
    const [top, below] = pixelsOf(row, y);
    for (let cell = Math.max(0, Math.floor(x * grid.density)); cell < right; cell += 1) {
      const [left, after] = pixelsOf(cell, x);
      let sum = 0;
      for (let v = Math.max(0, top); v < Math.min(height, below); v += 1) {
        for (let u = Math.max(0, left); u < Math.min(width, after); u += 1) sum += data[(v * width + u) * 4 + 3]!;
      }
      const at = row * grid.width + cell;
      plane[at] = Math.max(plane[at]!, Math.round((sum * opacity) / ((after - left) * (below - top))));
    }
  }
}

export async function clipPictureElement(
  { x, y, pixel, width, height, data }: ClipPagePicture,
  opacity: number,
  { createId, meta }: { readonly createId: () => string; readonly meta: ClipElementMeta },
  encodeRgba: StudioClipRgbaEncoder,
): Promise<ImageEl> {
  return {
    id: createId(),
    type: "image",
    src: await encodeRgba(data, width, height, pixel),
    x: toMilli(x),
    y: toMilli(y),
    width: toMilli(width * pixel),
    height: toMilli(height * pixel),
    rotation: 0,
    ...withClipOpacity(meta, opacity),
  };
}
