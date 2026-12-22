/**
 * 클리핑 묶음을 섞을 불투명한 판.
 *
 * 합성 모드는 바탕의 색을 바꾸되 투명도는 그대로 두어야 한다. 캔버스는 반투명한 바탕에 섞으면 얹는 색이 그만큼 그대로 드러나므로,
 * 기준의 색을 불투명하게 편 판에서 섞은 뒤 기준의 모양 안에만 되얹는다(`source-atop`).
 *
 * 캔버스가 쥔 색은 투명도를 곱한 값이다. 검은 바탕에 얹으면 그 곱한 값이 불투명하게 남고, 거기에 `1 - 투명도` 회색으로 컬러 닷지를 걸면
 * `색 × 투명도 ÷ 투명도`가 되어 원래 색이 돌아온다. 픽셀을 되읽지 않으므로 GPU 캔버스에서도 멈추지 않는다.
 */
import { SceneCanvas } from "konva/lib/Canvas";

import type { Canvas } from "konva/lib/Canvas";
import type { Context } from "konva/lib/Context";

/** 지금 그리는 장(격리 그룹의 장)을 `base`에 그린 기준의 판으로 채운다. 장은 비어 있어야 한다. */
export function paintStudioClipPlane(context: Context, base: Canvas | null): void {
  const plane = context.canvas;
  if (!base || !(plane instanceof SceneCanvas) || !plane._isolationRect) return;
  const { x, y, width, height } = plane._isolationRect;
  const drawBase = (target: CanvasRenderingContext2D) => target.drawImage(base._canvas, x, y, width, height, 0, 0, width, height);
  const flood = (target: CanvasRenderingContext2D, composite: GlobalCompositeOperation, color: string) => {
    target.globalCompositeOperation = composite;
    target.fillStyle = color;
    target.fillRect(0, 0, width, height);
  };

  const veil = plane._prepareIsolationCanvas();
  const shade = veil.getContext()._context;
  shade.save();
  shade.setTransform(1, 0, 0, 1, 0, 0);
  drawBase(shade);
  flood(shade, "source-in", "#000");
  flood(shade, "destination-over", "#fff");
  shade.restore();

  const paint = context._context;
  paint.save();
  paint.setTransform(1, 0, 0, 1, 0, 0);
  drawBase(paint);
  flood(paint, "destination-over", "#000");
  paint.globalCompositeOperation = "color-dodge";
  paint.drawImage(veil._canvas, 0, 0, width, height, 0, 0, width, height);
  paint.restore();
}
