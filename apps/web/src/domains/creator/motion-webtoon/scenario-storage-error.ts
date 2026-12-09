import { studioLocalDatabaseOwnershipBusyUserMessage } from "../studio-local-database-ownership";

/** 제품에서 직접 작성한 안내만 오류 원문으로 노출한다. Worker/SQLite 오류는 요약한다. */
export class ScenarioStorageUserError extends Error {
  constructor(message: string) { super(message); this.name = "ScenarioStorageUserError"; }
}
export function scenarioStorageFailureMessage(cause: unknown, content: "draft" | "tone"): string {
  const busy = studioLocalDatabaseOwnershipBusyUserMessage(cause, content === "draft"
    ? "다른 Studio 탭이 기기 저장소를 사용 중이라 이 화면의 편집은 세션에만 유지돼요. 서버 저장 또는 원고 JSON 다운로드로 보관하고, 다른 탭을 닫은 뒤 기기 저장을 다시 확인해 주세요."
    : "다른 Studio 탭이 기기 저장소를 사용 중이라 문체를 보관하지 못했어요. .ton 원본 파일을 유지하고, 다른 탭을 닫은 뒤 문체를 다시 불러와 주세요.");
  if (busy) return busy;
  if (cause instanceof ScenarioStorageUserError) return cause.message;
  return content === "draft"
    ? "기기 원고를 저장하거나 읽지 못했어요. 현재 편집과 기존 자료는 유지했어요. 서버 저장 또는 JSON 다운로드로 보관한 뒤 기기 저장을 다시 확인해 주세요."
    : "기기 문체를 저장하거나 읽지 못했어요. 기존 문체와 .ton 원본 파일을 보관한 뒤 다시 시도해 주세요.";
}
