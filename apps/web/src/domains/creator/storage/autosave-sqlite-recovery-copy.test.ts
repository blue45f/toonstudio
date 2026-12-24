/** 복구본을 워커 안에서 베끼든 행을 읽어 와 다시 적든, 어디서 끊겨도 남는 원고는 같아야 한다. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseStudioAutosave, type StudioAutosavePayload } from "../studio-autosave";
import { openStudioLocalDatabase, type StudioLocalDatabase } from "../workspace/local-database";
import { createStudioLocalDatabaseWorkerProxy, type StudioLocalDatabaseWorkerLike } from "../workspace/local-database-worker-client";
import { attachStudioLocalDatabaseWorkerHost } from "../workspace/local-database-worker-host";

import { createStudioAutosaveSqliteStore, STUDIO_AUTOSAVE_SQLITE_NAMESPACE as NAMESPACE } from "./autosave-sqlite-store";
import { CHANGED, FIRST, image, KEY, plainSqliteRow, plainText, RECOVERY_KEY, saved, SECOND } from "./autosave-written-bytes.test-fixture";
import { canCopyStudioKeyValues, type StudioCopyingKeyValueDatabase } from "./studio-local-conditional-writes";

import type { StudioLocalDatabaseWorkerDatabase } from "../workspace/local-database-worker-database";

const TEXT = { id: "t", type: "text", text: "대사 😀 \"따옴표\"" };
const VERSIONS: readonly StudioAutosavePayload[] = [
  saved(0, [image("a", FIRST), TEXT]), saved(1, [image("a", CHANGED), TEXT]), saved(2, [image("a", CHANGED), image("b", SECOND), TEXT]), saved(3, [TEXT]),
];
const versionOf = (document: unknown): number =>
  VERSIONS.findIndex((payload) => JSON.stringify(parseStudioAutosave(plainText(payload))) === JSON.stringify(document));

type Failure = "기록하지 못함" | "기록했지만 응답을 잃음";
interface Fault {
  /** 이 키에 쓰는 모든 시도가 실패한다. */
  readonly target: string;
  readonly failure: Failure;
}

const opened: { close(): Promise<void> }[] = [];
afterEach(async () => { await Promise.all(opened.splice(0).map((database) => database.close())); });

/** 실제 SQLite 앞에서 정한 자리의 읽기와 쓰기를 끊는다. `copies` 가 아니면 행을 베끼는 능력이 없는 앞 판의 데이터베이스다. */
async function openPort(copies: boolean) {
  const database = await openStudioLocalDatabase({ vfs: "memory" });
  opened.push(database);
  if (!canCopyStudioKeyValues(database)) throw new Error("실제 데이터베이스는 행을 베낄 수 있어야 해요.");
  const calls: string[] = [];
  const state = { fault: null as Fault | null, unreadable: false, beforeCopy: async (): Promise<void> => undefined };
  const writing = async <T>(target: string, run: () => Promise<T>): Promise<T> => {
    const failure = state.fault?.target === target ? state.fault.failure : null;
    const written = failure === "기록하지 못함" ? null : await run();
    if (failure || written === null) throw new Error("데이터베이스 응답이 끊겼어요.");
    return written;
  };
  const read = async <T>(run: () => Promise<T>): Promise<T> => {
    if (state.unreadable) throw new Error("데이터베이스를 읽을 수 없어요.");
    return run();
  };
  const port: Pick<StudioLocalDatabase, "kvGet" | "kvSet"> & Partial<Pick<StudioCopyingKeyValueDatabase, "kvCompareAndCopy">> = {
    kvGet: (namespace, key) => { calls.push(`읽기 ${key}`); return read(() => database.kvGet(namespace, key)); },
    kvSet: async (namespace, key, value) => { calls.push(`쓰기 ${key}`); await writing(key, async () => { await database.kvSet(namespace, key, value); return true; }); },
    ...(copies ? {
      kvCompareAndCopy: async (namespace, source, target, expected) => {
        calls.push(`베끼기 ${target}`);
        await state.beforeCopy();
        return read(() => writing(target, () => database.kvCompareAndCopy(namespace, source, target, expected)));
      },
    } satisfies Pick<StudioCopyingKeyValueDatabase, "kvCompareAndCopy"> : {}),
  };
  const rows = () => Promise.all([KEY, RECOVERY_KEY].map((key) => database.kvGet(NAMESPACE, key)));
  return { database, port, state, calls, rows, store: createStudioAutosaveSqliteStore(port) };
}

