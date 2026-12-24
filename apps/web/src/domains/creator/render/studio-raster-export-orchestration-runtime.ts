import { createStudioImageExportViewScopeTracker, type StudioImageExportViewScope } from "../export/studio-image-export-view-scope";
import { studioExportedPage, withStudioDraftExportScope, type StudioDraftExportScope } from "../export/studio-draft-export";
import { runStudioImageLayerExport } from "../export/studio-image-layer-export-runtime";
import type { StudioImageLayerExportOptions, StudioImageLayerExportResult } from "../export/studio-image-layer-export-contract";
import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { BrushStudioV6LegacyPigmentMigrationRequiredError, hasVisibleLegacyMixboxStrokes } from "../brush/stroke-sandbox/brush-studio-legacy-pigment";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { assertStudioRasterCaptureBudget, studioRasterCaptureBudget } from "./studio-raster-capture-budget";
import { beginStudioCaptureDiagnostics, type StudioCaptureDiagnostics } from "./studio-capture-diagnostics";
import { chooseStudioAction, confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import {
  studioExportSplitChoiceRequest,
  studioExportSplitRequiredRequest,
} from "../workspace/destructive-command-catalog";
import { normalizePageGrade, type PageGrade } from "../project/page-grade";
import { bakeStudioPageGradeIntoCanvas } from "./studio-page-grade-bake";

import type { ExportFormat } from "../export/studio-export";
import type { PresetExportResult, PresetSliceExportOptions } from "../export/studio-export-presets";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type {
  StudioRasterEncoded,
  StudioRasterInterchangeFormat,
} from "./studio-raster-interchange";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";
import type { WatermarkSettings } from "../publishing/watermark";
import { formatNumber } from "@/shared/lib/format";

export { bakeStudioPageGradeIntoCanvas, StudioPageGradeBakeUnavailableError } from "./studio-page-grade-bake";

/** Capture at the requested output scale so the current viewport zoom cannot drop a pixel. */
export function captureStudioRasterAtExportScale(
  stage: StudioExportStageLike,
  effectiveScale: number,
  exportScale: number,
): HTMLCanvasElement {
  // captureReadyStageForPage has already restored the full document. Authored page dimensions
  // are integers; undo only the display scale here, including its floating-point roundoff.
  const documentWidth = Math.round(stage.width() / effectiveScale);
  const documentHeight = Math.round(stage.height() / effectiveScale);
  return readStudioStageInDocumentView(stage, { documentWidth, documentHeight, effectiveScale: exportScale }, () => stage.toCanvas({
    pixelRatio: 1,
    // 소수 배율에서는 7999.5px이 7999px로 잘린다. 내보내기 창에 적은 크기와 같게 반올림한다.
    width: Math.max(1, Math.round(documentWidth * exportScale)),
    height: Math.max(1, Math.round(documentHeight * exportScale)),
  }));
}

export interface StudioRasterExportOrchestrationInput {
  readonly activePage: PageState;
  readonly pages: readonly PageState[];
  readonly masterElements?: readonly El[];
  readonly getMasterElements?: () => readonly El[];
  readonly getDocumentGeneration?: () => number;
  readonly getImageExportScopeKey?: () => string;
  readonly imageExportViewScope?: StudioImageExportViewScope;
  readonly captureSkiaDocumentForExport?: typeof import(
    "./studio-skia-document-export"
  )["captureStudioSkiaDocumentForExport"];
  readonly currentPageId: string;
  readonly selectedId?: string | null;
  readonly masterEditMode: boolean;
  readonly exportTransparent: boolean;
  readonly exportFormat: ExportFormat;
  readonly exportScale: number;
  readonly effectiveScale: number;
  readonly pageGrade: PageGrade;
  /** 원고에서 고른 컷의 모양. 문서 렌더러가 테두리와 모서리를 캔버스와 같게 그린다. */
  readonly webtoonTheme: "classic" | "soft" | "vivid";
  readonly title: string;
  readonly sourceWorkId?: string | null;
  readonly exportRevision?: number | null;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
  readonly ensureWatermarkLoaded: () => Promise<WatermarkSettings>;
  readonly drawWatermarkOnCanvas: (
    canvas: HTMLCanvasElement,
    settings: WatermarkSettings,
  ) => void;
  readonly captureReadyStageForPage: (page: PageState, onReady?: (page: PageState) => void, wait?: { readonly draftScope?: StudioDraftExportScope }) => Promise<StudioExportStageLike>;
  readonly preserveStudioViewBeforeCapture: () => void;
  readonly setExportMenuOpen: (open: boolean) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setMasterEditMode: (active: boolean) => void;
  readonly setIsExporting: (exporting: boolean) => void;
  readonly setError: (message: string | null) => void;
  /** 페이지 그림을 클립보드에 넣은 뒤 부른다. 화면은 달라지지 않으므로 알려 주어야 한다. */
  readonly onCopied?: () => void;
  readonly setCurrentPageId: (pageId: string) => void;
}

export interface StudioRasterExportOrchestration {
  readonly exportCurrentPageImageAssets: (options: StudioImageLayerExportOptions, draftScope?: StudioDraftExportScope) => Promise<StudioImageLayerExportResult>;
  readonly handleExportPresetSlices: (
    indices: readonly number[] | null,
    options: Omit<PresetSliceExportOptions, "pages">,
    draftScope?: StudioDraftExportScope,
  ) => Promise<PresetExportResult>;
  readonly handleDownload: (draftScope?: StudioDraftExportScope) => Promise<void>;
  readonly exportCurrentPageToRasterInterchange: (
    format: StudioRasterInterchangeFormat, draftScope?: StudioDraftExportScope,
  ) => Promise<StudioRasterEncoded>;
  readonly handleCopyToClipboard: (draftScope?: StudioDraftExportScope) => Promise<void>;
  readonly handleDownloadAll: (spacing?: number, draftScope?: StudioDraftExportScope) => Promise<void>;
  readonly handleCapturePagesForPreset: (
    scope: "current" | "all", draftScope?: StudioDraftExportScope,
  ) => Promise<HTMLCanvasElement[]>;
  readonly handleCapturePagesForIndices: (
    indices: number[], draftScope?: StudioDraftExportScope,
  ) => Promise<HTMLCanvasElement[]>;
}

/**
 * Rare raster-export work lives in an intent-loaded runtime factory outside the editor's
 * interaction coordinator. StudioPage therefore keeps the capture/download implementation out of
 * its compilation unit and initial rendering graph.
 */
export function createStudioRasterExportOrchestration({
  activePage,
  pages,
  masterElements = [],
  getMasterElements,
  getDocumentGeneration, getImageExportScopeKey, imageExportViewScope,
  captureSkiaDocumentForExport,
  currentPageId,
  selectedId,
  masterEditMode,
  exportTransparent,
  exportFormat,
  exportScale,
  effectiveScale,
  webtoonTheme,
  title,
  sourceWorkId,
  exportRevision,
  ensureSharedDocumentAvailableForExport,
  ensureWatermarkLoaded,
  drawWatermarkOnCanvas,
  captureReadyStageForPage,
  preserveStudioViewBeforeCapture,
  setExportMenuOpen,
  setSelectedId,
  setMasterEditMode,
  setIsExporting,
  setError,
  onCopied,
  setCurrentPageId,
}: StudioRasterExportOrchestrationInput): StudioRasterExportOrchestration {
  const restoreSelectedIdIfNeeded = (previousSelectedId: string | null | undefined) => {
    if (previousSelectedId !== undefined && previousSelectedId !== null) {
      setSelectedId(previousSelectedId);
    }
  };
  async function capturePage(page: PageState, draftScope: StudioDraftExportScope) {
    const master = getMasterElements?.() ?? masterElements;
    const exportedMaster = studioExportedPage({ elements: master }).elements;
    const assertDrawable = (source: PageState) => {
      if (hasVisibleLegacyMixboxStrokes([...(source.hideMaster ? [] : exportedMaster), ...source.elements], source.groups ?? [])) throw new BrushStudioV6LegacyPigmentMigrationRequiredError();
    };
    assertDrawable(studioExportedPage(page));
    let capturedPage = page;
    const stage = await captureReadyStageForPage(page, (readyPage) => { capturedPage = readyPage; }, { draftScope });
    const generation = getDocumentGeneration?.();
    const assertCurrent = () => {
      if ((getMasterElements && getMasterElements() !== master) || (getDocumentGeneration && getDocumentGeneration() !== generation)) throw new Error("캡처 중 마스터 또는 원고가 바뀌어 내보내기를 중단했어요.");
    };
    assertCurrent();
    const exportedPage = studioExportedPage(capturedPage);
    assertDrawable(exportedPage);
    return { stage, page: exportedPage, master: exportedMaster, assertCurrent };
  }

  async function captureRawPageAtScale(
    page: PageState,
    scale: number,
    transparent: boolean,
    draftScope: StudioDraftExportScope,
    diagnostics: StudioCaptureDiagnostics | undefined = import.meta.env.DEV ? beginStudioCaptureDiagnostics("raster-export") : undefined,
  ): Promise<{ canvas: HTMLCanvasElement; page: PageState }> {
    const assertPageBudget = (source: PageState) => assertStudioRasterCaptureBudget(
      Math.max(1, Math.round(studioPageCanvasWidth(source) * scale)), Math.max(1, Math.round(source.canvasH * scale)),
    );
    assertPageBudget(page);
    if (import.meta.env.DEV) diagnostics?.mark("readiness-wait");
    try {
      const captured = await capturePage(page, draftScope);
      assertPageBudget(captured.page);
      if (import.meta.env.DEV) diagnostics?.mark("readiness-ready");
      try {
        let capture = captureSkiaDocumentForExport;
        if (capture === undefined || capture === null) {
          if (import.meta.env.DEV) diagnostics?.mark("skia-import-wait");
          capture = (await import("./studio-skia-document-export")).captureStudioSkiaDocumentForExport;
          if (import.meta.env.DEV) diagnostics?.mark("skia-import-ready");
        }
        if (import.meta.env.DEV) diagnostics?.mark("skia-capture-wait", { skiaInjected: Boolean(captureSkiaDocumentForExport) });
        const skia = await capture({
          page: captured.page,
          masterElements: captured.master,
          exportScale: scale,
          transparent,
          frameTheme: webtoonTheme,
        });
        if (import.meta.env.DEV) diagnostics?.mark(skia.status === "captured" ? "skia-captured" : skia.status === "unsupported" ? "skia-unsupported" : "skia-unavailable");
        captured.assertCurrent();
        if (skia.status === "captured") {
          return { canvas: skia.canvas, page: captured.page };
        }
      } catch {
        if (import.meta.env.DEV) diagnostics?.mark("skia-failed");
        captured.assertCurrent();
        // The existing document renderer remains the exact compatibility authority.
      }

      const hiddenBackgroundNodes: Array<{ hide: () => void; show: () => void }> = [];
      if (transparent) {
        for (const selector of [".bg", ".paper-grain"] as const) {
          const node = captured.stage.findOne(selector) as
            | { hide: () => void; show: () => void; visible?: () => boolean }
            | null
            | undefined;
          if (
            node &&
            !hiddenBackgroundNodes.includes(node) &&
            (typeof node.visible !== "function" || node.visible())
          ) {
            node.hide();
            hiddenBackgroundNodes.push(node);
          }
        }
        if (hiddenBackgroundNodes.length > 0) {
          captured.stage.batchDraw();
        }
      }
      try {
        if (import.meta.env.DEV) diagnostics?.mark("compatibility-capture-start");
        const canvas = captureStudioRasterAtExportScale(
          captured.stage,
          effectiveScale,
          scale,
        );
        if (import.meta.env.DEV) diagnostics?.mark("compatibility-capture-ready");
        if (canvas.dataset) {
          canvas.dataset.studioRasterExportBackend = "konva-compatibility";
        }
        return { canvas, page: captured.page };
      } finally {
        if (hiddenBackgroundNodes.length > 0) {
          for (const node of hiddenBackgroundNodes) node.show();
          captured.stage.batchDraw();
        }
      }
    } catch (error) {
      if (import.meta.env.DEV) diagnostics?.mark("failed");
      throw error;
    }
  }

  async function captureBakedPageAtScale(
    page: PageState,
    scale: number,
    draftScope: StudioDraftExportScope,
    transparent = false,
    diagnostics?: StudioCaptureDiagnostics,
  ): Promise<{ canvas: HTMLCanvasElement; page: PageState }> {
    const captured = await captureRawPageAtScale(page, scale, transparent, draftScope, diagnostics);
    if (import.meta.env.DEV) diagnostics?.mark("grade-start");
    const canvas = bakeStudioPageGradeIntoCanvas(
      captured.canvas,
      normalizePageGrade(captured.page.grade),
    );
    if (import.meta.env.DEV) diagnostics?.mark("grade-ready");
    return {
      canvas,
      page: captured.page,
    };
  }

  async function handleDownload(draftScope: StudioDraftExportScope) {
    const diagnostics = import.meta.env.DEV ? beginStudioCaptureDiagnostics("raster-export") : undefined;
    if (import.meta.env.DEV) diagnostics?.mark("started");
    if (!ensureSharedDocumentAvailableForExport()) {
      if (import.meta.env.DEV) diagnostics?.mark("shared-document-blocked");
      return;
    }
    if (import.meta.env.DEV) diagnostics?.mark("watermark-wait");
    const watermarkForExport = await ensureWatermarkLoaded();
    if (import.meta.env.DEV) diagnostics?.mark("watermark-ready");
    setExportMenuOpen(false);
    const originalSelectedId = selectedId;
    setSelectedId(null);
    const originalMasterEditMode = masterEditMode;
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    try {
      const exportedAt = new Date();
      const transparent = exportTransparent && exportFormat !== "jpg";
      const { canvas } = await captureBakedPageAtScale(
        activePage,
        exportScale,
        draftScope,
        transparent,
        diagnostics,
      );
      if (import.meta.env.DEV) diagnostics?.mark("watermark-draw-start");
      drawWatermarkOnCanvas(canvas, watermarkForExport);
      if (import.meta.env.DEV) diagnostics?.mark("watermark-draw-ready");
      if (import.meta.env.DEV) diagnostics?.mark("encode-module-wait");
      const {
        canvasToBlob,
        downloadBlob,
        exportMimeType,
        exportQuality,
        pageExportFileName,
      } = await import("../export/studio-export");
      if (import.meta.env.DEV) diagnostics?.mark("encode-module-ready");
      if (import.meta.env.DEV) diagnostics?.mark("encode-start");
      const blob = await canvasToBlob(
        canvas,
        exportMimeType(exportFormat),
        exportQuality(exportFormat)
      );
      if (import.meta.env.DEV) diagnostics?.mark("encode-ready");
      if (import.meta.env.DEV) diagnostics?.mark("download-start");
      downloadBlob(blob, pageExportFileName(
        title,
        exportFormat,
        transparent,
        { revision: exportRevision, exportedAt },
      ));
      if (import.meta.env.DEV) diagnostics?.mark("download-dispatched");
    } catch (error) {
      if (import.meta.env.DEV) diagnostics?.mark("failed");
      setError(error instanceof Error ? error.message : "이미지 내보내기에 실패했어요.");
    } finally {
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function exportCurrentPageToRasterInterchange(
    format: StudioRasterInterchangeFormat, draftScope: StudioDraftExportScope,
  ): Promise<StudioRasterEncoded> {
    if (!ensureSharedDocumentAvailableForExport()) {
      throw new Error("공유 문서를 불러온 뒤 내보낼 수 있어요.");
    }
    const watermarkForExport = await ensureWatermarkLoaded();
    const originalSelectedId = selectedId;
    const originalMasterEditMode = masterEditMode;
    setSelectedId(null);
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    try {
      await new Promise<void>((resolve) => {
        if (typeof globalThis.requestAnimationFrame === "function") {
          globalThis.requestAnimationFrame(() => resolve());
        } else {
          globalThis.setTimeout(resolve, 0);
        }
      });
      const alphaCapable = format === "qoi" || format === "tga" || format === "pam";
      const transparent = exportTransparent && alphaCapable;
      const { canvas } = await captureBakedPageAtScale(
        activePage,
        exportScale,
        draftScope,
        transparent,
      );
      drawWatermarkOnCanvas(canvas, watermarkForExport);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("출력 픽셀을 읽을 수 없어요.");
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const { encodeStudioRasterInterchangeAsync } = await import( "./studio-raster-interchange-worker-client"
      );
      const encoded = await encodeStudioRasterInterchangeAsync(format, {
        width: image.width,
        height: image.height,
        data: image.data,
      }, { executionMode: "worker" });
      return encoded.encoded;
    } finally {
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function handleCopyToClipboard(draftScope: StudioDraftExportScope) {
    if (!ensureSharedDocumentAvailableForExport()) return;
    const watermarkForExport = await ensureWatermarkLoaded();
    setExportMenuOpen(false);
    const originalSelectedId = selectedId;
    setSelectedId(null);
    const originalMasterEditMode = masterEditMode;
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    try {
      const { canvas } = await captureBakedPageAtScale(activePage, exportScale, draftScope);
      drawWatermarkOnCanvas(canvas, watermarkForExport);
      const { copyCanvasToClipboard } = await import("../export/studio-export");
      await copyCanvasToClipboard(canvas);
      setError(null);
      onCopied?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : "클립보드 복사에 실패했어요.");
    } finally {
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function handleDownloadAll(spacing: number = 24, draftScope: StudioDraftExportScope) {
    if (!ensureSharedDocumentAvailableForExport()) return;
    const watermarkForExport = await ensureWatermarkLoaded();
    const exportedAt = new Date();
    const versionContext = { revision: exportRevision, exportedAt };
    setExportMenuOpen(false);
    const {
      MAX_CANVAS_DIM,
      canvasToBlob,
      downloadBlob,
      exportMimeType,
      exportQuality,
      maxFittingScale,
      splitPagesForExport,
      stripExportFileName,
      stripTotalHeight,
    } = await import("../export/studio-export");
    const pageHeights = pages.map((page) => page.canvasH);
    let scale = exportScale;
    let split = false;
    if (stripTotalHeight(pageHeights, spacing, scale) > MAX_CANVAS_DIM) {
      const fittingScale = maxFittingScale(pageHeights, spacing, scale);
      const plannedParts = splitPagesForExport(pageHeights, spacing, scale).length;
      if (fittingScale !== null) {
        // 두 단추가 모두 저장이다. 창을 닫으면 어느 쪽도 고르지 않은 것이므로 저장하지 않는다.
        const choice = await chooseStudioAction(
          studioExportSplitChoiceRequest({
            scale,
            maxCanvasDimLabel: formatNumber(MAX_CANVAS_DIM),
            partCount: plannedParts,
            fittingScale,
          })
        );
        if (choice === null) return;
        split = choice === "confirm";
        if (!split) scale = fittingScale;
      } else {
        if (
          !(await confirmStudioDestructiveAction(
            studioExportSplitRequiredRequest({ scale, partCount: plannedParts })
          ))
        ) {
          return;
        }
        split = true;
      }
    }

    const originalSelectedId = selectedId;
    setSelectedId(null);
    const originalPageId = currentPageId;
    const originalMasterEditMode = masterEditMode;
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    const pageCanvases: HTMLCanvasElement[] = [];
    let phase: "capture" | "encode" | "bundle" = "capture";
    const transparent = exportTransparent && exportFormat !== "jpg";

    try {
      const budget = studioRasterCaptureBudget();
      const sizes = pages.map((page) => ({ width: Math.max(1, Math.round(studioPageCanvasWidth(page) * scale)), height: Math.max(1, Math.round(page.canvasH * scale)) }));
      for (const size of sizes) assertStudioRasterCaptureBudget(size.width, size.height, budget);
      const gap = Math.round(spacing * scale);
      const plannedChunks = split ? splitPagesForExport(sizes.map((size) => size.height), gap, 1) : [sizes.map((_, index) => index)];
      const maxCompositePixels = plannedChunks.reduce((largest, chunk) => {
        const width = Math.max(1, ...chunk.map((index) => sizes[index]!.width));
        const height = chunk.reduce((total, index) => total + sizes[index]!.height, 0) + gap * Math.max(0, chunk.length - 1);
        if (chunk.length > 0) assertStudioRasterCaptureBudget(width, height, budget);
        return Math.max(largest, width * height);
      }, 0);
      // Existing strip flow retains source canvases until encoding. Bound their combined footprint
      // before acquiring any surface, not just each single page.
      if (sizes.reduce((total, size) => total + size.width * size.height, 0) + maxCompositePixels > budget.maxPixels) {
        throw new Error("여러 페이지를 붙이는 데 필요한 메모리 한도를 넘었어요. 이미지 크기를 낮추거나 규격 분할 내보내기를 선택해 주세요.");
      }
      try {
        for (const page of pages) {
          setCurrentPageId(page.id);
          const { canvas } = await captureBakedPageAtScale(page, scale, draftScope, transparent);
          pageCanvases.push(canvas);
        }
      } finally {
        setCurrentPageId(originalPageId);
        setMasterEditMode(originalMasterEditMode);
      }

      if (pageCanvases.length === 0) return;
      const chunks = split
        ? splitPagesForExport(
            pageCanvases.map((canvas) => canvas.height),
            gap,
            1
          )
        : [pageCanvases.map((_, index) => index)];
      const deliveries: Array<{ blob: Blob; fileName: string }> = [];
      phase = "encode";

      for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
        const chunk = chunks[chunkIndex]!;
        const compositeCanvas = document.createElement("canvas");
        const firstPageIndex = chunk[0];
        if (firstPageIndex === undefined) continue;
        const width = Math.max(...chunk.map((index) => pageCanvases[index]!.width));
        let totalHeight = 0;
        for (let index = 0; index < chunk.length; index += 1) {
          totalHeight += pageCanvases[chunk[index]!]!.height;
          if (index < chunk.length - 1) totalHeight += gap;
        }
        assertStudioRasterCaptureBudget(width, totalHeight, budget);
        compositeCanvas.width = width;
        compositeCanvas.height = totalHeight;
        const context = compositeCanvas.getContext("2d");
        if (!context) {
          throw new Error("스트립 합성 표면을 만들지 못해 내보내기를 중단했어요.");
        }
        if (!transparent) {
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, width, totalHeight);
        }
        let currentY = 0;
        for (const pageIndex of chunk) {
          const pageCanvas = pageCanvases[pageIndex]!;
          context.drawImage(pageCanvas, 0, currentY);
          currentY += pageCanvas.height + gap;
        }
        drawWatermarkOnCanvas(compositeCanvas, watermarkForExport);
        try {
          deliveries.push({
            blob: await canvasToBlob(
              compositeCanvas,
              exportMimeType(exportFormat),
              exportQuality(exportFormat)
            ),
            fileName: stripExportFileName(
              title,
              exportFormat,
              {
                index: chunkIndex,
                total: chunks.length,
              },
              versionContext,
            ),
          });
        } finally {
          // Encoded Blob owns the bytes now; release the large temporary raster before ZIP work.
          compositeCanvas.width = 1;
          compositeCanvas.height = 1;
        }
      }

      if (deliveries.length === 0) return;
      if (deliveries.length === 1) {
        const delivery = deliveries[0]!;
        downloadBlob(delivery.blob, delivery.fileName);
      } else {
        phase = "bundle";
        const { buildStudioDownloadBundle } = await import("../export/studio-download-bundle");
        const bundle = await buildStudioDownloadBundle({
          title,
          files: deliveries,
          generatedAt: exportedAt,
          versionContext,
          crc32ExecutionMode: "worker",
        });
        downloadBlob(bundle.blob, bundle.fileName);
      }
      setError(null);
    } catch (error) {
      const fallback = phase === "capture"
        ? "페이지 캡처를 준비하지 못했어요."
        : phase === "bundle"
          ? "분할 이미지를 ZIP 다운로드 묶음으로 만들지 못했어요."
          : "이미지 내보내기에 실패했어요.";
      setError(error instanceof Error ? error.message : fallback);
    } finally {
      setCurrentPageId(originalPageId);
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
      for (const canvas of pageCanvases) {
        canvas.width = 1;
        canvas.height = 1;
      }
    }
  }

  async function handleCapturePagesForIndices(
    indices: number[], draftScope: StudioDraftExportScope,
  ): Promise<HTMLCanvasElement[]> {
    if (!ensureSharedDocumentAvailableForExport()) return [];
    const originalSelectedId = selectedId;
    setSelectedId(null);
    const originalPageId = currentPageId;
    const originalMasterEditMode = masterEditMode;
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    const captured: HTMLCanvasElement[] = [];
    try {
      const seen = new Set<number>();
      for (const index of indices) {
        if (!Number.isInteger(index) || index < 0 || index >= pages.length) continue;
        if (seen.has(index)) continue;
        seen.add(index);
        const page = pages[index]!;
        setCurrentPageId(page.id);
        const { canvas } = await captureBakedPageAtScale(page, exportScale, draftScope);
        captured.push(canvas);
      }
    } finally {
      setCurrentPageId(originalPageId);
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
    return captured;
  }

  async function handleExportPresetSlices(
    indices: readonly number[] | null,
    options: Omit<PresetSliceExportOptions, "pages">,
    draftScope: StudioDraftExportScope,
  ): Promise<PresetExportResult> {
    if (!ensureSharedDocumentAvailableForExport()) throw new Error("공동 문서를 불러온 뒤 내보낼 수 있어요.");
    const selected = indices === null
      ? [pages.find((page) => page.id === currentPageId) ?? activePage]
      : [...new Set(indices)].map((index) => {
        const page = Number.isInteger(index) && index >= 0 ? pages[index] : undefined;
        if (!page) throw new Error("내보낼 페이지 범위가 올바르지 않아요.");
        return page;
      });
    if (selected.length === 0) throw new Error("내보낼 페이지가 없어요.");
    const originalSelectedId = selectedId;
    setSelectedId(null);
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    try {
      const { exportRasterPresetPages } = await import("./studio-raster-preset-pages");
      let currentCapture: Awaited<ReturnType<typeof capturePage>> | null = null;
      return await exportRasterPresetPages(selected, exportScale, options, {
        captureCanvas: async (page) => {
          setCurrentPageId(page.id);
          const captured = await captureBakedPageAtScale(page, exportScale, draftScope);
          return captured.canvas;
        },
        readRegion: async (page, width, height, region) => {
          if (currentCapture?.page.id !== page.id) {
            setCurrentPageId(page.id);
            currentCapture = await capturePage(page, draftScope);
          }
          currentCapture.assertCurrent();
          const { stage, page: capturedPage } = currentCapture;
          if (Math.max(1, Math.round(capturedPage.canvasH * exportScale)) !== height || Math.max(1, Math.round(studioPageCanvasWidth(capturedPage) * exportScale)) !== width) {
            throw new Error("캡처 준비 중 페이지 크기가 바뀌어 내보내기를 중단했어요.");
          }
          const raw = readStudioStageInDocumentView(stage, {
            documentWidth: studioPageCanvasWidth(capturedPage), documentHeight: capturedPage.canvasH,
            effectiveScale: exportScale, captureRegion: region,
          }, () => stage.toCanvas({ pixelRatio: 1 }));
          let baked: HTMLCanvasElement | undefined;
          try {
            baked = bakeStudioPageGradeIntoCanvas(raw, normalizePageGrade(capturedPage.grade), {
              ...region, pageWidth: width, pageHeight: height,
            });
            const context = baked.getContext("2d", { willReadFrequently: true });
            if (!context) throw new Error("대형 페이지의 타일 픽셀을 읽지 못했어요.");
            const { data } = context.getImageData(0, 0, region.width, region.height);
            return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          } finally {
            raw.width = 1; raw.height = 1;
            if (baked && baked !== raw) { baked.width = 1; baked.height = 1; }
          }
        },
      });
    } finally {
      setCurrentPageId(currentPageId);
      setMasterEditMode(masterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function handleCapturePagesForPreset(
    scope: "current" | "all", draftScope: StudioDraftExportScope,
  ): Promise<HTMLCanvasElement[]> {
    if (scope === "all" && pages.length > 1) {
      return handleCapturePagesForIndices(pages.map((_, index) => index), draftScope);
    }
    if (!ensureSharedDocumentAvailableForExport()) return [];
    const originalSelectedId = selectedId;
    setSelectedId(null);
    const originalPageId = currentPageId;
    const originalMasterEditMode = masterEditMode;
    setMasterEditMode(false);
    preserveStudioViewBeforeCapture();
    setIsExporting(true);
    const captured: HTMLCanvasElement[] = [];
    try {
      const page = pages.find((item) => item.id === currentPageId) ?? activePage;
      const { canvas } = await captureBakedPageAtScale(page, exportScale, draftScope);
      captured.push(canvas);
    } finally {
      setCurrentPageId(originalPageId);
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
    return captured;
  }

  return {
    exportCurrentPageImageAssets: (options, scope) => withStudioDraftExportScope(scope, async (draftScope) => {
      const viewScope = imageExportViewScope ?? createStudioImageExportViewScopeTracker(
        getImageExportScopeKey ?? (() => JSON.stringify([sourceWorkId, currentPageId])),
      ).capture(() => true);
      return runStudioImageLayerExport({
        title, sourceWorkId, selectedId, masterEditMode, ensureSharedDocumentAvailableForExport,
        preparePage: () => capturePage(activePage, draftScope), preserveStudioViewBeforeCapture,
        setSelectedId, setMasterEditMode, setIsExporting, viewScope,
      }, options);
    }),
    handleExportPresetSlices: (indices, options, scope) => withStudioDraftExportScope(scope, (owned) => handleExportPresetSlices(indices, options, owned)),
    handleDownload: (scope) => withStudioDraftExportScope(scope, handleDownload),
    exportCurrentPageToRasterInterchange: (format, scope) => withStudioDraftExportScope(scope, (owned) => exportCurrentPageToRasterInterchange(format, owned)),
    handleCopyToClipboard: (scope) => withStudioDraftExportScope(scope, handleCopyToClipboard),
    handleDownloadAll: (spacing, scope) => withStudioDraftExportScope(scope, (owned) => handleDownloadAll(spacing, owned)),
    handleCapturePagesForPreset: (purpose, scope) => withStudioDraftExportScope(scope, (owned) => handleCapturePagesForPreset(purpose, owned)),
    handleCapturePagesForIndices: (indices, scope) => withStudioDraftExportScope(scope, (owned) => handleCapturePagesForIndices(indices, owned)),
  };
}
