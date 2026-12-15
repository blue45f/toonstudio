import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  openStudioLocalDatabase,
  type StudioSqliteApiHandle,
  type StudioSqliteDatabaseHandle,
} from "../workspace/local-database";
import {
  requireStudioAtomicKeyValueDatabase,
  requireStudioEnumerableKeyValueDatabase,
  type StudioAtomicKeyValueDatabase,
} from "./studio-local-conditional-writes";

let sqlite3: StudioSqliteApiHandle;
const opened: StudioAtomicKeyValueDatabase[] = [];

beforeAll(async () => {
  const module = await import("@sqlite.org/sqlite-wasm");
  sqlite3 = await module.default() as unknown as StudioSqliteApiHandle;
});

describe("SQLite 원문 보존 목록 읽기", () => {
  it("계정 접두사의 %, _, 따옴표를 와일드카드로 바꾸지 않고 원문과 빈 문자열을 보존한다", async () => {
    const database = requireStudioEnumerableKeyValueDatabase(await openDatabase());
    const actor = "writer%_'--";
    const first = JSON.stringify([actor, "a"]);
    const second = JSON.stringify([actor, "b"]);
    const other = JSON.stringify(["writerZZx'--", "a"]);
    await database.kvSet("documents", first, " 원문\n그대로 ");
    await database.kvSet("documents", second, "");
    await database.kvSet("documents", other, "다른 계정");
    await database.kvSet("different-namespace", first, "다른 저장소");
    expect(await database.kvList("documents", { prefix: JSON.stringify([actor]).slice(0, -1) + "," })).toEqual([
      { key: first, value: " 원문\n그대로 " }, { key: second, value: "" },
    ]);
    expect(await database.kvGet("documents", other)).toBe("다른 계정");
  });

  it("기본 100개와 최대 200개를 넘지 않고 마지막 키 뒤부터 빠짐·중복 없이 읽는다", async () => {
    const database = requireStudioEnumerableKeyValueDatabase(await openDatabase());
    const entries = Array.from({ length: 205 }, (_, index) => ({ key: `draft:${String(index).padStart(3, "0")}`, value: `원고 ${index}` }));
    for (const entry of entries) await database.kvSet("drafts", entry.key, entry.value);
    expect(await database.kvList("drafts")).toEqual(entries.slice(0, 100));
    const first = await database.kvList("drafts", { prefix: "draft:", limit: 200 });
    const lastKey = first.at(-1)?.key;
    if (!lastKey) throw new Error("다음 페이지 기준 키가 필요합니다");
    const second = await database.kvList("drafts", { prefix: "draft:", limit: 200, afterKey: lastKey });
    expect([...first, ...second]).toEqual(entries);
    expect(await database.kvList("drafts", { afterKey: "draft:204" })).toEqual([]);
    expect(await database.kvList("drafts", { prefix: "missing:" })).toEqual([]);
  });

  it.each([
    ["", {}], ["drafts\u0000other", {}], ["drafts", null], ["drafts", []],
    ["drafts", { prefix: 1 }], ["drafts", { prefix: "a\u0000" }],
    ["drafts", { afterKey: 1 }], ["drafts", { afterKey: "a\u0000" }],
    ["drafts", { limit: 0 }], ["drafts", { limit: 201 }], ["drafts", { limit: 1.5 }],
    ["drafts", { limit: "100" }],
  ])("무한 읽기나 잘못된 범위 입력을 거절한다: %j", async (namespace, options) => {
    const database = requireStudioEnumerableKeyValueDatabase(await openDatabase());
    await database.kvSet("drafts", "original", "보존");
    await expect(Reflect.apply(database.kvList, database, [namespace, options])).rejects.toThrow("invalid bounded KV");
    expect(await database.kvGet("drafts", "original")).toBe("보존");
  });

  it("목록 능력이 없는 구현은 빈 목록으로 가장하지 않는다", async () => {
    const database = await openDatabase();
    const olderPort = new Proxy(database, {
      get(target, property, receiver) {
        return property === "kvList" ? undefined : Reflect.get(target, property, receiver);
      },
    });
    expect(() => requireStudioEnumerableKeyValueDatabase(olderPort)).toThrow("missing bounded KV enumeration");
  });
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((database) => database.close()));
});

async function openDatabase(options: {
  filename?: string;
  capture?: (handle: StudioSqliteDatabaseHandle) => void;
} = {}): Promise<StudioAtomicKeyValueDatabase> {
  const api: StudioSqliteApiHandle = {
    ...sqlite3,
    oo1: {
      DB: class extends sqlite3.oo1.DB {
        constructor(filename: string, flags?: string) {
          super(filename, flags);
          options.capture?.(this);
        }
      },
    },
  };
  const database = requireStudioAtomicKeyValueDatabase(await openStudioLocalDatabase({
    vfs: "memory",
    memoryFilename: options.filename,
    loadSqlite: () => Promise.resolve(api),
  }));
  opened.push(database);
  return database;
}

