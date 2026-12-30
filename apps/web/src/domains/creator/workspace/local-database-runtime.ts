import type {
  StudioLocalDatabase,
  StudioSqliteSupportProbe,
} from "./local-database";
import {
  createWorkerSqliteOpfsManuscriptPort,
  requireStudioLocalDatabaseMaintenanceDatabase,
  type StudioLocalDatabaseMaintenanceStats,
} from "./local-database-maintenance";
import {
  isStudioLocalDatabaseOwnershipBusyError,
} from "./local-database-ownership";
import {
  createSqliteOpfsWalScrubber,
  type SqliteWalStatus,
  type WalSchedulerTickResult,
} from "../runtime-resilience/sqlite-opfs-wal-scrubber";
import { diagnoseStorageQuota } from "../storage/studio-opfs-self-heal-engine";
import { forgetClosedStudioLocalDatabaseGeneration, publishStudioLocalDatabaseReadyGeneration } from "./local-database-readiness";

export interface StudioLocalDatabaseHealthSnapshot {
  readonly quotaGrade: ReturnType<typeof diagnoseStorageQuota>["grade"];
  readonly quotaFreeRatio: number;
  readonly walStatus: SqliteWalStatus;
  readonly maintenance: StudioLocalDatabaseMaintenanceStats;
  readonly tickResult: WalSchedulerTickResult;
}

export interface InspectStudioLocalDatabaseHealthOptions {
  readonly openDatabase?: () => Promise<StudioLocalDatabase>;
  /** 명시적 유지보수 요청 시에만 WAL 체크포인트·스냅샷·롤백을 실행한다(기본값: 읽기 전용 점검). */
  readonly runMaintenance?: boolean;
}

const healthScrubbers = new WeakMap<object, ReturnType<typeof createSqliteOpfsWalScrubber>>();

/**
 * OPFS 할당량 및 WAL 상태 사전 점검 (DATA-001).
 * `diagnoseStorageQuota` 와 `SqliteOpfsWalScrubber` 를 실제 Worker 소유 DB(opfs-sahpool)에 연결한다.
 */
export async function inspectStudioLocalDatabaseHealth(
  options: InspectStudioLocalDatabaseHealthOptions = {},
): Promise<StudioLocalDatabaseHealthSnapshot> {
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
  const database = requireStudioLocalDatabaseMaintenanceDatabase(
    await acquireStudioLocalDatabase(options.openDatabase),
  );
  const port = createWorkerSqliteOpfsManuscriptPort(database);
  let scrubber = healthScrubbers.get(database as object);
  if (!scrubber) {
    scrubber = createSqliteOpfsWalScrubber({ port });
    healthScrubbers.set(database as object, scrubber);
  }
  const tickResult = options.runMaintenance
    ? await scrubber.tick(false)
    : await (async (): Promise<WalSchedulerTickResult> => {
        const scrubReport = await scrubber.scrubIntegrity({ autoRollback: false });
        return {
          decision: {
            action: "none",
            reason: "read-only-health-inspection",
            deferredForActiveDrawing: false,
          },
          checkpoint: null,
          scrubReport,
          walExecResult: null,
        };
      })();
  const maintenance = await database.inspectMaintenanceHealth();
  const walStatus = tickResult.scrubReport?.walStatus ?? {
    pendingFrames: maintenance.pendingFrames,
    walBytes: maintenance.pendingFrames * maintenance.pageSize,
    checkpointGeneration: maintenance.checkpointGeneration,
    uncleanShutdownDetected: !maintenance.quickCheckPassed,
  };
  return {
    quotaGrade: diagnosis.grade,
    quotaFreeRatio: diagnosis.usageRatio === null ? 0 : Math.max(0, 1 - diagnosis.usageRatio),
    walStatus,
    maintenance,
    tickResult,
  };
}

/**
 * One app-lifetime SQLite proxy shared by history, renderer tournament, and subsequent local
 * metadata repositories. The real SQLite handle and OPFS SAH pool live in one DedicatedWorker;
 * Window does not expose createSyncAccessHandle and must never initialize sqlite-wasm directly.
 */
let sharedDatabase: Promise<StudioLocalDatabase> | null = null;
let sharedDatabaseUsesProductWorker = false;
let sharedWorkerFailure: Error | null = null;
let sharedClosing: Promise<void> | null = null;
let sessionGeneration = 0;

/** 종료가 끝나면 같은 계정의 대기 요청만 처리한다. 이때까지 새 보관함을 공유하지 않는다. */
export function deferDuringStudioLocalDatabaseClose<T>(open: () => Promise<T>): Promise<T> | null {
  if (!sharedClosing) return null;
  const generation = sessionGeneration;
  return sharedClosing.then(() => {
    if (sessionGeneration !== generation) throw new Error("이미 종료한 로컬 저장소 세션입니다.");
    return open();
  });
}

