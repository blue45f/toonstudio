/**
 * Browser/Worker SQLite reader for `.clip` (CSFCHUNK) documents.
 *
 * `packages/studio-format-gateway`의 청크형 SQLite 코덱(`importChunkedSqliteDocument`)이
 * 요구하는 `ClipSqliteDatabase` 계약을 sqlite-wasm(`@sqlite.org/sqlite-wasm`)으로
 * 구현한다. SUT 리더(`studio-csp-sut-sqlite-reader-runtime.ts`)와 같은 안전 패턴을 쓴다.
 * - `sqlite3_deserialize()`로 바이트를 READONLY + FREEONCLOSE 소유권으로 연다.
 * - `PRAGMA trusted_schema=OFF; PRAGMA query_only=ON` — 이 판독기가 실행하는 SQL은
 *   코덱이 만든 읽기 전용 SELECT와 메타데이터 조회뿐이다.
 * - 일반 표(`CREATE TABLE`로 시작하는 정의)만 읽는다. 뷰·가상 표는 `tableColumns`가
 *   null을 돌려 코덱이 읽지 않게 한다.
 * - 셀 잘라내기(`ClipSqliteColumn.limit`/`textLimit`)와 `present`·`length` 모드는
 *   시험용 Node 판독기(`tests/corpus/formats/node-sqlite-clip-reader.ts`)와 같은
 *   SQL 식으로 데이터베이스 안에서 처리해 큰 셀이 JS 힙으로 옮겨지지 않게 한다.
 *
 * 순수 어댑터: 파일 형식 판정·레이어 해석은 코덱이 맡고, 이 모듈은 SQLite 접근만 맡는다.
 */
