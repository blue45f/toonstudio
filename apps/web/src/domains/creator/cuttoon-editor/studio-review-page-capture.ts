import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { withStudioDraftExportScope } from "../export/studio-draft-export";

import type { PageState } from "../project/page-state";
import type {
  StudioRasterExportOrchestration,
  StudioRasterExportOrchestrationInput,
} from "../render/studio-raster-export-orchestration-runtime";

/** Server preview canonicalizer hard limits (`studio-review-preview-canonicalizer.ts`). */
export const STUDIO_REVIEW_CAPTURE_MAX_DIMENSION = 16_384;
export const STUDIO_REVIEW_CAPTURE_MAX_PIXELS = 16_777_216;

type ReviewOrchestrationBaseInput = Omit<
  StudioRasterExportOrchestrationInput,
  "exportScale" | "setSelectedId" | "setMasterEditMode" | "setIsExporting" | "drawWatermarkOnCanvas"
>;

export interface CaptureStudioPagesForReviewInput extends ReviewOrchestrationBaseInput {
  readonly selectedId: string | null | undefined;
  readonly setSelectedId: StudioRasterExportOrchestrationInput["setSelectedId"];
  readonly setMasterEditMode: StudioRasterExportOrchestrationInput["setMasterEditMode"];
  readonly setIsExporting: StudioRasterExportOrchestrationInput["setIsExporting"];
  readonly drawWatermarkOnCanvas?: StudioRasterExportOrchestrationInput["drawWatermarkOnCanvas"];
  readonly loadOrchestrationRuntime?: () => Promise<{
    readonly createStudioRasterExportOrchestration: (
      input: StudioRasterExportOrchestrationInput,
    ) => StudioRasterExportOrchestration;
  }>;
}

export function computeStudioReviewCaptureScale(width: number, height: number): number {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1;
  const safeH = Number.isFinite(height) && height > 0 ? height : 1;
  let scale = Math.min(
    1,
    STUDIO_REVIEW_CAPTURE_MAX_DIMENSION / safeW,
    STUDIO_REVIEW_CAPTURE_MAX_DIMENSION / safeH,
    Math.sqrt(STUDIO_REVIEW_CAPTURE_MAX_PIXELS / (safeW * safeH)),
  );
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const scaledW = Math.max(1, Math.round(safeW * scale));
    const scaledH = Math.max(1, Math.round(safeH * scale));
    if (
      scaledW <= STUDIO_REVIEW_CAPTURE_MAX_DIMENSION
      && scaledH <= STUDIO_REVIEW_CAPTURE_MAX_DIMENSION
      && scaledW * scaledH <= STUDIO_REVIEW_CAPTURE_MAX_PIXELS
    ) {
      return scale;
    }
    scale *= 0.999;
  }
  return Math.max(Number.MIN_VALUE, scale * 0.99);
}

export function downscaleReviewCanvasIfNeeded(canvas: HTMLCanvasElement): HTMLCanvasElement {
  if (
    canvas.width <= STUDIO_REVIEW_CAPTURE_MAX_DIMENSION
    && canvas.height <= STUDIO_REVIEW_CAPTURE_MAX_DIMENSION
    && canvas.width * canvas.height <= STUDIO_REVIEW_CAPTURE_MAX_PIXELS
  ) {
    return canvas;
  }
  const scale = computeStudioReviewCaptureScale(canvas.width, canvas.height);
  const targetWidth = Math.min(
    STUDIO_REVIEW_CAPTURE_MAX_DIMENSION,
    Math.max(1, Math.floor(canvas.width * scale)),
  );
  const targetHeight = Math.min(
    STUDIO_REVIEW_CAPTURE_MAX_DIMENSION,
    Math.max(1, Math.floor(canvas.height * scale)),
  );
  const resized = canvas.ownerDocument.createElement("canvas");
  resized.width = targetWidth;
  resized.height = targetHeight;
  const context = resized.getContext("2d");
  if (!context) return canvas;
  context.drawImage(canvas, 0, 0, targetWidth, targetHeight);
  canvas.width = 1;
  canvas.height = 1;
  return resized;
}

const noop = () => undefined;

/**
 * Captures every page for review snapshots within the server canonicalizer limits
 * (<= 16,384px per axis, <= 16,777,216 total pixels) rather than multiplying by `exportScale`.
 */
export async function captureStudioPagesForReview(
  input: CaptureStudioPagesForReviewInput,
): Promise<HTMLCanvasElement[]> {
  if (!input.ensureSharedDocumentAvailableForExport()) return [];
  if (input.pages.length === 0) return [];
  const loadRuntime = input.loadOrchestrationRuntime
    ?? (() => import("../studio-page-orchestration-runtime"));
  const { createStudioRasterExportOrchestration } = await loadRuntime();
  const originalSelectedId = input.selectedId;
  const originalPageId = input.currentPageId;
  const originalMasterEditMode = input.masterEditMode;
  input.setSelectedId(null);
  input.setMasterEditMode(false);
  input.preserveStudioViewBeforeCapture();
  input.setIsExporting(true);
  const captured: HTMLCanvasElement[] = [];
  try {
    await withStudioDraftExportScope(undefined, async (draftScope) => {
      for (const page of input.pages as readonly PageState[]) {
        const reviewScale = computeStudioReviewCaptureScale(
          studioPageCanvasWidth(page),
          page.canvasH,
        );
        input.setCurrentPageId(page.id);
        const orchestration = createStudioRasterExportOrchestration({
          ...input,
          activePage: page,
          pages: [page],
          currentPageId: page.id,
          masterEditMode: false,
          exportTransparent: false,
          exportFormat: "png",
          exportScale: reviewScale,
          drawWatermarkOnCanvas: input.drawWatermarkOnCanvas ?? noop,
          setSelectedId: noop,
          setMasterEditMode: noop,
          setIsExporting: noop,
        });
        const pageCanvases = await orchestration.handleCapturePagesForPreset("current", draftScope);
        for (const canvas of pageCanvases) {
          captured.push(downscaleReviewCanvasIfNeeded(canvas));
        }
      }
    });
  } finally {
    input.setCurrentPageId(originalPageId);
    input.setMasterEditMode(originalMasterEditMode);
    if (originalSelectedId !== undefined && originalSelectedId !== null) {
      input.setSelectedId(originalSelectedId);
    }
    input.setIsExporting(false);
  }
  return captured;
}
