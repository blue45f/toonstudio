/**
 * 청크형 SQLite 문서 컨테이너(.clip / .lip) 구조 검사 CLI.
 *
 * 사용자가 소유한 실제 샘플로 `chunked-sqlite-container.ts`의 가정(헤더 필드 순서, 청크 레이아웃,
 * 외부 블록 형태)을 검증하기 위한 도구다. 구조 정보만 출력한다: 청크 목록, 헤더 판정, SQLite 테이블·컬럼
 * 이름과 행 수. 픽셀, 행 내용, 사용자 텍스트는 출력하지 않으며, 파일은 해시와 파일명(경로 제외)으로만
 * 식별한다. 출력은 샘플 파일을 공유하지 않고도 가설 검증 결과를 공유할 수 있게 하려는 것이다.
 *
 * 파일에서 나온 문자열(파일명, 표·열 이름, 진단 문구)은 제어 문자를 이스케이프해 쓴다. 읽기 실패는 경로 없이 오류 코드로만 알린다. 문서 DB는
 * 메모리에 불러와(`DatabaseSync#deserialize`, Node 24.16 이상) 쓰기를 막고 `trusted_schema = OFF`로 연다. 디스크에 복사본을 만들지 않으므로
 * Ctrl-C로 끊어도 남는 파일이 없다. `deserialize`가 없는 Node에서는 OS 임시 폴더의 복사본(소유자만 읽는 파일)을 읽기 전용으로 열고 끝나면
 * 지운다(이때는 Ctrl-C로 끊으면 복사본이 남을 수 있다). 일반 표(정의가 `CREATE TABLE`)만 열과 행 수를 읽는다(가상 표는 읽으면 그 모듈의
 * 코드가 실행되므로 읽지 않는다).
 *
 * 사용법:
 *   pnpm exec tsx scripts/inspect-chunked-container.mts [--json] [--no-sqlite] [--] <파일>...
 *
 * 종료 코드: 0 정상, 1 파일 읽기 실패, 2 사용법 오류, 4 예상 밖 오류(도구 결함 의심). 파일이 여럿이고 실패가 섞이면 가장 큰 코드를 쓴다.
 */

import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { parseClipContainer } from "../packages/studio-format-gateway/src/chunked-sqlite-container.ts";
import {
  isPlainTableDefinition,
  openUntrustedInMemory,
  openUntrustedReadOnly,
  readSqliteObjectKinds,
} from "../tests/corpus/formats/node-sqlite-clip-reader.ts";

import { describeReadFailure, describeUnexpectedError, escapeForTerminal, isEntryPoint } from "./inspect-chunked-common.mts";

import type { ClipContainerParseResult } from "../packages/studio-format-gateway/src/chunked-sqlite-container.ts";
import type { DatabaseSync } from "node:sqlite";

const MAX_LISTED_CHUNKS = 200;
const MAX_TABLES = 512;
const MAX_COLUMNS_PER_TABLE = 512;
const MAX_ERROR_CHARACTERS = 200;
const VIRTUAL_TABLE_DEFINITION = /^CREATE VIRTUAL TABLE\s/u;
const EXIT_READ_FAILED = 1;
const EXIT_UNEXPECTED = 4;

export interface SqliteColumnSummary {
  readonly name: string;
  readonly type: string;
}

export interface SqliteTableSummary {
  readonly name: string;
  readonly columns: readonly SqliteColumnSummary[];
  /** 행 수. 센 수 없으면 null 이고 이유가 `error`에 있다. */
  readonly rowCount: number | null;
  readonly error?: string;
}

export interface SqliteSchemaSummary {
  readonly tables: readonly SqliteTableSummary[];
  /** 테이블이 한도(MAX_TABLES)를 넘어 일부만 담았는지 여부. */
  readonly tablesOmitted: boolean;
}

export type SqliteSchemaReader = (databaseBytes: Uint8Array) => SqliteSchemaSummary;

export interface ContainerChunkSummary {
  readonly index: number;
  readonly type: string;
  readonly offset: number;
  readonly payloadLength: number;
}

