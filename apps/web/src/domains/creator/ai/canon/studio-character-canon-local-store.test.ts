// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as idb from "@/shared/lib/idb-kv";
import { buildCharacterCanonSheet, emptyCharacterCanonDocument } from "./studio-character-canon";
import {
  browserCharacterCanonLocalStore as store, characterCanonLocalKey, characterCanonPendingKey,
  emptyCanonLocalSnapshot, type CanonLocalSnapshot,
} from "./studio-character-canon-local-store";

function snapshot(name: string, ownerId: string | null = "owner-a"): CanonLocalSnapshot {
  return {
    ...emptyCanonLocalSnapshot(ownerId), dirty: true,
    document: {
      ...emptyCharacterCanonDocument(),
      sheets: [buildCharacterCanonSheet({ name, appearance: "은발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null }, { id: name, now: "2026-12-09T00:00:00.000Z" })],
    },
  };
}

beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("캐논 기기 저장 실패 복구", () => {
  it("구 IDB가 있어도 별도 실패 사본을 먼저 복원하고 검증 뒤에만 지운다", async () => {
    const key = characterCanonLocalKey("owner-a");
    await idb.idbKvSet(key, JSON.stringify(snapshot("이전 편집")));
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false);
    expect(await store.write(snapshot("최신 편집"))).toBe(true);
    expect(await idb.idbKvGet(key)).toContain("이전 편집");
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(characterCanonPendingKey("owner-a"))).toContain("최신 편집");
    expect((await store.read("owner-a")).document).toEqual(snapshot("최신 편집").document);
    expect(await idb.idbKvGet(key)).toContain("최신 편집");
    expect(localStorage.getItem(characterCanonPendingKey("owner-a"))).toBeNull();
  });

  it("복원 중 IDB가 계속 실패하면 최신 사본을 반환하고 남겨 둔다", async () => {
    const key = characterCanonLocalKey("owner-a");
    await idb.idbKvSet(key, JSON.stringify(snapshot("옛 자료")));
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    await store.write(snapshot("미동기화 초안"));
    expect((await store.read("owner-a")).document).toEqual(snapshot("미동기화 초안").document);
    expect(await idb.idbKvGet(key)).toContain("옛 자료");
    expect(localStorage.getItem(characterCanonPendingKey("owner-a"))).toContain("미동기화 초안");
    await store.read("owner-a");
    expect(localStorage.getItem(characterCanonPendingKey("owner-a"))).toBeNull();
    expect(await idb.idbKvGet(key)).toContain("미동기화 초안");
  });

  it("IDB 성공 응답만으로 사본을 지우지 않고 다시 읽은 내용까지 확인한다", async () => {
    const pendingKey = characterCanonPendingKey("owner-a");
    localStorage.setItem(pendingKey, JSON.stringify(snapshot("안전 사본")));
    vi.spyOn(idb, "idbKvGet").mockResolvedValueOnce(JSON.stringify(snapshot("다른 내용")));
    expect((await store.read("owner-a")).document).toEqual(snapshot("안전 사본").document);
    expect(localStorage.getItem(pendingKey)).toContain("안전 사본");
  });

  it("이후 정상 저장은 오래된 실패 사본이 다음 복원에서 되살아나지 않게 정리한다", async () => {
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false);
    await store.write(snapshot("실패 사본"));
    expect(await store.write(snapshot("다음 편집"))).toBe(true);
    expect(localStorage.getItem(characterCanonPendingKey("owner-a"))).toBeNull();
    expect((await store.read("owner-a")).document).toEqual(snapshot("다음 편집").document);
  });

  it("복구 도중 다른 탭이 남긴 새 실패 사본을 삭제하지 않는다", async () => {
    const pendingKey = characterCanonPendingKey("owner-a");
    localStorage.setItem(pendingKey, JSON.stringify(snapshot("먼저 복원")));
    const actualSet = idb.idbKvSet;
    vi.spyOn(idb, "idbKvSet").mockImplementationOnce(async (key, raw) => {
      const result = await actualSet(key, raw);
      localStorage.setItem(pendingKey, JSON.stringify(snapshot("다른 탭 새 편집")));
      return result;
    });
    await store.read("owner-a");
    expect(localStorage.getItem(pendingKey)).toContain("다른 탭 새 편집");
    expect((await store.read("owner-a")).document).toEqual(snapshot("다른 탭 새 편집").document);
  });

  it("실패 사본 정리가 거절돼도 다음 복원에서 이전 편집을 되살리지 않는다", async () => {
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false);
    await store.write(snapshot("오래된 실패 사본"));
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("denied"); });
    expect(await store.write(snapshot("새 편집"))).toBe(true);
    expect((await store.read("owner-a")).document).toEqual(snapshot("새 편집").document);
  });

  it("게스트와 다른 계정의 실패 사본을 섞지 않는다", async () => {
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false);
    await store.write(snapshot("게스트", null));
    vi.mocked(idb.idbKvSet).mockResolvedValueOnce(false);
    await store.write(snapshot("A 자료"));
    expect((await store.read("owner-b")).document.sheets).toHaveLength(0);
    expect((await store.read(null)).document).toEqual(snapshot("게스트", null).document);
    expect((await store.read("owner-a")).document).toEqual(snapshot("A 자료").document);
  });

  it("IDB와 실패 사본 저장이 모두 거절되면 실패를 반환한다", async () => {
    vi.spyOn(idb, "idbKvSet").mockResolvedValueOnce(false);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
    expect(await store.write(snapshot("용량 초과"))).toBe(false);
  });
});