async function openStudioLocalDatabaseProductWorker(onTerminalFailure: (error: Error) => void): Promise<StudioLocalDatabase> {
  const workerRuntime = await import("./local-database-worker-client");
  return workerRuntime.acquireStudioLocalDatabaseWorker({ onTerminalFailure });
}

export function acquireStudioLocalDatabase(
  openDatabase?: () => Promise<StudioLocalDatabase>,
): Promise<StudioLocalDatabase> {
  if (sharedWorkerFailure) return Promise.reject(sharedWorkerFailure);
  if (sharedDatabase) return sharedDatabase;
  const deferred = deferDuringStudioLocalDatabaseClose(() => acquireStudioLocalDatabase(openDatabase));
  if (deferred) return deferred;
  sharedDatabaseUsesProductWorker = openDatabase === undefined;
  const opening: Promise<StudioLocalDatabase> = Promise.resolve().then(
    openDatabase ?? (() => openStudioLocalDatabaseProductWorker(error => {
      if (sharedDatabase !== opening) return;
      sharedWorkerFailure = error;
      forgetClosedStudioLocalDatabaseGeneration();
    })),
  );
  sharedDatabase = opening;
  void opening.then(database => {
    if (sharedDatabase !== opening || sharedWorkerFailure) return;
    publishStudioLocalDatabaseReadyGeneration(Object.freeze({
      database,
      isCurrent: () => sharedDatabase === opening && !sharedWorkerFailure,
    }));
  }, () => undefined);
  return opening;
}

/** 명시적 재시도만 사용한다. 소유권 경합으로 실패한 동일 세대만 해제하며 새 연결은 열지 않는다. */
export function resetFailedStudioLocalDatabaseOwnership(): Promise<boolean> {
  return resetRejectedStudioOpen(true);
}

/** 처음부터 열리지 않았거나 열린 뒤 종료된 워커만 해제한다. 저장 요청은 다시 보내지 않는다. */
export function retryFailedStudioLocalDatabaseOpen(): Promise<boolean> {
  return resetRejectedStudioOpen(false);
}

async function resetRejectedStudioOpen(ownershipOnly: boolean): Promise<boolean> {
  const opening = sharedDatabase;
  if (!opening) return false;
  try {
    await opening;
    if (ownershipOnly || !sharedWorkerFailure) return false;
  } catch (cause) {
    if (ownershipOnly && !isStudioLocalDatabaseOwnershipBusyError(cause)) return false;
  }
  // 기다리는 동안 다른 소비자가 교체한 연결이나 정상 연결을 닫지 않는다.
  if (sharedDatabase !== opening) return false;
  await closeStudioLocalDatabaseRuntime({ preserveBrushMemorySession: true });
  return true;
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
  // 저장소 재시도와 계정 종료가 겹치면 계정 종료가 우선한다.
  if (!options.preserveBrushMemorySession) sessionGeneration += 1;
  if (sharedClosing) return sharedClosing;
  const generation = sessionGeneration;
  const database = sharedDatabase;
  sharedDatabase = null;
  sharedWorkerFailure = null;
  forgetClosedStudioLocalDatabaseGeneration();
  const usesProductWorker = sharedDatabaseUsesProductWorker;
  sharedDatabaseUsesProductWorker = false;
  let discardPreservedSession: (() => void) | undefined;
  const closing = (async () => {
    // A product brush repository retains either this database generation or its
    // memory-session fallback. Invalidate it before a caller can reopen the DB.
    // The dynamic edge avoids making the shared DB authority depend statically on
    // one of its consumers.
    try {
      const brushLibrary = await import("../brush/studio-brush-library-sqlite-repository");
      const preserve = Boolean(options.preserveBrushMemorySession && generation === sessionGeneration);
      if (preserve) discardPreservedSession = brushLibrary.resetProductBrushLibraryRepositoryRuntime;
      await brushLibrary.reconcileProductBrushLibraryRepositoryForDatabaseClose({
        preserveMemorySession: preserve,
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
        const workerRuntime = await import("./local-database-worker-client");
        await workerRuntime.closeStudioLocalDatabaseWorker();
      } else {
        await (await database).close();
      }
    } catch {
      // A failed open has no handle to close. The reset still permits an explicit retry.
    }
  })().finally(() => {
    if (sharedClosing !== closing) return;
    sharedClosing = null;
    if (generation !== sessionGeneration) discardPreservedSession?.();
  });
  sharedClosing = closing;
  return closing;
}
