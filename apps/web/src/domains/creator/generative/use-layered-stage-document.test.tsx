// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { deviceRead, deviceCompareAndSet, layeredTestAssets, layeredTestDatabase, resetLayeredStageTestStorageMocks } from "./__tests__/layered-stage-storage-fixture";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { layeredProjectDocumentId, useLayeredStageDocument } from "./use-layered-stage-document";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function deferred() {
  let finish: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => { finish = resolve; });
  return { promise, resolve: () => { if (!finish) throw new Error("대기 중인 저장 작업이 없어요."); finish(); } };
}

async function savedDocument() {
  await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(2, 2), title: "기존 저장 원고" }, "actor-a");
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.saved).toBe(true));
  return hook;
}

describe("실제 저장 완료와 원본 보존", () => {
  it("읽기 실패한 원본은 편집하더라도 자동 저장으로 덮어쓰지 않는다", async () => {
    const db = layeredTestDatabase();
    const original = JSON.stringify({ version: 999, documentId: "unknown-format", originalBytes: "keep-this-source" });
    await db.kvSet(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey("actor-a"), original);
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
    expect(hook.result.current.loadFailed).toBe(true);
    act(() => hook.result.current.edit((doc) => ({ ...doc, title: "수작업은 계속 가능" })));
    await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.canRetryLoad).toBe(false);
    expect(await db.kvGet(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey("actor-a"))).toBe(original);
  });

  it("저장 공간 오류는 성공 표시를 막으며 명시적 재시도에서 복구한다", async () => {
    deviceCompareAndSet.mockRejectedValue(new DOMException("저장 공간이 부족해요.", "QuotaExceededError"));
    const hook = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(hook.result.current.storageError).toContain("저장 공간"));
    expect(hook.result.current.saved).toBe(false);
    act(() => hook.result.current.edit(() => ({ ...createInitialWorkbenchState(2, 2), title: "보존할 원고" })));
    resetLayeredStageTestStorageMocks();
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
  deviceCompareAndSet.mockClear();
  act(() => hook.result.current.retryStorage());
  await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
  expect(deviceCompareAndSet).not.toHaveBeenCalled();
  expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("다른 탭의 새 원고");
});


it("같은 이벤트에서 큐에 넣은 함수형 편집은 직전 편집 위에 적용한다", async () => {
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  act(() => {
    hook.result.current.edit((doc) => ({ ...doc, title: "순서대로 보존" }));
    hook.result.current.edit((doc) => ({ ...doc, layers: doc.layers.map((layer, index) => index === 0 ? { ...layer, visible: false } : layer) }));
  });
  expect(hook.result.current.document.title).toBe("순서대로 보존");
  expect(hook.result.current.document.layers[0]?.visible).toBe(false);
  expect(hook.result.current.revision).toBe(2);
});

it("일반 편집과 되돌리기는 원고 수명을 유지하고 전체 교체를 되돌리면 이전 원고 수명으로 돌아간다", async () => {
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  const original = hook.result.current.documentIdentity;
  expect(original).toEqual(expect.any(String));
  act(() => hook.result.current.replace({ ...hook.result.current.document, title: "다른 PSD" }, hook.result.current.revision));
  const imported = hook.result.current.documentIdentity;
  expect(imported).not.toBe(original);
  act(() => hook.result.current.edit((doc) => ({ ...doc, title: "같은 원고의 편집" })));
  expect(hook.result.current.documentIdentity).toBe(imported);
  act(() => hook.result.current.undo());
  expect(hook.result.current.documentIdentity).toBe(imported);
  act(() => hook.result.current.undo());
  expect(hook.result.current.documentIdentity).toBe(original);
  expect(hook.result.current.isCurrentDocument(imported)).toBe(false);
});

it("읽기 시작 뒤 새 편집이 있으면 오래된 전체 교체를 명시적으로 거부한다", async () => {
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  const revision = hook.result.current.revision;
  act(() => hook.result.current.edit((doc) => ({ ...doc, title: "새 편집을 보존" })));
  expect(() => hook.result.current.replace(createInitialWorkbenchState(2, 2), revision)).toThrow(/원고가 바뀌어/u);
  expect(hook.result.current.document.title).toBe("새 편집을 보존");
});

it("첫 저장소 읽기 실패를 복구하면 다른 원고 수명으로 바뀐다", async () => {
  await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(2, 2), title: "저장소의 원고" }, "actor-a");
  deviceRead.mockRejectedValueOnce(new Error("일시 읽기 실패"));
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.loadFailed).toBe(true));
  const beforeRestore = hook.result.current.documentIdentity;
  act(() => hook.result.current.retryStorage());
  await waitFor(() => expect(hook.result.current.document.title).toBe("저장소의 원고"));
  expect(hook.result.current.documentIdentity).not.toBe(beforeRestore);
  expect(hook.result.current.isCurrentDocument(beforeRestore)).toBe(false);
});

