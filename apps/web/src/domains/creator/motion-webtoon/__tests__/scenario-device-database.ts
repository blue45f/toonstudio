import { afterEach, beforeAll, beforeEach, vi } from "vitest";

import { openStudioLocalDatabase, type StudioSqliteApiHandle } from "../../workspace/local-database";
import { requireStudioAtomicKeyValueDatabase, requireStudioEnumerableKeyValueDatabase, type StudioAtomicKeyValueDatabase } from "../../storage/studio-local-conditional-writes";
import * as databaseRuntime from "../../workspace/local-database-runtime";

let sqlite: StudioSqliteApiHandle;
let database: StudioAtomicKeyValueDatabase | null = null;
export const deviceRead = vi.fn<StudioAtomicKeyValueDatabase["kvGet"]>();
export const deviceCompareAndSet = vi.fn<StudioAtomicKeyValueDatabase["kvCompareAndSet"]>();

export function scenarioTestDatabase(): StudioAtomicKeyValueDatabase {
  if (!database) throw new Error("테스트 SQLite를 먼저 열어야 해요.");
  return database;
}

beforeAll(async () => {
  const module = await import("@sqlite.org/sqlite-wasm");
  sqlite = await module.default() as unknown as StudioSqliteApiHandle;
});

beforeEach(async () => {
  database = requireStudioAtomicKeyValueDatabase(await openStudioLocalDatabase({ vfs: "memory", loadSqlite: async () => sqlite }));
  deviceRead.mockReset().mockImplementation((namespace, key) => scenarioTestDatabase().kvGet(namespace, key));
  deviceCompareAndSet.mockReset().mockImplementation((namespace, key, expected, next) => scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next));
  // 수동 모듈 factory의 동시 import 재진입을 피하고 모든 제품 호출을 동일한 실제 SQLite 포트에 연결한다.
  vi.spyOn(databaseRuntime, "resetFailedStudioLocalDatabaseOwnership").mockResolvedValue(false);
  vi.spyOn(databaseRuntime, "acquireStudioLocalDatabase").mockImplementation(async () => ({
    ...scenarioTestDatabase(), kvGet: deviceRead, kvCompareAndSet: deviceCompareAndSet,
    kvList: (namespace: string, options?: import("../../storage/studio-local-conditional-writes").StudioKeyValueListOptions) =>
      requireStudioEnumerableKeyValueDatabase(scenarioTestDatabase()).kvList(namespace, options),
  }));
});

afterEach(async () => { await database?.close(); database = null; vi.restoreAllMocks(); });
