import type { StudioSqliteBindValue } from "../workspace/local-database";
import { isStudioKeyValueOutline, matchesStudioKeyValueOutline, type StudioKeyValueOutline } from "./studio-key-value-outline";
import { assertAtomicKeyValueWrite, type StudioKeyValueListOptions } from "./studio-local-conditional-writes";

export const KV_GET_SQL = "SELECT value FROM kv WHERE namespace = ? AND key = ?";
export const KV_SET_SQL = `INSERT INTO kv (namespace, key, value, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT (namespace, key)
  DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
export const KV_DELETE_SQL = "DELETE FROM kv WHERE namespace = ? AND key = ?";
/** 글을 자바스크립트 문자열로 풀지 않고 저장된 바이트 그대로 읽는다. */
const KV_GET_BYTES_SQL = "SELECT CAST(value AS BLOB) FROM kv WHERE namespace = ? AND key = ?";
const KV_COPY_SQL = `INSERT INTO kv (namespace, key, value, updated_at)
  VALUES (?, ?, (SELECT value FROM kv WHERE namespace = ? AND key = ?), ?)
  ON CONFLICT (namespace, key)
  DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

type SelectRows = (sql: string, params: readonly StudioSqliteBindValue[], columnCount: number) => unknown[][];
export interface KeyValueSqlPort {
  readonly selectRows: SelectRows;
  readonly transaction: (work: () => void) => void;
  readonly run: (sql: string, params: readonly StudioSqliteBindValue[]) => void;
  readonly now: () => number;
}

function text(value: unknown, column: string): string {
  if (typeof value !== "string") throw new Error(`studio local database: column ${column} is not TEXT`);
  return value;
}

export function compareAndSetStudioKeyValue(
  port: KeyValueSqlPort, namespace: string, key: string, expected: string | null, next: string | null,
): boolean {
  assertAtomicKeyValueWrite(namespace, key, expected, next);
  let matched = false;
  port.transaction(() => {
    const row = port.selectRows(KV_GET_SQL, [namespace, key], 1)[0];
    const current = row === undefined ? null : text(row[0], "value");
    if (current !== expected) return;
    if (next === null) port.run(KV_DELETE_SQL, [namespace, key]);
    else port.run(KV_SET_SQL, [namespace, key, next, port.now()]);
    matched = true;
  });
  return matched;
}

/**
 * `sourceKey` 행이 `expected` 에 적은 대로일 때만 그 행을 `targetKey` 로 베낀다. 확인한 행과 베낀 행이 같도록 읽기와 쓰기를
 * 한 트랜잭션에 둔다. 베끼는 것은 언제나 데이터베이스에 있는 행이고, 호출자가 적은 글은 견주는 데만 쓴다.
 */
export function compareAndCopyStudioKeyValue(
  port: KeyValueSqlPort, namespace: string, sourceKey: string, targetKey: string, expected: StudioKeyValueOutline,
): boolean {
  if ([namespace, sourceKey, targetKey].some((value) => typeof value !== "string" || value.length === 0 || value.includes("\u0000"))
    || sourceKey === targetKey || !isStudioKeyValueOutline(expected)) {
    throw new Error("studio local database: invalid KV compare-and-copy");
  }
  let copied = false;
  port.transaction(() => {
    const stored = port.selectRows(KV_GET_BYTES_SQL, [namespace, sourceKey], 1)[0]?.[0];
    if (!(stored instanceof Uint8Array) || !matchesStudioKeyValueOutline(stored, expected)) return;
    port.run(KV_COPY_SQL, [namespace, targetKey, namespace, sourceKey, port.now()]);
    copied = true;
  });
  return copied;
}

export function listStudioKeyValues(
  selectRows: SelectRows, namespace: string, options: StudioKeyValueListOptions = {},
): readonly { key: string; value: string }[] {
  if (typeof namespace !== "string" || !namespace || namespace.includes("\u0000")
    || !options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("studio local database: invalid bounded KV enumeration");
  }
  const { prefix = "", limit = 100, afterKey } = options;
  if (typeof prefix !== "string" || prefix.includes("\u0000")
    || (afterKey !== undefined && (typeof afterKey !== "string" || afterKey.includes("\u0000")))
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new Error("studio local database: invalid bounded KV enumeration");
  }
  // LIKE를 쓰지 않아 계정 키의 %, _, 따옴표도 그대로 접두사로 취급한다.
  const rows = selectRows(
    `SELECT key, value FROM kv WHERE namespace = ?
      AND substr(key, 1, length(?)) = ?
      AND (? IS NULL OR key > ? COLLATE BINARY)
      ORDER BY key COLLATE BINARY LIMIT ?`,
    [namespace, prefix, prefix, afterKey ?? null, afterKey ?? null, limit], 2,
  );
  return rows.map((row) => ({ key: text(row[0], "key"), value: text(row[1], "value") }));
}