describe("SQLite 원자적 KV 조건부 쓰기", () => {
  it("없는 값, 빈 문자열, 삭제를 구분하고 일치하지 않는 원문은 보존한다", async () => {
    const database = await openDatabase();
    expect(await database.kvCompareAndSet("drafts", "one", null, "")).toBe(true);
    expect(await database.kvCompareAndSet("drafts", "one", null, "stale")).toBe(false);
    expect(await database.kvGet("drafts", "one")).toBe("");
    expect(await database.kvCompareAndSet("drafts", "one", "", "원문\n그대로 ")).toBe(true);
    expect(await database.kvCompareAndSet("drafts", "one", "원문\n그대로", null)).toBe(false);
    expect(await database.kvGet("drafts", "one")).toBe("원문\n그대로 ");
    expect(await database.kvCompareAndSet("drafts", "one", "원문\n그대로 ", null)).toBe(true);
    expect(await database.kvGet("drafts", "one")).toBeNull();
    expect(await database.kvCompareAndSet("drafts", "one", null, null)).toBe(true);
  });

  it("같은 실제 SQLite 파일을 연 두 연결 중 원문을 가진 한 쓰기만 확정한다", async () => {
    const filename = `/atomic-${crypto.randomUUID()}.db`;
    const first = await openDatabase({ filename });
    const second = await openDatabase({ filename });
    await first.kvSet("account-a", "manuscript", "revision-1");
    const outcomes = await Promise.all([
      first.kvCompareAndSet("account-a", "manuscript", "revision-1", "revision-2-a"),
      second.kvCompareAndSet("account-a", "manuscript", "revision-1", "revision-2-b"),
    ]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const committed = outcomes[0] ? "revision-2-a" : "revision-2-b";
    expect(await first.kvGet("account-a", "manuscript")).toBe(committed);
    expect(await second.kvGet("account-a", "manuscript")).toBe(committed);
    await first.close();
    await second.close();
    const reopened = await openDatabase({ filename });
    expect(await reopened.kvGet("account-a", "manuscript")).toBe(committed);
  });

  it("같은 키의 다른 계정을 변경하지 않고 namespace와 key를 각각 바인딩한다", async () => {
    const database = await openDatabase();
    await database.kvSet("account-b", "문서'--", "other-account");
    expect(await database.kvCompareAndSet("account-a", "문서'--", null, "own")).toBe(true);
    expect(await database.kvGet("account-b", "문서'--")).toBe("other-account");
    expect(await database.kvGet("account-a", "문서'--")).toBe("own");
  });

  it("실제 SQL 쓰기가 거부되면 롤백하고 이후 트랜잭션에서도 원본을 읽는다", async () => {
    const handles: StudioSqliteDatabaseHandle[] = [];
    const database = await openDatabase({ capture: (handle) => handles.push(handle) });
    const handle = handles[0];
    if (!handle) throw new Error("실제 SQLite 핸들이 필요합니다");
    await database.kvSet("draft", "one", "original");
    handle.exec("CREATE TRIGGER deny_bad_write BEFORE UPDATE ON kv WHEN NEW.value = 'bad' BEGIN SELECT RAISE(ABORT, 'blocked-write'); END");
    await expect(database.kvCompareAndSet("draft", "one", "original", "bad")).rejects.toThrow("blocked-write");
    expect(await database.kvGet("draft", "one")).toBe("original");
    expect(await database.kvCompareAndSet("draft", "one", "original", "valid")).toBe(true);
    expect(await database.kvGet("draft", "one")).toBe("valid");
  });

  it.each([
    ["", "key", null, "next"],
    ["ns", "", null, "next"],
    ["ns\u0000other", "key", null, "next"],
    ["ns", "key\u0000other", null, "next"],
    ["ns", "key", undefined, "next"],
    ["ns", "key", null, 12],
  ])("잘못된 RPC 입력을 저장하기 전에 거절한다: %j", async (...args) => {
    const database = await openDatabase();
    await expect(Reflect.apply(database.kvCompareAndSet, database, args)).rejects.toThrow("invalid atomic KV");
    expect(await database.kvGet("ns", "key")).toBeNull();
    expect(await database.kvCompareAndSet("ns", "key", null, "valid")).toBe(true);
  });

  it("원자적 능력이 없으면 비원자적 get/set으로 대신하지 않는다", async () => {
    const database = await openDatabase();
    const olderPort = new Proxy(database, {
      get(target, property, receiver) {
        return property === "kvCompareAndSet" ? undefined : Reflect.get(target, property, receiver);
      },
    });
    expect(() => requireStudioAtomicKeyValueDatabase(olderPort)).toThrow("missing atomic KV");
  });
});
