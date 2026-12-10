// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createStoryStorageDocument, createStoryStorageFixture, storyTestKey } from "../__fixtures__/story-workspace-storage-fixture";
import { createStoryWorkspaceCloseController, type ClosingStoryWriteResult } from "../story-workspace-close";
import { preserveStoryServerCache, type StoryServerCacheHolder } from "../story-workspace-cloud-cache";
import { storyServerWorkspaceId } from "../story-workspace-document";
import { createStoryWorkspaceStorage, STORY_WORKSPACE_NAMESPACE, StoryStorageConflictError, type StoryStorageReceipt } from "../story-workspace-storage";

const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
beforeEach(() => { localStorage.clear(); useApp.setState({ userId: "user-a", authGeneration: 1, sessionToken: "synthetic-cache-session" }); });
afterEach(() => { vi.restoreAllMocks(); useApp.setState(initialAuth); });
const current = () => true;
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("비동기 작업이 준비되지 않았습니다."); };
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}
function fixture() {
  const h = createStoryStorageFixture();
  const closing = createStoryWorkspaceCloseController(h.store);
  const holder: StoryServerCacheHolder = { current: null };
  const scope = storyServerWorkspaceId("user-a", "work-a");
  return { ...h, ...closing, holder, scope, key: storyTestKey(scope),
    document: createStoryStorageDocument("편집 중인 원고", "user-a"),
    dependencies: { storage: h.store, waitClosing: closing.awaitClosingStoryWrite } };
}

