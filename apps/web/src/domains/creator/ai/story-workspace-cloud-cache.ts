import { assertStoryWorkspaceBudget, storyServerWorkspaceId, storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "./story-workspace-document";

export interface StoryServerCache { readonly key: string; readonly raw: string }

/** 기존 작품 전용 초안이 바뀌면 덮어쓰지 않는다. 서버 저장 성공과 로컬 복사 성공은 별개다. */
export function preserveStoryServerCache(
  document: StoryWorkspaceDocument,
  previous: StoryServerCache | null,
  storage: Pick<Storage, "getItem" | "setItem">,
): StoryServerCache {
  const binding = document.cloudBinding;
  if (!binding) throw new Error("서버 저장 연결을 확인하지 못했습니다.");
  const key = storyWorkspaceStorageKey(storyServerWorkspaceId(binding.actorId, binding.workId));
  if (!key) throw new Error("서버 작품의 로컬 저장 위치를 확인하지 못했습니다.");
  assertStoryWorkspaceBudget(document);
  const expected = previous?.key === key ? previous.raw : null;
  if (storage.getItem(key) !== expected) throw new Error("작품 전용 로컬 초안이 이미 있거나 다른 탭에서 바뀌어 덮어쓰지 않았습니다. 현재 대화와 버전을 백업한 뒤 이동해 주세요.");
  const raw = JSON.stringify(document);
  storage.setItem(key, raw);
  return { key, raw };
}