import type {
  ClipSqliteColumn,
  ClipSqliteDatabase,
  ClipSqliteOpener,
  ClipSqliteSelect,
  ClipSqliteValue,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { loadStudioCspSqliteWasm } from "./illustration-sut-sqlite-reader-runtime";

type SqliteWasmApi = Awaited<ReturnType<typeof loadStudioCspSqliteWasm>>;
type SqliteWasmValue = string | number | bigint | Uint8Array | null;

interface SqliteWasmDatabase {
  readonly pointer: number | undefined;
  exec(sql: string): unknown;
  selectValue(sql: string, bind?: unknown): SqliteWasmValue | undefined;
  selectObjects(sql: string, bind?: unknown): Array<Record<string, SqliteWasmValue>>;
  checkRc(resultCode: number): this;
  close(): void;
}

const SQLITE_HEADER = new TextEncoder().encode("SQLite format 3\0");
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const PLAIN_TABLE_DEFINITION = /^\s*CREATE\s+TABLE[\s(]/iu;
/** WAL 머리(바이트 18·19)의 파일 형식 값. Node 판독기와 같은 사본 교체를 한다. */
const WAL_FILE_FORMAT = 2;
const LEGACY_FILE_FORMAT = 1;

export type StudioClipSqliteReaderErrorCode = "open" | "query" | "close";

export class StudioClipSqliteReaderError extends Error {
  constructor(
    message: string,
    readonly code: StudioClipSqliteReaderErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioClipSqliteReaderError";
  }
}

export interface StudioClipSqliteReaderOptions {
  /** sqlite-wasm 로더 주입(기본은 SUT 리더와 같은 로더). 테스트에서 스텁으로 바꾼다. */
  readonly loadSqlite?: () => Promise<SqliteWasmApi>;
  /** 읽을 수 있는 표 수 상한. 기본 256. */
  readonly maxTables?: number;
  /** 표 하나당 열 수 상한. 기본 512. */
  readonly maxColumnsPerTable?: number;
}

function identifier(name: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new StudioClipSqliteReaderError(`허용하지 않는 식별자예요: ${name}`, "query");
  }
  return `"${name}"`;
}

function projection(column: ClipSqliteColumn, alias: string): string {
  const name = identifier(column.name);
  switch (column.mode ?? "value") {
    case "present":
      return `(${name} IS NOT NULL) AS ${alias}`;
    case "length":
      // 바이트 길이다(TEXT는 DB 인코딩의 바이트). `length()`는 TEXT에서 글자 수라
      // 첫 NUL에서 멈추고 셀도 엔진에 올린다.
      return `octet_length(${name}) AS ${alias}`;
    default: {
      if (column.limit === undefined) {
        if (column.textLimit !== undefined) {
          throw new StudioClipSqliteReaderError("textLimit은 limit과 함께만 써요.", "query");
        }
        return `${name} AS ${alias}`;
      }
      if (!Number.isSafeInteger(column.limit) || column.limit < 1) {
        throw new StudioClipSqliteReaderError("limit은 1 이상의 정수여야 해요.", "query");
      }
      const textLimit = column.textLimit ?? column.limit;
      if (!Number.isSafeInteger(textLimit) || textLimit < 0) {
        throw new StudioClipSqliteReaderError("textLimit은 0 이상의 정수여야 해요.", "query");
      }
      // TEXT·BLOB만 데이터베이스 안에서 자르고 정수·실수 셀은 그대로 돌려준다
      // (`substr`은 숫자 셀을 문자열로 바꾸기 때문이다). TEXT는 글자로 세지 않고
      // BLOB으로 바꿔 앞의 `textLimit × 4`바이트로 자른다. 빈 BLOB에 `substr`을
      // 쓰면 NULL이 나오므로 빈 BLOB·빈 글자로 되돌린다.
      const text = `coalesce(CAST(substr(CAST(${name} AS BLOB), 1, ${textLimit * 4}) AS TEXT), '')`;
      return `CASE typeof(${name}) WHEN 'blob' THEN coalesce(substr(${name}, 1, ${column.limit}), x'') WHEN 'text' THEN ${text} ELSE ${name} END AS ${alias}`;
    }
  }
}

function validateSqliteByteEnvelope(bytes: Uint8Array): void {
  if (bytes.byteLength < 100) {
    throw new StudioClipSqliteReaderError("SQLite 원본 헤더가 잘려 있어요.", "open");
  }
  for (let index = 0; index < SQLITE_HEADER.byteLength; index += 1) {
    if (bytes[index] !== SQLITE_HEADER[index]) {
      throw new StudioClipSqliteReaderError("SQLite 원본 시그니처가 없어요.", "open");
    }
  }
}

/**
 * WAL 머리(바이트 18·19)를 사본에서 롤백 저널 머리로 바꾼다. 원본 바이트는 바꾸지
 * 않는다. Node 판독기(`withoutWalHeader`)와 같은 처리다.
 */
function withoutWalHeader(databaseBytes: Uint8Array): Uint8Array {
  if (
    databaseBytes.byteLength < 100
    || (databaseBytes[18] !== WAL_FILE_FORMAT && databaseBytes[19] !== WAL_FILE_FORMAT)
  ) {
    return databaseBytes;
  }
  const copy = new Uint8Array(databaseBytes);
  if (copy[18] === WAL_FILE_FORMAT) copy[18] = LEGACY_FILE_FORMAT;
  if (copy[19] === WAL_FILE_FORMAT) copy[19] = LEGACY_FILE_FORMAT;
  return copy;
}

function normalizedSqliteValue(value: SqliteWasmValue | undefined): ClipSqliteValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    return value;
  }
  if (value instanceof Uint8Array) return value.slice();
  throw new StudioClipSqliteReaderError("SQLite 값 형식이 잘못됐어요.", "query");
}

class ClipSqliteDatabaseAdapter implements ClipSqliteDatabase {
  private readonly tableColumnsCache = new Map<string, readonly string[] | null>();
  private closed = false;

  constructor(
    private readonly database: SqliteWasmDatabase,
    private readonly maxTables: number,
    private readonly maxColumnsPerTable: number,
  ) {}

  private assertOpen(): void {
    if (this.closed) {
      throw new StudioClipSqliteReaderError("닫힌 SQLite 판독기를 쓰고 있어요.", "query");
    }
  }

