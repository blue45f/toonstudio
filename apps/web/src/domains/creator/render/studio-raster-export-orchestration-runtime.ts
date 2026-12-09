import { runStudioImageLayerExport } from "../export/studio-image-layer-export-runtime";
import type { StudioImageLayerExportOptions, StudioImageLayerExportResult } from "../export/studio-image-layer-export-contract";
import { readStudioStageInDocumentView } from "../canvas/studio-stage-document-view";
import { BrushStudioV6LegacyPigmentMigrationRequiredError, hasVisibleLegacyMixboxStrokes } from "../brush-lab/brush-studio-v6-legacy-pigment";
import { CANVAS_W } from "../studio-assets";
import { beginStudioCaptureDiagnostics, type StudioCaptureDiagnostics } from "./studio-capture-diagnostics";
import { confirmStudioDestructiveAction } from "../studio-destructive-action-preview";
import {
  studioExportSplitChoiceRequest,
  studioExportSplitRequiredRequest,
} from "../studio-destructive-command-catalog";
import {
  drawVignette,
  isDefaultPageGrade,
  normalizePageGrade,
  pageGradeToCssFilter,
  type PageGrade,
} from "../studio-page-grade";

import type { ExportFormat } from "../export/studio-export";
import type { PresetExportResult, PresetSliceExportOptions, PresetExportPage } from "../export/studio-export-presets";
import type { StudioPresetRasterRegion, StudioPresetTiledRasterSource } from "../export/studio-preset-tiled-raster";
import type { El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";
import type {
  StudioRasterEncoded,
  StudioRasterInterchangeFormat,
} from "./studio-raster-interchange";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";
import type { WatermarkSettings } from "../studio-watermark";
import { formatNumber } from "@toonstudio/core/format";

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

/** Capture at the requested output scale so the current viewport zoom cannot drop a pixel. */
export function captureStudioRasterAtExportScale(
  stage: StudioExportStageLike,
  effectiveScale: number,
  exportScale: number,
): HTMLCanvasElement {
  return readStudioStageInDocumentView(stage, {
    // captureReadyStageForPage has already restored the full document. Authored page dimensions
    // are integers; undo only the display scale here, including its floating-point roundoff.
    documentWidth: Math.round(stage.width() / effectiveScale),
    documentHeight: Math.round(stage.height() / effectiveScale),
    effectiveScale: exportScale,
  }, () => stage.toCanvas({ pixelRatio: 1 }));
}

export interface StudioRasterExportOrchestrationInput {
  readonly activePage: PageState;
  readonly pages: readonly PageState[];
  readonly masterElements?: readonly El[];
  readonly getMasterElements?: () => readonly El[];
  readonly getDocumentGeneration?: () => number;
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
  readonly title: string;
  readonly sourceWorkId?: string | null;
  readonly exportRevision?: number | null;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
  readonly ensureWatermarkLoaded: () => Promise<WatermarkSettings>;
  readonly drawWatermarkOnCanvas: (
    canvas: HTMLCanvasElement,
    settings: WatermarkSettings,
  ) => void;
  readonly captureReadyStageForPage: (page: PageState, onReady?: (page: PageState) => void) => Promise<StudioExportStageLike>;
  readonly preserveStudioViewBeforeCapture: () => void;
  readonly setExportMenuOpen: (open: boolean) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setMasterEditMode: (active: boolean) => void;
  readonly setIsExporting: (exporting: boolean) => void;
  readonly setError: (message: string | null) => void;
  readonly setCurrentPageId: (pageId: string) => void;
}

export interface StudioRasterExportOrchestration {
  readonly exportCurrentPageImageAssets: (options: StudioImageLayerExportOptions) => Promise<StudioImageLayerExportResult>;
  readonly handleExportPresetSlices: (
    indices: readonly number[] | null,
    options: Omit<PresetSliceExportOptions, "pages">,
  ) => Promise<PresetExportResult>;
  readonly handleDownload: () => Promise<void>;
  readonly exportCurrentPageToRasterInterchange: (
    format: StudioRasterInterchangeFormat
  ) => Promise<StudioRasterEncoded>;
  readonly handleCopyToClipboard: () => Promise<void>;
  readonly handleDownloadAll: (spacing?: number) => Promise<void>;
  readonly handleCapturePagesForPreset: (
    scope: "current" | "all"
  ) => Promise<HTMLCanvasElement[]>;
  readonly handleCapturePagesForIndices: (
    indices: number[]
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
  getDocumentGeneration,
  captureSkiaDocumentForExport,
  currentPageId,
  selectedId,
  masterEditMode,
  exportTransparent,
  exportFormat,
  exportScale,
  effectiveScale,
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
  setCurrentPageId,
}: StudioRasterExportOrchestrationInput): StudioRasterExportOrchestration {
  const restoreSelectedIdIfNeeded = (previousSelectedId: string | null | undefined) => {
    if (previousSelectedId !== undefined && previousSelectedId !== null) {
      setSelectedId(previousSelectedId);
    }
  };
  async function capturePage(page: PageState) {
    const master = getMasterElements?.() ?? masterElements;
    if (hasVisibleLegacyMixboxStrokes([...(page.hideMaster ? [] : master), ...page.elements], page.groups ?? [])) throw new BrushStudioV6LegacyPigmentMigrationRequiredError();
    let capturedPage = page;
    const stage = await captureReadyStageForPage(page, (readyPage) => { capturedPage = readyPage; });
    const generation = getDocumentGeneration?.();
    const assertCurrent = () => {
      if ((getMasterElements && getMasterElements() !== master) || (getDocumentGeneration && getDocumentGeneration() !== generation)) throw new Error("캡처 중 마스터 또는 원고가 바뀌어 내보내기를 중단했어요.");
    };
    assertCurrent();
    if (hasVisibleLegacyMixboxStrokes([...(capturedPage.hideMaster ? [] : master), ...capturedPage.elements], capturedPage.groups ?? [])) throw new BrushStudioV6LegacyPigmentMigrationRequiredError();
    return { stage, page: capturedPage, master, assertCurrent };
  }

  async function captureRawPageAtScale(
    page: PageState,
    scale: number,
    transparent: boolean,
    diagnostics: StudioCaptureDiagnostics | undefined = import.meta.env.DEV ? beginStudioCaptureDiagnostics("raster-export") : undefined,
  ): Promise<{ canvas: HTMLCanvasElement; page: PageState }> {
    if (import.meta.env.DEV) diagnostics?.mark("readiness-wait");
    try {
      const captured = await capturePage(page);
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
    transparent = false,
    diagnostics?: StudioCaptureDiagnostics,
  ): Promise<{ canvas: HTMLCanvasElement; page: PageState }> {
    const captured = await captureRawPageAtScale(page, scale, transparent, diagnostics);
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

  async function handleDownload() {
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
    format: StudioRasterInterchangeFormat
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

  async function handleCopyToClipboard() {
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
      const { canvas } = await captureBakedPageAtScale(activePage, exportScale);
      drawWatermarkOnCanvas(canvas, watermarkForExport);
      const { copyCanvasToClipboard } = await import("../export/studio-export");
      await copyCanvasToClipboard(canvas);
      setError(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "클립보드 복사에 실패했어요.");
    } finally {
      setMasterEditMode(originalMasterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function handleDownloadAll(spacing = 24) {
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
        // 취소가 "저장 안 함"이 아니라 "배율을 낮춰 한 파일로 저장"이다. 두 결과를 버튼
        // 라벨로 드러내야 사용자가 무엇을 고르는지 안다(네이티브 confirm 은 못 하던 일).
        split = await confirmStudioDestructiveAction(
          studioExportSplitChoiceRequest({
            scale,
            maxCanvasDimLabel: formatNumber(MAX_CANVAS_DIM),
            partCount: plannedParts,
            fittingScale,
          })
        );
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
      try {
        for (const page of pages) {
          setCurrentPageId(page.id);
          const { canvas } = await captureBakedPageAtScale(page, scale, transparent);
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
            spacing * scale,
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
        const width = pageCanvases[firstPageIndex]!.width;
        let totalHeight = 0;
        for (let index = 0; index < chunk.length; index += 1) {
          totalHeight += pageCanvases[chunk[index]!]!.height;
          if (index < chunk.length - 1) totalHeight += spacing * scale;
        }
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
          currentY += pageCanvas.height + spacing * scale;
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
    indices: number[]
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
        const { canvas } = await captureBakedPageAtScale(page, exportScale);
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
    const owned: HTMLCanvasElement[] = [];
    try {
      const [{ exportPresetSlices }, { planVipsExportRoute }] = await Promise.all([
        import("../export/studio-export-presets"), import("../export/studio-vips-export"),
      ]);
      let currentCapture: Awaited<ReturnType<typeof capturePage>> | null = null;
      const sources: PresetExportPage[] = [];
      for (const page of selected) {
        if (options.signal?.aborted) {
          throw new DOMException("규격 분할 내보내기를 취소했어요.", "AbortError");
        }
        const width = Math.round(CANVAS_W * exportScale);
        const height = Math.round(page.canvasH * exportScale);
        if (width <= 16_384 && height <= 16_384
          && planVipsExportRoute(width, height, options.vipsLimits).route !== "out-of-core") {
          setCurrentPageId(page.id);
          const captured = await captureBakedPageAtScale(page, exportScale);
          owned.push(captured.canvas);
          sources.push(captured.canvas);
          continue;
        }
        const source: StudioPresetTiledRasterSource = {
          kind: "studio-preset-tiled-raster", width, height,
          readRegion: async (region) => {
            if (options.signal?.aborted) {
              throw new DOMException("규격 분할 내보내기를 취소했어요.", "AbortError");
            }
            if (currentCapture?.page.id !== page.id) {
              setCurrentPageId(page.id);
              currentCapture = await capturePage(page);
            }
            currentCapture.assertCurrent();
            const { stage, page: capturedPage } = currentCapture;
            if (Math.round(capturedPage.canvasH * exportScale) !== height) {
              throw new Error("캡처 준비 중 페이지 크기가 바뀌어 내보내기를 중단했어요.");
            }
            const raw = readStudioStageInDocumentView(stage, {
              documentWidth: CANVAS_W, documentHeight: capturedPage.canvasH,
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
        };
        sources.push(source);
      }
      return await exportPresetSlices({ ...options, pages: sources });
    } finally {
      for (const canvas of owned) { canvas.width = 1; canvas.height = 1; }
      setCurrentPageId(currentPageId);
      setMasterEditMode(masterEditMode);
      restoreSelectedIdIfNeeded(originalSelectedId);
      setIsExporting(false);
    }
  }

  async function handleCapturePagesForPreset(
    scope: "current" | "all"
  ): Promise<HTMLCanvasElement[]> {
    if (scope === "all" && pages.length > 1) {
      return handleCapturePagesForIndices(pages.map((_, index) => index));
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
      const { canvas } = await captureBakedPageAtScale(page, exportScale);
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
    exportCurrentPageImageAssets: (options) => runStudioImageLayerExport({
      title, sourceWorkId, selectedId, masterEditMode, ensureSharedDocumentAvailableForExport,
      preparePage: () => capturePage(activePage), preserveStudioViewBeforeCapture,
      setSelectedId, setMasterEditMode, setIsExporting,
    }, options),
    handleExportPresetSlices,
    handleDownload,
    exportCurrentPageToRasterInterchange,
    handleCopyToClipboard,
    handleDownloadAll,
    handleCapturePagesForPreset,
    handleCapturePagesForIndices,
  };
}