describe("가져오기 저장 경계와 취소", () => {
  it("수신 메모리 계산에 되돌리기 픽셀을 포함하고 공유 버퍼를 중복 계산하지 않는다", async () => {
    const hook = await savedDocument();
    const bytes = hook.result.current.retainedBytes;
    const layer = hook.result.current.document.layers.find((entry) => entry.kind === "raster");
    if (!layer) throw new Error("래스터 검증 원고가 없어요.");
    act(() => hook.result.current.edit((document) => ({ ...document, title: "픽셀을 공유하는 편집" })));
    expect(hook.result.current.retainedBytes).toBe(bytes);
    act(() => hook.result.current.edit((document) => ({
      ...document, layers: document.layers.map((entry) => entry.id === layer.id ? { ...layer, rgba: layer.rgba.slice() } : entry),
    })));
    expect(hook.result.current.retainedBytes).toBe(bytes + layer.rgba.byteLength);
    act(() => hook.result.current.undo());
    expect(hook.result.current.retainedBytes).toBe(bytes);
  });

  it("실제 CAS 완료 전에는 기존 원고를 유지하고 완료 후 저장된 가져오기를 적용한다", async () => {
    const hook = await savedDocument();
    const before = hook.result.current.document;
    const identity = hook.result.current.documentIdentity;
    const entered = deferred();
    const release = deferred();
    deviceCompareAndSet.mockImplementation(async (...args) => {
      if (args[0] === LAYERED_WORKBENCH_NAMESPACE && args[1] === workbenchStorageKey("actor-a")) {
        entered.resolve();
        await release.promise;
      }
      return layeredTestDatabase().kvCompareAndSet(...args);
    });
    let importing = Promise.resolve();
    act(() => {
      importing = hook.result.current.importDocument({ ...before, title: "가져온 원고" }, hook.result.current.revision, identity);
    });
    await entered.promise;
    expect(hook.result.current.document).toBe(before);
    await act(async () => { release.resolve(); await importing; });
    expect(hook.result.current.document.title).toBe("가져온 원고");
    expect(hook.result.current.documentIdentity).not.toBe(identity);
    expect(hook.result.current.saved).toBe(true);
    expect(hook.result.current.storageError).toBeNull();
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("가져온 원고");
  });

  it("CAS 전 정상 취소는 기존 저장본을 오류로 만들지 않고 다시 확인해도 저장을 재실행하지 않는다", async () => {
    const hook = await savedDocument();
    const before = hook.result.current.document;
    const identity = hook.result.current.documentIdentity;
    const stored = await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey("actor-a"));
    const entered = deferred();
    const release = deferred();
    const controller = new AbortController();
    deviceCompareAndSet.mockClear();
    deviceRead.mockImplementationOnce(async (...args) => {
      entered.resolve();
      await release.promise;
      return layeredTestDatabase().kvGet(...args);
    });
    let result: Promise<unknown> = Promise.resolve();
    act(() => {
      result = hook.result.current.importDocument({ ...before, title: "취소할 원고" }, hook.result.current.revision, identity,
        () => controller.signal.throwIfAborted()).catch((cause: unknown) => cause);
    });
    await entered.promise;
    await act(async () => {
      controller.abort();
      release.resolve();
      expect(await result).toMatchObject({ name: "AbortError" });
    });
    expect(hook.result.current.document).toBe(before);
    expect(hook.result.current.documentIdentity).toBe(identity);
    expect(hook.result.current.saved).toBe(true);
    expect(hook.result.current.storageError).toBeNull();
    expect(hook.result.current.canRetryLoad).toBe(true);
    act(() => hook.result.current.retryStorage());
    await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
    expect(hook.result.current.saved).toBe(true);
    expect(hook.result.current.storageError).toBeNull();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    expect(await layeredTestDatabase().kvGet(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey("actor-a"))).toBe(stored);
  });

  it("CAS 성공 뒤 취소는 저장 반영과 화면 미적용을 구분하고 재열기 전 덮어쓰기를 막는다", async () => {
    const hook = await savedDocument();
    const before = hook.result.current.document;
    const identity = hook.result.current.documentIdentity;
    const entered = deferred();
    const release = deferred();
    const controller = new AbortController();
    const assets = layeredTestAssets();
    const setOwnerRefs = assets.setOwnerRefs.bind(assets);
    let currentDocumentCommitted = false;
    deviceCompareAndSet.mockImplementation(async (...args) => {
      const committed = await layeredTestDatabase().kvCompareAndSet(...args);
      if (args[0] === LAYERED_WORKBENCH_NAMESPACE && args[1] === workbenchStorageKey("actor-a")) {
        currentDocumentCommitted = committed;
      }
      return committed;
    });
    vi.spyOn(assets, "setOwnerRefs").mockImplementation(async (...args) => {
      const result = await setOwnerRefs(...args);
      // 복구 사본의 참조 등록과 현재 원고의 저장 ACK를 혼동하지 않는다.
      if (currentDocumentCommitted) { entered.resolve(); await release.promise; }
      return result;
    });
    let result: Promise<unknown> = Promise.resolve();
    act(() => {
      result = hook.result.current.importDocument({ ...before, title: "저장소에 반영된 원고" }, hook.result.current.revision, identity,
        () => controller.signal.throwIfAborted()).catch((cause: unknown) => cause);
    });
    await entered.promise;
    await act(async () => {
      controller.abort();
      release.resolve();
      expect(await result).toMatchObject({ name: "AbortError" });
    });
    expect(hook.result.current.document).toBe(before);
    expect(hook.result.current.documentIdentity).toBe(identity);
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.storageError).toContain("저장소에 보관됐지만");
    expect(hook.result.current.storageError).toContain("다시 열어");
    expect(hook.result.current.canRetryLoad).toBe(false);
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("저장소에 반영된 원고");
    deviceCompareAndSet.mockClear();
    act(() => hook.result.current.retryStorage());
    await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    hook.unmount();
    const reopened = renderHook(() => useLayeredStageDocument("actor-a"));
    await waitFor(() => expect(reopened.result.current.saved).toBe(true));
    expect(reopened.result.current.document.title).toBe("저장소에 반영된 원고");
    expect(reopened.result.current.storageError).toBeNull();
  });

  it.each([false, true])("취소와 CAS 응답 손실이 겹치면 실제 커밋 여부(%s)를 추측하지 않고 재열기를 안내한다", async (committed) => {
    const hook = await savedDocument();
    const before = hook.result.current.document;
    const controller = new AbortController();
    deviceCompareAndSet.mockImplementation(async (...args) => {
      if (args[0] !== LAYERED_WORKBENCH_NAMESPACE || args[1] !== workbenchStorageKey("actor-a")) {
        return layeredTestDatabase().kvCompareAndSet(...args);
      }
      if (committed) expect(await layeredTestDatabase().kvCompareAndSet(...args)).toBe(true);
      controller.abort();
      throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new DOMException("응답을 받기 전에 취소했어요.", "AbortError"));
    });
    await act(async () => {
      await expect(hook.result.current.importDocument({ ...before, title: "응답이 사라진 원고" }, hook.result.current.revision,
        hook.result.current.documentIdentity, () => controller.signal.throwIfAborted()))
        .rejects.toBeInstanceOf(StudioLocalDatabaseCommitOutcomeUnknownError);
    });
    expect(hook.result.current.document).toBe(before);
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.storageError).toContain("저장 응답을 확인하지 못해");
    expect(hook.result.current.storageError).toContain("다시 열어");
    expect(hook.result.current.canRetryLoad).toBe(false);
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe(committed ? "응답이 사라진 원고" : "기존 저장 원고");
    deviceCompareAndSet.mockClear();
    act(() => hook.result.current.retryStorage());
    await act(async () => new Promise((resolve) => globalThis.setTimeout(resolve, 420)));
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });
});