  async tableColumns(table: string): Promise<readonly string[] | null> {
    this.assertOpen();
    const cached = this.tableColumnsCache.get(table);
    if (cached !== undefined) return cached;
    let result: readonly string[] | null;
    try {
      // 정의 글자가 `CREATE TABLE`로 시작하는 일반 표만 읽는다. 뷰·가상 표는 null.
      const definition = this.database.selectValue(
        "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?",
        [table],
      );
      if (typeof definition !== "string" || !PLAIN_TABLE_DEFINITION.test(definition)) {
        result = null;
      } else {
        const rows = this.database.selectObjects(
          `PRAGMA table_xinfo(${identifier(table)})`,
        );
        if (rows.length === 0 || rows.length > this.maxColumnsPerTable) {
          throw new StudioClipSqliteReaderError(
            `${table} 열 수가 1..${this.maxColumnsPerTable} 범위를 벗어났어요.`,
            "query",
          );
        }
        const names: string[] = [];
        const seen = new Set<string>();
        for (const row of rows) {
          const name = row.name;
          const cid = row.cid;
          if (
            typeof name !== "string"
            || name.length === 0
            || seen.has(name)
            || typeof cid !== "number"
            || !Number.isSafeInteger(cid)
          ) {
            throw new StudioClipSqliteReaderError(`${table} 열 메타데이터가 잘못됐어요.`, "query");
          }
          seen.add(name);
          names.push(name);
        }
        result = names;
      }
    } catch (cause) {
      if (cause instanceof StudioClipSqliteReaderError) throw cause;
      throw new StudioClipSqliteReaderError(
        `${table} 표의 열을 읽지 못했어요.`,
        "query",
        { cause },
      );
    }
    this.tableColumnsCache.set(table, result);
    return result;
  }

