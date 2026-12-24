import { drawVignette, isDefaultPageGrade, pageGradeToCssFilter, type PageGrade } from "../project/page-grade";
import type { StudioPresetRasterRegion } from "../export/studio-preset-tiled-raster";

/** 선택된 페이지 그레이드 합성 표면을 만들 수 없어 원본으로 대체하지 않았음을 나타낸다. */
export class StudioPageGradeBakeUnavailableError extends Error {
  constructor() {
    super("페이지 색보정 합성 표면을 만들지 못해 내보내기를 중단했어요.");
    this.name = "StudioPageGradeBakeUnavailableError";
  }
}

/**
 * 페이지에 색보정을 입혀 그린다. 저장하는 그림과 내보내기 창의 미리보기가 함께 쓴다.
 *
 * `region`은 페이지의 일부만 담은 그림일 때 그 자리다. 비네트는 늘 페이지 전체를 기준으로 어두워진다.
 */
export function drawStudioGradedPage(
  context: CanvasRenderingContext2D, page: CanvasImageSource, grade: PageGrade, size: { readonly width: number; readonly height: number },
  region?: Pick<StudioPresetRasterRegion, "x" | "y">,
): void {
  const cssFilter = pageGradeToCssFilter(grade);
  if (cssFilter) context.filter = cssFilter;
  context.drawImage(page, 0, 0);
  context.filter = "none";
  if (region) context.translate(-region.x, -region.y);
  drawVignette(context, size.width, size.height, grade.vignette);
}

export function bakeStudioPageGradeIntoCanvas(
  source: HTMLCanvasElement,
  grade: PageGrade,
  region?: StudioPresetRasterRegion & { pageWidth: number; pageHeight: number },
): HTMLCanvasElement {
  if (isDefaultPageGrade(grade)) return source;
  const output = document.createElement("canvas");
  output.width = source.width;
  output.height = source.height;
  const context = output.getContext("2d");
  if (!context) throw new StudioPageGradeBakeUnavailableError();
  drawStudioGradedPage(context, source, grade, { width: region?.pageWidth ?? output.width, height: region?.pageHeight ?? output.height }, region);
  return output;
}
