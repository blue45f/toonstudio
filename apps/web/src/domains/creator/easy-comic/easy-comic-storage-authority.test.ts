// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { easyComicLibraryKey, readEasyComicLibrary, saveEasyComicProject } from "./easy-comic-project-library";
import { easyComicRecoveryRepository, type EasyComicRecoveryRecord } from "./easy-comic-project-recovery";

const runtime = vi.hoisted(() => ({ acquire: vi.fn(), ownership: vi.fn(), retry: vi.fn() }));
vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: runtime.acquire,
  resetFailedStudioLocalDatabaseOwnership: runtime.ownership,
  retryFailedStudioLocalDatabaseOpen: runtime.retry,
}));

const rows = new Map<string, string>();
const keyValue = {
  get: vi.fn(async (key: string) => rows.get(key)),
  set: vi.fn(async (key: string, value: string) => { rows.set(key, value); }),
};
const database = {
  asAsyncKeyValueStore: vi.fn<(namespace: string) => typeof keyValue>(() => keyValue),
};
const recoveryRecords: EasyComicRecoveryRecord[] = [];

function observeBrowserStorage() {
  return {
    get: vi.spyOn(Storage.prototype, "getItem"),
    set: vi.spyOn(Storage.prototype, "setItem"),
    remove: vi.spyOn(Storage.prototype, "removeItem"),
  };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  rows.clear();
  keyValue.get.mockClear();
  keyValue.set.mockClear();
  database.asAsyncKeyValueStore.mockClear();
  runtime.acquire.mockReset().mockResolvedValue(database);
  runtime.ownership.mockReset().mockResolvedValue(false);
  runtime.retry.mockReset().mockResolvedValue(false);
});
afterEach(() => {
  const repository = easyComicRecoveryRepository();
  for (const record of recoveryRecords.splice(0).reverse()) repository.clear(record);
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("쉬운 만화의 실제 제품 저장 권한", () => {
  it("기본 보관함은 지정 SQLite namespace에만 저장하고 브라우저 KV를 읽거나 쓰지 않는다", async () => {
    const browser = observeBrowserStorage();
    const project = createStarterEasyComicProject();
    const saved = await saveEasyComicProject("authority-writer", project, "작품", null, () => true);
    const restored = await readEasyComicLibrary("authority-writer", () => true);

    expect(database.asAsyncKeyValueStore.mock.calls).toEqual([
      ["studio-easy-comic-projects"], ["studio-easy-comic-projects"],
    ]);
    expect([...rows.keys()]).toEqual([easyComicLibraryKey("authority-writer")]);
    expect(keyValue.set).toHaveBeenCalledOnce();
    expect(restored.entries).toEqual([saved.entry]);
    expect(restored.entries[0]?.project).toEqual(project);
    expect(browser.get).not.toHaveBeenCalled();
    expect(browser.set).not.toHaveBeenCalled();
    expect(browser.remove).not.toHaveBeenCalled();
  });

  it("SQLite 개방 실패는 읽기와 저장 모두 실패하며 localStorage·sessionStorage로 우회하지 않는다", async () => {
    const browser = observeBrowserStorage();
    runtime.acquire.mockRejectedValue(new Error("SQLite worker 개방 실패"));

    await expect(readEasyComicLibrary("authority-unavailable", () => true)).rejects.toMatchObject({ code: "unavailable" });
    await expect(saveEasyComicProject("authority-unavailable", createStarterEasyComicProject(), "", null, () => true))
      .rejects.toMatchObject({ code: "unavailable" });

    expect(database.asAsyncKeyValueStore).not.toHaveBeenCalled();
    expect(keyValue.set).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
    expect(browser.get).not.toHaveBeenCalled();
    expect(browser.set).not.toHaveBeenCalled();
    expect(browser.remove).not.toHaveBeenCalled();
    expect(runtime.retry).not.toHaveBeenCalled();
  });

  it("실제 singleton은 sessionStorage에만 복구 초안을 쓰며 원장과 구분하고 clear로 정리한다", async () => {
    const browser = observeBrowserStorage();
    const repository = easyComicRecoveryRepository();
    expect(easyComicRecoveryRepository()).toBe(repository);
    const project = createStarterEasyComicProject();
    const record = repository.write({ ownerId: "authority-recovery", project, folder: "미저장", revision: null });
    recoveryRecords.push(record);
    const key = "toonstudio:easy-comic:recovery:v1:actor:authority-recovery";

    expect(browser.set).toHaveBeenCalledOnce();
    expect(browser.set).toHaveBeenCalledWith(key, record.raw);
    expect(browser.set.mock.contexts).toEqual([sessionStorage]);
    expect(sessionStorage.getItem(key)).toBe(record.raw);
    expect(repository.read("authority-recovery")).toBe(record);
    expect(repository.read("authority-another")).toBeNull();
    expect(runtime.acquire).not.toHaveBeenCalled();
    expect((await readEasyComicLibrary("authority-recovery", () => true)).entries).toEqual([]);
    expect(keyValue.set).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
    expect(localStorage.length).toBe(0);

    repository.clear(record);
    expect(browser.remove).toHaveBeenCalledOnce();
    expect(browser.remove).toHaveBeenCalledWith(key);
    expect(browser.remove.mock.contexts).toEqual([sessionStorage]);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(repository.read("authority-recovery")).toBeNull();
    expect(keyValue.set).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
  });

  it("제품 복구 factory는 계정 키와 본문 owner가 다른 초안을 거절하고 원본을 덮거나 지우지 않는다", () => {
    const project = createStarterEasyComicProject();
    const key = "toonstudio:easy-comic:recovery:v1:actor:authority-mismatch";
    const original = JSON.stringify({ version: 1, ownerId: "another-owner", project, folder: "", revision: null });
    sessionStorage.setItem(key, original);
    const browser = observeBrowserStorage();
    const repository = easyComicRecoveryRepository();

    expect(() => repository.read("authority-mismatch")).toThrow("invalid");
    const record = repository.write({ ownerId: "authority-mismatch", project, folder: "새 편집", revision: null });
    recoveryRecords.push(record);
    repository.clear(record);

    expect(sessionStorage.getItem(key)).toBe(original);
    expect(browser.set).not.toHaveBeenCalled();
    expect(browser.remove).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(runtime.acquire).not.toHaveBeenCalled();
    expect(keyValue.set).not.toHaveBeenCalled();
  });
});
