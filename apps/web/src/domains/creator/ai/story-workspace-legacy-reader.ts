import { storyWorkspaceStorageKey } from "./story-workspace-document";

/** 사용자가 이전 데이터 불러오기를 선택한 때만 호출한다. 원본 쓰기·삭제·자동 이관은 하지 않는다. */
export function readLegacyStoryWorkspace(workspaceId: string): string | null {
  const key = storyWorkspaceStorageKey(workspaceId);
  if (!key || typeof window === "undefined") return null;
  return window.localStorage.getItem(key);
}
