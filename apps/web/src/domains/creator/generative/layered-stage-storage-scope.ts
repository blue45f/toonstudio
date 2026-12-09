export function workbenchStorageKey(actorId: string | null, documentId = "local-layered-document"): string {
  return JSON.stringify(["scoped-document", actorId, documentId]);
}

export class WorkbenchStorageConflictError extends Error {
  constructor() {
    super("다른 탭에서 원고가 바뀌어 자동 저장을 멈췄어요. 이 원고를 PSD로 보관한 뒤 새로고침해 주세요.");
    this.name = "WorkbenchStorageConflictError";
  }
}