const PATHS = [["워커가 베낄 때", true], ["읽어 와 다시 적을 때", false]] as const;

describe.each(PATHS)("%s", (_path, copies) => {
  async function savedTwice() {
    const opened = await openPort(copies);
    await opened.store.write(KEY, VERSIONS[0]);
    await opened.store.write(KEY, VERSIONS[1]);
    opened.calls.length = 0;
    return opened;
  }

  it("저장마다 앞서 확정한 행이 복구본이 된다", async () => {
    const { store, rows, calls } = await savedTwice();
    for (const [before, next] of [[1, 2], [2, 0], [0, 3]] as const) {
      await store.write(KEY, VERSIONS[next]);
      const [primary, recovery] = await rows();
      expect(primary === plainSqliteRow(VERSIONS[next])).toBe(true);
      expect(recovery === plainSqliteRow(VERSIONS[before])).toBe(true);
    }
    expect(calls).toEqual(Array.from({ length: 3 }, () => (copies
      ? [`베끼기 ${RECOVERY_KEY}`, `쓰기 ${KEY}`] : [`읽기 ${KEY}`, `쓰기 ${RECOVERY_KEY}`, `쓰기 ${KEY}`])).flat());
  });

  it.each([
    [RECOVERY_KEY, "기록하지 못함", true, 2, 0], [RECOVERY_KEY, "기록했지만 응답을 잃음", true, 2, 1],
    [KEY, "기록하지 못함", false, 1, 1], [KEY, "기록했지만 응답을 잃음", false, 2, 1],
  ] as const)("%s 행을 %s: 온전한 원고 둘이 남고 다음 저장이 바로잡는다", async (target, failure, expectedAck, primary, recovery) => {
    const { store, port, state, rows } = await savedTwice();
    state.fault = { target, failure };
    expect(await store.write(KEY, VERSIONS[2]).then(() => true, () => false)).toBe(expectedAck);
    state.fault = null;
    const [primaryRow, recoveryRow] = await rows();
    expect(primaryRow === plainSqliteRow(VERSIONS[primary])).toBe(true);
    expect(recoveryRow === plainSqliteRow(VERSIONS[recovery])).toBe(true);
    const reopened = await createStudioAutosaveSqliteStore(port).read(KEY);
    expect(reopened?.state === "snapshot" ? versionOf(reopened.payload) : -1).toBe(primary);

    await store.write(KEY, VERSIONS[3]);
    const [nextPrimary, nextRecovery] = await rows();
    expect(nextPrimary === plainSqliteRow(VERSIONS[3])).toBe(true);
    expect(nextRecovery === plainSqliteRow(VERSIONS[primary])).toBe(true);
  });

  it("앞 저장본을 읽지 못하면 아무것도 덮지 않는다", async () => {
    const { store, state, rows } = await savedTwice();
    const before = await rows();
    state.unreadable = true;
    await expect(store.write(KEY, VERSIONS[2])).rejects.toThrow("읽을 수 없어요");
    expect(await rows()).toEqual(before);
    state.unreadable = false;
    await store.write(KEY, VERSIONS[2]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[1])).toBe(true);
  });

  /** 이 저장소가 확정한 뒤 다른 기록이 주 저장본 자리를 바꿔 놓았을 때, 셋째 저장 뒤에 남는 복구본. */
  const committed = plainSqliteRow(VERSIONS[1]);
  const newerApp = JSON.stringify({ ...JSON.parse(plainSqliteRow(VERSIONS[3])) as object, version: 99 });
  it.each<[string, string | null, "그 행" | "앞 복구본" | "저장 거절"]>([
    ["다른 탭이 새 원고를 적었으면", plainSqliteRow(saved(9, [image("a", SECOND)])), "그 행"],
    ["그림 글자만 상했으면", committed.replace(CHANGED.slice(500, 520), "A".repeat(20)), "그 행"],
    ["중간에서 잘렸으면", committed.slice(0, 40_000), "앞 복구본"],
    ["읽을 수 없게 상했으면", committed.replace(CHANGED.slice(500, 502), '"}'), "앞 복구본"],
    ["지워졌으면", null, "앞 복구본"],
    ["더 최신 앱이 적었으면", newerApp, "저장 거절"],
  ])("주 저장본을 %s 지금 데이터베이스에 있는 행으로 판단한다", async (_name, changed, kept) => {
    const { database, store, rows } = await savedTwice();
    if (changed === null) await database.kvDelete(NAMESPACE, KEY);
    else await database.kvSet(NAMESPACE, KEY, changed);
    const before = await rows();
    const written = store.write(KEY, VERSIONS[2]);
    if (kept === "저장 거절") {
      await expect(written).rejects.toThrow();
      expect(await rows()).toEqual(before);
      return;
    }
    await written;
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === (kept === "그 행" ? changed : plainSqliteRow(VERSIONS[0]))).toBe(true);
  });

  it("되살릴 수 없는 원고를 확정했으면 앞 복구본을 지킨다", async () => {
    const { store, rows } = await savedTwice();
    // 등장인물만 있고 쪽이 없는 원고는 내용이 있다고 보지만 다시 열 수는 없다. 그림이 들어 있어 저장소가 기억하는 원고다.
    await store.write(KEY, { version: 2, savedAt: saved(5, []).savedAt, pagesList: [], characterBible: { characters: [{ id: "c", portrait: SECOND }] } });
    await store.write(KEY, VERSIONS[2]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[1])).toBe(true);
  });

  it("긴급 저장으로 시작했어도 복구본이 더 최신 앱의 것인지 확인하기 전에는 덮지 않는다", async () => {
    const { database, store, rows } = await openPort(copies);
    await database.kvSet(NAMESPACE, RECOVERY_KEY, newerApp);
    await store.write(KEY, VERSIONS[0], { mode: "emergency" });
    await expect(store.write(KEY, VERSIONS[1])).rejects.toThrow();
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[0])).toBe(true);
    expect(recovery).toBe(newerApp);
  });

  it("긴급 저장이 더 최신 앱의 주 저장본을 덮었어도 그 앱이 남긴 복구본은 지킨다", async () => {
    const { database, store, rows } = await savedTwice();
    // 더 최신 앱이 두 번 저장해 복구본까지 그 앱의 원고가 되었다.
    await database.kvSet(NAMESPACE, RECOVERY_KEY, newerApp);
    await database.kvSet(NAMESPACE, KEY, newerApp.replace(VERSIONS[3].savedAt, VERSIONS[2].savedAt));
    await store.write(KEY, VERSIONS[2], { mode: "emergency" });
    await expect(store.write(KEY, VERSIONS[1])).rejects.toMatchObject({ name: "StudioAutosaveUnsupportedVersionError" });
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery).toBe(newerApp);
  });

  it("그림이 없는 원고는 글을 붙잡아 두지 않고, 다음 저장이 행을 읽어 복구본으로 옮긴다", async () => {
    const { store, rows, calls } = await savedTwice();
    await store.write(KEY, VERSIONS[3]);
    calls.length = 0;
    await store.write(KEY, VERSIONS[2]);
    expect(calls).toEqual([`읽기 ${KEY}`, `읽기 ${RECOVERY_KEY}`, `쓰기 ${RECOVERY_KEY}`, `쓰기 ${KEY}`]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[3])).toBe(true);
  });

  it("긴급 저장은 읽거나 베끼지 않고 부른 그 자리에서 주 저장본을 보낸다", async () => {
    const { store, calls, rows } = await savedTwice();
    const written = store.write(KEY, VERSIONS[2], { mode: "emergency" });
    expect(calls).toEqual([`쓰기 ${KEY}`]);
    await written;
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[0])).toBe(true);
  });
});