describe("작품별 레이어 원고 보존", () => {
  it("첫 저장·PSD 적용·재열기에서도 같은 계정의 다른 작품과 기본 원고를 보존한다", async () => {
    const projectA = layeredProjectDocumentId("작품".repeat(80) + "A");
    const projectB = layeredProjectDocumentId("작품".repeat(80) + "B");
    const original = createInitialWorkbenchState(2, 2);
    await saveWorkbenchToLocalDb({ ...original, title: "기본" }, "actor-a");
    await saveWorkbenchToLocalDb({ ...original, documentId: projectB, title: "다른 작품" }, "actor-a");
    const current = renderHook(() => useLayeredStageDocument("actor-a", projectA));
    await waitFor(() => expect(current.result.current.hydrating).toBe(false));
    expect(current.result.current.document.documentId).toBe(projectA);
    const incoming = { ...original, documentId: projectA, title: "첫 번째 작품" };
    await act(async () => current.result.current.importDocument(incoming, current.result.current.revision, current.result.current.documentIdentity));
    expect(current.result.current.saved).toBe(true);
    current.unmount();
    const reopened = renderHook(() => useLayeredStageDocument("actor-a", projectA));
    await waitFor(() => expect(reopened.result.current.document.title).toBe("첫 번째 작품"));
    expect(reopened.result.current.canUndo).toBe(false);
    expect((await loadWorkbenchFromLocalDb("actor-a", projectB))?.title).toBe("다른 작품");
    expect((await loadWorkbenchFromLocalDb("actor-a", layeredProjectDocumentId("local")))?.title).toBe("기본");
    expect(await loadWorkbenchFromLocalDb("actor-b", projectA)).toBeNull();
    expect(() => reopened.result.current.edit((doc) => ({ ...doc, documentId: projectB }))).toThrow(/다른 작품/u);
    await expect(reopened.result.current.importDocument({ ...incoming, documentId: projectB }, reopened.result.current.revision,
      reopened.result.current.documentIdentity)).rejects.toThrow(/현재 작업/u);
    expect((await loadWorkbenchFromLocalDb("actor-a", projectB))?.title).toBe("다른 작품");
  });
});
