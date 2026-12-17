import {
  isStudioLocalDatabaseOwnershipBusyError,
  studioLocalDatabaseOwnershipBusyUserMessage,
} from "../workspace/local-database-ownership";

/** 원고·문체 기기 저장 실패를 사용자 안내 문구로 감싼 오류. 내부 오류 텍스트를 그대로 노출하지 않는다. */
export class ScenarioStorageUserError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ScenarioStorageUserError";
  }
}

export type ScenarioStorageContent = "draft" | "tone";

const OWNERSHIP_BUSY_HINTS: Record<ScenarioStorageContent, string> = {
  draft:
    "다른 Studio 탭이 기기 저장소를 사용 중이라 이 화면의 편집은 세션에만 유지돼요. 서버 저장 또는 원고 JSON 다운로드로 보관하고, 다른 탭을 닫은 뒤 기기 저장을 다시 확인해 주세요.",
  tone: "다른 Studio 탭이 기기 저장소를 사용 중이라 문체를 보관하지 못했어요. .ton 원본 파일을 유지하고, 다른 탭을 닫은 뒤 문체를 다시 불러와 주세요.",
};

const GENERIC_FALLBACKS: Record<ScenarioStorageContent, string> = {
  draft: "기기 저장에 실패했어요. 원고 JSON 다운로드로 보관하고 잠시 뒤 다시 확인해 주세요.",
  tone: "문체를 기기에 보관하지 못했어요. .ton 원본 파일을 유지하고 잠시 뒤 다시 불러와 주세요.",
};

/**
 * 기기 저장 실패 원인을 사용자 안내 문구로 바꾼다. 이미 사용자 문구로 감싼 오류는 그 문구를,
 * 소유권 경합이면 다른 탭을 닫으라는 안내를, 그 외에는 fallback(없으면 일반 안내)을 돌려준다.
 * Worker·SQLite·OPFS 같은 내부 오류 텍스트는 절대 그대로 노출하지 않는다.
 */
export function scenarioStorageFailureMessage(
  cause: unknown,
  content: ScenarioStorageContent,
  fallback?: string,
): string {
  if (cause instanceof ScenarioStorageUserError) return cause.message;
  const busy = studioLocalDatabaseOwnershipBusyUserMessage(cause, OWNERSHIP_BUSY_HINTS[content]);
  if (busy) return busy;
  return fallback ?? GENERIC_FALLBACKS[content];
}

/** 소유권 경합 오류만 다시 던진다. 그 외 실패는 호출자가 false로 처리한다. */
export function rethrowScenarioStorageOwnershipBusyError(cause: unknown): void {
  if (isStudioLocalDatabaseOwnershipBusyError(cause)) throw cause;
}
