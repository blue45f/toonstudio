/**
 * 클리핑 묶음을 섞을 불투명한 판.
 *
 * 기준의 색을 불투명하게 편 판에서 섞은 뒤 기준의 모양 안에만 되얹는다(`source-atop`).
 */
import { flattenStudioPlane, studioPlaneAreaOf } from "./studio-canvas-planes";

import type { Canvas } from "konva/lib/Canvas";
import type { Context } from "konva/lib/Context";

/** 지금 그리는 장(격리 그룹의 장)을 `base`에 그린 기준의 판으로 채운다. 장은 비어 있어야 한다. */
export function paintStudioClipPlane(context: Context, base: Canvas | null): void {
  const sheet = studioPlaneAreaOf(context.canvas);
  if (!base || !sheet) return;
  flattenStudioPlane(sheet.plane, base, sheet.area, sheet.plane._prepareIsolationCanvas());
}
