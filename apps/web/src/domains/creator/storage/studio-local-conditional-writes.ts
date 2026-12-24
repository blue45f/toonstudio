import type {
  StudioKeyValueSqlCompareAndRestoreEntry,
  StudioLocalDatabase,
} from "../workspace/local-database";
import type { StudioKeyValueOutline } from "./studio-key-value-outline";

/** 원문 비교와 쓰기를 하나의 SQLite 트랜잭션으로 확정하는 추가 능력. */
export interface StudioAtomicKeyValueDatabase extends StudioLocalDatabase {
  kvCompareAndSet(
    namespace: string,
    key: string,
    expected: string | null,
    next: string | null,
  ): Promise<boolean>;
}

/** 저장된 행이 적은 대로일 때만 그 행을 제자리에서 다른 키로 베끼는 추가 능력. 다르면 아무것도 바꾸지 않고 false 를 낸다. */
export interface StudioCopyingKeyValueDatabase extends StudioLocalDatabase {
  kvCompareAndCopy(
    namespace: string,
    sourceKey: string,
    targetKey: string,
    expected: StudioKeyValueOutline,
  ): Promise<boolean>;
}

/** 이 능력이 없는 구현에서는 호출자가 행을 읽어 와 다시 적는다. */
export function canCopyStudioKeyValues<T extends object>(
  database: T,
): database is T & Pick<StudioCopyingKeyValueDatabase, "kvCompareAndCopy"> {
  return "kvCompareAndCopy" in database && typeof database.kvCompareAndCopy === "function";
}

export interface StudioKeyValueListOptions {
  readonly prefix?: string;
  readonly limit?: number;
  readonly afterKey?: string;
}

/** 최근 원고 포인터 없이도 같은 계정의 보존된 문서를 페이지별로 찾는다. */
export interface StudioEnumerableKeyValueDatabase extends StudioLocalDatabase {
  kvList(namespace: string, options?: StudioKeyValueListOptions): Promise<readonly { key: string; value: string }[]>;
}

export function requireStudioEnumerableKeyValueDatabase(
  database: StudioLocalDatabase,
): StudioEnumerableKeyValueDatabase {
  if (!("kvList" in database) || typeof database.kvList !== "function") {
    throw new Error("studio local database is missing bounded KV enumeration");
  }
  return database as StudioEnumerableKeyValueDatabase;
}

/** get/set 조합으로 대체하지 않고 구현이 제공하는 원자적 능력만 받는다. */
export function requireStudioAtomicKeyValueDatabase(
  database: StudioLocalDatabase,
): StudioAtomicKeyValueDatabase {
  if (!("kvCompareAndSet" in database) || typeof database.kvCompareAndSet !== "function") {
    throw new Error("studio local database is missing atomic KV compare-and-set");
  }
  return database as StudioAtomicKeyValueDatabase;
}

export function assertAtomicKeyValueWrite(
  namespace: string,
  key: string,
  expected: string | null,
  next: string | null,
): void {
  if ([namespace, key].some((value) => typeof value !== "string" || value.length === 0 || value.includes("\u0000"))
    || (expected !== null && typeof expected !== "string")
    || (next !== null && typeof next !== "string")) {
    throw new Error("studio local database: invalid atomic KV compare-and-set");
  }
}

export function assertCompareAndRestoreRecordEntries<
  T extends { readonly id: string; readonly expected: { readonly id: string }; readonly restore: { readonly id: string } | null },
>(entries: readonly T[], kind: string): void {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (
      entry.id.length === 0
      || entry.expected.id !== entry.id
      || (entry.restore !== null && entry.restore.id !== entry.id)
      || ids.has(entry.id)
    ) {
      throw new Error(`studio local database: invalid ${kind} compare-and-restore entry`);
    }
    ids.add(entry.id);
  }
}

export function assertCompareAndRestoreSidecars(
  sidecars: readonly StudioKeyValueSqlCompareAndRestoreEntry[],
): void {
  const keys = new Set<string>();
  for (const sidecar of sidecars) {
    const identity = `${sidecar.namespace}\u0000${sidecar.key}`;
    if (sidecar.namespace.length === 0 || sidecar.key.length === 0 || keys.has(identity)) {
      throw new Error("studio local database: invalid KV compare-and-restore entry");
    }
    keys.add(identity);
  }
}

