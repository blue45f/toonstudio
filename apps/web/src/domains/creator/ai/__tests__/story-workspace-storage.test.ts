// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { createStoryStorageDocument, createStoryStorageFixture, storyTestKey } from "../__fixtures__/story-workspace-storage-fixture";
import { createStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES } from "../story-workspace-document";
import { createStoryWorkspaceStorage, STORY_RECOVERY_NAMESPACE, STORY_WORKSPACE_NAMESPACE, StoryStorageConflictError } from "../story-workspace-storage";

const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();
beforeEach(() => { localStorage.clear(); useApp.setState({ userId: "story-user-a", authGeneration: 1, sessionToken: "synthetic-story-session" }); });
afterEach(() => { vi.restoreAllMocks(); useApp.setState(initialAuth); });
const manuscript = (text: string) => createStoryWorkspaceDocument(text);

describe("스토리 SQLite 저장·복구 권위", () => {
  it("인증된 SQLite 저장과 재열기는 표지·대화·버전·서버 연결을 모두 보존한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a:project");
    const document = createStoryStorageDocument("현재 본문");
    const first = await h.store.read(key);
    const saved = await h.store.save(document, first.receipt);
    expect(saved.document).toEqual(document);
    expect((await h.store.read(key)).document).toEqual(document);
    expect(saved.receipt.storageRevision).toBe(1);
    expect(saved.document?.bodyRevision).toBe(3);
    expect(JSON.parse(saved.receipt.raw ?? "{}").document.cloudBinding).toEqual(document.cloudBinding);
  });

  it("출처 불명 복구 원문은 그대로 두고 원고와 envelope 모두의 서버 연결을 제거한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a:project");
    const document = createStoryStorageDocument("저장된 원고");
    const memory = { ...document, canvasText: "미저장 원고" };
    const saved = await h.store.save(document, (await h.store.read(key)).receipt);
    const replaced = await h.store.save(manuscript("교체할 본문"), saved.receipt, undefined, { memoryDocument: memory });
    const recovery = await h.store.listRecovery(replaced.receipt);
    const storedOriginal = recovery.entries.find((entry) => entry.raw === saved.receipt.raw);
    const memoryOriginal = recovery.entries.find((entry) => entry.raw === JSON.stringify(memory));
    expect(storedOriginal?.document).toEqual({ ...document, cloudBinding: null });
    expect(memoryOriginal?.document).toEqual({ ...memory, cloudBinding: null });
    expect(JSON.parse(storedOriginal?.raw ?? "{}").document.cloudBinding).toEqual(document.cloudBinding);
    expect(JSON.parse(memoryOriginal?.raw ?? "{}").cloudBinding).toEqual(document.cloudBinding);
    const rows = [...h.rows.entries()];
    await h.store.listRecovery(replaced.receipt);
    expect([...h.rows.entries()]).toEqual(rows);
  });

  it("명시적으로 가져온 이전 초안과 그 복구본도 서버 연결을 전달하지 않는다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a:project");
    const document = createStoryStorageDocument("이전 비공개 원고");
    const raw = JSON.stringify(document); localStorage.setItem(key, raw);
    const first = await h.store.read(key);
    const imported = await h.store.importLegacy(first.receipt, manuscript("현재 원고"));
    expect(imported.document).toEqual({ ...document, cloudBinding: null });
    expect((await h.store.read(key)).document?.cloudBinding).toBeNull();
    const archived = (await h.store.listRecovery(imported.receipt)).entries.find((entry) => entry.raw === raw);
    expect(archived?.document).toEqual({ ...document, cloudBinding: null });
    expect(localStorage.getItem(key)).toBe(raw);
  });

  it("일반 읽기·저장은 이전 브라우저 저장소를 발견하거나 변경하지 않는다", async () => {
    const h = createStoryStorageFixture();
    const key = storyTestKey("a:project");
    localStorage.setItem(key, JSON.stringify(manuscript("이전 초안")));
    const writes = vi.spyOn(Storage.prototype, "setItem");
    const first = await h.store.read(key);
    expect(first.document).toBeNull();
    await h.store.save(manuscript("새 본문"), first.receipt);
    expect((await h.store.read(key)).document?.canvasText).toBe("새 본문");
    expect(h.readLegacy).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(key) ?? "{}").canvasText).toBe("이전 초안");
  });

  it("두 탭의 첫 저장은 하나만 확정되고 다른 탭은 최신 영수증과 충돌을 받는다", async () => {
    const h = createStoryStorageFixture();
    const second = createStoryWorkspaceStorage({ openDatabase: async () => h.database });
    const key = storyTestKey("a:project");
    const [a, b] = await Promise.all([h.store.read(key), second.read(key)]);
    const results = await Promise.allSettled([h.store.save(manuscript("A"), a.receipt), second.save(manuscript("B"), b.receipt)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((result) => result.status === "rejected");
    expect(failed?.status === "rejected" && failed.reason instanceof StoryStorageConflictError).toBe(true);
    expect((await h.store.read(key)).receipt.storageRevision).toBe(1);
  });

  it("내용이 A→B→A로 돌아와도 오래된 영수증과 복제한 영수증은 저장하지 못한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a:project"); const doc = manuscript("A");
    const first = await h.store.save(doc, (await h.store.read(key)).receipt);
    const second = await h.store.save(manuscript("B"), first.receipt);
    await h.store.save(doc, second.receipt);
    await expect(h.store.save(manuscript("stale"), first.receipt)).rejects.toBeInstanceOf(StoryStorageConflictError);
    await expect(h.store.save(doc, { ...second.receipt })).rejects.toThrow("영수증");
    expect((await h.store.read(key)).document?.canvasText).toBe("A");
    expect((await h.store.read(key)).receipt.storageRevision).toBe(3);
  });

  it("계정·문서 키 충돌을 막고 인증 A→B→A 이전 요청은 재사용하지 않는다", async () => {
    const h = createStoryStorageFixture();
    const first = await h.store.read(storyTestKey(JSON.stringify(["a:b", "c"])));
    const other = await h.store.read(storyTestKey(JSON.stringify(["a", "b:c"])));
    await h.store.save(manuscript("A"), first.receipt);
    expect(other.document).toBeNull();
    useApp.setState({ userId: "story-user-b", authGeneration: 2 });
    useApp.setState({ userId: "story-user-a", authGeneration: 3 });
    await expect(h.store.save(manuscript("늦은 쓰기"), other.receipt)).rejects.toHaveProperty("name", "AbortError");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, other.receipt.key)).toBeNull();
  });

  it("SQLite를 열지 못해도 localStorage에 대신 저장하지 않는다", async () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    const store = createStoryWorkspaceStorage({ openDatabase: async () => { throw new Error("OPFS unavailable"); } });
    await expect(store.read(storyTestKey("a"))).rejects.toThrow("OPFS unavailable");
    expect(write).not.toHaveBeenCalled();
  });

  it("손상 원문을 보존한 뒤에만 명시 복구하고 보존 실패 시 현재 행을 유지한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const damaged = "{손상된 원본";
    h.write(STORY_WORKSPACE_NAMESPACE, key, damaged);
    const loaded = await h.store.read(key); const memory = manuscript("메모리 원고");
    expect(loaded.warning).not.toBe("");
    await expect(h.store.save(memory, loaded.receipt)).rejects.toThrow();
    h.database.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
    await expect(h.store.save(memory, loaded.receipt, undefined, { memoryDocument: memory })).rejects.toThrow("quota");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(damaged);
    const restored = await h.store.save(memory, loaded.receipt, undefined, { memoryDocument: memory });
    expect(restored.document?.canvasText).toBe("메모리 원고");
    const recovery = await h.store.listRecovery(restored.receipt);
    expect(recovery.entries.some((entry) => entry.raw === damaged && entry.document === null)).toBe(true);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "메모리 원고")).toBe(true);
    expect((await h.store.listRecovery((await h.store.read(storyTestKey("b"))).receipt)).entries).toEqual([]);
  });

  it("명시한 이전 초안만 가져오고 이전 원본·현재 저장·미저장 편집을 모두 보존한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a");
    const old = JSON.stringify(manuscript("이전 본문")); localStorage.setItem(key, old);
    const stored = await h.store.save(manuscript("현재 저장"), (await h.store.read(key)).receipt);
    const imported = await h.store.importLegacy(stored.receipt, manuscript("미저장 편집"));
    expect(imported.document?.canvasText).toBe("이전 본문");
    expect(localStorage.getItem(key)).toBe(old);
    const preserved = (await h.store.listRecovery(imported.receipt)).entries.map((entry) => entry.document?.canvasText);
    expect(preserved).toEqual(expect.arrayContaining(["이전 본문", "현재 저장", "미저장 편집"]));
    await expect(h.store.save(manuscript("가져온 뒤 편집"), imported.receipt)).resolves.toMatchObject({ document: { canvasText: "가져온 뒤 편집" } });
  });

  it("손상된 이전 초안은 해석에 실패해도 원문 복구 목록에 남긴다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const raw = "{legacy damaged";
    localStorage.setItem(key, raw); const current = await h.store.read(key);
    await expect(h.store.importLegacy(current.receipt, manuscript("현재"))).rejects.toThrow();
    expect(localStorage.getItem(key)).toBe(raw);
    expect(h.read(STORY_WORKSPACE_NAMESPACE, key)).toBeNull();
    expect((await h.store.listRecovery(current.receipt)).entries[0]?.raw).toBe(raw);
  });

  it("이전 초안이 확인 중 바뀌거나 현재 영수증이 오래되면 명시 가져오기도 덮어쓰지 않는다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const current = await h.store.read(key);
    h.readLegacy.mockReturnValueOnce(JSON.stringify(manuscript("옛 원본"))).mockReturnValueOnce(JSON.stringify(manuscript("다른 탭 변경")));
    await expect(h.store.importLegacy(current.receipt, manuscript("현재"))).rejects.toThrow("읽는 동안");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, key)).toBeNull();
    const latest = await h.store.save(manuscript("다른 탭 확정"), current.receipt);
    localStorage.setItem(key, JSON.stringify(manuscript("이전 원본")));
    await expect(h.store.importLegacy(current.receipt, manuscript("현재"))).rejects.toBeInstanceOf(StoryStorageConflictError);
    expect(h.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(latest.receipt.raw);
  });

  it("ACK 유실은 정확히 자신이 보낸 원문으로 확인하며 다른 writer를 채택하지 않는다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const current = await h.store.read(key);
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => { await commit(...args); throw new Error("ack lost"); });
    const saved = await h.store.save(manuscript("내 원고"), current.receipt);
    expect(saved.document?.canvasText).toBe("내 원고");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => { await commit(...args); h.seed("a", manuscript("다른 writer"), 3); throw new Error("ack lost again"); });
    await expect(h.store.save(manuscript("다음 원고"), saved.receipt)).rejects.toThrow("ack lost again");
    await expect(h.store.save(manuscript("재시도"), saved.receipt)).rejects.toBeInstanceOf(StoryStorageConflictError);
    expect((await h.store.read(key)).document?.canvasText).toBe("다른 writer");
  });

  it("ACK와 확인 읽기가 모두 실패해도 다음 재시도는 자신의 미확정 저장만 연결한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const first = await h.store.read(key);
    const commit = h.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("CAS fixture가 없습니다.");
    h.database.kvCompareAndSet.mockImplementationOnce(async (...args) => {
      await commit(...args); h.database.kvGet.mockRejectedValueOnce(new Error("read unavailable")); throw new Error("ack lost");
    });
    await expect(h.store.save(manuscript("첫 편집"), first.receipt)).rejects.toThrow("read unavailable");
    const retried = await h.store.save(manuscript("더 최근 편집"), first.receipt);
    expect(retried.document?.canvasText).toBe("더 최근 편집");
    expect(retried.receipt.storageRevision).toBe(2);
  });

  it("8MiB 한도와 revision 상한에서 기존 원본을 유지한다", async () => {
    const h = createStoryStorageFixture(); const key = storyTestKey("a"); const first = await h.store.read(key);
    await expect(h.store.save({ ...manuscript("현재"), canvasText: "x".repeat(STORY_BACKUP_MAX_BYTES) }, first.receipt)).rejects.toThrow("너무 큽니다");
    h.seed("a", manuscript("상한 원고"), Number.MAX_SAFE_INTEGER);
    const full = await h.store.read(key);
    await expect(h.store.save(manuscript("새 원고"), full.receipt)).rejects.toThrow("세대 한도");
    expect(h.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(full.receipt.raw);
    expect([...h.rows.keys()].some((key) => key.includes(STORY_RECOVERY_NAMESPACE))).toBe(false);
  });
});
