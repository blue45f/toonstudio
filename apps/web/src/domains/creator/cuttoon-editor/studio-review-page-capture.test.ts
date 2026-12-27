// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import {
  STUDIO_REVIEW_CAPTURE_MAX_DIMENSION,
  STUDIO_REVIEW_CAPTURE_MAX_PIXELS,
  captureStudioPagesForReview,
  computeStudioReviewCaptureScale,
  downscaleReviewCanvasIfNeeded,
} from "./studio-review-page-capture";

import type { PageState } from "../project/page-state";

function stubCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

describe("studio review page capture scale & downscale", () => {
  it("caps review capture scale cleanly within server canonicalizer limits", () => {
    const standard = computeStudioReviewCaptureScale(720, 1_280);
    expect(standard).toBe(1);

    const long12k = computeStudioReviewCaptureScale(720, 12_000);
    expect(long12k).toBe(1);

    const long24k = computeStudioReviewCaptureScale(720, 24_000);
    expect(Math.round(24_000 * long24k)).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(Math.round(720 * long24k) * Math.round(24_000 * long24k)).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_PIXELS);

    const wideTall = computeStudioReviewCaptureScale(1_600, 12_000);
    expect(Math.round(1_600 * wideTall)).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(Math.round(12_000 * wideTall)).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(Math.round(1_600 * wideTall) * Math.round(12_000 * wideTall)).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_PIXELS);
  });

  it("downscales any oversized captured canvas into canonicalizer bounds", () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      (() => ({ drawImage })) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    );

    const withinBounds = stubCanvas(720, 12_000);
    expect(downscaleReviewCanvasIfNeeded(withinBounds)).toBe(withinBounds);

    const oversized = stubCanvas(1_440, 24_000);
    const scaled = downscaleReviewCanvasIfNeeded(oversized);
    expect(scaled).not.toBe(oversized);
    expect(scaled.width).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(scaled.height).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(scaled.width * scaled.height).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_PIXELS);
    expect(drawImage).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });

  it("passes bounded per-page review scale into orchestration instead of exportScale", async () => {
    const observedScales: number[] = [];
    const setSelectedId = vi.fn();
    const setMasterEditMode = vi.fn();
    const setIsExporting = vi.fn();
    const setCurrentPageId = vi.fn();
    const pages: PageState[] = [
      { id: "p1", bg: "#ffffff", bgGrad: null, canvasW: 720, canvasH: 12_000, elements: [] },
      { id: "p2", bg: "#ffffff", bgGrad: null, canvasW: 720, canvasH: 24_000, elements: [] },
    ];

    const result = await captureStudioPagesForReview({
      activePage: pages[0]!,
      pages,
      masterElements: [],
      currentPageId: "p1",
      selectedId: "sel-1",
      masterEditMode: true,
      exportTransparent: true,
      exportFormat: "jpg",
      effectiveScale: 1,
      pageGrade: { ...DEFAULT_PAGE_GRADE },
      webtoonTheme: "classic",
      title: "리뷰",
      sourceWorkId: null,
      exportRevision: 1,
      ensureSharedDocumentAvailableForExport: () => true,
      ensureWatermarkLoaded: async () => ({ enabled: false }) as never,
      captureReadyStageForPage: vi.fn(),
      preserveStudioViewBeforeCapture: vi.fn(),
      setExportMenuOpen: vi.fn(),
      setSelectedId,
      setMasterEditMode,
      setIsExporting,
      setError: vi.fn(),
      onCopied: vi.fn(),
      setCurrentPageId,
      loadOrchestrationRuntime: async () => ({
        createStudioRasterExportOrchestration: (input) => {
          observedScales.push(input.exportScale);
          return {
            handleCapturePagesForPreset: async () => [stubCanvas(
              Math.max(1, Math.round((input.activePage.canvasW ?? 720) * input.exportScale)),
              Math.max(1, Math.round(input.activePage.canvasH * input.exportScale)),
            )],
          } as never;
        },
      }),
    });

    expect(observedScales[0]).toBe(1);
    expect(observedScales[1]).toBeLessThan(1);
    expect(result).toHaveLength(2);
    expect(result[0]?.height).toBe(12_000);
    expect(result[1]?.height).toBeLessThanOrEqual(STUDIO_REVIEW_CAPTURE_MAX_DIMENSION);
    expect(setCurrentPageId).toHaveBeenLastCalledWith("p1");
    expect(setMasterEditMode).toHaveBeenLastCalledWith(true);
    expect(setSelectedId).toHaveBeenLastCalledWith("sel-1");
    expect(setIsExporting).toHaveBeenLastCalledWith(false);
  });
});
