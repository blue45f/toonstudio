/// <reference types="node" />
/**
 * 테스트·검사 도구용 `ClipSqliteOpener`: 문서 DB 바이트를 임시 파일에 쓰고 `node:sqlite`로 읽기 전용(`trusted_schema = OFF`)으로 연다.
 * 앱 연결은 이 코덱의 범위 밖이다(연결할 때 앱에 맞는 다른 구현을 주입한다). 이 판독기는 `ClipSqliteDatabase`의 약속(가져오기가 만든 SELECT만 실행,
 * 식별자는 검증, 일반 표만 읽음)을 지킨다: 정의 글자가 `CREATE TABLE`로 시작하는 표만 표로 보고, 같은 이름의 뷰·가상 표는 없는 표로 다룬다.
 * 임시 파일 없이 메모리에서 여는 `openUntrustedInMemory`도 둔다(컨테이너 검사 도구가 쓴다).
 *
 * 한계: `limit` 열을 `substr`로 자르므로 SQLite 엔진이 큰 셀 전체를 엔진 메모리에 올릴 수 있다(JS 힙으로 옮기는 양만 제한된다). 신뢰할 수 없는
 * 큰 파일을 여는 앱의 판독기는 바이트 길이(`octet_length()`, SQLite 3.43 이상)로 크기를 먼저 보고 큰 셀을 읽지 않아야 한다(TEXT에 쓴
 * `length()`는 글자 수라 크기를 막지 못하고 셀도 엔진에 올린다. `ClipSqliteColumn.limit`의 설명 참조).
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  ClipSqliteColumn,
  ClipSqliteDatabase,
  ClipSqliteOpener,
  ClipSqliteSelect,
  ClipSqliteValue,
} from "../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** `sqlite_master`의 객체 하나: 종류·이름·정의 글자(자동 색인은 정의 글자가 없다). */
export interface SqliteObjectKind {
  readonly type: string;
  readonly name: string;
  readonly sql: string | null;
}

/**
 * 일반 표의 정의 글자. SQLite는 `CREATE TABLE`로 만든 표의 정의를 이 접두사로 정규화해 적는다(가상 표는 `CREATE VIRTUAL TABLE`, 뷰는
 * `CREATE VIEW`). 스키마를 불러오는 쪽은 `sqlite_master.type`이 아니라 이 정의 글자로 객체 종류를 정하므로 정의 글자로 판정한다.
 * `PRAGMA table_list`로 종류를 묻지 않는다: 그 질의는 가상 표의 모듈을 연결한다.
 */
const PLAIN_TABLE_DEFINITION = /^CREATE TABLE\s/u;