  async select(request: ClipSqliteSelect): Promise<readonly (readonly ClipSqliteValue[])[]> {
    this.assertOpen();
    if (!Number.isSafeInteger(request.limit) || request.limit < 0) {
      throw new StudioClipSqliteReaderError("select 한도가 올바르지 않아요.", "query");
    }
    if (request.columns.length === 0) {
      throw new StudioClipSqliteReaderError("select 열이 없어요.", "query");
    }
    if (request.where !== undefined && request.where.in.length > 500) {
      throw new StudioClipSqliteReaderError("where.in 값이 500개를 넘었어요.", "query");
    }
    let rows: Array<Record<string, SqliteWasmValue>>;
    try {
      const aliases = request.columns.map((_, index) => `c${index}`);
      const sql = [
        `SELECT ${request.distinct === true ? "DISTINCT " : ""}${request.columns
          .map((column, index) => projection(column, aliases[index]!))
          .join(", ")}`,
        `FROM ${identifier(request.table)}`,
        request.where === undefined
          ? ""
          : `WHERE ${identifier(request.where.column)} IN (${request.where.in
              .map(() => "?")
              .join(", ")})`,
        request.orderBy === undefined ? "" : `ORDER BY ${identifier(request.orderBy)} ASC`,
        `LIMIT ${Math.trunc(request.limit)}`,
      ]
        .filter((part) => part.length > 0)
        .join(" ");
      rows = this.database.selectObjects(sql, request.where?.in);
    } catch (cause) {
      if (cause instanceof StudioClipSqliteReaderError) throw cause;
      throw new StudioClipSqliteReaderError(
        `${request.table} 표를 읽지 못했어요.`,
        "query",
        { cause },
      );
    }
    return rows.map((row, rowIndex) => {
      const values: ClipSqliteValue[] = [];
      for (let index = 0; index < request.columns.length; index += 1) {
        const alias = `c${index}`;
        if (!(alias in row)) {
          throw new StudioClipSqliteReaderError(
            `${request.table}[${rowIndex}]에 ${alias} 값이 없어요.`,
            "query",
          );
        }
        values.push(normalizedSqliteValue(row[alias]));
      }
      return values;
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.database.close();
    } catch (cause) {
      throw new StudioClipSqliteReaderError(
        "SQLite 판독기를 닫지 못했어요.",
        "close",
        { cause },
      );
    }
  }
}

/**
 * `.clip` 문서 DB 바이트를 여는 `ClipSqliteOpener`를 만든다. 코덱이
 * `importChunkedSqliteDocument(bytes, { openSqlite })`로 부른다.
 */
export function createClipSqliteOpener(
  options: StudioClipSqliteReaderOptions = {},
): ClipSqliteOpener {
  const maxTables = options.maxTables ?? 256;
  const maxColumnsPerTable = options.maxColumnsPerTable ?? 512;
  if (
    !Number.isSafeInteger(maxTables)
    || maxTables < 0
    || !Number.isSafeInteger(maxColumnsPerTable)
    || maxColumnsPerTable < 0
  ) {
    throw new StudioClipSqliteReaderError("SQLite 판독기 한도가 올바르지 않아요.", "open");
  }
  const loadSqlite = options.loadSqlite ?? loadStudioCspSqliteWasm;
  return async (databaseBytes, context) => {
    if (context.signal?.aborted) {
      throw new StudioClipSqliteReaderError(".clip SQLite 읽기가 취소됐어요.", "open");
    }
    if (databaseBytes.byteLength === 0) {
      throw new StudioClipSqliteReaderError("SQLite 원본이 비어 있어요.", "open");
    }
    const source = withoutWalHeader(databaseBytes);
    validateSqliteByteEnvelope(source);
    const sqlite3 = await loadSqlite();
    if (context.signal?.aborted) {
      throw new StudioClipSqliteReaderError(".clip SQLite 읽기가 취소됐어요.", "open");
    }
    const database = new sqlite3.oo1.DB(":memory:", "c");
    let allocation = 0;
    let ownershipTransferred = false;
    try {
      const pointer = database.pointer;
      if (pointer === undefined || pointer === 0) {
        throw new StudioClipSqliteReaderError("SQLite 연결 포인터가 없어요.", "open");
      }
      allocation = sqlite3.wasm.allocFromTypedArray(source);
      const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE
        | sqlite3.capi.SQLITE_DESERIALIZE_READONLY;
      try {
        database.checkRc(sqlite3.capi.sqlite3_deserialize(
          pointer,
          "main",
          allocation,
          source.byteLength,
          source.byteLength,
          flags,
        ));
        ownershipTransferred = true;
        allocation = 0;
      } catch (cause) {
        throw new StudioClipSqliteReaderError(
          "SQLite 원본 바이트를 읽기 전용 데이터베이스로 열지 못했어요.",
          "open",
          { cause },
        );
      }
      // SUT 리더와 같은 주석: READONLY가 원본 변경의 권한 있는 장벽이다.
      // `sqlite3_db_readonly()`는 deserialize한 인메모리 스키마에서 0을 보고하므로
      // 모순되는 게이트로 쓰지 않는다.
      database.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
      const tableRows = database.selectObjects(
        `SELECT name FROM sqlite_schema
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
         ORDER BY name COLLATE BINARY
         LIMIT ${maxTables + 1}`,
      );
      if (tableRows.length > maxTables) {
        throw new StudioClipSqliteReaderError(
          `테이블 수가 ${maxTables}개 한도를 넘었어요.`,
          "open",
        );
      }
      return new ClipSqliteDatabaseAdapter(database, maxTables, maxColumnsPerTable);
    } catch (cause) {
      // sqlite3_deserialize(FREEONCLOSE)는 성공할 때만 WASM 할당을 DB에 넘긴다.
      // 실패한 할당은 우리가 해제한다.
      if (!ownershipTransferred && allocation !== 0) sqlite3.wasm.dealloc(allocation);
      database.close();
      if (cause instanceof StudioClipSqliteReaderError) throw cause;
      throw new StudioClipSqliteReaderError(
        ".clip SQLite 판독기를 열지 못했어요.",
        "open",
        { cause },
      );
    }
  };
}