describe("워커가 베끼는 저장", () => {
  it("베끼기를 부른 뒤에 행이 바뀌어도 트랜잭션 안에서 읽은 행으로 판단한다", async () => {
    const { database, store, state, rows, calls } = await openPort(true);
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    const other = plainSqliteRow(saved(9, [image("a", SECOND)]));
    state.beforeCopy = async () => { state.beforeCopy = async () => undefined; await database.kvSet(NAMESPACE, KEY, other); };
    calls.length = 0;
    await store.write(KEY, VERSIONS[2]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === other).toBe(true);
    expect(calls).toEqual([`베끼기 ${RECOVERY_KEY}`, `읽기 ${KEY}`, `읽기 ${RECOVERY_KEY}`, `쓰기 ${RECOVERY_KEY}`, `쓰기 ${KEY}`]);
  });

  it.each([["보통", undefined], ["긴급", { mode: "emergency" }]] as const)("베끼는 도중 온 %s 저장이 마지막에 남고, 그 원고가 다음 복구본이 된다", async (_name, options) => {
    const { store, state, rows } = await openPort(true);
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    state.beforeCopy = () => { state.beforeCopy = async () => undefined; entered.resolve(); return released.promise; };
    const slow = store.write(KEY, VERSIONS[0]);
    await entered.promise;
    await store.write(KEY, VERSIONS[2], options);
    released.resolve();
    await slow;
    expect((await rows())[0] === plainSqliteRow(VERSIONS[2])).toBe(true);
    await store.write(KEY, VERSIONS[3]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[3])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[2])).toBe(true);
  });

  it.each(["그림을 모두 지운 원고를 저장하면", "원고를 지우면"])("%s 앞서 잰 그림의 글도 놓는다", async (action) => {
    const { store } = await openPort(true);
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[0]);
    const measured = vi.spyOn(TextEncoder.prototype, "encodeInto");
    const pictures = () => measured.mock.calls.filter(([text]) => text.startsWith("data:image/png")).length;
    try {
      await store.write(KEY, VERSIONS[0]);
      expect(pictures()).toBe(0);
      await (action.startsWith("그림") ? store.write(KEY, VERSIONS[3]) : store.clear(KEY));
      await store.write(KEY, VERSIONS[0]);
      await store.write(KEY, VERSIONS[0]);
      expect(pictures()).toBe(1);
    } finally {
      measured.mockRestore();
    }
  });

  it("베끼기만 한 번 실패하면 행을 읽어 와 복구본을 적는다", async () => {
    const { store, state, rows } = await openPort(true);
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    state.beforeCopy = () => Promise.reject(new Error("워커가 요청을 받지 못했어요."));
    await store.write(KEY, VERSIONS[2]);
    const [primary, recovery] = await rows();
    expect(primary === plainSqliteRow(VERSIONS[2])).toBe(true);
    expect(recovery === plainSqliteRow(VERSIONS[1])).toBe(true);
  });

  it("실제 워커 규약을 거쳐도 앞 저장본은 스레드를 건너지 않는다", async () => {
    let crossed = 0;
    let request: (event: { readonly data: unknown }) => void = () => undefined;
    const worker: StudioLocalDatabaseWorkerLike = {
      onmessage: null, onerror: null, onmessageerror: null, terminate: () => undefined,
      postMessage: (message) => { crossed += JSON.stringify(message).length; const data: unknown = structuredClone(message); queueMicrotask(() => request({ data })); },
    };
    attachStudioLocalDatabaseWorkerHost({
      postMessage: (message) => { crossed += JSON.stringify(message).length; worker.onmessage?.({ data: structuredClone(message) }); },
      addEventListener: (_type, listener) => { request = listener; },
    }, { openDatabase: async () => await openStudioLocalDatabase({ vfs: "memory" }) as StudioLocalDatabaseWorkerDatabase });
    const database = createStudioLocalDatabaseWorkerProxy({ workerFactory: () => worker });
    opened.push(database);
    const store = createStudioAutosaveSqliteStore(database);
    await store.write(KEY, VERSIONS[0]);
    await store.write(KEY, VERSIONS[1]);
    crossed = 0;
    await store.write(KEY, VERSIONS[2]);
    // 새 주 저장본 하나와 짧은 목록만 오간다.
    expect(crossed).toBeLessThan(JSON.stringify(plainSqliteRow(VERSIONS[2])).length + 3_000);
    expect(await database.kvGet(NAMESPACE, RECOVERY_KEY) === plainSqliteRow(VERSIONS[1])).toBe(true);
    expect(await database.kvGet(NAMESPACE, KEY) === plainSqliteRow(VERSIONS[2])).toBe(true);
  });
});
