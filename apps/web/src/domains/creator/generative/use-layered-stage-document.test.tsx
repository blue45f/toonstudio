// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { useLayeredStageDocument } from "./use-layered-stage-document";

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("toonstudio-layered-stage-db", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("documents");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readRaw(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = db.transaction("documents").objectStore("documents").get(workbenchStorageKey("actor-a"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

describe("실제 저장 완료와 원본 보존", () => {
  it("읽기 실패한 원본은 편집하더라도 자동 저장으로 덮어쓰지 않는다", async () => {
    const db = await database();
    const original = { version: 999, documentId: "unknown-format", originalBytes: "keep-this-source" };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("documents", "readwrite");
      tx.objectStore("documents").put(original, workbenchStorageKey("actor-a"));
      tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
    });
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
    expect(hook.result.current.loadFailed).toBe(true);
    act(() => hook.result.current.edit((doc) => ({ ...doc, title: "수작업은 계속 가능" })));
    await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.canRetryLoad).toBe(false);
    expect(await readRaw(db)).toEqual(original);
    db.close();
  });

  it("저장 공간 오류는 성공 표시를 막으며 명시적 재시도에서 복구한다", async () => {
    const write = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("저장 공간이 부족해요.", "QuotaExceededError");
    });
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.storageError).toContain("저장 공간"));
    expect(hook.result.current.saved).toBe(false);
    act(() => hook.result.current.edit(() => ({ ...createInitialWorkbenchState(2, 2), title: "보존할 원고" })));
    write.mockRestore();
    act(() => hook.result.current.retryStorage());
    await waitFor(() => expect(hook.result.current.saved).toBe(true));
    expect(hook.result.current.document.title).toBe("보존할 원고");
    expect(hook.result.current.storageError).toBeNull();
  });
});

it("다른 탭의 저장이 앞서면 로컬 편집을 보존하고 반복 자동 저장을 중단한다", async () => {
  await saveWorkbenchToLocalDb(createInitialWorkbenchState(2, 2), "actor-a");
  const otherTab = await loadWorkbenchFromLocalDb("actor-a");
  if (!otherTab) throw new Error("missing stored fixture");
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  await saveWorkbenchToLocalDb({ ...otherTab, title: "다른 탭의 새 원고" }, "actor-a");
  act(() => hook.result.current.edit((doc) => ({ ...doc, title: "이 탭의 미저장 편집" })));
  await waitFor(() => expect(hook.result.current.storageError).toContain("다른 탭"));
  expect(hook.result.current.document.title).toBe("이 탭의 미저장 편집");
  expect(hook.result.current.saved).toBe(false);
  expect(hook.result.current.canRetryLoad).toBe(false);
  act(() => hook.result.current.retryStorage());
  expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("다른 탭의 새 원고");
});
