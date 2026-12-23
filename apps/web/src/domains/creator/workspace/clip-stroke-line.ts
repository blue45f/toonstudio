/**
 * `.clip` 획 하나를 폭 있는 선으로 바꾼다.
 *
 * 선으로 남는 획(`clip-stroke-convert.ts`)과, 그림에 얹으면서 찍을 수 없는 획(`clip-stroke-paint.ts`)이 같이 쓴다.
 */
import { clipBrushGrain } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-texture";
import { clipBrushTipRatio, type ClipBrushPictures } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import { clipVectorPolyline } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-path";
import { clipVectorStrokeLine, type ClipVectorStrokeLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";

/** 획 하나에서 나누는 꼭짓점의 최대. */
const MAX_STROKE_VERTICES = 262_144;

/** 획의 폭 있는 선(캔버스 px). 곡선에서 `tolerance`보다 멀어지지 않게 나눈다. 꼭짓점이 너무 많으면 null이다. */
export function clipStrokeLine(object: ClipVectorObject, style: ClipBrushStyle | null, brushPictures: ClipBrushPictures | null, tolerance: number): ClipVectorStrokeLine | null {
  const path = clipVectorPolyline(object, tolerance, MAX_STROKE_VERTICES);
  if (path === null) return null;
  return clipVectorStrokeLine(object, path, style, object.brushSize ?? 0, {
    tolerance,
    maxVertices: MAX_STROKE_VERTICES,
    tipRatio: clipBrushTipRatio(style, brushPictures?.tips),
    grain: clipBrushGrain(style, brushPictures?.textures, object.opacity),
  });
}
