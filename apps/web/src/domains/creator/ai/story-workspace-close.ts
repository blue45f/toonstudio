import type { StoryWorkspaceDocument } from "./story-workspace-document";
import {
  storyWorkspaceStorage, StoryStorageConflictError,
  type StoryStorageReceipt,
} from "./story-workspace-storage";

type Guard = () => boolean;
type ClosingStorage = Pick<typeof storyWorkspaceStorage, "read" | "save" | "archiveDocument">;
export interface ClosingStoryWriteResult {
  readonly document: StoryWorkspaceDocument;
  readonly error: string;
  readonly needsChoice: boolean;
}
export class StoryClosingAcknowledgementError extends Error {
  constructor(readonly receipt: StoryStorageReceipt, cause: unknown) {
    super(message(cause), { cause });
    this.name = "StoryClosingAcknowledgementError";
  }
}
interface ClosingEntry {
  readonly document: StoryWorkspaceDocument;
  readonly authGuard: Guard;
  completion: Promise<void>;
  result: ClosingStoryWriteResult | null;
}
interface ClosingState {
  latest: ClosingEntry;
  readonly retained: Set<ClosingEntry>;
}

function assertCurrent(current: Guard): void {
  if (!current()) throw new DOMException("계정이 바뀌어 닫힌 스토리의 저장을 중단했습니다. 미확정 원고는 메모리에 보존했습니다.", "AbortError");
}
function message(cause: unknown): string { return cause instanceof Error ? cause.message : String(cause); }
const choiceMessage = "닫는 동안 저장본이 확인되거나 바뀌었습니다. 현재 원고를 보존했습니다. 저장할 내용을 선택해 주세요.";

/** 화면 수명과 닫기 저장의 수명을 분리하되, 최초 인증 범위는 바꾸지 않는다. */
export function createStoryWorkspaceCloseController(storage: ClosingStorage = storyWorkspaceStorage) {
  const closing = new Map<string, ClosingState>();

  function scheduleClosingStoryWrite(
    key: string, document: StoryWorkspaceDocument, receipt: StoryStorageReceipt | null,
    authGuard: Guard, pendingWritePromise: Promise<StoryStorageReceipt | null>, needsChoice: Guard = () => false,
  ): Promise<void> {
    const previous = closing.get(key);
    const predecessor = previous?.latest.completion ?? Promise.resolve();
    const entry: ClosingEntry = { document, authGuard, completion: Promise.resolve(), result: null };
    const state = previous ?? { latest: entry, retained: new Set<ClosingEntry>() };
    state.latest = entry;
    closing.set(key, state);

    const work = async () => {
      let choice = false;
      const retain = (cause: unknown) => {
        entry.result = { document, error: message(cause), needsChoice: choice };
        state.retained.add(entry);
      };
      try {
        const settledReceipt = await pendingWritePromise;
        assertCurrent(authGuard);
        let currentReceipt = settledReceipt ?? receipt;
        if (currentReceipt && currentReceipt.key !== key) throw new Error("닫힌 스토리의 저장 범위가 바뀌었습니다.");
        choice = needsChoice();
        if (!currentReceipt) {
          const snapshot = await storage.read(key, authGuard);
          assertCurrent(authGuard);
          currentReceipt = snapshot.receipt;
          choice ||= currentReceipt.raw !== null;
        }

        // 앞선 닫기 실패의 원고도 보존한 뒤 다음 닫기 저장을 확정한다.
        for (const retained of state.retained) {
          if (!retained.authGuard()) continue;
          await storage.archiveDocument(currentReceipt, retained.document, () => authGuard() && retained.authGuard());
          assertCurrent(authGuard);
          state.retained.delete(retained);
        }
        if (choice) {
          await storage.archiveDocument(currentReceipt, document, authGuard);
          assertCurrent(authGuard);
          retain(new Error(choiceMessage));
          return;
        }
        try {
          await storage.save(document, currentReceipt, authGuard);
          assertCurrent(authGuard);
        } catch (cause) {
          if (!(cause instanceof StoryStorageConflictError)) throw cause;
          choice = true;
          await storage.archiveDocument(cause.snapshot.receipt, document, authGuard);
          assertCurrent(authGuard);
          retain(cause);
        }
      } catch (cause) { retain(cause); }
      finally {
        if (state.latest === entry && state.retained.size === 0) closing.delete(key);
      }
    };
    entry.completion = predecessor.then(work, work);
    return entry.completion;
  }

  async function awaitClosingStoryWrite(key: string, currentGuard: Guard): Promise<ClosingStoryWriteResult | null> {
    while (currentGuard()) {
      const state = closing.get(key);
      if (!state) return null;
      const entry = state.latest;
      await entry.completion;
      if (!currentGuard()) return null;
      const latest = closing.get(key)?.latest;
      if (latest && latest !== entry) continue;
      return entry.authGuard() ? entry.result : null;
    }
    return null;
  }

  async function acknowledgeClosingStoryWrite(key: string, receipt: StoryStorageReceipt, currentGuard: Guard): Promise<void> {
    try {
      assertCurrent(currentGuard);
      if (receipt.key !== key) throw new Error("확정된 스토리의 저장 범위가 다릅니다.");
      const state = closing.get(key);
      if (!state) return;
      const latest = state.latest;
      const retained = [...state.retained];
      // 새 닫기는 이 저장의 완료를 기다릴 수 있으므로 그 작업까지 기다리지 않는다.
      for (const entry of retained) {
        assertCurrent(currentGuard);
        if (!state.retained.has(entry) || !entry.authGuard()) continue;
        const current = () => currentGuard() && entry.authGuard();
        assertCurrent(current);
        await storage.archiveDocument(receipt, entry.document, current);
        assertCurrent(current);
        if (state.retained.delete(entry)) entry.result = null;
      }
      if (closing.get(key) === state && state.latest === latest && retained.includes(latest)
          && state.retained.size === 0 && latest.result === null) closing.delete(key);
    } catch (cause) { throw new StoryClosingAcknowledgementError(receipt, cause); }
  }
  return { scheduleClosingStoryWrite, awaitClosingStoryWrite, acknowledgeClosingStoryWrite };
}

export const { scheduleClosingStoryWrite, awaitClosingStoryWrite, acknowledgeClosingStoryWrite } = createStoryWorkspaceCloseController();
