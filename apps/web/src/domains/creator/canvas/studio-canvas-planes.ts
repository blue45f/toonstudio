/**
 * 불투명한 판에서 색을 섞는 데 쓰는 연산.
 *
 * 합성 모드는 바탕의 색을 바꾸되 투명도는 그대로 두어야 한다. 캔버스는 반투명한 바탕에 섞으면 얹는 색이 그만큼 그대로 드러나므로, 색을 불투명하게 편
 * 판에서 먼저 섞고 모양은 나중에 되돌린다. 화소를 되읽지 않으므로 GPU 캔버스에서도 멈추지 않는다.
 */
import { SceneCanvas } from "konva/lib/Canvas";

import type { Canvas } from "konva/lib/Canvas";

/** 장에서 볼 네모(장치 화소). */
export interface StudioPlaneArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 격리한 그룹이 그려지고 있는 장이면 그 장이 덮는 네모. 자리는 바깥 장에서 잰 것이다. */
export function studioPlaneAreaOf(canvas: Canvas): { readonly plane: SceneCanvas; readonly area: StudioPlaneArea } | null {
  return canvas instanceof SceneCanvas && canvas._isolationRect ? { plane: canvas, area: canvas._isolationRect } : null;
}

/** 판 전체에 색이나 다른 장을 얹는다. `area`는 `source`에서 가져올 네모이고 판의 왼쪽 위에 놓인다. */
export function layStudioPlane(plane: SceneCanvas, composite: GlobalCompositeOperation, source: string | Canvas, { x, y, width, height }: StudioPlaneArea): void {
  const paint = plane.getContext()._context;
  paint.save();
  paint.setTransform(1, 0, 0, 1, 0, 0);
  paint.globalAlpha = 1;
  paint.globalCompositeOperation = composite;
  if (typeof source === "string") {
    paint.fillStyle = source;
    paint.fillRect(0, 0, width, height);
  } else {
    paint.drawImage(source._canvas, x, y, width, height, 0, 0, width, height);
  }
  paint.restore();
}

/**
 * `source`의 색을 알파로 나눈 원래 색으로 판을 불투명하게 채운다. 투명한 곳은 검은색이다. `veil`은 계산에 쓰는 장이다.
 *
 * 캔버스가 쥔 색은 투명도를 곱한 값이다. 검은 바탕에 얹으면 그 곱한 값이 불투명하게 남고, 거기에 `1 - 투명도` 회색으로 컬러 닷지를 걸면
 * `색 × 투명도 ÷ 투명도`가 되어 원래 색이 돌아온다.
 */
export function flattenStudioPlane(plane: SceneCanvas, source: Canvas, area: StudioPlaneArea, veil: SceneCanvas): void {
  const whole = { ...area, x: 0, y: 0 };
  layStudioPlane(veil, "copy", source, area);
  layStudioPlane(veil, "source-in", "#000", whole);
  layStudioPlane(veil, "destination-over", "#fff", whole);
  layStudioPlane(plane, "copy", source, area);
  layStudioPlane(plane, "destination-over", "#000", whole);
  layStudioPlane(plane, "color-dodge", veil, whole);
}
