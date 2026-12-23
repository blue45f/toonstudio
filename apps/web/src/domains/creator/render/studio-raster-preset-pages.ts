import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { fitsStudioRasterCapture } from "./studio-raster-capture-budget";
import {
  exportPresetSlices,
  type PresetExportPage,
  type PresetExportResult,
  type PresetSliceExportOptions,
} from "../export/studio-export-presets";
import type { StudioPresetRasterRegion } from "../export/studio-preset-tiled-raster";
import { planVipsExportRoute } from "../export/studio-vips-export";
import type { PageState } from "../project/page-state";

interface PresetPageCapture {
  captureCanvas(page: PageState): Promise<HTMLCanvasElement>;
  readRegion(page: PageState, width: number, height: number, region: StudioPresetRasterRegion): Promise<Uint8Array>;
}

/** 규격 분할을 요청한 뒤에만 페이지별 캡처 방식을 결정하고 직접 소유한 캔버스를 회수한다. */
export async function exportRasterPresetPages(
  selected: readonly PageState[],
  exportScale: number,
  options: Omit<PresetSliceExportOptions, "pages">,
  capture: PresetPageCapture,
): Promise<PresetExportResult> {
  const sources: PresetExportPage[] = [];
  const owned: HTMLCanvasElement[] = [];
  function checkCancellation() {
    if (options.signal?.aborted) {
      throw new DOMException("규격 분할 내보내기를 취소했어요.", "AbortError");
    }
  }

  try {
    for (const page of selected) {
      checkCancellation();
      const width = Math.max(1, Math.round(studioPageCanvasWidth(page) * exportScale));
      const height = Math.max(1, Math.round(page.canvasH * exportScale));
      if (width <= 16_384 && height <= 16_384 && fitsStudioRasterCapture(width, height)
        && planVipsExportRoute(width, height, options.vipsLimits).route !== "out-of-core") {
        const canvas = await capture.captureCanvas(page);
        owned.push(canvas);
        sources.push(canvas);
        continue;
      }
      sources.push({
        kind: "studio-preset-tiled-raster",
        width,
        height,
        readRegion: async (region) => {
          checkCancellation();
          return capture.readRegion(page, width, height, region);
        },
      });
    }
    return await exportPresetSlices({ ...options, pages: sources });
  } finally {
    for (const canvas of owned) {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
}
