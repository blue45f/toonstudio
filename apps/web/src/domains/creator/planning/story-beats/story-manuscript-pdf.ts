import type * as PdfJs from "pdfjs-dist";
import PdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  assertManuscriptImportActive, ManuscriptImportError, MAX_MANUSCRIPT_CHARACTERS,
  MAX_MANUSCRIPT_PDF_PAGES, validateManuscriptText, type StoryPdfScanControls, type StoryPdfScanReview,
} from "./story-manuscript-import";

let pdfjsPromise: Promise<typeof PdfJs> | undefined;
function loadPdfjs(): Promise<typeof PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = PdfWorkerUrl;
    return pdfjs;
  }).catch((cause: unknown) => { pdfjsPromise = undefined; throw cause; });
  return pdfjsPromise;
}

/** 검토 중에는 PDF 워커·이미지 버퍼를 유지하지 않는다. */
export async function extractStoryPdfText(
  bytes: Uint8Array, signal: AbortSignal, scans?: StoryPdfScanControls,
): Promise<string> {
  const result = await readPdf(bytes, signal, scans);
  assertManuscriptImportActive(signal);
  if (typeof result === "string") return result;
  if (!scans) throw new ManuscriptImportError("ocr-unavailable");
  const reviewed = await scans.review(result);
  assertManuscriptImportActive(signal);
  return validateManuscriptText(reviewed, true);
}

async function readPdf(
  bytes: Uint8Array, signal: AbortSignal, scans?: StoryPdfScanControls,
): Promise<string | StoryPdfScanReview> {
  assertManuscriptImportActive(signal);
  const pdfjs = await loadPdfjs();
  assertManuscriptImportActive(signal);
  const task = pdfjs.getDocument({ data: bytes.slice(), stopAtErrors: true, canvasMaxAreaInBytes: 16 * 1024 * 1024 });
  let destroyed: Promise<void> | undefined;
  const destroy = () => { destroyed ??= task.destroy(); return destroyed; };
  const abort = () => {
    // 취소 시 초기 파싱도 중단한다. 정리 실패는 finally에서 같은 promise로 다시 확인한다.
    void destroy().then(() => undefined, () => undefined);
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    assertManuscriptImportActive(signal);
    const document = await task.promise;
    assertManuscriptImportActive(signal);
    if (document.numPages > MAX_MANUSCRIPT_PDF_PAGES) throw new ManuscriptImportError("pages");
    const pages: string[] = [];
    const scannedPages: number[] = [];
    let length = Math.max(0, document.numPages - 1) * 2;
    for (let index = 1; index <= document.numPages; index += 1) {
      assertManuscriptImportActive(signal);
      const page = await document.getPage(index);
      try {
        assertManuscriptImportActive(signal);
        const content = await page.getTextContent();
        assertManuscriptImportActive(signal);
        const parts: string[] = [];
        const append = (text: string) => {
          length += text.length;
          if (length > MAX_MANUSCRIPT_CHARACTERS) throw new ManuscriptImportError("length");
          parts.push(text);
        };
        let previous: { end: number; baseline: number; height: number; lineEnd: boolean } | undefined;
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const x = Number(item.transform[4]); const y = Number(item.transform[5]);
          if (previous && !previous.lineEnd && item.str && !/^\s/u.test(item.str)) {
            if (Math.abs(y - previous.baseline) > Math.max(1, previous.height / 2)) append("\n");
            else if (x - previous.end > 0.5) append(" ");
          }
          append(item.str);
          if (item.hasEOL) append("\n");
          previous = { end: x + item.width, baseline: y, height: item.height, lineEnd: item.hasEOL };
        }
        const text = parts.join("");
        if (!text.trim()) scannedPages.push(index);
        pages.push(text);
      } finally { page.cleanup(); }
    }
    if (!scans || !scannedPages.length) return validateManuscriptText(pages.join("\n\n"), true);
    const choice = await scans.choose(scannedPages, scannedPages.length < pages.length);
    assertManuscriptImportActive(signal);
    if (choice === "text-only") return validateManuscriptText(pages.join("\n\n"), true);
    const { readScannedPage } = await import("./story-pdf-scan").catch(() => {
      throw new ManuscriptImportError("ocr-unavailable");
    });
    const unreadPages: number[] = [];
    const uncertainPages: number[] = [];
    for (const index of scannedPages) {
      assertManuscriptImportActive(signal);
      scans.progress(index, document.numPages);
      const page = await document.getPage(index);
      try {
        const result = await readScannedPage(page, signal);
        assertManuscriptImportActive(signal);
        if (!result.text) unreadPages.push(index);
        else if (result.uncertain) uncertainPages.push(index);
        length += result.text.length - pages[index - 1].length;
        if (length > MAX_MANUSCRIPT_CHARACTERS) throw new ManuscriptImportError("length");
        pages[index - 1] = result.text;
      } finally { page.cleanup(); }
    }
    const text = pages.join("\n\n");
    if (!text.trim()) throw new ManuscriptImportError("ocr-empty");
    return { text: validateManuscriptText(text, true), scannedPages, unreadPages, uncertainPages };
  } catch (cause) {
    assertManuscriptImportActive(signal);
    if (cause instanceof ManuscriptImportError) throw cause;
    if (cause instanceof Error && cause.name === "PasswordException") throw new ManuscriptImportError("password");
    throw new ManuscriptImportError("invalid-pdf");
  } finally {
    signal.removeEventListener("abort", abort);
    await destroy();
  }
}
