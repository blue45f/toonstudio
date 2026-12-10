/** 텍스트 원고와 텍스트가 포함된 PDF를 기존 대본 교체 경로에 전달한다. */
export const MAX_MANUSCRIPT_BYTES = 20 * 1024 * 1024;
// story-document-validation의 rawScript 한도와 같다. 초과분을 잘라 저장하지 않는다.
export const MAX_MANUSCRIPT_CHARACTERS = 200_000;
export const MAX_MANUSCRIPT_PDF_PAGES = 200;

export type ManuscriptImportFailure = "size" | "length" | "pages" | "empty" | "no-text" | "password" | "invalid-pdf" | "read";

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

export async function readStoryManuscript(file: File, signal: AbortSignal): Promise<string> {
  assertManuscriptImportActive(signal);
  if (file.size > MAX_MANUSCRIPT_BYTES) throw new ManuscriptImportError("size");
  const bytes = new Uint8Array(await readBytes(file, signal));
  assertManuscriptImportActive(signal);
  if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
    const { extractStoryPdfText } = await import("./story-manuscript-pdf");
    assertManuscriptImportActive(signal);
    return extractStoryPdfText(bytes, signal);
  }
  try {
    return validateManuscriptText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (cause) {
    if (cause instanceof ManuscriptImportError) throw cause;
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
    case "no-text": return t("PDF에 읽을 수 있는 텍스트가 없어요. 스캔본은 텍스트 원고로 변환한 뒤 가져와 주세요.", "This PDF has no readable text. Convert scanned pages to text before importing.");
    case "password": return t("암호가 설정된 PDF예요. 암호를 해제한 사본을 가져와 주세요.", "This PDF is password protected. Import an unlocked copy.");
    case "invalid-pdf": return t("PDF를 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.", "The PDF could not be read. Check that the file is not damaged.");
    default: return t("원고를 읽지 못했어요. UTF-8 텍스트 또는 텍스트가 포함된 PDF를 선택해 주세요.", "The manuscript could not be read. Choose UTF-8 text or a PDF containing text.");
  }
}
