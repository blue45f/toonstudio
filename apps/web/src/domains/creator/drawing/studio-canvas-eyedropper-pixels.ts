import type { StudioEyedropperCapturePlan, StudioEyedropperImageDataLike } from "../color/eyedropper-capture";
import { isDefaultPageGrade, pageGradeToCssFilter, type PageGrade } from "../project/page-grade";
import { bakeStudioPageGradeIntoCanvas } from "../render/studio-page-grade-bake";
import type { StudioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import type { StudioCanvasEyedropperCaptureResult } from "./studio-canvas-eyedropper-source";

interface Dependencies {
  readonly readPixels?: (canvas: HTMLCanvasElement) => StudioEyedropperImageDataLike | null;
  readonly bakeGrade?: typeof bakeStudioPageGradeIntoCanvas;
  readonly filterAvailable?: (canvas: HTMLCanvasElement) => boolean;
}

export function readStudioCanvasEyedropperPixels(
  source: HTMLCanvasElement,
  plan: StudioEyedropperCapturePlan,
  page: StudioPageCanvasSize,
  grade?: PageGrade,
  dependencies: Dependencies = {},
): StudioCanvasEyedropperCaptureResult {
  if (source.width !== plan.width || source.height !== plan.height) {
    return { status: "unavailable", reason: "capture-size-mismatch" };
  }
  // 화면의 타원형 CSS 비네트와 출력의 원형 비네트는 동일한 픽셀 투영으로 입증되지 않았다.
  if (grade && grade.vignette > 0) return { status: "unsupported", reason: "vignette-display-projection" };
  let canvas = source;
  try {
    if (grade && !isDefaultPageGrade(grade)) {
      const filterAvailable = dependencies.filterAvailable ?? (canvas => typeof canvas.getContext("2d")?.filter === "string");
      if (pageGradeToCssFilter(grade) && !filterAvailable(source)) {
        return { status: "unsupported", reason: "canvas-filter-unavailable" };
      }
      canvas = (dependencies.bakeGrade ?? bakeStudioPageGradeIntoCanvas)(source, grade, {
        x: plan.x, y: plan.y, width: plan.width, height: plan.height, pageWidth: page.width, pageHeight: page.height,
      });
    }
    const imageData = dependencies.readPixels ? dependencies.readPixels(canvas)
      : canvas.getContext("2d", { willReadFrequently: true })?.getImageData(0, 0, canvas.width, canvas.height);
    if (!imageData || imageData.width !== plan.width || imageData.height !== plan.height
      || imageData.data.length !== plan.pixelCount * 4) {
      return { status: "unavailable", reason: "pixel-read-unavailable" };
    }
    return { imageData, sampleX: plan.sampleX, sampleY: plan.sampleY, averageRadius: plan.averageRadius, plan };
  } finally {
    if (canvas !== source) { canvas.width = 1; canvas.height = 1; }
  }
}
