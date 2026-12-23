import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { hasVisibleLegacyMixboxStrokes } from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import { isEffectivelyHidden } from "../layer/layers";
import { normalizePageGrade } from "../project/page-grade";
import { studioImageLayerExportPage } from "../export/studio-image-layer-raster";
import { bakeStudioPageGradeIntoCanvas } from "./studio-page-grade-bake";

import type { StudioAiCanvasCapture, StudioAiCanvasCaptureRequest } from "../ai/assist/assist-canvas-ai-capture";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioRasterExportOrchestrationInput } from "./studio-raster-export-orchestration-runtime";
import type { captureStudioSkiaDocumentForExport } from "./studio-skia-document-export";

export class StudioAiInputCaptureError extends Error {
  constructor(readonly code: "unavailable" | "changed" | "empty" | "unsupported" | "size", readonly detail?: string) {
    super(code);
    this.name = "StudioAiInputCaptureError";
  }
}

function check(signal: AbortSignal, current: () => boolean): void {
  if (signal.aborted) throw new DOMException("Capture cancelled", "AbortError");
  if (!current()) throw new StudioAiInputCaptureError("changed");
}

/** 문서 숨김과 현재 클라이언트의 나만 숨기기·단독 보기를 같은 입력에서 제거한다. */
export function planStudioAiInputPage(page: PageState, master: readonly El[], request: StudioAiCanvasCaptureRequest) {
  const visible = (element: El) => !request.excludedIds.has(element.id)
    && !isEffectivelyHidden(element, page.groups ?? []);
  const elements = page.elements.filter(visible);
  const visibleMaster = page.hideMaster ? [] : master.filter((element) => !request.excludedIds.has(element.id));
  const scope = request.scope;
  if (scope !== "visible") {
    const selected = elements.find((element) => element.id === scope.imageId);
    if (!selected || selected.type !== "image") throw new StudioAiInputCaptureError("empty");
    try {
      return {
        page: studioImageLayerExportPage(page, selected, selected.src),
        master: [],
        frameClips: elements.filter((element) => element.type === "frame"),
      };
    } catch (error) {
      throw new StudioAiInputCaptureError("unsupported", error instanceof Error ? error.message : undefined);
    }
  }
  if (!elements.length && !visibleMaster.length) throw new StudioAiInputCaptureError("empty");
  return { page: { ...page, elements }, master: visibleMaster, frameClips: undefined };
}

interface Dependencies {
  readonly capture?: typeof captureStudioSkiaDocumentForExport;
}
export type StudioAiInputCaptureHost = Pick<StudioRasterExportOrchestrationInput,
  "activePage" | "currentPageId" | "masterElements" | "getMasterElements" | "getDocumentGeneration"
  | "masterEditMode" | "ensureSharedDocumentAvailableForExport" | "preserveStudioViewBeforeCapture" | "setIsExporting"> & {
  readonly captureReadyStageForPage: (page: PageState, onReady?: (page: PageState) => void) => Promise<unknown>;
};

/**
 * 정본 잉크·자산 준비 장벽 뒤 detached export로 캡처한다.
 * 선택 해제·다운로드·체커보드·뷰포트 복사는 없으며, 미지원 결과를 다른 입력으로 대체하지 않는다.
 */
export async function captureStudioAiInput(
  input: StudioAiInputCaptureHost,
  request: StudioAiCanvasCaptureRequest,
  ownerIsCurrent: () => boolean,
  dependencies: Dependencies = {},
): Promise<StudioAiCanvasCapture> {
  const page = input.activePage;
  const master = input.getMasterElements?.() ?? input.masterElements ?? [];
  const generation = input.getDocumentGeneration?.();
  const current = () => ownerIsCurrent()
    && input.activePage.elements === request.elements
    && input.currentPageId === request.pageId
    && (!input.getMasterElements || input.getMasterElements() === master)
    && (!input.getDocumentGeneration || input.getDocumentGeneration() === generation);
  check(request.signal, current);
  if (input.masterEditMode || !input.ensureSharedDocumentAvailableForExport()) throw new StudioAiInputCaptureError("unavailable");
  if (!Number.isSafeInteger(request.maxEdge) || request.maxEdge < 16 || request.maxEdge > 1024
    || !Number.isSafeInteger(page.canvasH) || page.canvasH < 1) throw new StudioAiInputCaptureError("size");
  let canvas: HTMLCanvasElement | null = null;
  let graded: HTMLCanvasElement | null = null;
  input.preserveStudioViewBeforeCapture();
  input.setIsExporting(true);
  try {
    let readyPage = page;
    await input.captureReadyStageForPage(page, (value) => { readyPage = value; });
    check(request.signal, current);
    if (readyPage.elements !== request.elements || readyPage.id !== request.pageId) throw new StudioAiInputCaptureError("changed");
    const projection = planStudioAiInputPage(readyPage, master, request);
    if (hasVisibleLegacyMixboxStrokes([...projection.master, ...projection.page.elements], projection.page.groups ?? [])) {
      throw new StudioAiInputCaptureError("unsupported", "legacy-pigment");
    }
    const capture = dependencies.capture ?? (await import("./studio-skia-document-export")).captureStudioSkiaDocumentForExport;
    check(request.signal, current);
    const pageWidth = studioPageCanvasWidth(page);
    const scale = Math.min(1, request.maxEdge / Math.max(pageWidth, page.canvasH));
    const result = await capture({
      page: projection.page, masterElements: projection.master, frameClipElements: projection.frameClips,
      exportScale: scale, transparent: true, frameTheme: request.frameTheme, signal: request.signal,
    });
    if (result.status === "captured") canvas = result.canvas;
    check(request.signal, current);
    if (result.status !== "captured") throw new StudioAiInputCaptureError("unsupported", result.reason);
    canvas = result.canvas;
    if (canvas.width !== Math.ceil(pageWidth * scale) || canvas.height !== Math.ceil(page.canvasH * scale)) {
      throw new StudioAiInputCaptureError("size");
    }
    graded = bakeStudioPageGradeIntoCanvas(canvas, normalizePageGrade(readyPage.grade));
    const context = graded.getContext("2d", { willReadFrequently: true });
    if (!context) throw new StudioAiInputCaptureError("unavailable");
    const pixels = context.getImageData(0, 0, graded.width, graded.height).data;
    let visiblePixel = false;
    for (let index = 3; index < pixels.length; index += 4) if ((pixels[index] ?? 0) > 0) { visiblePixel = true; break; }
    if (!visiblePixel) throw new StudioAiInputCaptureError("empty");
    if (request.background === "white") {
      context.save();
      try {
        context.globalCompositeOperation = "destination-over";
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, graded.width, graded.height);
      } finally { context.restore(); }
    }
    const dataUrl = graded.toDataURL("image/png");
    if (!dataUrl.startsWith("data:image/png;base64,") || dataUrl.length <= 22) throw new StudioAiInputCaptureError("unavailable");
    check(request.signal, current);
    return { dataUrl, width: graded.width, height: graded.height, documentWidth: pageWidth, documentHeight: page.canvasH, isCurrent: current };
  } finally {
    if (graded && graded !== canvas) graded.width = graded.height = 1;
    if (canvas) canvas.width = canvas.height = 1;
    input.setIsExporting(false);
  }
}
