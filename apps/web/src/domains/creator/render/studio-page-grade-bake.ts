import { drawVignette, isDefaultPageGrade, pageGradeToCssFilter, type PageGrade } from "../project/page-grade";
import type { StudioPresetRasterRegion } from "../export/studio-preset-tiled-raster";

/** 선택된 페이지 그레이드 합성 표면을 만들 수 없어 원본으로 대체하지 않았음을 나타낸다. */
export class StudioPageGradeBakeUnavailableError extends Error {
  constructor() {
    super("페이지 색보정 합성 표면을 만들지 못해 내보내기를 중단했어요.");
    this.name = "StudioPageGradeBakeUnavailableError";
  }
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
  const cssFilter = pageGradeToCssFilter(grade);
  if (cssFilter) context.filter = cssFilter;
  context.drawImage(source, 0, 0);
  context.filter = "none";
  if (region) context.translate(-region.x, -region.y);
  drawVignette(context, region?.pageWidth ?? output.width, region?.pageHeight ?? output.height, grade.vignette);
  return output;
}
