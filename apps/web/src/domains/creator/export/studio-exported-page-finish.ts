import { normalizePageGrade, type PageGrade } from "../project/page-grade";
import { drawStudioWatermark } from "../publishing/draw-studio-watermark";
import { drawStudioGradedPage } from "../render/studio-page-grade-bake";

import type { WatermarkSettings } from "../publishing/watermark";

/**
 * 그려 둔 페이지에 색보정을 입히고 서명을 얹는다. 내보내기와 같은 순서, 같은 함수다.
 *
 * 그림은 줄인 것이라도 서명은 내보낼 크기(`width`×`height`)를 기준으로 놓는다.
 */
export function finishStudioExportedPage(canvas: HTMLCanvasElement, page: HTMLCanvasElement | HTMLImageElement, { grade, watermark, width, height }: {
  readonly grade: unknown; readonly watermark: WatermarkSettings; readonly width: number; readonly height: number;
}): void {
  const isImage = "naturalWidth" in page;
  // 크기를 적으면 앞서 그린 것이 지워진다.
  canvas.width = isImage ? page.naturalWidth : page.width;
  canvas.height = isImage ? page.naturalHeight : page.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  drawStudioGradedPage(context, page, normalizePageGrade(grade as Partial<PageGrade> | undefined), canvas);
  context.scale(canvas.width / width, canvas.height / height);
  drawStudioWatermark(context, width, height, watermark);
}
