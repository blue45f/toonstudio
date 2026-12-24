import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { findStudioStageDocument, readStudioStageDocumentOnly } from "../canvas/studio-stage-document-only";
import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { takeStudioPictureAsSeen } from "../canvas/studio-capture-view";
import { hasVisibleLegacyMixboxStrokes } from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import { isEffectivelyHidden } from "../layer/layers";
import { normalizePageGrade } from "../project/page-grade";
import { studioImageLayerExportPage } from "../export/studio-image-layer-raster";
import { bakeStudioPageGradeIntoCanvas } from "./studio-page-grade-bake";

import type { StudioAiCanvasCapture, StudioAiCanvasCaptureRequest } from "../ai/assist/assist-canvas-ai-capture";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";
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
  readonly captureReadyStageForPage: StudioRasterExportOrchestrationInput["captureReadyStageForPage"];
};

/**
 * 무대에 그려 둔 문서를 종이 없이 떠낸다. 보내면 안 되는 요소가 섞였거나 빠진 요소가 있으면 null이다.
 *
 * GPU 캡처는 매끈한 펜, 글자, 이미지만 그린다. 연필이나 수채처럼 결이 있는 획은 무대에만 있다.
 */
function captureStageDocument(
  stage: StudioExportStageLike, elements: readonly El[], excludedIds: ReadonlySet<string>, size: { readonly width: number; readonly height: number; readonly scale: number },
): HTMLCanvasElement | null {
  const document = findStudioStageDocument(stage);
  if (!document) return null;
  const drawn = new Set(stage.find((node) => node.isVisible()).map((node) => node.getAttr("studioElementId")));
  // 보정 요소는 제 그림 없이 아래 그림을 감싸므로 무대에 표시가 없다.
  if ([...excludedIds].some((id) => drawn.has(id)) || elements.some(({ id, type }) => type !== "adjustment" && !drawn.has(id))) return null;
  return readStudioStageDocumentOnly(stage, document, { paper: false }, () => readStudioStageInDocumentView(stage, {
    documentWidth: size.width, documentHeight: size.height, effectiveScale: size.scale,
    captureRegion: { x: 0, y: 0, width: Math.ceil(size.width * size.scale), height: Math.ceil(size.height * size.scale) },
  }, () => stage.toCanvas({ pixelRatio: 1 })));
}

/**
 * 정본 잉크와 자산이 준비되기를 기다린 뒤 문서를 떠낸다. 선택 해제, 다운로드, 체커보드, 뷰포트 복사는 없다.
 *
 * GPU가 그리지 못하는 원고는 이미지 내보내기처럼 무대에 그려 둔 문서를 쓴다. 이미지 하나만 보낼 때는 무대에서 그 이미지만 떼어 낼 수 없으므로 거절한다.
 * 내보내기와 달리 나만 숨긴 것은 보내지 않으므로, 무대도 보이는 대로 둔 채 뜬다.
 */
export const captureStudioAiInput = (...input: Parameters<typeof captureVisibleDocument>): Promise<StudioAiCanvasCapture> =>
  takeStudioPictureAsSeen(() => captureVisibleDocument(...input));

async function captureVisibleDocument(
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
    const stage = await input.captureReadyStageForPage(page, (value) => { readyPage = value; });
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
    if (result.status !== "captured") {
      // 무대는 나만 숨긴 마스터 요소도 그린다. 그런 요소가 있으면 무대를 쓰지 않는다.
      const showsMaster = projection.master.length === (readyPage.hideMaster ? 0 : master.length);
      canvas = request.scope === "visible" && showsMaster
        ? captureStageDocument(stage, projection.page.elements, request.excludedIds, { width: pageWidth, height: page.canvasH, scale }) : null;
      if (!canvas) throw new StudioAiInputCaptureError("unsupported", result.reason);
    }
    if (!canvas) throw new StudioAiInputCaptureError("unavailable");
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
