/**
 * `.clip`용 브라우저 SQLite 어댑터 테스트. 실제 sqlite-wasm 대신 가짜 런타임을
 * 주입해 열기·표 판정·SELECT 생성·닫기 규칙을 고정한다.
 */
import { describe, expect, it, vi } from "vitest";
import { createClipSqliteOpener } from "./studio-clip-sqlite-reader";

type SqliteWasmValue = string | number | bigint | Uint8Array | null;

function sqliteHeaderBytes(): Uint8Array {
  const bytes = new Uint8Array(100);
  const header = new TextEncoder().encode("SQLite format 3\0");
  bytes.set(header, 0);
  return bytes;
}

interface FakeDatabaseCalls {
  readonly execSql: string[];
  readonly selectSql: string[];
  readonly selectBind: unknown[];
  closed: boolean;
}

interface FakeSqliteDatabase {
  readonly pointer: number;
  exec(sql: string): unknown;
  selectValue(sql: string, bind?: unknown): SqliteWasmValue | undefined;
  selectObjects(sql: string, bind?: unknown): Array<Record<string, SqliteWasmValue>>;
  checkRc(resultCode: number): FakeSqliteDatabase;
  close(): void;
}

function createFakeLoader(calls: FakeDatabaseCalls, tables: Record<string, { sql: string; columns: string[] }>) {
  const allocatedBytes: Uint8Array[] = [];
  const database: FakeSqliteDatabase = {
    pointer: 1234,
    exec(sql: string): unknown {
      calls.execSql.push(sql);
      return undefined;
    },
    selectValue(sql: string, bind?: unknown): SqliteWasmValue | undefined {
      calls.selectSql.push(sql);
      calls.selectBind.push(bind);
      if (sql.includes("FROM sqlite_schema WHERE type = 'table'")) {
        const name = (bind as unknown[] | undefined)?.[0];
        if (typeof name !== "string") return undefined;
        return tables[name]?.sql ?? undefined;
      }
      return undefined;
    },
    selectObjects(sql: string, bind?: unknown): Array<Record<string, SqliteWasmValue>> {
      calls.selectSql.push(sql);
      calls.selectBind.push(bind);
      if (sql.includes("FROM sqlite_schema")) {
        return Object.keys(tables).map((name) => ({ name }));
      }
      if (sql.startsWith("PRAGMA table_xinfo(")) {
        const match = /PRAGMA table_xinfo\("([^"]+)"\)/u.exec(sql);
        const columns = match ? tables[match[1]]?.columns ?? [] : [];
        return columns.map((name, cid) => ({ cid, name }));
      }
      // 코덱 SELECT: 요청한 별칭(c0, c1, ...)에 값을 채워 돌려준다.
      const aliases = [...sql.matchAll(/ AS (c\d+)/gu)].map((match) => match[1]!);
      const row: Record<string, SqliteWasmValue> = {};
      for (const alias of aliases) row[alias] = alias === "c0" ? "hello" : 7;
      return [row];
    },
    checkRc(resultCode: number): FakeSqliteDatabase {
      if (resultCode !== 0) throw new Error(`rc ${resultCode}`);
      return database;
    },
    close(): void {
      calls.closed = true;
    },
  };
  const loader = vi.fn(async () => ({
    capi: {
      SQLITE_DESERIALIZE_FREEONCLOSE: 1,
      SQLITE_DESERIALIZE_READONLY: 2,
      sqlite3_deserialize(): number {
        return 0;
      },
      sqlite3_js_db_export(): Uint8Array {
        return new Uint8Array();
      },
    },
    oo1: {
      DB: class {
        constructor() {
          return database;
        }
      },
    },
    wasm: {
      allocFromTypedArray: vi.fn((bytes: Uint8Array) => {
        allocatedBytes.push(bytes);
        return 4096;
      }),
      dealloc: vi.fn(),
    },
  }));
  return { loader, database, allocatedBytes };
}

describe("createClipSqliteOpener", () => {
  it("SQLite 시그니처가 없으면 열지 않는다", async () => {
    const opener = createClipSqliteOpener({ loadSqlite: vi.fn() as never });
    await expect(opener(new Uint8Array(100), {})).rejects.toThrow("SQLite 원본 시그니처가 없어요");
  });

  it("WAL 머리는 원본을 바꾸지 않고 사본에서 바꾼다", async () => {
    const calls: FakeDatabaseCalls = { execSql: [], selectSql: [], selectBind: [], closed: false };
    const { loader, allocatedBytes } = createFakeLoader(calls, {});
    const opener = createClipSqliteOpener({ loadSqlite: loader as never });
    const bytes = sqliteHeaderBytes();
    bytes[18] = 2;
    bytes[19] = 2;
    const db = await opener(bytes, {});
    expect(bytes[18]).toBe(2);
    expect(bytes[19]).toBe(2);
    expect(allocatedBytes).toHaveLength(1);
    expect(allocatedBytes[0]?.[18]).toBe(1);
    expect(allocatedBytes[0]?.[19]).toBe(1);
    await db.close();
    expect(calls.closed).toBe(true);
  });

  it("일반 표만 열을 돌려주고 뷰는 null로 돌려준다", async () => {
    const calls: FakeDatabaseCalls = { execSql: [], selectSql: [], selectBind: [], closed: false };
    const { loader } = createFakeLoader(calls, {
      Layer: { sql: "CREATE TABLE Layer (MainId INTEGER)", columns: ["MainId", "LayerType"] },
      LayerView: { sql: "CREATE VIEW LayerView AS SELECT 1", columns: ["MainId"] },
    });
    const opener = createClipSqliteOpener({ loadSqlite: loader as never });
    const db = await opener(sqliteHeaderBytes(), {});
    expect(await db.tableColumns("Layer")).toEqual(["MainId", "LayerType"]);
    expect(await db.tableColumns("LayerView")).toBeNull();
    await db.close();
  });

  it("select는 present·length·where-in·limit을 SQL로 만든다", async () => {
    const calls: FakeDatabaseCalls = { execSql: [], selectSql: [], selectBind: [], closed: false };
    const { loader } = createFakeLoader(calls, {
      Layer: { sql: "CREATE TABLE Layer (MainId INTEGER)", columns: ["MainId", "LayerType"] },
    });
    const opener = createClipSqliteOpener({ loadSqlite: loader as never });
    const db = await opener(sqliteHeaderBytes(), {});
    const rows = await db.select({
      table: "Layer",
      columns: [
        { name: "MainId", mode: "present" },
        { name: "LayerType", mode: "length" },
      ],
      where: { column: "MainId", in: [1, 2] },
      orderBy: "MainId",
      limit: 2,
    });
    expect(rows).toEqual([["hello", 7]]);
    const selectSql = calls.selectSql.join("\n");
    expect(selectSql).toContain("IS NOT NULL");
    expect(selectSql).toContain("octet_length");
    expect(selectSql).toContain("IN (?, ?)");
    expect(selectSql).toContain("ORDER BY \"MainId\" ASC");
    expect(selectSql).toContain("LIMIT 2");
    await db.close();
  });

  it("닫은 판독기는 다시 쓸 수 없다", async () => {
    const calls: FakeDatabaseCalls = { execSql: [], selectSql: [], selectBind: [], closed: false };
    const { loader } = createFakeLoader(calls, {});
    const opener = createClipSqliteOpener({ loadSqlite: loader as never });
    const db = await opener(sqliteHeaderBytes(), {});
    await db.close();
    await expect(db.tableColumns("Layer")).rejects.toThrow("닫힌 SQLite 판독기");
  });
});