export interface ChunkedContainerReport {
  readonly byteLength: number;
  readonly sha256: string;
  readonly kind: ClipContainerParseResult["kind"];
  readonly headerLayout: ClipContainerParseResult["headerLayout"];
  readonly declaredChunkStart: number | null;
  readonly declaredFileLength: number | null;
  readonly truncated: boolean;
  /** `CHNKHead` 본문의 숫자 필드. 파일 ID는 파일을 식별할 수 있어 출력하지 않는다. 해석하지 못했으면 null. */
  readonly head: null | {
    readonly version: number;
    readonly sqliteChunkOffset: number;
    readonly fileIdLength: number;
  };
  readonly chunkTypeCounts: Readonly<Record<string, number>>;
  readonly chunks: readonly ContainerChunkSummary[];
  readonly chunksOmitted: number;
  readonly externalBlocks: {
    readonly total: number;
    readonly parsed: number;
    readonly unparsed: number;
    readonly dataBytes: number;
    readonly externalIdLengths: readonly number[];
  };
  readonly sqlite: null | {
    readonly payloadOffset: number;
    readonly payloadLength: number;
    readonly container: string;
    readonly pageSize: number | null;
    readonly textEncoding: string | null;
    readonly schemaFormat: number | null;
    readonly pageCount: number | null;
    readonly schema?: SqliteSchemaSummary;
    readonly schemaError?: string;
  };
  readonly issues: ReadonlyArray<{ readonly code: string; readonly message: string }>;
}

export interface DescribeOptions {
  /** 주입하지 않으면 SQLite 스키마를 읽지 않는다. */
  readonly readSqliteSchema?: SqliteSchemaReader;
}

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return escapeForTerminal(message.length > MAX_ERROR_CHARACTERS ? `${message.slice(0, MAX_ERROR_CHARACTERS)}…` : message);
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export interface SqliteSchemaReadOptions {
  /** 거짓이면 메모리에서 열 수 있어도 임시 파일로 연다(`deserialize`가 없는 Node의 경로를 시험하려는 것이다). 기본은 참이다. */
  readonly allowInMemory?: boolean;
}

/**
 * `node:sqlite`로 임베디드 DB의 스키마(테이블·컬럼 이름과 행 수)만 읽는다. DB는 메모리에 불러와 쓰기를 막고(`openUntrustedInMemory`),
 * 그럴 수 없는 Node에서는 임시 파일에 써서 읽기 전용으로 연 뒤 지운다. 어느 쪽이든 `trusted_schema = OFF`이고 행 내용은 조회하지 않는다.
 * 신뢰할 수 없는 파일이므로 `sqlite_master` 목록과 일반 표의 `PRAGMA table_info`, `COUNT(*)` 외에는 실행하지 않는다. 이름은 제어 문자를
 * 이스케이프해 담는다.
 */
