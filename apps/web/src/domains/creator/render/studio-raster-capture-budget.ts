import { STUDIO_EXPORT_MAX_CANVAS_DIM, STUDIO_EXPORT_MAX_CANVAS_PIXELS } from "../export/studio-export-package-preflight";

interface RasterDeviceHint {
  readonly userAgent?: string;
  readonly platform?: string;
  readonly maxTouchPoints?: number;
  readonly userAgentData?: { readonly mobile?: boolean };
  readonly deviceMemory?: number;
}

export interface StudioRasterCaptureBudget {
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly maxPixels: number;
}

/** A whole RGBA image plus its encoder needs bounded allocations, especially on mobile. */
export function studioRasterCaptureBudget(hint: RasterDeviceHint = typeof navigator === "undefined" ? {} : navigator): StudioRasterCaptureBudget {
  const ua = hint.userAgent ?? "";
  const mobile = hint.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/iu.test(ua)
    || (/^Mac/iu.test(hint.platform ?? "") && (hint.maxTouchPoints ?? 0) > 1);
  const memory = hint.deviceMemory;
  const lowMemory = typeof memory === "number" && Number.isFinite(memory) && memory > 0;
  const maxPixels = mobile || (lowMemory && memory <= 2) ? 16 * 1024 * 1024
    : lowMemory && memory <= 4 ? 32 * 1024 * 1024 : STUDIO_EXPORT_MAX_CANVAS_PIXELS;
  // Preserve the verified desktop Chromium 20K long-page path. Other engines and mobile use the
  // conservative existing strip limit. Neither path relaxes the independent pixel budget.
  const wideHeight = !mobile && /Chrome\/|Chromium\/|Edg\//u.test(ua);
  return { maxWidth: STUDIO_EXPORT_MAX_CANVAS_DIM,
    maxHeight: wideHeight ? STUDIO_EXPORT_MAX_CANVAS_DIM * 2 - 1 : STUDIO_EXPORT_MAX_CANVAS_DIM, maxPixels };
}

export function fitsStudioRasterCapture(width: number, height: number, budget = studioRasterCaptureBudget()): boolean {
  return Number.isSafeInteger(width) && width >= 1 && width <= budget.maxWidth
    && Number.isSafeInteger(height) && height >= 1 && height <= budget.maxHeight
    && width * height <= budget.maxPixels;
}

export function assertStudioRasterCaptureBudget(width: number, height: number, budget = studioRasterCaptureBudget()): void {
  if (!fitsStudioRasterCapture(width, height, budget)) {
    throw new Error(`이 기기에서 ${width.toLocaleString()}×${height.toLocaleString()}px을 한 이미지로 만들면 메모리 한도를 넘을 수 있어요. 이미지 크기를 낮추거나 규격 분할 내보내기를 선택해 주세요.`);
  }
}
