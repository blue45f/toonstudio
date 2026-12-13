import { resolveStudioPsdImportErrorFromCause } from "../status-i18n/studio-producer-error-i18n-psd-import";
import { resolveStudioWillV1ImportErrorFromCause } from "../status-i18n/studio-producer-error-i18n-will-import";

/** 미리보기에서 원고로 반영하는 과정에서 생긴 오류만 처리한다. */
export function importCommitErrorMessage(cause: unknown): string {
  return resolveStudioWillV1ImportErrorFromCause(cause)
    ?? resolveStudioPsdImportErrorFromCause(cause)
    ?? (cause instanceof Error ? cause.message : "문서 가져오기를 적용하지 못했어요.");
}
