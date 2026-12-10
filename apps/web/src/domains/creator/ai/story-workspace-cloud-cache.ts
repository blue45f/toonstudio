import { assertStoryWorkspaceBudget, storyServerWorkspaceId, storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "./story-workspace-document";
import { awaitClosingStoryWrite } from "./story-workspace-close";
import { storyWorkspaceStorage, type StoryStorageReceipt } from "./story-workspace-storage";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";

export interface StoryServerCache { readonly key: string; readonly receipt: StoryStorageReceipt }
export interface StoryServerCacheHolder { current: StoryServerCache | null }
export interface StoryServerCacheDependencies {
  readonly storage?: Pick<typeof storyWorkspaceStorage, "read" | "save">;
  readonly waitClosing?: typeof awaitClosingStoryWrite;
}
type Guard = () => boolean;
const activeCopies = new WeakMap<StoryServerCacheHolder, Guard>();

function assertCurrent(current: Guard): void {
  if (!current()) throw new DOMException("계정·문서 또는 현재 편집이 바뀌어 작품 전용 기록의 복사를 중단했습니다.", "AbortError");
}

/** 기존 작품 전용 초안이 바뀌면 덮어쓰지 않는다. 서버 저장 성공과 로컬 복사 성공은 별개다. */
export async function preserveStoryServerCache(
  document: StoryWorkspaceDocument,
  holder: StoryServerCacheHolder,
  isCurrent: Guard,
  dependencies: StoryServerCacheDependencies = {},
): Promise<StoryServerCache> {
  if (activeCopies.get(holder)?.()) throw new Error("작품 전용 기록을 복사하고 있습니다. 완료한 뒤 다시 저장해 주세요.");
  const auth = captureStudioComicAuthScope();
  let expectedCache = holder.current;
  const current: Guard = () => activeCopies.get(holder) === current && isCurrent()
    && studioComicAuthScopeIsCurrent(auth) && holder.current === expectedCache;
  activeCopies.set(holder, current);
  try {
    assertCurrent(current);
    const binding = document.cloudBinding;
    if (!binding) throw new Error("서버 저장 연결을 확인하지 못했습니다.");
    const key = storyWorkspaceStorageKey(storyServerWorkspaceId(binding.actorId, binding.workId));
    if (!key) throw new Error("서버 작품의 로컬 저장 위치를 확인하지 못했습니다.");
    assertStoryWorkspaceBudget(document);
    const storage = dependencies.storage ?? storyWorkspaceStorage;
    const closing = await (dependencies.waitClosing ?? awaitClosingStoryWrite)(key, current);
    assertCurrent(current);
    if (closing) throw new Error("이 작품을 닫을 때 저장하지 못한 원고가 남아 있습니다. 작품 전용 초안을 열어 미확정 원고를 먼저 확인해 주세요.");

    if (!expectedCache || expectedCache.key !== key) {
      const snapshot = await storage.read(key, current);
      assertCurrent(current);
      if (snapshot.receipt.raw !== null || snapshot.warning) {
        throw new Error("작품 전용 로컬 초안이 이미 있거나 다른 탭에서 바뀌어 덮어쓰지 않았습니다. 현재 대화와 버전을 백업한 뒤 이동해 주세요.");
      }
      // 첫 CAS의 ACK가 유실되어도 같은 실제 영수증으로 자신의 미확정 저장만 재확인한다.
      expectedCache = { key, receipt: snapshot.receipt };
      holder.current = expectedCache;
    }
    if (expectedCache.receipt.key !== key) throw new Error("작품 전용 기록의 저장 영수증 범위가 다릅니다.");
    const saved = await storage.save(document, expectedCache.receipt, current);
    assertCurrent(current);
    const result = { key, receipt: saved.receipt };
    holder.current = result;
    return result;
  } finally {
    if (activeCopies.get(holder) === current) activeCopies.delete(holder);
  }
}
