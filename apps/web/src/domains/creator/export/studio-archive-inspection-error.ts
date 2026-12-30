import { resolveStudioCbzErrorFromCause } from "../status-i18n/studio-producer-error-i18n-interchange-cbz";
import { resolveStudioClipImportErrorFromCause } from "../status-i18n/studio-producer-error-i18n-interchange-clip";
import { resolveStudioOpenRasterErrorFromCause } from "../status-i18n/studio-producer-error-i18n-interchange-ora";
import { resolveStudioWillV1ImportErrorFromCause } from "../status-i18n/studio-producer-error-i18n-will-import";

/** 보관 파일 검사에 실패한 경우에만 형식별 진단 코드를 해석한다. */
export function archiveInspectionErrorMessage(cause: unknown, extension?: string): string {
  return resolveStudioCbzErrorFromCause(cause)
    ?? resolveStudioClipImportErrorFromCause(cause, extension)
    ?? resolveStudioOpenRasterErrorFromCause(cause)
    ?? resolveStudioWillV1ImportErrorFromCause(cause)
    ?? (cause instanceof Error ? cause.message : "문서 파일을 안전하게 검사하지 못했어요.");
}
