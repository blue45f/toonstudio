import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeAutosaveJournal, payload, session } from "../live/studio-autosave-opfs-test-fixtures";
import { serializeStudioAutosave, studioLifecycleAutosaveSidecarKey } from "../studio-autosave";
import { reconcileStudioAutosaveWithOpfsPrimary } from "../storage/autosave-opfs-session";

import type { StudioAutosaveStorage } from "../studio-autosave";
import type { StudioAutosaveSqlitePort, StudioAutosaveSqliteReadResult } from "../storage/autosave-sqlite-store";

const KEY = "toonstudio-studio-autosave:v12:guest:work:recovery-read-only";
const OLDER = "2026-07-30T01:00:00.000Z";
const SAVED = "2026-07-30T02:00:00.000Z";
const LATER = "2026-07-30T03:00:00.000Z";

function fixture() {
  const journal = new FakeAutosaveJournal();
  const target = session(journal, KEY);
  const values = new Map([
    [KEY, serializeStudioAutosave(payload(OLDER, "browser-backup"))],
    [studioLifecycleAutosaveSidecarKey(KEY), serializeStudioAutosave(payload(OLDER, "sidecar-backup"))],
  ]);
  const storage = {
    getItem: vi.fn<StudioAutosaveStorage["getItem"]>((key) => values.get(key) ?? null),
    setItem: vi.fn<StudioAutosaveStorage["setItem"]>((key, value) => { values.set(key, value); }),
    removeItem: vi.fn<StudioAutosaveStorage["removeItem"]>((key) => { values.delete(key); }),
  };
  const sqlite = {
    read: vi.fn<StudioAutosaveSqlitePort["read"]>().mockResolvedValue(null),
    write: vi.fn<StudioAutosaveSqlitePort["write"]>().mockResolvedValue(undefined),
    clear: vi.fn<StudioAutosaveSqlitePort["clear"]>().mockResolvedValue(undefined),
  };
  // 테스트의 기존 저장본 작성이 끝난 뒤부터 복구 조회의 모든 변경 경로를 관찰한다.
  const observeMutations = () => {
    const mutations = [
      vi.spyOn(target, "write"), vi.spyOn(target, "clear"),
      vi.spyOn(journal, "acquireWriter"), vi.spyOn(journal, "renewWriter"),
      vi.spyOn(journal, "releaseWriter"), vi.spyOn(journal, "appendCheckpoint"),
      vi.spyOn(journal, "evictObsolete"), sqlite.write, sqlite.clear,
      storage.setItem, storage.removeItem,
    ];
    const entries = [...journal.entries];
    const bytes = [...journal.payloads].map(([key, value]) => [key, Uint8Array.from(value)]);
    const browser = [...values];
    return () => {
      for (const mutation of mutations) expect(mutation).not.toHaveBeenCalled();
      expect(journal.entries).toEqual(entries);
      expect([...journal.payloads]).toEqual(bytes);
      expect([...values]).toEqual(browser);
    };
  };
  return { journal, target, storage, values, sqlite, observeMutations };
}

function snapshot(savedAt: string, id: string): StudioAutosaveSqliteReadResult {
  return { state: "snapshot", savedAt, payload: payload(savedAt, id) };
}

afterEach(() => vi.restoreAllMocks());

