import {
  quarantineCorruptStudioSqliteImage,
  wipeOpfsDirectoryTargets,
} from "../../storage/sqlite-quarantine";
import {
  SqliteUnavailableError,
  StudioSqliteCorruptError,
  type StudioSqliteApiHandle,
  type StudioSqliteDatabaseHandle,
  type StudioSqlitePoolUtilHandle,
  type StudioSqliteSupportProbe,
} from "./contracts";
import { runStudioLocalDatabaseMigrations } from "./migrations";
import {
  describeError,
  isStudioOpfsModificationLocked,
  isStudioOpfsNotFound,
  wrapStudioSqliteStepError,
} from "./row-codec";

/** opfs-sahpool VFS 메타데이터+DB 파일이 사는 OPFS 루트 디렉터리. */
export const STUDIO_SQLITE_OPFS_DIRECTORY = "toonstudio-studio-sqlite";

/**
 * Fallback SAH-pool directory when the primary root still has open SyncAccessHandles.
 * Native `removeEntry` cannot delete a locked sahpool tree (`NoModificationAllowedError`).
 */
export const STUDIO_SQLITE_OPFS_RECOVERY_DIRECTORY = "toonstudio-studio-sqlite-r1";

/** VFS name used only with {@link STUDIO_SQLITE_OPFS_RECOVERY_DIRECTORY}. */
export const STUDIO_SQLITE_SAHPOOL_RECOVERY_VFS_NAME = "opfs-sahpool-r1";

/**
 * SAH pool 네임스페이스 안의 V12 전용 DB 파일명.
 *
 * LEGACY_DATA_MIGRATION=FALSE를 코드 수준에서 지키기 위해 이전
 * `/studio-local.db`를 재개방하지 않고 `/studio-local-v12.db`로 시작한다.
 */
export const STUDIO_SQLITE_DATABASE_FILENAME = "studio-local-v12.db";

const STUDIO_SQLITE_OPFS_WIPE_TARGETS = Object.freeze([
  STUDIO_SQLITE_OPFS_DIRECTORY,
  STUDIO_SQLITE_OPFS_RECOVERY_DIRECTORY,
]);

/**
 * Best-effort native OPFS delete. Returns true when at least one directory was removed.
 * A locked SAH-pool tree (`NoModificationAllowedError`) is not fatal — callers must
 * reset through {@link StudioSqlitePoolUtilHandle.wipeFiles} or a sibling directory.
 */
export async function wipeStudioSqliteOpfsDirectory(): Promise<boolean> {
  return wipeOpfsDirectoryTargets(
    STUDIO_SQLITE_OPFS_WIPE_TARGETS,
    (error) => isStudioOpfsNotFound(error) || isStudioOpfsModificationLocked(error),
  );
}

export async function loadSqliteApi(
  load?: () => Promise<StudioSqliteApiHandle>,
): Promise<StudioSqliteApiHandle> {
  try {
    if (load) return await load();
    const module = await import("@sqlite.org/sqlite-wasm");
    const sqlite3 = await module.default();
    return sqlite3 as unknown as StudioSqliteApiHandle;
  } catch (error) {
    throw new SqliteUnavailableError(
      `sqlite wasm module failed to load or initialize: ${describeError(error)}`,
      { cause: error },
    );
  }
}

type OpfsSupportCheck = { supported: true } | { supported: false; reason: string };

function detectOpfsSupport(): OpfsSupportCheck {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    return {
      supported: false,
      reason: "navigator.storage.getDirectory is unavailable (no OPFS in this environment)",
    };
  }
  const fileHandleClass = (
    globalThis as {
      FileSystemFileHandle?: { prototype?: { createSyncAccessHandle?: unknown } };
    }
  ).FileSystemFileHandle;
  if (typeof fileHandleClass?.prototype?.createSyncAccessHandle !== "function") {
    return {
      supported: false,
      reason:
        "FileSystemFileHandle.createSyncAccessHandle is unavailable " +
        "(opfs-sahpool requires sync access handles)",
    };
  }
  return { supported: true };
}

async function installStudioSahPool(
  api: StudioSqliteApiHandle,
  directory: string,
  name?: string,
): Promise<StudioSqlitePoolUtilHandle> {
  return api.installOpfsSAHPoolVfs({
    directory,
    ...(name === undefined ? {} : { name }),
    forceReinitIfPreviouslyFailed: true,
  });
}

function openStudioSahPoolDatabase(
  pool: StudioSqlitePoolUtilHandle,
): StudioSqliteDatabaseHandle {
  return new pool.OpfsSAHPoolDb(`/${STUDIO_SQLITE_DATABASE_FILENAME}`);
}

let lastInstalledStudioSahPool: StudioSqlitePoolUtilHandle | undefined;

export function getLastInstalledStudioSahPool(): StudioSqlitePoolUtilHandle | undefined {
  return lastInstalledStudioSahPool;
}

