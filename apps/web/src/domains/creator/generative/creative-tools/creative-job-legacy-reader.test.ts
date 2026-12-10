// @vitest-environment node
import { IDBFactory, IDBDatabase as MemoryDatabase, IDBObjectStore as MemoryTable } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readLegacyCreativeJobs } from "./creative-job-legacy-reader";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
const DATABASE = "toonstudio-creative-media-jobs";
const scope = JSON.stringify(["owner", "project", "fal:" + "a".repeat(64)]);
const other = JSON.stringify(["other", "project", "fal:" + "a".repeat(64)]);
async function seed(factory: IDBFactory, records: unknown[]): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(DATABASE, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("jobs", { keyPath: "key" }).createIndex("scope", "scope"); };
    request.onerror = () => reject(request.error); request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction("jobs", "readwrite");
    for (const record of records) tx.objectStore("jobs").put(record);
    tx.oncomplete = () => { database.close(); resolve(); }; tx.onabort = () => { database.close(); reject(tx.error); };
  });
}
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("이전 제작 저장소의 제한된 읽기", () => {
  it("존재하는 DB를 버전 없이 열고 정확한 범위만 읽기 전용으로 조회한다", async () => {
    const factory = new IDBFactory(); const expected = { key: "selected", scope, payload: "original" };
    await seed(factory, [expected, { key: "other", scope: other, payload: "private" }]);
    const open = vi.spyOn(factory, "open"); const transactions = vi.spyOn(MemoryDatabase.prototype, "transaction");
    const put = vi.spyOn(MemoryTable.prototype, "put"); const remove = vi.spyOn(MemoryTable.prototype, "delete");
    expect(await readLegacyCreativeJobs(scope, () => true, factory)).toEqual([expected]);
    expect(open.mock.calls).toEqual([[DATABASE]]); expect(transactions.mock.calls.every(([, mode]) => mode === "readonly")).toBe(true);
    expect(put).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  it("없는 DB는 새로 만들지 않고 존재 조회 이후 삭제된 DB의 upgrade도 중단한다", async () => {
    const factory = new IDBFactory(); const open = vi.spyOn(factory, "open");
    expect(await readLegacyCreativeJobs(scope, () => true, factory)).toBeNull(); expect(open).not.toHaveBeenCalled();
    const discovery = vi.spyOn(factory, "databases").mockResolvedValue([{ name: DATABASE, version: 1 }]);
    await expect(readLegacyCreativeJobs(scope, () => true, factory)).rejects.toThrow(); discovery.mockRestore();
    expect(await factory.databases()).toEqual([]);
  });

  it("65번째 기록을 발견하면 일부 기록만 반환하지 않는다", async () => {
    const factory = new IDBFactory(); await seed(factory, Array.from({ length: 65 }, (_, index) => ({ key: String(index), scope })));
    await expect(readLegacyCreativeJobs(scope, () => true, factory)).rejects.toThrow();
  });

  it("취소 신호가 이미 있으면 DB 조회를 시작하지 않는다", async () => {
    const factory = new IDBFactory(); const discovery = vi.spyOn(factory, "databases"); const controller = new AbortController(); controller.abort();
    await expect(readLegacyCreativeJobs(scope, Object.assign(() => true, { signal: controller.signal }), factory)).rejects.toMatchObject({ name: "AbortError" });
    expect(discovery).not.toHaveBeenCalled();
  });

  it("5초를 넘긴 발견 결과가 늦게 와도 DB를 뒤늦게 열지 않는다", async () => {
    vi.useFakeTimers(); const factory = new IDBFactory(); const delayed = Promise.withResolvers<IDBDatabaseInfo[]>();
    vi.spyOn(factory, "databases").mockReturnValue(delayed.promise); const open = vi.spyOn(factory, "open");
    const reading = readLegacyCreativeJobs(scope, () => true, factory); const rejected = expect(reading).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5_000); await rejected;
    delayed.resolve([{ name: DATABASE, version: 1 }]); await Promise.resolve(); await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
  });

  it("시간 제한 이후의 늦은 open 성공은 연결을 닫고 레코드를 읽지 않는다", async () => {
    const factory = new IDBFactory(); await seed(factory, [{ key: "selected", scope }]);
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DATABASE); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const close = vi.spyOn(database, "close"); const transaction = vi.spyOn(database, "transaction");
    const delayed: Pick<IDBOpenDBRequest, "result" | "onsuccess" | "onerror" | "onblocked" | "onupgradeneeded"> = {
      result: database, onsuccess: null, onerror: null, onblocked: null, onupgradeneeded: null,
    };
    // 실제 DB 연결을 넘기는 시점만 늦춘다. 읽기와 저장 대역으로 사용하지 않는다.
    vi.spyOn(factory, "open").mockReturnValue(delayed as IDBOpenDBRequest); vi.useFakeTimers();
    const reading = readLegacyCreativeJobs(scope, () => true, factory); const rejected = expect(reading).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5_000); await rejected;
    delayed.onsuccess?.call(delayed as IDBOpenDBRequest, new Event("success"));
    expect(close).toHaveBeenCalledOnce(); expect(transaction).not.toHaveBeenCalled();
  });
});
