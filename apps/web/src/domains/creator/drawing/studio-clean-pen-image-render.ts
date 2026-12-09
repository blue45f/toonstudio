import type { El } from "../studio-element-model";
import { acquireStudioImageLayerSource } from "../export/studio-image-layer-source";
import {
  loadPixelEditImage, assertStudioCanvasDecodedImageSize, studioCanvasDecodedPixelLimit,
} from "../canvas/studio-canvas-image-io";
import type { captureStudioSkiaDocumentForExport } from "../render/studio-skia-document-export";
import { canvasToBlob } from "../export/studio-export";
import {
  studioCleanPenImagePage,
  type StudioCleanPenImageSource,
  type StudioCleanPenImageStroke,
} from "./studio-clean-pen-image-strokes";

export class StudioCleanPenImageRenderError extends Error {
  constructor(readonly reason: string) {
    super("Clean pen preview is unavailable.");
    this.name = "StudioCleanPenImageRenderError";
  }
}

interface Dependencies {
  readonly acquire?: typeof acquireStudioImageLayerSource;
  readonly decode?: typeof loadPixelEditImage;
  readonly capture?: typeof captureStudioSkiaDocumentForExport;
  readonly encode?: typeof canvasToBlob;
  readonly readDataUrl?: (blob: Blob, signal: AbortSignal) => Promise<string>;
}

function readPngDataUrl(blob: Blob, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const release = () => {
      signal.removeEventListener("abort", abort);
      reader.onload = null; reader.onerror = null; reader.onabort = null;
    };
    const abort = () => {
      reader.abort(); release(); reject(new DOMException("Aborted", "AbortError"));
    };
    reader.onload = () => {
      const result = reader.result; release();
      if (typeof result !== "string" || !result.startsWith("data:image/png;base64,")) {
        reject(new StudioCleanPenImageRenderError("png-encoding-failed"));
      } else resolve(result);
    };
    reader.onerror = () => { release(); reject(new StudioCleanPenImageRenderError("png-encoding-failed")); };
    reader.onabort = () => { release(); reject(new DOMException("Aborted", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    try { reader.readAsDataURL(blob); } catch (error) { release(); reject(error); }
  });
}

export async function renderStudioCleanPenImage(
  source: StudioCleanPenImageSource,
  strokes: readonly StudioCleanPenImageStroke[],
  signal: AbortSignal,
  dependencies: Dependencies = {},
): Promise<string> {
  signal.throwIfAborted();
  const capture = dependencies.capture ?? (await import("../render/studio-skia-document-export")).captureStudioSkiaDocumentForExport;
  const encode = dependencies.encode ?? canvasToBlob;
  const result = await capture({
    page: studioCleanPenImagePage(source, strokes, crypto.randomUUID()), documentWidth: source.width,
    exportScale: 1, transparent: true, signal,
  });
  if (result.status !== "captured") {
    throw new StudioCleanPenImageRenderError(result.reason === "document-export-backing-budget" ? "native-size-limit" : result.reason);
  }
  try {
    signal.throwIfAborted();
    if (result.canvas.width !== source.width || result.canvas.height !== source.height) {
      throw new StudioCleanPenImageRenderError("native-size-mismatch");
    }
    const blob = await encode(result.canvas, "image/png");
    signal.throwIfAborted();
    return await (dependencies.readDataUrl ?? readPngDataUrl)(blob, signal);
  } finally {
    result.canvas.width = 1; result.canvas.height = 1;
  }
}

/** 현재 원본을 한 번 고정한다. 이후 미리보기는 같은 PNG 픽셀을 쓰며 work asset 임대는 즉시 해제한다. */
export async function prepareStudioCleanPenImage(
  layer: Extract<El, { type: "image" }>,
  sourceWorkId: string | null | undefined,
  signal: AbortSignal,
  dependencies: Dependencies = {},
): Promise<StudioCleanPenImageSource> {
  signal.throwIfAborted();
  const acquire = dependencies.acquire ?? acquireStudioImageLayerSource;
  const decode = dependencies.decode ?? loadPixelEditImage;
  const lease = await acquire(layer, sourceWorkId, signal);
  try {
    const image = await decode(lease.src, signal);
    signal.throwIfAborted();
    const width = image.naturalWidth; const height = image.naturalHeight;
    try { assertStudioCanvasDecodedImageSize(width, height, studioCanvasDecodedPixelLimit()); }
    catch { throw new StudioCleanPenImageRenderError("native-size-limit"); }
    const source = { src: lease.src, width, height };
    const src = await renderStudioCleanPenImage(source, [], signal, dependencies);
    signal.throwIfAborted();
    return { src, width, height };
  } finally {
    lease.release();
  }
}
