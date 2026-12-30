import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";

const ko = {
  "studio.producerError.clip.pageUnreadable": "그림 파일을 읽지 못했어요. CLIP STUDIO PAINT에서 저장한 원본 .clip 파일을 다시 골라 주세요.",
  "studio.producerError.clip.workUnreadable": "작품 파일을 읽지 못했어요. 같은 폴더에서 원본 .cmc 파일과 각 페이지의 .clip 파일을 함께 골라 주세요.",
  "studio.producerError.clip.workSelection": "같은 폴더에서 작품 파일(.cmc) 하나와 각 페이지의 .clip 파일을 함께 골라 주세요.",
  "studio.producerError.clip.brushUnreadable": "브러시를 불러오지 못했어요. CLIP STUDIO PAINT에서 내보낸 브러시(.sut)나 브러시 묶음(.sutg)을 골라 주세요.",
};

registerI18nLocaleEntries("ko", ko);
registerI18nLocaleEntries("en", {
  "studio.producerError.clip.pageUnreadable": "Couldn’t read this drawing. Choose the original .clip file saved in CLIP STUDIO PAINT.",
  "studio.producerError.clip.workUnreadable": "Couldn’t read this project. Choose the original .cmc project file and its .clip pages from the same folder.",
  "studio.producerError.clip.workSelection": "Choose one .cmc project file and its .clip pages from the same folder.",
  "studio.producerError.clip.brushUnreadable": "Couldn’t import this brush. Choose a brush (.sut) or brush group (.sutg) exported from CLIP STUDIO PAINT.",
} satisfies Record<keyof typeof ko, string>);

function clipMessage(key: keyof typeof ko): string {
  return resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, ko[key]);
}

/** 오류 표시를 위해 문서 판독기나 브러시 변환기를 불러오지 않는다. */
function isClipError(value: unknown, name: string): value is { code: string; cause?: unknown } {
  return value !== null && typeof value === "object"
    && "name" in value && value.name === name
    && "code" in value && typeof value.code === "string";
}

export function resolveStudioClipImportErrorFromCause(cause: unknown, extension?: string): string | null {
  if (extension !== ".clip" && extension !== ".cmc") return null;
  if (!isClipError(cause, "StudioClipImportError")) return null;
  if (extension === ".cmc" && cause.code === "invalid-file") {
    return clipMessage("studio.producerError.clip.workSelection");
  }
  // 파일 접근, 용량 한도, 취소, 요소 변환 실패는 형식 오류로 보지 않는다.
  if (cause.code !== "decode" || !isClipError(cause.cause, "ClipDocumentError")) return null;
  if (cause.cause.code !== "container-invalid" && cause.cause.code !== "database-invalid") return null;
  return clipMessage(extension === ".cmc"
    ? "studio.producerError.clip.workUnreadable"
    : "studio.producerError.clip.pageUnreadable");
}

export function resolveStudioClipBrushFileError(): string {
  return clipMessage("studio.producerError.clip.brushUnreadable");
}
