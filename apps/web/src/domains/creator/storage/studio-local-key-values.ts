import type { StudioSqliteBindValue } from "../workspace/local-database";
import { assertAtomicKeyValueWrite, type StudioKeyValueListOptions } from "./studio-local-conditional-writes";

export const KV_GET_SQL = "SELECT value FROM kv WHERE namespace = ? AND key = ?";
export const KV_SET_SQL = `INSERT INTO kv (namespace, key, value, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT (namespace, key)
  DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
export const KV_DELETE_SQL = "DELETE FROM kv WHERE namespace = ? AND key = ?";

type SelectRows = (sql: string, params: readonly StudioSqliteBindValue[], columnCount: number) => unknown[][];
interface KeyValueSqlPort {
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
