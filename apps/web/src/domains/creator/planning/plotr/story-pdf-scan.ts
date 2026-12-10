import type { PDFPageProxy } from "pdfjs-dist";
import { readStudioComicOcrImage } from "../../onnx-comic-ocr/studio-comic-ocr-runtime";
import { isStudioComicOcrError, STUDIO_COMIC_OCR_LIMITS } from "../../onnx-comic-ocr/studio-comic-ocr-types";
import { assertManuscriptImportActive, ManuscriptImportError } from "./story-manuscript-import";

// 한 번에 한 쪽만 그리며 PDF의 포인트 크기와 무관하게 캔버스 면적·긴 변을 제한한다.
const MAX_EDGE = 2_048;
const MAX_PIXELS = 2_500_000;

async function renderPage(page: PDFPageProxy, signal: AbortSignal): Promise<Blob> {
  assertManuscriptImportActive(signal);
  const { width, height } = page.getViewport({ scale: 1 });
  if (!Number.isFinite(width * height) || width <= 0 || height <= 0) throw new ManuscriptImportError("ocr-render");
  const scale = Math.min(2, MAX_EDGE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  try {
    if (!canvas.width || !canvas.height || canvas.width > MAX_EDGE || canvas.height > MAX_EDGE
      || canvas.width * canvas.height > MAX_PIXELS) throw new ManuscriptImportError("ocr-render");
    const task = page.render({ canvas, viewport, background: "#ffffff" });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try { await task.promise; }
    finally { signal.removeEventListener("abort", cancel); }
    assertManuscriptImportActive(signal);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    assertManuscriptImportActive(signal);
    if (!blob || !blob.size) throw new ManuscriptImportError("ocr-render");
    return blob;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 기기에서 생성한 일회용 이미지 주소만 기존 대사 인식기에 전달한다. */
export async function readScannedPage(page: PDFPageProxy, signal: AbortSignal) {
  const blob = await renderPage(page, signal).catch(() => {
    assertManuscriptImportActive(signal);
    throw new ManuscriptImportError("ocr-render");
  });
  assertManuscriptImportActive(signal);
  let source: string | undefined;
  try {
    source = URL.createObjectURL(blob);
    const result = await readStudioComicOcrImage(source, { signal });
    assertManuscriptImportActive(signal);
    const text = result.blocks.map((block) => block.text.trim()).filter(Boolean).join("\n");
    const uncertain = result.skippedVertical > 0 || result.skippedEmpty > 0
      || result.blocks.some((block) => block.confidence < STUDIO_COMIC_OCR_LIMITS.lowConfidence);
    return { text, uncertain };
  } catch (cause) {
    assertManuscriptImportActive(signal);
    if (isStudioComicOcrError(cause)) {
      if (cause.code === "noText") return { text: "", uncertain: true };
      if (cause.code === "tooLong" || cause.code === "tooLargeRead") throw new ManuscriptImportError("ocr-limit");
    }
    throw new ManuscriptImportError("ocr-unavailable");
  } finally {
    if (source) URL.revokeObjectURL(source);
  }
}
