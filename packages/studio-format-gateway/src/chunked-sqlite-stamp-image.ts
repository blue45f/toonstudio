/**
 * @file chunked-sqlite-stamp-image.ts
 * @description 끝 모양 그림으로 한 번 찍을 때, 그림의 어느 화소가 어느 자리에 놓이는지를 CSP와 같게 구한다(36차 개정, 설계 문서 3.25절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 끝 모양 그림을 찍는 코드를 정적 분석해(R1) 식과 상수를 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만 자체
 * 표현으로 적었다. CELSYS 공식 샘플(R0)에 렌더가 저장된 획 레이어로 화소까지 맞춰 보았다(안티에일리어싱이 꺼진 그림).
 * - 회전은 1도 단위로만 쓴다. 돌리지도 뒤집지도 않는 그림은 줄과 칸마다 고른 걸음으로 뽑고, 아니면 사각형으로 놓고 줄마다 자른다.
 * - 안티에일리어싱이 켜져 있으면 화소 하나에서 네 자리(가로로 둘, 반 줄 아래에서 둘)를 뽑는다.
 * - 그림의 자리는 1/32768 화소 단위의 정수로 세고, 256화소마다 다시 구한다.
 */

import { CLIP_SINES } from "./chunked-sqlite-degree-sine";
import { reduceClipPicture, type ClipPicture } from "./chunked-sqlite-picture";
import { scanClipQuad, type ClipQuad, type ClipQuadSpan } from "./chunked-sqlite-quad-rows";

import type { ClipBrushStamp } from "./chunked-sqlite-brush-stamp";
import type { ClipStampClip } from "./chunked-sqlite-stamp-round";

/** CSP가 획을 쌓는 조각의 한 변(px). 그림의 자리를 조각마다 다시 구한다. */
export const CLIP_STAMP_TILE = 256;
/** 그림의 자리를 세는 단위(화소 하나). */
export const CLIP_TIP_UNIT = 32_768;

/** 한 줄에서 뽑는 그림의 자리(고정 소수점). `du`·`dv`는 표본 하나만큼의 걸음이다. */
export interface ClipTipSource {
  readonly u: number;
  readonly v: number;
  readonly du: number;
  readonly dv: number;
}

/**
 * `y`줄의 `from`부터 `to`까지(둘 다 포함) 찍는다. 한 번에 넘기는 칸은 조각(`CLIP_STAMP_TILE`) 하나를 벗어나지 않는다. `lower`는 반 줄 아래의 자리이고,
 * 안티에일리어싱이 꺼져 있으면 null이다. 켜져 있으면 칸마다 두 줄에서 표본을 둘씩 뽑는다.
 */
export type ClipTipRow = (from: number, to: number, y: number, upper: ClipTipSource, lower: ClipTipSource | null) => void;

const fixed = (value: number): number => Math.trunc(value * CLIP_TIP_UNIT);

/** 이 크기로 찍을 때 쓰는 그림. 안티에일리어싱이 2·3이면 줄여 둔 단계를 쓰고, 3은 한 단계 더 줄인다. */
export function clipTipPicture(picture: ClipPicture, { size, antiAlias }: Pick<ClipBrushStamp, "size" | "antiAlias">): ClipPicture {
  if (antiAlias < 2) return picture;
  const ratio = (2 * size) / Math.max(picture.width, picture.height);
  return reduceClipPicture(picture, antiAlias === 3 ? ratio / 2 : ratio).picture;
}

/** `at`이 든 조각의 끝(다음 조각의 처음). */
const tileEnd = (at: number): number => (Math.floor(at / CLIP_STAMP_TILE) + 1) * CLIP_STAMP_TILE;

function layUpright(x: number, y: number, halfWidth: number, halfHeight: number, { width, height }: ClipPicture, isSmooth: boolean, clip: ClipStampClip, row: ClipTipRow): void {
  const [left, top] = [x - halfWidth, y - halfHeight];
  const [across, down] = [1 / ((2 * halfWidth) / width), 1 / ((2 * halfHeight) / height)];
  const shift = isSmooth ? 0 : 0.5;
  const du = isSmooth ? Math.trunc(across * CLIP_TIP_UNIT * 0.5) : fixed(across);
  const dv = fixed(down);
  const [lastRow, lastColumn] = [Math.min(clip.bottom, Math.ceil(y + halfHeight)), Math.min(clip.right, Math.ceil(x + halfWidth))];
  for (let firstRow = Math.max(clip.top, Math.floor(top)); firstRow < lastRow; firstRow = tileEnd(firstRow)) {
    for (let from = Math.max(clip.left, Math.floor(left)); from < lastColumn; from = tileEnd(from)) {
      const to = Math.min(lastColumn, tileEnd(from)) - 1;
      const u = Math.trunc((from - left + shift) * across * CLIP_TIP_UNIT);
      let v = Math.trunc((firstRow - top + shift) * down * CLIP_TIP_UNIT);
      for (let line = firstRow; line < Math.min(lastRow, tileEnd(firstRow)); line += 1, v += dv) row(from, to, line, { u, v, du, dv: 0 }, isSmooth ? { u, v: v + (dv >> 1), du, dv: 0 } : null);
    }
  }
}