describe("서버 작품으로 이동할 때의 SQLite 기록", () => {
  it("정식 작품 키에 비공개 문서와 연결을 보존하고 이후에는 자신의 영수증으로 저장한다", async () => {
    const h = fixture();
    h.seed("source:project", h.document);
    const sourceKey = storyTestKey("source:project");
    const sourceRaw = h.read(STORY_WORKSPACE_NAMESPACE, sourceKey);
    localStorage.setItem(h.key, "이전 브라우저 초안");
    const writeLegacy = vi.spyOn(Storage.prototype, "setItem");
    const cache = await preserveStoryServerCache(h.document, h.holder, current, h.dependencies);
    expect(h.scope).toBe(JSON.stringify(["stories", "user-a", "work-a", null]));
    expect(cache.key).toBe(h.key);
    expect(h.holder.current).toBe(cache);
    expect((await h.store.read(h.key)).document).toEqual(h.document);
    const updated = { ...h.document, canvasText: "다음 편집", bodyRevision: 4 };
    const next = await preserveStoryServerCache(updated, h.holder, current, h.dependencies);
    expect((await h.store.read(h.key)).document).toEqual(updated);
    expect(next.receipt.storageRevision).toBe(2);
    expect(h.read(STORY_WORKSPACE_NAMESPACE, sourceKey)).toBe(sourceRaw);
    expect(h.readLegacy).not.toHaveBeenCalled();
    expect(writeLegacy).not.toHaveBeenCalled();
    expect(localStorage.getItem(h.key)).toBe("이전 브라우저 초안");
  });

  it.each([false, true])("기존 작품 전용 기록은 손상 여부=%s와 관계없이 자동으로 채택하지 않는다", async (damaged) => {
    const h = fixture();
    if (damaged) h.write(STORY_WORKSPACE_NAMESPACE, h.key, "{손상된 작품 전용 원본");
    else h.seed(h.scope, createStoryStorageDocument("이미 있던 원고", "user-a"));
    const original = h.read(STORY_WORKSPACE_NAMESPACE, h.key);
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("이미 있거나");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(original);
    expect(h.holder.current).toBeNull();
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("다른 writer가 바꾼 작품 전용 기록을 새 영수증으로 자동 재시도하지 않는다", async () => {
    const h = fixture();
    const cached = await preserveStoryServerCache(h.document, h.holder, current, h.dependencies);
    const other = createStoryWorkspaceStorage({ openDatabase: async () => h.database });
    const stored = await other.save(createStoryStorageDocument("다른 writer", "user-a"), (await other.read(h.key)).receipt);
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toBeInstanceOf(StoryStorageConflictError);
    expect(h.holder.current).toBe(cached);
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(stored.receipt.raw);
  });

  it("두 화면이 동시에 처음 복사하면 하나의 실제 영수증만 확정한다", async () => {
    const h = fixture();
    const other: StoryServerCacheHolder = { current: null };
    const results = await Promise.allSettled([
      preserveStoryServerCache(h.document, h.holder, current, h.dependencies),
      preserveStoryServerCache({ ...h.document, canvasText: "다른 화면 원고" }, other, current, h.dependencies),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await h.store.read(h.key)).receipt.storageRevision).toBe(1);
  });

  it("진행 중인 target 닫기를 기다린 뒤 그 닫기가 저장한 원고를 덮어쓰지 않는다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    const pending = deferred<StoryStorageReceipt | null>();
    const closingDocument = { ...h.document, canvasText: "닫기 직전 원고" };
    const closed = h.scheduleClosingStoryWrite(h.key, closingDocument, first.receipt, current, pending.promise);
    const copying = preserveStoryServerCache(h.document, h.holder, current, h.dependencies);
    const rejected = expect(copying).rejects.toThrow("이미 있거나");
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    pending.resolve(first.receipt);
    await closed;
    await rejected;
    expect((await h.store.read(h.key)).document).toEqual(closingDocument);
    expect(h.holder.current).toBeNull();
  });

  it("SQLite가 비어 있어도 닫기 실패 원고가 남아 있으면 복사하지 않고 실패 기록을 보존한다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await h.scheduleClosingStoryWrite(h.key, h.document, first.receipt, current, Promise.resolve(first.receipt));
    const retained = await h.awaitClosingStoryWrite(h.key, current);
    expect(retained?.document).toEqual(h.document);
    h.database.kvCompareAndSet.mockClear();
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("미확정 원고");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBeNull();
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(await h.awaitClosingStoryWrite(h.key, current)).toBe(retained);
  });

  it("첫 CAS의 ACK와 확인 읽기가 유실되어도 보존한 base 영수증으로 자신의 저장만 이어 간다", async () => {
    const h = fixture();
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => {
      await commit(...args); h.database.kvGet.mockRejectedValueOnce(new Error("read unavailable")); throw new Error("ack lost");
    });
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("read unavailable");
    expect(h.holder.current?.receipt.raw).toBeNull();
    const next = { ...h.document, canvasText: "확인 실패 뒤 편집", bodyRevision: 4 };
    const retried = await preserveStoryServerCache(next, h.holder, current, h.dependencies);
    expect(retried.receipt.storageRevision).toBe(2);
    expect((await h.store.read(h.key)).document).toEqual(next);
  });

  it("미확정 첫 복사 뒤 다른 writer가 저장했다면 자신의 재시도도 중단한다", async () => {
    const h = fixture();
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => {
      await commit(...args); h.database.kvGet.mockRejectedValueOnce(new Error("read unavailable")); throw new Error("ack lost");
    });
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("read unavailable");
    const base = h.holder.current;
    const other = createStoryWorkspaceStorage({ openDatabase: async () => h.database });
    const stored = await other.save({ ...h.document, canvasText: "다른 writer" }, (await other.read(h.key)).receipt);
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toBeInstanceOf(StoryStorageConflictError);
    expect(h.holder.current).toBe(base);
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBe(stored.receipt.raw);
  });

  it("닫기 대기 중 화면 범위가 바뀌면 저장소를 읽거나 holder를 다시 만들지 않는다", async () => {
    const h = fixture();
    const pending = deferred<ClosingStoryWriteResult | null>();
    let active = true;
    const copying = preserveStoryServerCache(h.document, h.holder, () => active, { ...h.dependencies, waitClosing: () => pending.promise });
    const rejected = expect(copying).rejects.toHaveProperty("name", "AbortError");
    active = false;
    pending.resolve(null);
    await rejected;
    expect(h.database.kvGet).not.toHaveBeenCalled();
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(h.holder.current).toBeNull();
  });

  it("닫기 대기 중 인증 A→B→A로 바뀌면 새 인증의 영수증을 발급받지 않는다", async () => {
    const h = fixture();
    const pending = deferred<ClosingStoryWriteResult | null>();
    const copying = preserveStoryServerCache(h.document, h.holder, current, { ...h.dependencies, waitClosing: () => pending.promise });
    const rejected = expect(copying).rejects.toHaveProperty("name", "AbortError");
    useApp.setState({ userId: "user-b", authGeneration: 2 });
    useApp.setState({ userId: "user-a", authGeneration: 3 });
    pending.resolve(null);
    await rejected;
    expect(h.database.kvGet).not.toHaveBeenCalled();
    expect(h.holder.current).toBeNull();
  });

  it("CAS 응답 대기 중 holder가 초기화되면 이전 응답이 새 화면의 캐시를 되살리지 않는다", async () => {
    const h = fixture();
    const started = deferred<void>(); const ready = deferred<void>();
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => {
      const result = await commit(...args); started.resolve(); await ready.promise; return result;
    });
    const copying = preserveStoryServerCache(h.document, h.holder, current, h.dependencies);
    const rejected = expect(copying).rejects.toHaveProperty("name", "AbortError");
    await started.promise;
    expect(h.holder.current?.receipt.raw).toBeNull();
    h.holder.current = null;
    ready.resolve();
    await rejected;
    expect(h.holder.current).toBeNull();
    expect((await h.store.read(h.key)).document).toEqual(h.document);
  });

  it("같은 holder의 진행 중인 복사와 겹쳐 base 영수증을 다시 쓰지 않는다", async () => {
    const h = fixture();
    const pending = deferred<ClosingStoryWriteResult | null>();
    const copying = preserveStoryServerCache(h.document, h.holder, current, { ...h.dependencies, waitClosing: () => pending.promise });
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("복사하고 있습니다");
    pending.resolve(null);
    await copying;
    expect((await h.store.read(h.key)).receipt.storageRevision).toBe(1);
  });

  it("복제했거나 다른 key에서 받은 영수증은 target 저장 권한으로 사용할 수 없다", async () => {
    const h = fixture();
    const first = await h.store.read(h.key);
    h.holder.current = { key: h.key, receipt: { ...first.receipt } };
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("영수증");
    const other = await h.store.read(storyTestKey("other:project"));
    h.holder.current = { key: h.key, receipt: other.receipt };
    await expect(preserveStoryServerCache(h.document, h.holder, current, h.dependencies)).rejects.toThrow("범위");
    expect(h.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(h.read(STORY_WORKSPACE_NAMESPACE, h.key)).toBeNull();
  });
});