describe("복구 후보의 읽기 전용 조회", () => {
  it.each([OLDER, SAVED])("OPFS가 최신이거나 동률이면 원래 후보를 고르고 SQLite·브라우저에 쓰지 않는다 (%s)", async (sqliteSavedAt) => {
    const f = fixture();
    await f.target.write(payload(SAVED, "opfs-stroke"));
    f.sqlite.read.mockResolvedValue(snapshot(sqliteSavedAt, "sqlite-stroke"));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      authority: "opfs-journal", durability: "durable", migratedToOpfs: false,
      candidate: { key: KEY, sequence: 1, revision: 1, payload: { pagesList: [{ elements: [{ id: "opfs-stroke" }] }] } },
    });
    expect(f.sqlite.read).toHaveBeenCalledExactlyOnceWith(KEY);
    unchanged();
  });

  it("더 최신인 SQLite 후보를 OPFS로 복사하지 않고 원래 권위로 반환한다", async () => {
    const f = fixture();
    await f.target.write(payload(OLDER, "previous-opfs"));
    f.sqlite.read.mockResolvedValue(snapshot(SAVED, "sqlite-stroke"));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      authority: "sqlite-fallback", durability: "durable", migratedToOpfs: false,
      candidate: { key: KEY, sequence: null, revision: null, payload: { pagesList: [{ elements: [{ id: "sqlite-stroke" }] }] } },
    });
    unchanged();
  });

  it.each(["opfs", "sqlite"] as const)("%s 삭제 표식이 동률의 그림보다 우선하며 어느 저장소도 지우지 않는다", async (source) => {
    const f = fixture();
    await f.target.write(payload(SAVED, "opfs-stroke"));
    if (source === "opfs") {
      await f.target.clear(SAVED);
      f.sqlite.read.mockResolvedValue(snapshot(SAVED, "sqlite-stroke"));
    } else {
      f.sqlite.read.mockResolvedValue({ state: "cleared", savedAt: SAVED });
    }
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toEqual({
      candidate: null, compatibilityCandidate: null,
      authority: source === "opfs" ? "opfs-journal" : "sqlite-fallback",
      durability: "none", migratedToOpfs: false,
    });
    unchanged();
  });

  it("새 브라우저 사본은 내구 후보를 대체하지 않고 별도 호환 후보로 남는다", async () => {
    const f = fixture();
    await f.target.write(payload(SAVED, "durable-stroke"));
    f.values.set(studioLifecycleAutosaveSidecarKey(KEY), serializeStudioAutosave(payload(LATER, "new-sidecar")));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      authority: "opfs-journal", durability: "durable", migratedToOpfs: false,
      candidate: { payload: { pagesList: [{ elements: [{ id: "durable-stroke" }] }] } },
      compatibilityCandidate: {
        key: studioLifecycleAutosaveSidecarKey(KEY), authority: "browser-storage-compatibility",
        payload: { pagesList: [{ elements: [{ id: "new-sidecar" }] }] },
      },
    });
    unchanged();
  });

  it.each([false, true])("브라우저만 남았거나 삭제 표식보다 새로우면 호환 전용을 유지한다 (삭제 표식: %s)", async (hasTombstone) => {
    const f = fixture();
    if (hasTombstone) await f.target.clear(SAVED);
    f.values.set(KEY, serializeStudioAutosave(payload(LATER, "browser-only")));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      authority: "browser-storage-compatibility", durability: "compatibility-only", migratedToOpfs: false,
      candidate: { key: KEY, payload: { pagesList: [{ elements: [{ id: "browser-only" }] }] } },
    });
    expect(result.candidate).toBe(result.compatibilityCandidate);
    unchanged();
  });

  it.each(["opfs", "sqlite"] as const)("%s 읽기 실패를 확정 빈 문서로 바꾸지 않는다", async (failed) => {
    const f = fixture();
    f.values.clear();
    if (failed === "opfs") vi.spyOn(f.journal, "scan").mockRejectedValueOnce(new Error("OPFS read failed"));
    else f.sqlite.read.mockRejectedValueOnce(new Error("SQLite read failed"));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      candidate: null, emptyReadIncomplete: true, migratedToOpfs: false,
      authority: failed === "opfs" ? "sqlite-fallback" : "opfs-journal", durability: "none",
    });
    unchanged();
  });

  it.each(["opfs", "sqlite"] as const)("%s 읽기가 실패해도 다른 내구 저장소의 실제 후보를 보존한다", async (failed) => {
    const f = fixture();
    f.values.clear();
    await f.target.write(payload(SAVED, "opfs-stroke"));
    f.sqlite.read.mockResolvedValue(snapshot(SAVED, "sqlite-stroke"));
    if (failed === "opfs") vi.spyOn(f.journal, "scan").mockRejectedValueOnce(new Error("OPFS read failed"));
    else f.sqlite.read.mockRejectedValueOnce(new Error("SQLite read failed"));
    const unchanged = f.observeMutations();

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY, readOnly: true,
    });

    expect(result).toMatchObject({
      authority: failed === "opfs" ? "sqlite-fallback" : "opfs-journal", durability: "durable", migratedToOpfs: false,
      candidate: { payload: { pagesList: [{ elements: [{ id: failed === "opfs" ? "sqlite-stroke" : "opfs-stroke" }] }] } },
    });
    unchanged();
  });

  it("시작 전에 취소되면 읽기와 쓰기를 모두 시작하지 않는다", async () => {
    const f = fixture();
    const controller = new AbortController();
    controller.abort();
    const read = vi.spyOn(f.target, "readLatest");
    const unchanged = f.observeMutations();

    await expect(reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY,
      readOnly: true, signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });

    expect(read).not.toHaveBeenCalled();
    expect(f.sqlite.read).not.toHaveBeenCalled();
    expect(f.storage.getItem).not.toHaveBeenCalled();
    unchanged();
  });

  it.each(["opfs", "sqlite"] as const)("%s 조회 도중 취소되면 후보를 성공으로 반환하거나 저장소를 바꾸지 않는다", async (aborted) => {
    const f = fixture();
    await f.target.write(payload(SAVED, "opfs-stroke"));
    const controller = new AbortController();
    const readLatest = f.target.readLatest.bind(f.target);
    const read = vi.spyOn(f.target, "readLatest");
    if (aborted === "sqlite") {
      f.sqlite.read.mockImplementationOnce(async () => {
        controller.abort();
        return snapshot(SAVED, "sqlite-stroke");
      });
    } else {
      read.mockImplementationOnce(async (signal) => {
        const result = await readLatest(signal);
        controller.abort();
        return result;
      });
    }
    const unchanged = f.observeMutations();

    await expect(reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY,
      readOnly: true, signal: controller.signal,
    })).rejects.toMatchObject({ name: "AbortError" });

    if (aborted === "sqlite") expect(read).not.toHaveBeenCalled();
    else expect(read).toHaveBeenCalledExactlyOnceWith(controller.signal);
    unchanged();
  });

  it.each([undefined, false])("기본 복구 호출은 기존 OPFS 이관·SQLite 복사·호환 정리를 유지한다 (%s)", async (readOnly) => {
    const f = fixture();
    await f.target.write(payload(OLDER, "previous-opfs"));
    f.sqlite.read.mockResolvedValue(snapshot(SAVED, "sqlite-stroke"));
    const write = vi.spyOn(f.target, "write");

    const result = await reconcileStudioAutosaveWithOpfsPrimary({
      session: f.target, sqlite: f.sqlite, storage: f.storage, key: KEY,
      ...(readOnly === undefined ? {} : { readOnly }),
    });

    expect(result).toMatchObject({ authority: "opfs-journal", durability: "durable", migratedToOpfs: true });
    expect(write).toHaveBeenCalledOnce();
    expect(f.sqlite.write).toHaveBeenCalledOnce();
    expect(f.storage.removeItem).toHaveBeenCalledWith(KEY);
    expect(f.storage.removeItem).toHaveBeenCalledWith(studioLifecycleAutosaveSidecarKey(KEY));
    expect(f.values.size).toBe(0);
  });
});
