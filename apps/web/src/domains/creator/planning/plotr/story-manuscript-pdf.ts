import type * as PdfJs from "pdfjs-dist";
import PdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  assertManuscriptImportActive, ManuscriptImportError, MAX_MANUSCRIPT_CHARACTERS,
  MAX_MANUSCRIPT_PDF_PAGES, validateManuscriptText,
} from "./story-manuscript-import";

let pdfjsPromise: Promise<typeof PdfJs> | undefined;
function loadPdfjs(): Promise<typeof PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = PdfWorkerUrl;
    return pdfjs;
  }).catch((cause: unknown) => { pdfjsPromise = undefined; throw cause; });
  return pdfjsPromise;
}

/** PDF.js의 읽기 순서·줄 끝·문자 간격을 유지한다. 이미지 OCR은 수행하지 않는다. */
export async function extractStoryPdfText(bytes: Uint8Array, signal: AbortSignal): Promise<string> {
  assertManuscriptImportActive(signal);
  const pdfjs = await loadPdfjs();
  assertManuscriptImportActive(signal);
  const task = pdfjs.getDocument({ data: bytes.slice(), stopAtErrors: true });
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
    const parts: string[] = [];
    let length = 0;
    const append = (text: string) => {
      length += text.length;
      if (length > MAX_MANUSCRIPT_CHARACTERS) throw new ManuscriptImportError("length");
      parts.push(text);
    };
    for (let index = 1; index <= document.numPages; index += 1) {
      assertManuscriptImportActive(signal);
      const page = await document.getPage(index);
      try {
        const content = await page.getTextContent();
        assertManuscriptImportActive(signal);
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
        if (index < document.numPages) append("\n\n");
      } finally { page.cleanup(); }
    }
    return validateManuscriptText(parts.join(""), true);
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