/** 신뢰할 수 없는 SQLite 파일을 읽기 전용으로 열고, 스키마(뷰·트리거·생성 열)가 안전하지 않은 SQL 함수를 부르지 못하게 `trusted_schema`를 끈다. */
export function openUntrustedReadOnly(filePath: string): DatabaseSync {
  const database = new DatabaseSync(filePath, { readOnly: true });
  try {
    database.exec("PRAGMA trusted_schema = OFF");
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

/** SQLite 파일 머리의 쓰기·읽기 형식 바이트(18·19). 2는 WAL 모드다. */
const FILE_FORMAT_OFFSETS = [18, 19] as const;
const WAL_FILE_FORMAT = 2;
const LEGACY_FILE_FORMAT = 1;
const SQLITE_HEADER_BYTES = 100;

/**
 * 머리가 WAL 모드(바이트 18·19 가운데 하나가 2)면 2인 바이트만 1(롤백 저널)로 바꾼 사본을, 아니면 원본을 돌려준다. 메모리 DB는 WAL을 쓸 수
 * 없어 WAL 머리 그대로 불러오면 첫 질의가 SQLITE_CANTOPEN으로 실패한다(SQLite의 `sqlite3_deserialize` 설명이 권하는 우회다). 파일로 열면 WAL
 * 머리도 읽히므로 두 경로의 결과를 맞추려는 것이다. 2가 아닌 값은 바꾸지 않아 두 경로가 같은 결과를 낸다(바이트 19가 3 이상이면 둘 다
 * 거부하고, 바이트 18만 3 이상이면 둘 다 읽기 전용으로 연다). 원본 바이트는 바꾸지 않는다: 사본은 늘 새 메모리에 만든다(`Buffer#slice`는
 * 같은 메모리를 가리키는 보기라서 쓰지 않는다).
 */
function withoutWalHeader(databaseBytes: Uint8Array): Uint8Array {
  if (databaseBytes.byteLength < SQLITE_HEADER_BYTES || !FILE_FORMAT_OFFSETS.some((at) => databaseBytes[at] === WAL_FILE_FORMAT)) return databaseBytes;
  const copy = new Uint8Array(databaseBytes);
  for (const at of FILE_FORMAT_OFFSETS) if (copy[at] === WAL_FILE_FORMAT) copy[at] = LEGACY_FILE_FORMAT;
  return copy;
}

/**
 * 신뢰할 수 없는 SQLite 바이트를 임시 파일 없이 메모리에서 연다. `DatabaseSync#deserialize`(Node 24.16 이상)가 없으면 null을 돌려주므로
 * 호출자는 파일로 여는 `openUntrustedReadOnly`로 돌아간다. `deserialize`로 불러온 DB는 쓸 수 있고 `readOnly` 옵션도 적용되지 않으므로
 * `query_only`로 쓰기를 막고, `trusted_schema`도 끈다. SQLite가 바이트를 복사하므로 호출자가 원본을 나중에 바꿔도 영향이 없다. 빈 바이트는
 * 빈 DB(표 없음)로 연다(빈 파일을 열 때와 같다). WAL 모드 머리는 사본에서 롤백 저널 머리로 바꿔 연다(`withoutWalHeader`). 손상된 바이트는
 * 여기서가 아니라 첫 질의에서 오류가 난다.
 */
export function openUntrustedInMemory(databaseBytes: Uint8Array): DatabaseSync | null {
  if (!("deserialize" in DatabaseSync.prototype)) return null;
  const database = new DatabaseSync(":memory:");
  try {
    if (databaseBytes.byteLength > 0) database.deserialize(withoutWalHeader(databaseBytes));
    database.exec("PRAGMA trusted_schema = OFF");
    database.exec("PRAGMA query_only = ON");
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

/** `sqlite_master`의 객체 목록. 표를 읽기 전에 종류를 가리는 데 쓴다(이 질의는 가상 표의 모듈을 부르지 않는다). */
export function readSqliteObjectKinds(database: DatabaseSync): SqliteObjectKind[] {
  return database.prepare("SELECT type, name, sql FROM sqlite_master").all() as unknown as SqliteObjectKind[];
}

/** 정의 글자가 일반 표(`CREATE TABLE …`)의 것인지. */
export function isPlainTableDefinition(sql: unknown): boolean {
  return typeof sql === "string" && PLAIN_TABLE_DEFINITION.test(sql);
}

/** SQLite 식별자 비교처럼 ASCII 글자만 대소문자를 무시한다(JavaScript의 `toLowerCase`는 켈빈 기호 같은 글자도 접는다). */
function asciiLower(text: string): string {
  return text.replace(/[A-Z]/gu, (character) => character.toLowerCase());
}

/** 이름이 `name`(ASCII 대소문자 무시)이고 정의 글자가 일반 표인 객체가 있는지. 뷰·가상 표는 거짓이다. */
export function isPlainSqliteTable(kinds: readonly SqliteObjectKind[], name: string): boolean {
  const wanted = asciiLower(name);
  return kinds.some((kind) => kind.type === "table" && typeof kind.name === "string" && asciiLower(kind.name) === wanted && isPlainTableDefinition(kind.sql));
}

function identifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`허용하지 않는 식별자: ${JSON.stringify(name)}`);
  return `"${name}"`;
}

function projection(column: ClipSqliteColumn, alias: string): string {
  const name = identifier(column.name);
  switch (column.mode ?? "value") {
    case "present":
      return `(${name} IS NOT NULL) AS ${alias}`;
    case "length":
      // 바이트 길이다(TEXT는 DB 인코딩의 바이트). `length()`는 TEXT에서 글자 수라 첫 NUL에서 멈추고 셀을 엔진에 올린다.
      return `octet_length(${name}) AS ${alias}`;
    default: {
      if (column.limit === undefined) {
        if (column.textLimit !== undefined) throw new Error("textLimit은 limit과 함께만 쓴다");
        return `${name} AS ${alias}`;
      }
      if (!Number.isSafeInteger(column.limit) || column.limit < 1) throw new Error(`limit은 1 이상의 정수여야 한다: ${String(column.limit)}`);
      const textLimit = column.textLimit ?? column.limit;
      if (!Number.isSafeInteger(textLimit) || textLimit < 0) throw new Error(`textLimit은 0 이상의 정수여야 한다: ${String(column.textLimit)}`);
      // TEXT·BLOB만 데이터베이스 안에서 자르고 정수·실수 셀은 그대로 돌려준다(`substr`은 숫자 셀을 문자열로 바꾸기 때문이다). TEXT는 글자로 세지
      // 않고 BLOB으로 바꿔 앞의 `textLimit × 4`바이트로 자른다: TEXT에 쓴 `substr`은 첫 NUL에서 멈추고, 잘못된 UTF-8에서는 이어짐 바이트를
      // 몇 개든 한 글자로 센다. 빈 BLOB에 `substr`을 쓰면 NULL이 나오므로 빈 BLOB·빈 글자로 되돌린다(TEXT·BLOB 셀은 NULL이 아니다).
      const text = `coalesce(CAST(substr(CAST(${name} AS BLOB), 1, ${textLimit * 4}) AS TEXT), '')`;
      return `CASE typeof(${name}) WHEN 'blob' THEN coalesce(substr(${name}, 1, ${column.limit}), x'') WHEN 'text' THEN ${text} ELSE ${name} END AS ${alias}`;
    }
  }
}

export interface NodeSqliteCallLog {
  readonly selects: ClipSqliteSelect[];
  tableColumnCalls: number;
  closed: boolean;
}

export interface NodeSqliteOptions {
  /** 임시 파일 디렉터리를 만들 곳. 기본은 OS 임시 디렉터리이며, 시험이 자기 디렉터리만 세고 싶을 때 따로 준다. */
  readonly tempRoot?: string;
  /** 호출을 기록한다(조회 횟수·요청 모양 확인용). */
  readonly log?: NodeSqliteCallLog;
  /** 지정한 번째(0부터) `select`에서 이 오류를 던진다. */
  readonly failSelectAt?: { readonly call: number; readonly error: Error };
  /** 열 때 던진다. */
  readonly failOpen?: Error;
  /** `select` 결과를 바꾼다(판독기 약속 위반 시험용). */
  readonly transformRows?: (request: ClipSqliteSelect, rows: ClipSqliteValue[][]) => ClipSqliteValue[][];
}

export function createNodeSqliteOpener(options: NodeSqliteOptions = {}): ClipSqliteOpener {
  return (databaseBytes) => {
    if (options.failOpen !== undefined) throw options.failOpen;
    const directory = mkdtempSync(join(options.tempRoot ?? tmpdir(), "clip-reader-"));
    const filePath = join(directory, "document.sqlite");
    let database: DatabaseSync | undefined;
    let kinds: SqliteObjectKind[];
    try {
      writeFileSync(filePath, databaseBytes, { mode: 0o600 });
      database = openUntrustedReadOnly(filePath);
      kinds = readSqliteObjectKinds(database);
    } catch (error) {
      database?.close();
      rmSync(directory, { recursive: true, force: true });
      throw error;
    }
    const opened = database;
    let selectCalls = 0;
    const adapter: ClipSqliteDatabase = {
      tableColumns(table) {
        if (options.log !== undefined) options.log.tableColumnCalls += 1;
        const quoted = identifier(table);
        if (!isPlainSqliteTable(kinds, table)) return Promise.resolve(null);
        const rows = opened.prepare(`PRAGMA table_info(${quoted})`).all() as Array<{ name: string }>;
        return Promise.resolve(rows.length === 0 ? null : rows.map((row) => row.name));
      },
      select(request) {
        const call = selectCalls;
        selectCalls += 1;
        options.log?.selects.push(request);
        if (options.failSelectAt !== undefined && options.failSelectAt.call === call) throw options.failSelectAt.error;
        const table = identifier(request.table);
        if (!isPlainSqliteTable(kinds, request.table)) throw new Error(`일반 표가 아니라서 읽지 않는다(뷰·가상 표 금지): ${JSON.stringify(request.table)}`);
        const aliases = request.columns.map((_, index) => `c${index}`);
        const where = request.where === undefined ? "" : ` WHERE ${identifier(request.where.column)} IN (${request.where.in.map(() => "?").join(", ")})`;
        const order = request.orderBy === undefined ? "" : ` ORDER BY ${identifier(request.orderBy)}`;
        const sql = `SELECT ${request.distinct === true ? "DISTINCT " : ""}${request.columns.map((column, index) => projection(column, aliases[index]!)).join(", ")} FROM ${table}${where}${order} LIMIT ${Math.trunc(request.limit)}`;
        // 정수는 bigint로 받아 2^53을 넘는 값이 조용히 뭉개지지 않게 한다(가져오기가 안전 정수로 환산하고 아니면 값 없음으로 본다).
        const statement = opened.prepare(sql);
        statement.setReadBigInts(true);
        const rows = statement.all(...(request.where?.in ?? [])) as Array<Record<string, ClipSqliteValue>>;
        let arrays: ClipSqliteValue[][] = rows.map((row) => aliases.map((alias) => row[alias] ?? null));
        if (options.transformRows !== undefined) arrays = options.transformRows(request, arrays);
        return Promise.resolve(arrays);
      },
      close() {
        if (options.log !== undefined) options.log.closed = true;
        opened.close();
        rmSync(directory, { recursive: true, force: true });
      },
    };
    return adapter;
  };
}

export const openNodeSqlite: ClipSqliteOpener = createNodeSqliteOpener();