/** 구간의 두 끝에서 그림의 자리를 잇는다. 폭이 없는 구간이면 null이다. */
function smoothSource([left, right]: ClipQuadSpan, column: number): ClipTipSource | null {
  if (!(right.x > left.x)) return null;
  const rate = 1 / (right.x - left.x);
  const du = rate * (right.u - left.u);
  const dv = rate * (right.v - left.v);
  const shift = column - left.x;
  return { u: fixed(shift * du + left.u), v: fixed(shift * dv + left.v), du: Math.trunc(du * CLIP_TIP_UNIT * 0.5), dv: Math.trunc(dv * CLIP_TIP_UNIT * 0.5) };
}

/** 안티에일리어싱이 꺼진 줄. 첫 칸은 변의 자리를 그대로 쓰고, 조각의 처음부터는 변의 칸에서 센다(R1). */
function layPlainRow([left, right]: ClipQuadSpan, line: number, firstColumn: number, lastColumn: number, row: ClipTipRow): void {
  const rate = 1 / (right.x - left.x);
  const du = rate * (right.u - left.u);
  const dv = rate * (right.v - left.v);
  const first = Math.trunc(left.x);
  const end = right.x < lastColumn ? Math.trunc(right.x) : lastColumn;
  for (let from = Math.max(firstColumn, first); from < end; from = tileEnd(from)) {
    const shift = from - first;
    row(from, Math.min(end, tileEnd(from)) - 1, line, { u: fixed(left.u + shift * du + 0.5 * du), v: fixed(left.v + shift * dv + 0.5 * dv), du: fixed(du), dv: fixed(dv) }, null);
  }
}

function laySmoothRow(upper: ClipQuadSpan, lower: ClipQuadSpan, line: number, firstColumn: number, lastColumn: number, row: ClipTipRow): void {
  const start = Math.min(upper[0].x, lower[0].x);
  const reach = Math.max(upper[1].x, lower[1].x);
  if (reach <= start) return;
  const end = reach < lastColumn ? Math.ceil(reach) : lastColumn;
  for (let from = start < firstColumn ? firstColumn : Math.trunc(start); from < end; from = tileEnd(from)) {
    const [above, below] = [smoothSource(upper, from), smoothSource(lower, from)];
    const either = above ?? below;
    if (either !== null) row(from, Math.min(end, tileEnd(from)) - 1, line, either, below ?? either);
  }
}

function layTurned(quad: ClipQuad, isSmooth: boolean, clip: ClipStampClip, row: ClipTipRow): void {
  const [firstColumn, lastColumn] = [Math.max(clip.left, Math.floor(Math.min(...quad.x))), Math.min(clip.right, Math.ceil(Math.max(...quad.x)))];
  const lastRow = Math.min(clip.bottom, Math.ceil(Math.max(...quad.y)));
  if (firstColumn >= lastColumn) return;
  const scan = scanClipQuad(quad);
  for (let line = Math.max(clip.top, Math.floor(Math.min(...quad.y))); line < lastRow; line += 1) {
    for (const span of scan.spansAt(line)) {
      if (isSmooth) laySmoothRow(span, scan.spanBelow(span, line + 0.5), line, firstColumn, lastColumn, row);
      else layPlainRow(span, line, firstColumn, lastColumn, row);
    }
  }
}

/** 끝 모양 그림을 한 번 찍을 때 칠하는 줄들을 `row`에 넘긴다(R1). `picture`는 `clipTipPicture`가 고른 것이다. */
export function layClipTip(x: number, y: number, picture: ClipPicture, { size, thickness, rotation, antiAlias, thicknessAxisFlag, mirror }: ClipBrushStamp, clip: ClipStampClip, row: ClipTipRow): void {
  const { width, height } = picture;
  const scale = (2 * size) / Math.max(width, height);
  const [halfWidth, halfHeight] = [(thicknessAxisFlag ? scale : thickness * scale) * width * 0.5, (thicknessAxisFlag ? thickness * scale : scale) * height * 0.5];
  const degrees = Math.trunc(rotation + 0.50000001);
  if (degrees === 0 && !mirror) {
    layUpright(x, y, halfWidth, halfHeight, picture, antiAlias !== 0, clip, row);
    return;
  }
  const [sin, cos] = [CLIP_SINES[degrees]!, CLIP_SINES[degrees + 90]!];
  const [acrossX, acrossY, downX, downY] = [halfWidth * cos, halfWidth * sin, -halfHeight * sin, halfHeight * cos];
  const [first, last] = mirror ? [width, 0] : [0, width];
  const quad: ClipQuad = {
    x: [x - acrossX - downX, x + acrossX - downX, x + acrossX + downX, x - acrossX + downX],
    y: [y - acrossY - downY, y + acrossY - downY, y + acrossY + downY, y - acrossY + downY],
    u: [first, last, last, first],
    v: [0, 0, height, height],
  };
  layTurned(quad, antiAlias !== 0, clip, row);
}
