import { storyWorkspaceStorageKey } from "./story-workspace-document";

/** 사용자가 이전 데이터 불러오기를 선택한 때만 호출한다. 원본 쓰기·삭제·자동 이관은 하지 않는다. */
export function readLegacyStoryWorkspace(workspaceId: string): string | null {
  const key = storyWorkspaceStorageKey(workspaceId);
  return key ? readLegacyStoryWorkspaceKey(key) : null;
}

/** 저장 영수증의 검증된 키를 사용한다. 원문을 삭제하거나 변경하지 않는다. */
export function readLegacyStoryWorkspaceKey(key: string): string | null {
  if (!key.startsWith("toonstudio:story-workspace:") || key.length > 8192 || key.includes("\u0000")) throw new Error("이전 스토리의 저장 범위가 올바르지 않습니다.");
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(key);
}
