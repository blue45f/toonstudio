import type { El } from "../studio-element-model";
import type { StudioEyedropperCapture, StudioEyedropperCapturePlan, StudioEyedropperImageDataLike } from "../studio-eyedropper-capture";
import type { PageState } from "../studio-page-state";
import type { captureStudioSkiaDocumentForExport } from "../render/studio-skia-document-export";
import type { acquireStudioImageLayerSource, StudioImageLayerSourceLease } from "../export/studio-image-layer-raster";

export type StudioCanvasEyedropperCaptureResult = StudioEyedropperCapture
  | { readonly status: "unsupported" | "unavailable"; readonly reason: string };

export interface StudioCanvasEyedropperCaptureInput {
  readonly page: PageState;
  readonly masterElements: readonly El[];
  readonly frameClipElements?: readonly El[];
  readonly plan: StudioEyedropperCapturePlan;
  readonly transparent: boolean;
  readonly frameTheme: "classic" | "soft" | "vivid";
  readonly sourceWorkId?: string | null;
  readonly signal: AbortSignal;
}

interface Dependencies {
  readonly capture?: typeof captureStudioSkiaDocumentForExport;
  readonly acquire?: typeof acquireStudioImageLayerSource;
  readonly readPixels?: (canvas: HTMLCanvasElement) => StudioEyedropperImageDataLike | null;
}

function readPixels(canvas: HTMLCanvasElement): StudioEyedropperImageDataLike | null {
  return canvas.getContext("2d", { willReadFrequently: true })?.getImageData(0, 0, canvas.width, canvas.height) ?? null;
}

/** Canonical asset leases are temporary projections; durable source URIs never change in the page. */
export async function captureStudioCanvasEyedropperRegion(
  input: StudioCanvasEyedropperCaptureInput,
  dependencies: Dependencies = {},
): Promise<StudioCanvasEyedropperCaptureResult> {
  const { signal, plan } = input;
  const leases: StudioImageLayerSourceLease[] = [];
  let canvas: HTMLCanvasElement | null = null;
  try {
    if (signal.aborted) return { status: "unavailable", reason: "aborted" };
    const capture = dependencies.capture ?? (await import("../render/studio-skia-document-export")).captureStudioSkiaDocumentForExport;
    const acquire = dependencies.acquire ?? (await import("../export/studio-image-layer-raster")).acquireStudioImageLayerSource;
    async function readableElements(elements: readonly El[]): Promise<El[]> {
      const readable: El[] = [];
      for (const element of elements) {
        signal.throwIfAborted();
        if (element.type !== "image") {
          readable.push(element);
          continue;
        }
        const lease = await acquire(element, input.sourceWorkId, signal);
        leases.push(lease);
        readable.push(lease.src === element.src ? element : { ...element, src: lease.src });
      }
      return readable;
    }
    const page = { ...input.page, elements: await readableElements(input.page.elements) };
    const masterElements = await readableElements(input.masterElements);
    const result = await capture({
      page, masterElements, frameClipElements: input.frameClipElements,
      transparent: input.transparent, exportScale: 1, frameTheme: input.frameTheme,
      captureRect: { x: plan.x, y: plan.y, width: plan.width, height: plan.height }, signal,
    });
    if (result.status !== "captured") return result;
    canvas = result.canvas;
    if (signal.aborted) return { status: "unavailable", reason: "aborted" };
    if (canvas.width !== plan.width || canvas.height !== plan.height) {
      return { status: "unavailable", reason: "capture-size-mismatch" };
    }
    const imageData = (dependencies.readPixels ?? readPixels)(canvas);
    if (!imageData || imageData.width !== plan.width || imageData.height !== plan.height
      || imageData.data.length !== plan.pixelCount * 4) {
      return { status: "unavailable", reason: "pixel-read-unavailable" };
    }
    return {
      imageData, sampleX: plan.sampleX, sampleY: plan.sampleY, averageRadius: plan.averageRadius, plan,
    };
  } catch {
    return { status: "unavailable", reason: signal.aborted ? "aborted" : "capture-failed" };
  } finally {
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    for (const lease of leases) lease.release();
  }
}
