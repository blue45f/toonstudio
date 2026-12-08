import type {
  StudioLocalDatabase,
  StudioSqliteSupportProbe,
} from "./studio-local-database";
import {
  isStudioLocalDatabaseOwnershipBusyError,
} from "./studio-local-database-ownership";
import {
  createSqliteOpfsWalScrubber,
  createInMemorySqliteOpfsPort,
} from "./runtime-resilience/sqlite-opfs-wal-scrubber";
import { diagnoseStorageQuota } from "./storage/studio-opfs-self-heal-engine";

export interface StudioLocalDatabaseHealthSnapshot {
  readonly quotaGrade: ReturnType<typeof diagnoseStorageQuota>["grade"];
  readonly quotaFreeRatio: number;
  readonly walStatus: Awaited<ReturnType<ReturnType<typeof createInMemorySqliteOpfsPort>["readWalStatus"]>>;
}

/**
 * OPFS 할당량 및 WAL 상태 사전 점검 (DATA-001).
 * `diagnoseStorageQuota` 와 `SqliteOpfsWalScrubber` 를 실제 DB 런타임 계층에 연결한다.
 */
export async function inspectStudioLocalDatabaseHealth(): Promise<StudioLocalDatabaseHealthSnapshot> {
  let usage = 0;
  let quota = 0;
  const estimateFn = (globalThis as { navigator?: { storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } } })
    .navigator?.storage?.estimate;
  if (typeof estimateFn === "function") {
    try {
      const est = await estimateFn.call(navigator.storage);
      usage = est?.usage ?? 0;
      quota = est?.quota ?? 0;
    } catch {
      // StorageManager estimate optional on restricted origins.
    }
  }
  const diagnosis = diagnoseStorageQuota({ usage, quota });
  const port = createInMemorySqliteOpfsPort();
  const scrubber = createSqliteOpfsWalScrubber({ port });
  await scrubber.tick(false);
  return {
    quotaGrade: diagnosis.grade,
    quotaFreeRatio: diagnosis.usageRatio === null ? 0 : Math.max(0, 1 - diagnosis.usageRatio),
    walStatus: await port.readWalStatus(),
  };
}

/**
 * One app-lifetime SQLite proxy shared by history, renderer tournament, and subsequent local
 * metadata repositories. The real SQLite handle and OPFS SAH pool live in one DedicatedWorker;
 * Window does not expose createSyncAccessHandle and must never initialize sqlite-wasm directly.
 */
let sharedDatabase: Promise<StudioLocalDatabase> | null = null;
let sharedDatabaseUsesProductWorker = false;
let sharedClosing: Promise<void> | null = null;

async function openStudioLocalDatabaseProductWorker(): Promise<StudioLocalDatabase> {
  const workerRuntime = await import("./studio-local-database-worker-client");
  return workerRuntime.acquireStudioLocalDatabaseWorker();
}

export function acquireStudioLocalDatabase(
  openDatabase?: () => Promise<StudioLocalDatabase>,
): Promise<StudioLocalDatabase> {
  if (sharedDatabase) return sharedDatabase;
  if (sharedClosing) {
    return sharedClosing.then(() => acquireStudioLocalDatabase(openDatabase));
  }
  sharedDatabaseUsesProductWorker = openDatabase === undefined;
  sharedDatabase = Promise.resolve().then(
    openDatabase ?? openStudioLocalDatabaseProductWorker,
  );
  return sharedDatabase;
}

/** 명시적 재시도만 사용한다. 소유권 경합으로 실패한 동일 세대만 해제하며 새 연결은 열지 않는다. */
export function resetFailedStudioLocalDatabaseOwnership(): Promise<boolean> {
  return resetRejectedStudioOpen(true);
}

/** 사용자가 명시적으로 다시 열 때만, 현재도 실패한 같은 개방 세대를 해제한다. */
export function retryFailedStudioLocalDatabaseOpen(): Promise<boolean> {
  return resetRejectedStudioOpen(false);
}

async function resetRejectedStudioOpen(ownershipOnly: boolean): Promise<boolean> {
  const opening = sharedDatabase;
  if (!opening) return false;
  try {
    await opening;
    return false;
  } catch (cause) {
    // 기다리는 동안 다른 소비자가 교체한 연결이나 정상 연결을 닫지 않는다.
    if (sharedDatabase !== opening || (ownershipOnly && !isStudioLocalDatabaseOwnershipBusyError(cause))) return false;
    await closeStudioLocalDatabaseRuntime({ preserveBrushMemorySession: true });
    return true;
  }
}

/**
 * Product-path capability probe used by Help Center diagnostics.
 *
 * A Window-side OPFS feature check is not authoritative: the synchronous OPFS APIs required by
 * sqlite-wasm are intentionally owned by the DedicatedWorker. Opening the shared product runtime
 * is the smallest end-to-end proof that both wasm and its OPFS VFS are usable in this session.
 */
export async function probeStudioLocalDatabaseRuntime(): Promise<StudioSqliteSupportProbe> {
  try {
    await acquireStudioLocalDatabase();
    return { wasm: true, opfs: true };
  } catch (cause) {
    return {
      wasm: false,
      opfs: false,
      reason: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

export interface CloseStudioLocalDatabaseRuntimeOptions {
  /** Preserve the tab-lifetime brush fallback while another product surface retries OPFS. */
  readonly preserveBrushMemorySession?: boolean;
}

/** Test/session shutdown seam. Product code normally keeps the handle for the app lifetime. */
export async function closeStudioLocalDatabaseRuntime(
  options: CloseStudioLocalDatabaseRuntimeOptions = {},
): Promise<void> {
  if (sharedClosing) return sharedClosing;
  const database = sharedDatabase;
  sharedDatabase = null;
  const usesProductWorker = sharedDatabaseUsesProductWorker;
  sharedDatabaseUsesProductWorker = false;
  const closing = (async () => {
    // A product brush repository retains either this database generation or its
    // memory-session fallback. Invalidate it before a caller can reopen the DB.
    // The dynamic edge avoids making the shared DB authority depend statically on
    // one of its consumers.
    try {
      const brushLibrary = await import("./brush/studio-brush-library-sqlite-repository");
      await brushLibrary.reconcileProductBrushLibraryRepositoryForDatabaseClose({
        preserveMemorySession: options.preserveBrushMemorySession,
      });
    } catch {
      // The brush module can be absent from narrow runtime/test graphs.
    }
    if (!database) return;
    try {
      if (usesProductWorker) {
        // First let the pending dynamic import/acquire establish its module singleton. Closing the
        // returned proxy directly can otherwise leave that singleton pointing at a closed session.
        await database.catch(() => undefined);
        const workerRuntime = await import("./studio-local-database-worker-client");
        await workerRuntime.closeStudioLocalDatabaseWorker();
      } else {
        await (await database).close();
      }
    } catch {
      // A failed open has no handle to close. The reset still permits an explicit retry.
    }
  })().finally(() => {
    if (sharedClosing === closing) sharedClosing = null;
  });
  sharedClosing = closing;
  return closing;
}