export function readSqliteSchemaWithNodeSqlite(
  databaseBytes: Uint8Array,
  options: SqliteSchemaReadOptions = {},
): SqliteSchemaSummary {
  const inMemory = options.allowInMemory === false ? null : openUntrustedInMemory(databaseBytes);
  if (inMemory !== null) {
    try {
      return summarizeSqliteSchema(inMemory);
    } finally {
      inMemory.close();
    }
  }
  const directory = mkdtempSync(join(tmpdir(), "chunked-container-"));
  const filePath = join(directory, "document.sqlite");
  try {
    writeFileSync(filePath, databaseBytes, { mode: 0o600 });
    const database = openUntrustedReadOnly(filePath);
    try {
      return summarizeSqliteSchema(database);
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function summarizeSqliteSchema(database: DatabaseSync): SqliteSchemaSummary {
  // `NOT LIKE 'sqlite_%'`는 `_`가 한 글자 와일드카드라 `sqliteXdata` 같은 사용자 표까지 빼므로 접두사를 글자 그대로 비교한다.
  const rows = readSqliteObjectKinds(database)
    .filter((kind) => kind.type === "table" && typeof kind.name === "string" && !kind.name.startsWith("sqlite_"))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  const listed = rows.slice(0, MAX_TABLES);
  const tables = listed.map((row): SqliteTableSummary => {
    const name = escapeForTerminal(row.name);
    if (!isPlainTableDefinition(row.sql)) {
      // 가상 표는 열과 행 수를 읽으면 그 모듈의 코드가 실행된다. 정의 글자가 일반 표가 아닌 것도 같은 이유로 읽지 않는다.
      const reason = VIRTUAL_TABLE_DEFINITION.test(row.sql ?? "") ? "가상 테이블이라 열과 행 수를 읽지 않는다" : "일반 표 정의(CREATE TABLE)가 아니라서 열과 행 수를 읽지 않는다";
      return { name, columns: [], rowCount: null, error: reason };
    }
    const quoted = quoteIdentifier(row.name);
    try {
      const columns = (
        database.prepare(`PRAGMA table_info(${quoted})`).all() as Array<{ name: string; type: string }>
      )
        .slice(0, MAX_COLUMNS_PER_TABLE)
        .map((column) => ({ name: escapeForTerminal(String(column.name)), type: escapeForTerminal(String(column.type)) }));
      const counted = database.prepare(`SELECT COUNT(*) AS n FROM ${quoted}`).get() as { n: number | bigint };
      return { name, columns, rowCount: Number(counted.n) };
    } catch (error) {
      return { name, columns: [], rowCount: null, error: describeError(error) };
    }
  });
  return { tables, tablesOmitted: rows.length > listed.length };
}

/** 컨테이너 바이트를 구조 보고서로 요약한다. 행 내용·픽셀·사용자 텍스트는 포함하지 않는다. */
export function describeChunkedContainer(
  bytes: Uint8Array,
  options: DescribeOptions = {},
): ChunkedContainerReport {
  const parsed = parseClipContainer(bytes);

  const chunkTypeCounts: Record<string, number> = {};
  for (const chunk of parsed.chunks) {
    chunkTypeCounts[chunk.type] = (chunkTypeCounts[chunk.type] ?? 0) + 1;
  }

  const listed = parsed.chunks.slice(0, MAX_LISTED_CHUNKS).map(
    (chunk, index): ContainerChunkSummary => ({
      index,
      type: chunk.type,
      offset: chunk.headerOffset,
      payloadLength: chunk.payloadLength,
    }),
  );

  const idLengths = new Set<number>();
  let dataBytes = 0;
  let parsedBlocks = 0;
  for (const block of parsed.externalBlocks) {
    dataBytes += block.dataLength;
    if (block.parsed) {
      parsedBlocks += 1;
      idLengths.add(block.externalId.length);
    }
  }

  let sqlite: ChunkedContainerReport["sqlite"] = null;
  if (parsed.sqlite !== null) {
    const { payloadOffset, payloadLength, inspection } = parsed.sqlite;
    const base = {
      payloadOffset,
      payloadLength,
      container: inspection.container,
      pageSize: inspection.pageSize,
      textEncoding: inspection.textEncoding,
      schemaFormat: inspection.schemaFormat,
      pageCount: inspection.pageCount,
    };
    if (options.readSqliteSchema !== undefined && inspection.container === "sqlite3") {
      try {
        const schema = options.readSqliteSchema(bytes.subarray(payloadOffset, payloadOffset + payloadLength));
        sqlite = { ...base, schema };
      } catch (error) {
        sqlite = { ...base, schemaError: describeError(error) };
      }
    } else {
      sqlite = base;
    }
  }

  return {
    byteLength: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    kind: parsed.kind,
    headerLayout: parsed.headerLayout,
    declaredChunkStart: parsed.declaredChunkStart,
    declaredFileLength: parsed.declaredFileLength,
    truncated: parsed.truncated,
    head:
      parsed.head === null
        ? null
        : { version: parsed.head.version, sqliteChunkOffset: parsed.head.sqliteChunkOffset, fileIdLength: parsed.head.fileIdLength },
    chunkTypeCounts,
    chunks: listed,
    chunksOmitted: Math.max(0, parsed.chunks.length - listed.length),
    externalBlocks: {
      total: parsed.externalBlocks.length,
      parsed: parsedBlocks,
      unparsed: parsed.externalBlocks.length - parsedBlocks,
      dataBytes,
      externalIdLengths: [...idLengths].sort((a, b) => a - b),
    },
    sqlite,
    issues: parsed.issues.map((issue) => ({ code: issue.code, message: escapeForTerminal(issue.message) })),
  };
}

export function formatReportText(fileName: string, report: ChunkedContainerReport): string {
  const lines: string[] = [];
  lines.push(`== ${fileName} (${report.byteLength.toLocaleString("en-US")} bytes, sha256 ${report.sha256})`);
  lines.push(
    `kind=${report.kind} headerLayout=${report.headerLayout} declared(start=${String(report.declaredChunkStart)}, length=${String(report.declaredFileLength)}) truncated=${String(report.truncated)}`,
  );
  lines.push(
    report.head === null
      ? "head: (해석하지 못함)"
      : `head: version=${report.head.version} sqliteChunkOffset=${report.head.sqliteChunkOffset} fileIdLength=${report.head.fileIdLength}`,
  );
  const counts = Object.entries(report.chunkTypeCounts)
    .map(([type, count]) => `${type}×${count}`)
    .join(" ");
  lines.push(`chunks: ${counts.length > 0 ? counts : "(없음)"}${report.chunksOmitted > 0 ? ` (목록은 ${MAX_LISTED_CHUNKS}개까지)` : ""}`);
  const external = report.externalBlocks;
  lines.push(
    `external: total=${external.total} parsed=${external.parsed} unparsed=${external.unparsed} data=${external.dataBytes.toLocaleString("en-US")} bytes idLengths=[${external.externalIdLengths.join(",")}]`,
  );
  if (report.sqlite === null) {
    lines.push("sqlite: (없음)");
  } else {
    const sqlite = report.sqlite;
    lines.push(
      `sqlite: container=${sqlite.container} pageSize=${String(sqlite.pageSize)} encoding=${String(sqlite.textEncoding)} payload=${sqlite.payloadLength.toLocaleString("en-US")} bytes`,
    );
    if (sqlite.schemaError !== undefined) lines.push(`  스키마 읽기 실패: ${sqlite.schemaError}`);
    for (const table of sqlite.schema?.tables ?? []) {
      const names = table.columns.map((column) => `${column.name} ${column.type}`.trim()).join(", ");
      const rows = table.rowCount === null ? "행 수 불명" : `${table.rowCount} rows`;
      lines.push(`  table ${table.name} (${rows}): ${names}${table.error === undefined ? "" : ` [오류: ${table.error}]`}`);
    }
    if (sqlite.schema?.tablesOmitted === true) lines.push(`  (테이블이 ${MAX_TABLES}개를 넘어 일부만 표시)`);
  }
  if (report.issues.length === 0) {
    lines.push("issues: (없음)");
  } else {
    lines.push("issues:");
    for (const issue of report.issues) lines.push(`  - ${issue.code}: ${issue.message}`);
  }
  return lines.join("\n");
}

const USAGE = [
  "사용법: pnpm exec tsx scripts/inspect-chunked-container.mts [--json] [--no-sqlite] [--] <파일>...",
  "",
  "  --json        구조 보고서를 JSON 배열로 출력한다.",
  "  --no-sqlite   임베디드 SQLite 스키마를 읽지 않는다(헤더 판정만).",
  "  --            뒤의 인자는 모두 파일로 본다(-로 시작하는 파일 이름).",
  "",
  "구조 정보(청크 목록, SQLite 테이블·컬럼 이름, 행 수)만 출력한다. 픽셀, 행 내용, 사용자 텍스트는",
  "출력하지 않는다. 사용자가 소유하거나 사용 허락을 받은 파일만 검사하고, 샘플을 저장소에 커밋하지 않는다.",
].join("\n");

export interface CliDeps {
  readonly readFile: (path: string) => Uint8Array;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly readSqliteSchema: SqliteSchemaReader;
}

const DEFAULT_DEPS: CliDeps = {
  readFile: (path) => readFileSync(path),
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  readSqliteSchema: readSqliteSchemaWithNodeSqlite,
};

/** 종료 코드: 0 정상, 1 파일 읽기 실패, 2 사용법 오류, 4 예상 밖 오류. 파일이 여럿이면 가장 큰 코드를 쓴다. */
export function runInspectCli(argv: readonly string[], deps: CliDeps = DEFAULT_DEPS): number {
  let json = false;
  let readSchema = true;
  const files: string[] = [];
  let filesOnly = false;
  for (const arg of argv) {
    if (filesOnly) files.push(arg);
    else if (arg === "--") filesOnly = true;
    else if (arg === "--json") json = true;
    else if (arg === "--no-sqlite") readSchema = false;
    else if (arg === "--help" || arg === "-h") {
      deps.stdout(`${USAGE}\n`);
      return 0;
    } else if (arg.startsWith("-") && arg !== "-") {
      // `-json` 같은 오타를 파일 이름으로 받지 않는다.
      deps.stderr(`알 수 없는 옵션: ${escapeForTerminal(arg)}\n${USAGE}\n`);
      return 2;
    } else files.push(arg);
  }
  if (files.length === 0) {
    deps.stderr(`검사할 파일이 없습니다.\n${USAGE}\n`);
    return 2;
  }

  let exitCode = 0;
  const reports: Array<{ file: string; report: ChunkedContainerReport }> = [];
  for (const filePath of files) {
    const file = escapeForTerminal(basename(filePath));
    let bytes: Uint8Array;
    try {
      bytes = deps.readFile(filePath);
    } catch (error) {
      deps.stderr(`${file}: ${describeReadFailure(error)}\n`);
      exitCode = Math.max(exitCode, EXIT_READ_FAILED);
      continue;
    }
    try {
      const report = describeChunkedContainer(bytes, readSchema ? { readSqliteSchema: deps.readSqliteSchema } : {});
      reports.push({ file, report });
    } catch (error) {
      deps.stderr(`${file}: ${describeUnexpectedError(error)}\n`);
      exitCode = Math.max(exitCode, EXIT_UNEXPECTED);
    }
  }

  if (json) {
    deps.stdout(`${JSON.stringify(reports, null, 2)}\n`);
  } else {
    for (const { file, report } of reports) deps.stdout(`${formatReportText(file, report)}\n`);
  }
  return exitCode;
}

if (isEntryPoint(import.meta.url, process.argv[1])) {
  process.exitCode = runInspectCli(process.argv.slice(2));
}
