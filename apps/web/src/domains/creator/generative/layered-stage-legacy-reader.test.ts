import { IDBDatabase, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";

import "./__tests__/layered-stage-storage-fixture";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { loadDocumentLayerRecipes } from "./layered-stage-comfy-recipe-store";
import { readLegacyLayeredStageDocument } from "./layered-stage-legacy-reader";
import { loadWorkbenchFromLocalDb, serializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";

const name = "toonstudio-layered-stage-db";
const doc = "local-layered-document";
const fixture = (title = "이전 원고", documentId = doc) => serializeWorkbench({ ...createInitialWorkbenchState(1, 1), title, documentId }, "2026-12-09T00:00:00.000Z");
async function seed(factory: IDBFactory, entries: readonly [string, unknown][]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const open = factory.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("documents");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("documents", "readwrite");
      for (const [key, value] of entries) tx.objectStore("documents").put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("사용자 명시 이전 원고 가져오기의 읽기 전용 경계", () => {
  it("canonical 제품 부팅은 이전 IDB 및 localStorage를 열거나 읽지 않는다", async () => {
    const factory = new IDBFactory();
    vi.stubGlobal("indexedDB", factory);
    const open = vi.spyOn(factory, "open");
    const legacyGet = vi.fn(() => { throw new Error("boot must not read legacy"); });
    vi.stubGlobal("localStorage", { getItem: legacyGet });
    expect(await loadWorkbenchFromLocalDb("actor-a")).toBeNull();
    expect(await loadDocumentLayerRecipes("actor-a", doc)).toEqual({});
    expect(open).not.toHaveBeenCalled();
    expect(legacyGet).not.toHaveBeenCalled();
  });

  it("없는 DB를 만들지 않고 부재만 null로 반환한다", async () => {
    const factory = new IDBFactory();
    const open = vi.spyOn(factory, "open");
    expect(await readLegacyLayeredStageDocument("actor-a", doc, factory)).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(await factory.databases()).toEqual([]);
  });

  it("계정·문서 정확한 한 key를 readonly로 읽고 typed array와 원본을 보존한다", async () => {
    const factory = new IDBFactory();
    await seed(factory, [[workbenchStorageKey("actor-a", doc), fixture()],
      [workbenchStorageKey("actor-b", doc), fixture("B 원고")],
      [workbenchStorageKey("actor-a", "second"), fixture("다른 문서", "second")]]);
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    const get = vi.spyOn(IDBObjectStore.prototype, "get");
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    const add = vi.spyOn(IDBObjectStore.prototype, "add");
    const remove = vi.spyOn(IDBObjectStore.prototype, "delete");
    const restored = await readLegacyLayeredStageDocument("actor-a", doc, factory);
    expect(restored?.title).toBe("이전 원고");
    expect(transaction).toHaveBeenCalledExactlyOnceWith("documents", "readonly");
    expect(get).toHaveBeenCalledExactlyOnceWith(workbenchStorageKey("actor-a", doc));
    const layer = restored?.layers[0];
    expect(layer?.kind === "raster" && layer.rgba).toBeInstanceOf(Uint8Array);
    if (layer?.kind === "raster") layer.rgba[0] = 177;
    const again = await readLegacyLayeredStageDocument("actor-a", doc, factory);
    const original = again?.layers[0];
    expect(original?.kind === "raster" ? original.rgba[0] : null).toBe(0);
    expect(await readLegacyLayeredStageDocument(null, doc, factory)).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("손상 및 다른 documentId의 원문은 실패로 알리고 그대로 남긴다", async () => {
    const factory = new IDBFactory();
    await seed(factory, [[workbenchStorageKey("actor-a", doc), { version: 999, original: "do not discard" }]]);
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow();
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
    put.mockRestore();
    await seed(factory, [[workbenchStorageKey("actor-a", doc), fixture("다른 원고", "wrong-document")]]);
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow(/식별자/u);
  });

  it("목록 확인 실패는 부재로 숨기지 않는다", async () => {
    const factory = new IDBFactory();
    vi.spyOn(factory, "databases").mockRejectedValue(new Error("enumeration unavailable"));
    const open = vi.spyOn(factory, "open");
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow(/읽지 못/u);
    expect(open).not.toHaveBeenCalled();
  });

  it("databases()가 멈춰도 전체 5초 제한을 적용하며 늦은 목록으로 DB를 열지 않는다", async () => {
    vi.useFakeTimers();
    const factory = new IDBFactory();
    let finish: (entries: IDBDatabaseInfo[]) => void = () => undefined;
    vi.spyOn(factory, "databases").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const open = vi.spyOn(factory, "open");
    const result = readLegacyLayeredStageDocument("actor-a", doc, factory);
    const rejected = expect(result).rejects.toThrow(/읽지 못/u);
    await vi.advanceTimersByTimeAsync(5_000);
    await rejected;
    finish([{ name, version: 1 }]);
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("open 동기 실패도 타이머를 정리하고 실패를 반환한다", async () => {
    vi.useFakeTimers();
    const factory = new IDBFactory();
    vi.spyOn(factory, "databases").mockResolvedValue([{ name, version: 1 }]);
    vi.spyOn(factory, "open").mockImplementation(() => { throw new Error("open blocked"); });
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow(/읽지 못/u);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("목록 조회 후 삭제된 DB는 upgrade를 abort해 새 빈 DB를 만들지 않는다", async () => {
    const factory = new IDBFactory();
    const actualDatabases = factory.databases.bind(factory);
    vi.spyOn(factory, "databases").mockResolvedValue([{ name, version: 1 }]);
    await expect(readLegacyLayeredStageDocument("actor-a", doc, factory)).rejects.toThrow(/읽지 못/u);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await actualDatabases()).toEqual([]);
  });

  it.each(["blocked", "timeout"] as const)("%s를 부재로 바꾸지 않고 늦게 열린 연결을 닫는다", async (mode) => {
    vi.useFakeTimers();
    const close = vi.fn();
    const request = { result: { close } } as unknown as IDBOpenDBRequest;
    const factory = new IDBFactory();
    vi.spyOn(factory, "databases").mockResolvedValue([{ name, version: 1 }]);
    vi.spyOn(factory, "open").mockReturnValue(request);
    const result = readLegacyLayeredStageDocument("actor-a", doc, factory);
    const rejected = expect(result).rejects.toThrow(mode === "blocked" ? /다른 탭/u : /읽지 못/u);
    await vi.advanceTimersByTimeAsync(0);
    if (mode === "blocked") request.onblocked?.call(request, new Event("blocked") as IDBVersionChangeEvent);
    else await vi.advanceTimersByTimeAsync(5_000);
    await rejected;
    request.onsuccess?.call(request, new Event("success"));
    expect(close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
