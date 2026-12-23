/** 텍스트 원고와 워드, PDF를 기존 대본 교체 경로에 전달한다. */
import { decodeWrittenText } from "../../text-import/read-written-text";

export const MAX_MANUSCRIPT_BYTES = 20 * 1024 * 1024;
// story-document-validation의 rawScript 한도와 같다. 초과분을 잘라 저장하지 않는다.
export const MAX_MANUSCRIPT_CHARACTERS = 200_000;
export const MAX_MANUSCRIPT_PDF_PAGES = 200;

export type ManuscriptImportFailure = "size" | "length" | "pages" | "empty" | "no-text" | "password" | "invalid-pdf" | "read"
  | "ocr-unavailable" | "ocr-empty" | "ocr-render" | "ocr-limit";

export interface StoryPdfScanReview {
  readonly text: string;
  readonly scannedPages: readonly number[];
  readonly unreadPages: readonly number[];
  readonly uncertainPages: readonly number[];
}

/** 이미지 인식과 결과 적용 모두 사용자가 선택한 경우에만 진행한다. */
export interface StoryPdfScanControls {
  choose(pages: readonly number[], hasText: boolean): Promise<"recognize" | "text-only">;
  progress(page: number, total: number): void;
  review(result: StoryPdfScanReview): Promise<string>;
}

export class ManuscriptImportError extends Error {
  constructor(readonly code: ManuscriptImportFailure) {
    super(`Manuscript import failed: ${code}`);
    this.name = "ManuscriptImportError";
  }
}

export function assertManuscriptImportActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("Manuscript import canceled", "AbortError");
}

export function validateManuscriptText(value: string, pdf = false): string {
  const text = value.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n").trim();
  if (!text) throw new ManuscriptImportError(pdf ? "no-text" : "empty");
  if (text.length > MAX_MANUSCRIPT_CHARACTERS) throw new ManuscriptImportError("length");
  return text;
}

function readBytes(file: File, signal: AbortSignal): Promise<ArrayBuffer> {
  assertManuscriptImportActive(signal);
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    const finish = () => signal.removeEventListener("abort", abort);
    reader.onload = () => {
      finish();
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new ManuscriptImportError("read"));
    };
    reader.onerror = () => { finish(); reject(new ManuscriptImportError("read")); };
    reader.onabort = () => { finish(); reject(new DOMException("Manuscript import canceled", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    reader.readAsArrayBuffer(file);
  });
}

export async function readStoryManuscript(file: File, signal: AbortSignal, scans?: StoryPdfScanControls): Promise<string> {
  assertManuscriptImportActive(signal);
  if (file.size > MAX_MANUSCRIPT_BYTES) throw new ManuscriptImportError("size");
  const bytes = new Uint8Array(await readBytes(file, signal));
  assertManuscriptImportActive(signal);
  if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
    const { extractStoryPdfText } = await import("./story-manuscript-pdf");
    assertManuscriptImportActive(signal);
    return extractStoryPdfText(bytes, signal, scans);
  }
  try {
    const text = await decodeWrittenText(bytes, file.name);
    assertManuscriptImportActive(signal);
    return validateManuscriptText(text);
  } catch (cause) {
    if (cause instanceof ManuscriptImportError || signal.aborted) throw cause;
    throw new ManuscriptImportError("read");
  }
}

export function manuscriptImportErrorText(cause: unknown, t: (ko: string, en: string) => string): string {
  const code = cause instanceof ManuscriptImportError ? cause.code : "read";
  switch (code) {
    case "size": return t("원고 파일은 20MB 이하로 선택해 주세요.", "Choose a manuscript file no larger than 20 MB.");
    case "length": return t("원고는 20만 자까지 가져올 수 있어요. 내용을 나누어 선택해 주세요.", "Import up to 200,000 characters at a time. Split the manuscript into smaller parts.");
    case "pages": return t("PDF는 200쪽까지 가져올 수 있어요. 필요한 장을 나누어 선택해 주세요.", "Import up to 200 PDF pages at a time. Select a smaller chapter.");
    case "empty": return t("원고 파일이 비어 있어요.", "The manuscript file is empty.");
    case "no-text": return t("PDF에 읽을 수 있는 텍스트가 없어요.", "This PDF has no readable text.");
    case "ocr-empty": return t("스캔한 쪽에서 글자를 찾지 못했어요. 선명한 가로쓰기 원고로 다시 시도해 주세요.", "No text was found on the scanned pages. Try a clear scan with horizontal text.");
    case "ocr-unavailable": return t("기기에서 글자를 인식하지 못했어요. 연결 상태와 기기 여유 공간을 확인하고 파일을 다시 선택해 주세요.", "On-device text recognition failed. Check the connection and available memory, then choose the file again.");
    case "ocr-render": return t("스캔한 쪽을 이미지로 읽지 못했어요. PDF 크기를 줄여 다시 선택해 주세요.", "A scanned page could not be rendered. Reduce the PDF size and choose it again.");
    case "ocr-limit": return t("한 쪽에 글자가 너무 많거나 이미지가 너무 커요. 쪽을 나누어 다시 시도해 주세요.", "A page is too large or has too many lines. Split the page and try again.");
    case "password": return t("암호가 설정된 PDF예요. 암호를 해제한 사본을 가져와 주세요.", "This PDF is password protected. Import an unlocked copy.");
    case "invalid-pdf": return t("PDF를 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.", "The PDF could not be read. Check that the file is not damaged.");
    default: return t("원고를 읽지 못했어요. 텍스트, 워드(.docx) 또는 텍스트가 포함된 PDF를 선택해 주세요.", "The manuscript could not be read. Choose a text file, a Word document (.docx), or a PDF containing text.");
  }
}