async function openOpfsDatabaseHandle(
  api: StudioSqliteApiHandle,
): Promise<{
  readonly handle: StudioSqliteDatabaseHandle;
  readonly pool: StudioSqlitePoolUtilHandle;
}> {
  const opfs = detectOpfsSupport();
  if (!opfs.supported) {
    throw new SqliteUnavailableError(opfs.reason);
  }
  try {
    try {
      const pool = await installStudioSahPool(api, STUDIO_SQLITE_OPFS_DIRECTORY);
      lastInstalledStudioSahPool = pool;
      return { handle: openStudioSahPoolDatabase(pool), pool };
    } catch (error) {
      if (!isStudioOpfsModificationLocked(error)) throw error;
      const pool = await installStudioSahPool(
        api,
        STUDIO_SQLITE_OPFS_RECOVERY_DIRECTORY,
        STUDIO_SQLITE_SAHPOOL_RECOVERY_VFS_NAME,
      );
      lastInstalledStudioSahPool = pool;
      return { handle: openStudioSahPoolDatabase(pool), pool };
    }
  } catch (error) {
    throw new SqliteUnavailableError(
      `opfs-sahpool vfs install or database open failed: ${describeError(error)}`,
      { cause: error },
    );
  }
}

function closeQuietly(handle: StudioSqliteDatabaseHandle): void {
  try {
    handle.close();
  } catch {
    // 개방 직후 마이그레이션 실패 정리 경로 — 원 에러가 우선한다.
  }
}

function assertStudioSqliteHealthy(handle: StudioSqliteDatabaseHandle): void {
  const statement = handle.prepare("PRAGMA quick_check");
  try {
    if (!statement.step()) {
      throw new StudioSqliteCorruptError("SQLITE_CORRUPT: quick_check returned no rows");
    }
    const result = String(statement.get(0) ?? "");
    if (result.toLowerCase() !== "ok") {
      throw new StudioSqliteCorruptError(`SQLITE_CORRUPT: ${result}`);
    }
  } catch (error) {
    throw wrapStudioSqliteStepError(error);
  } finally {
    try {
      statement.finalize();
    } catch {
      // The health check error is the authority.
    }
  }
}

interface OpenedStudioSqliteHandle {
  readonly handle: StudioSqliteDatabaseHandle;
  readonly pool?: StudioSqlitePoolUtilHandle;
}

function migrateAndCheck(
  handle: StudioSqliteDatabaseHandle,
  vfs: "opfs" | "memory",
): StudioSqliteDatabaseHandle {
  if (vfs === "opfs") handle.exec("PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16384;");
  runStudioLocalDatabaseMigrations(handle);
  if (vfs === "opfs") assertStudioSqliteHealthy(handle);
  return handle;
}

export async function openMigratedHandle(
  api: StudioSqliteApiHandle,
  vfs: "opfs" | "memory",
  memoryFilename: string | undefined,
): Promise<OpenedStudioSqliteHandle> {
  if (vfs === "memory") {
    const handle = new api.oo1.DB(memoryFilename ?? ":memory:", "c");
    try {
      return { handle: migrateAndCheck(handle, vfs) };
    } catch (error) {
      closeQuietly(handle);
      throw error;
    }
  }
  const opened = await openOpfsDatabaseHandle(api);
  try {
    return { handle: migrateAndCheck(opened.handle, vfs), pool: opened.pool };
  } catch (error) {
    closeQuietly(opened.handle);
    throw error;
  }
}

export async function recoverCorruptStudioSqliteImage(
  api: StudioSqliteApiHandle,
  pool: StudioSqlitePoolUtilHandle | undefined,
): Promise<StudioSqliteDatabaseHandle> {
  await quarantineCorruptStudioSqliteImage(pool, "open-corrupt-recovery");
  if (pool && typeof pool.wipeFiles === "function") {
    try {
      await pool.wipeFiles();
      if (typeof pool.unlink === "function") {
        pool.unlink(`/${STUDIO_SQLITE_DATABASE_FILENAME}`);
      }
      const handle = openStudioSahPoolDatabase(pool);
      try {
        return migrateAndCheck(handle, "opfs");
      } catch (error) {
        closeQuietly(handle);
        throw error;
      }
    } catch {
      // The live pool could not reset in place; reopen may still use a sibling directory.
    }
  }
  await wipeStudioSqliteOpfsDirectory();
  return (await openMigratedHandle(api, "opfs", undefined)).handle;
}

/** 환경 실측 프로브 — wasm 로드 가능 여부와 OPFS(sahpool) 지원 여부. */
export async function probeSqliteSupport(
  options: { loadSqlite?: () => Promise<StudioSqliteApiHandle> } = {},
): Promise<StudioSqliteSupportProbe> {
  const opfs = detectOpfsSupport();
  let wasm = false;
  let wasmReason: string | undefined;
  try {
    await loadSqliteApi(options.loadSqlite);
    wasm = true;
  } catch (error) {
    wasmReason =
      error instanceof SqliteUnavailableError ? error.reason : describeError(error);
  }
  const reasons: string[] = [];
  if (wasmReason !== undefined) reasons.push(`wasm: ${wasmReason}`);
  if (!opfs.supported) reasons.push(`opfs: ${opfs.reason}`);
  const probe: StudioSqliteSupportProbe = { wasm, opfs: opfs.supported };
  if (reasons.length > 0) probe.reason = reasons.join("; ");
  return probe;
}
