// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createStoryStorageDocument, createStoryStorageFixture, storyTestKey } from "../__fixtures__/story-workspace-storage-fixture";
import { createStoryWorkspaceCloseController, StoryClosingAcknowledgementError } from "../story-workspace-close";
import { createStoryWorkspaceDocument } from "../story-workspace-document";
import { STORY_RECOVERY_NAMESPACE, STORY_WORKSPACE_NAMESPACE, type StoryStorageReceipt } from "../story-workspace-storage";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";

const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
beforeEach(() => { localStorage.clear(); useApp.setState({ userId: "story-close-user", authGeneration: 1, sessionToken: "synthetic-close-session" }); });
afterEach(() => { vi.restoreAllMocks(); useApp.setState(initialAuth); });
const manuscript = (text: string) => createStoryWorkspaceDocument(text);
const current = () => true;
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("비동기 작업이 준비되지 않았습니다."); };
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}
function fixture() {
  const h = createStoryStorageFixture();
  return { ...h, ...createStoryWorkspaceCloseController(h.store), key: storyTestKey("close:project") };
}

describe("스토리 화면을 닫을 때의 저장 수명", () => {
  it("닫기 저장과 재개도 표지·비공개 기록·서버 연결을 잃지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const document = createStoryStorageDocument("닫기 직전 본문", "story-close-user");
    await h.scheduleClosingStoryWrite(h.key, document, first.receipt, current, Promise.resolve(first.receipt));
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
    expect((await h.store.read(h.key)).document).toEqual(document);
  });

  it("진행 중 저장이 끝난 최종 영수증으로 닫기 직전 편집을 저장한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const pending = deferred<StoryStorageReceipt | null>();
    const closed = h.scheduleClosingStoryWrite(h.key, manuscript("닫기 직전 편집"), first.receipt, current, pending.promise);
    const reopening = h.awaitClosingStoryWrite(h.key, current);
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    const saved = await h.store.save(manuscript("진행 중이던 저장"), first.receipt);
    pending.resolve(saved.receipt);
    await closed;
    expect(await reopening).toBeNull();
    expect((await h.store.read(h.key)).document?.canvasText).toBe("닫기 직전 편집");
    expect((await h.store.read(h.key)).receipt.storageRevision).toBe(2);
  });

  it("ACK와 확인 읽기가 유실된 자신의 미확정 저장을 닫기 저장에서 이어 간다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => {
      await commit(...args); h.database.kvGet.mockRejectedValueOnce(new Error("read unavailable")); throw new Error("ack lost");
    });
    await expect(h.store.save(manuscript("ACK 유실 편집"), first.receipt)).rejects.toThrow("read unavailable");
    await h.scheduleClosingStoryWrite(h.key, manuscript("더 최근 편집"), first.receipt, current, Promise.resolve(first.receipt));
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
    expect((await h.store.read(h.key)).document?.canvasText).toBe("더 최근 편집");
    expect((await h.store.read(h.key)).receipt.storageRevision).toBe(2);
  });

  it("처음 읽기를 마치기 전에 닫아도 비어 있는 SQLite에만 새 원고를 저장한다", async () => {
    const empty = fixture();
    await empty.scheduleClosingStoryWrite(empty.key, manuscript("첫 편집"), null, current, Promise.resolve(null));
    expect((await empty.store.read(empty.key)).document?.canvasText).toBe("첫 편집");
    const existing = fixture();
    existing.seed("close:project", manuscript("이미 저장된 본문"));
    const original = existing.read(STORY_WORKSPACE_NAMESPACE, existing.key);
    await existing.scheduleClosingStoryWrite(existing.key, manuscript("읽기 전 편집"), null, current, Promise.resolve(null));
    expect(existing.read(STORY_WORKSPACE_NAMESPACE, existing.key)).toBe(original);
    expect(await existing.awaitClosingStoryWrite(existing.key, current)).toMatchObject({ document: { canvasText: "읽기 전 편집" }, needsChoice: true });
    const recovery = await existing.store.listRecovery((await existing.store.read(existing.key)).receipt);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "읽기 전 편집")).toBe(true);
  });

  it("닫는 동안 다른 writer가 확정한 원고를 덮지 않고 메모리 원고를 복구 목록에 보존한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const remote = await h.store.save(manuscript("다른 writer"), first.receipt);
    await h.scheduleClosingStoryWrite(h.key, manuscript("내 미저장 편집"), first.receipt, current, Promise.resolve(first.receipt));
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(remote.receipt.raw);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "내 미저장 편집" }, needsChoice: true });
    const recovery = await h.store.listRecovery(remote.receipt);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "내 미저장 편집")).toBe(true);
  });

  it.each([false, true])("이미 선택이 필요한 편집은 원격 행 삭제=%s일 때도 닫기로 강제 저장하지 않는다", async (deleted) => {
    const h = fixture();
    if (!deleted) h.seed("close:project", manuscript("보존할 원격 원고"));
    const remote = await h.store.read(h.key);
    const pending = deferred<StoryStorageReceipt | null>();
    let needsChoice = false;
    const closed = h.scheduleClosingStoryWrite(h.key, manuscript("선택 전 편집"), remote.receipt, current, pending.promise, () => needsChoice);
    needsChoice = true;
    pending.resolve(remote.receipt);
    await closed;
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(remote.receipt.raw);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ needsChoice: true });
    expect(h.database.kvCompareAndSet.mock.calls.every(([namespace]) => namespace === STORY_RECOVERY_NAMESPACE)).toBe(true);
  });

  it("할당량 실패 원고는 재개 때 반환하고 다음 닫기 성공 전에 별도로 보존한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota exceeded"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("첫 닫기 미확정 원고"), first.receipt, current, Promise.resolve(first.receipt));
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "첫 닫기 미확정 원고" }, error: "quota exceeded" });
    await h.scheduleClosingStoryWrite(h.key, manuscript("다시 편집한 원고"), first.receipt, current, Promise.resolve(first.receipt));
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
    const stored = await h.store.read(h.key);
    expect(stored.document?.canvasText).toBe("다시 편집한 원고");
    expect((await h.store.listRecovery(stored.receipt)).entries.some((entry) => entry.document?.canvasText === "첫 닫기 미확정 원고")).toBe(true);
  });

  it("앞선 미확정 원고의 보존도 실패하면 다음 원고를 덮어쓰지 않고 둘 다 재시도한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("first quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("첫 원고"), first.receipt, current, Promise.resolve(first.receipt));
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("archive quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("둘째 원고"), first.receipt, current, Promise.resolve(first.receipt));
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBeNull();
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "둘째 원고" }, error: "archive quota" });
    await h.scheduleClosingStoryWrite(h.key, manuscript("셋째 원고"), first.receipt, current, Promise.resolve(first.receipt));
    const stored = await h.store.read(h.key);
    expect(stored.document?.canvasText).toBe("셋째 원고");
    const archived = (await h.store.listRecovery(stored.receipt)).entries.map((entry) => entry.document?.canvasText);
    expect(archived).toEqual(expect.arrayContaining(["첫 원고", "둘째 원고"]));
  });

  it("계정 A→B→A 이전 닫기 작업은 새 계정에 쓰거나 메모리 원고를 노출하지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const auth = captureStudioComicAuthScope();
    const pending = deferred<StoryStorageReceipt | null>();
    const closed = h.scheduleClosingStoryWrite(h.key, manuscript("A의 비공개 원고"), first.receipt,
      () => studioComicAuthScopeIsCurrent(auth), pending.promise);
    useApp.setState({ userId: "story-close-other", authGeneration: 2 });
    useApp.setState({ userId: "story-close-user", authGeneration: 3 });
    pending.resolve(first.receipt);
    await closed;
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
  });

  it("같은 키를 다시 닫으면 재개는 가장 최근 닫기의 완료까지 기다린다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const one = deferred<StoryStorageReceipt | null>();
    const two = deferred<StoryStorageReceipt | null>();
    const firstClose = h.scheduleClosingStoryWrite(h.key, manuscript("첫 닫기"), first.receipt, current, one.promise);
    const reopening = h.awaitClosingStoryWrite(h.key, current);
    const settled = vi.fn();
    void reopening.then(settled);
    const secondClose = h.scheduleClosingStoryWrite(h.key, manuscript("마지막 닫기"), first.receipt, current, two.promise);
    one.resolve(first.receipt);
    await firstClose;
    expect(settled).not.toHaveBeenCalled();
    const fresh = await h.store.read(h.key);
    two.resolve(fresh.receipt);
    await secondClose;
    expect(await reopening).toBeNull();
    expect((await h.store.read(h.key)).document?.canvasText).toBe("마지막 닫기");
  });

  it("재개한 화면이 다시 바뀌거나 다른 키를 열면 닫힌 원고를 적용하지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const pending = deferred<StoryStorageReceipt | null>();
    let active = true;
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    const closed = h.scheduleClosingStoryWrite(h.key, manuscript("이전 화면 원고"), first.receipt, current, pending.promise);
    const reopening = h.awaitClosingStoryWrite(h.key, () => active);
    expect(await h.awaitClosingStoryWrite(storyTestKey("other:project"), current)).toBeNull();
    active = false;
    pending.resolve(first.receipt);
    await closed;
    expect(await reopening).toBeNull();
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "이전 화면 원고" } });
  });

  it("명시 저장 성공 후 이전 닫기 실패 원고를 보존하고 재개 화면에는 다시 적용하지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("이전 미확정 원고"), first.receipt, current, Promise.resolve(first.receipt));
    const saved = await h.store.save(manuscript("명시 저장한 새 원고"), first.receipt);
    await h.acknowledgeClosingStoryWrite(h.key, saved.receipt, current);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
    expect((await h.store.read(h.key)).document?.canvasText).toBe("명시 저장한 새 원고");
    const recovery = await h.store.listRecovery(saved.receipt);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "이전 미확정 원고")).toBe(true);
  });

  it("확정 뒤 보존 실패는 새 영수증과 미확정 원고를 유지해 안전하게 다시 확인한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("first quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("첫 미확정 원고"), first.receipt, current, Promise.resolve(first.receipt));
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("second quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("둘째 미확정 원고"), first.receipt, current, Promise.resolve(first.receipt));
    const saved = await h.store.save(manuscript("확정된 원고"), first.receipt);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("acknowledgement quota"));
    await expect(h.acknowledgeClosingStoryWrite(h.key, saved.receipt, current)).rejects.toMatchObject({
      name: "StoryClosingAcknowledgementError", receipt: saved.receipt, message: "acknowledgement quota",
    });
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(saved.receipt.raw);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "둘째 미확정 원고" } });
    await h.acknowledgeClosingStoryWrite(h.key, saved.receipt, current);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
    const archived = (await h.store.listRecovery(saved.receipt)).entries.map((entry) => entry.document?.canvasText);
    expect(archived).toEqual(expect.arrayContaining(["첫 미확정 원고", "둘째 미확정 원고"]));
  });

  it("확정 확인 중 새로 예약한 닫기를 기다리거나 제거하지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("이전 실패"), first.receipt, current, Promise.resolve(first.receipt));
    const saved = await h.store.save(manuscript("명시 저장"), first.receipt);
    const archiveStarted = deferred<void>();
    const archiveReady = deferred<void>();
    const archive = h.store.archiveDocument;
    vi.spyOn(h.store, "archiveDocument").mockImplementationOnce(async (...args) => {
      archiveStarted.resolve();
      await archiveReady.promise;
      return archive(...args);
    });
    const acknowledging = h.acknowledgeClosingStoryWrite(h.key, saved.receipt, current);
    await archiveStarted.promise;
    const pending = deferred<StoryStorageReceipt | null>();
    const close = h.scheduleClosingStoryWrite(h.key, manuscript("새 닫기 원고"), saved.receipt, current, pending.promise, () => true);
    archiveReady.resolve();
    await acknowledging;
    const reopened = h.awaitClosingStoryWrite(h.key, current);
    const settled = vi.fn();
    void reopened.then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    pending.resolve(saved.receipt);
    await close;
    expect(await reopened).toMatchObject({ document: { canvasText: "새 닫기 원고" }, needsChoice: true });
  });

  it("보존 도중 화면 범위가 바뀌면 확인을 중단하고 실패 기록을 지우지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("보존해야 할 원고"), first.receipt, current, Promise.resolve(first.receipt));
    const saved = await h.store.save(manuscript("확정된 원고"), first.receipt);
    let active = true;
    const archive = h.store.archiveDocument;
    vi.spyOn(h.store, "archiveDocument").mockImplementationOnce(async (...args) => {
      active = false;
      return archive(...args);
    });
    await expect(h.acknowledgeClosingStoryWrite(h.key, saved.receipt, () => active)).rejects.toBeInstanceOf(StoryClosingAcknowledgementError);
    expect(await h.awaitClosingStoryWrite(h.key, current)).toMatchObject({ document: { canvasText: "보존해야 할 원고" } });
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(saved.receipt.raw);
  });

  it("새 인증 범위의 확정 확인은 이전 인증에 묶인 원고를 읽거나 보존하지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const auth = captureStudioComicAuthScope();
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await h.scheduleClosingStoryWrite(h.key, manuscript("이전 계정의 원고"), first.receipt,
      () => studioComicAuthScopeIsCurrent(auth), Promise.resolve(first.receipt));
    useApp.setState({ userId: "story-close-other", authGeneration: 2 });
    const fresh = await h.store.read(h.key);
    const saved = await h.store.save(manuscript("새 인증 범위의 원고"), fresh.receipt);
    const archive = vi.spyOn(h.store, "archiveDocument");
    await h.acknowledgeClosingStoryWrite(h.key, saved.receipt, current);
    expect(archive).not.toHaveBeenCalled();
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBeNull();
  });
});
