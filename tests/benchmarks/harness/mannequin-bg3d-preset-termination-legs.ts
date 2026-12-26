import { serializeStudioBg3dLtPresetPayload, type StudioBg3dLtPresetPayload } from "../../../apps/web/src/domains/creator/bg3d/studio-bg3d-lt-presets";
import {
  createStudioBg3dLtPresetSqliteRepository,
  createStudioMannequinStateSqliteRepository,
  STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
  STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
  STUDIO_MANNEQUIN_STATE_SQLITE_KEY,
  STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
} from "../../../apps/web/src/domains/creator/scene-3d/studio-mannequin-bg3d-preset-sqlite-repository";
import {
  serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "../../../apps/web/src/domains/creator/scene-3d/studio-mannequin-poses";
import {
  probeSqliteSupport,
  SqliteUnavailableError,
  STUDIO_SQLITE_OPFS_DIRECTORY,
  type StudioLocalDatabase,
  type StudioSqliteApiHandle,
  type StudioSqliteDatabaseHandle,
  type StudioSqlitePoolUtilHandle,
} from "../../../apps/web/src/domains/creator/workspace/local-database";
import { closeStudioLocalDatabaseRuntime } from "../../../apps/web/src/domains/creator/workspace/local-database-runtime";

export type Phase = "normal" | "termination-seed" | "termination-verify";
export type JsonRecord = Record<string, unknown>;

interface FileSystemEntryLike {
  readonly kind: "directory" | "file";
  readonly name: string;
}

interface FileSystemFileLike extends FileSystemEntryLike {
  readonly kind: "file";
  getFile(): Promise<File>;
}

interface FileSystemDirectoryLike extends FileSystemEntryLike {
  readonly kind: "directory";
  entries(): AsyncIterableIterator<[string, FileSystemEntryLike]>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryLike>;
}

export interface Distribution {
  readonly sampleCount: number;
  readonly percentileMethod: "nearest-rank-ceil";
  readonly samplesMs: readonly number[];
  readonly minMs: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
  readonly meanMs: number;
}

export interface ConstructorReceipt {
  readonly api: StudioSqliteApiHandle;
  readonly installedOpfsDirectories: string[];
  readonly openedOpfsDatabaseFilenames: string[];
  readonly openedMemoryDatabaseFilenames: string[];
}

interface PerformanceMemoryLike {
  readonly jsHeapSizeLimit?: number;
  readonly totalJSHeapSize?: number;
  readonly usedJSHeapSize?: number;
}

interface SpecificMemoryResultLike {
  readonly bytes?: number;
  readonly breakdown?: readonly unknown[];
}

interface PerformanceWithMemory extends Performance {
  readonly memory?: PerformanceMemoryLike;
  measureUserAgentSpecificMemory?: () => Promise<SpecificMemoryResultLike>;
}

export interface CanonicalFixtures {
  readonly mannequin: StudioMannequinPersistentState;
  readonly mannequinRaw: string;
  readonly bg3d: StudioBg3dLtPresetPayload;
  readonly bg3dRaw: string;
}

export interface TerminationLegDependencies {
  readonly initializeSqlite: () => Promise<{
    readonly tracked: ConstructorReceipt;
    readonly support: Awaited<ReturnType<typeof probeSqliteSupport>>;
    readonly initMs: number;
  }>;
  readonly openProductRuntime: (tracked: ConstructorReceipt) => Promise<StudioLocalDatabase>;
  readonly canonicalFixtures: () => CanonicalFixtures;
}

export function fixed(value: number): number {
  return Number(value.toFixed(4));
}

function percentile(sorted: readonly number[], quantile: number): number {
  const index = Math.max(0, Math.ceil(quantile * sorted.length) - 1);
  return sorted[Math.min(sorted.length - 1, index)] ?? 0;
}

export function distribution(samples: readonly number[]): Distribution {
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    sampleCount: samples.length,
    percentileMethod: "nearest-rank-ceil",
    samplesMs: samples.map(fixed),
    minMs: fixed(sorted[0] ?? 0),
    p50Ms: fixed(percentile(sorted, 0.5)),
    p95Ms: fixed(percentile(sorted, 0.95)),
    p99Ms: fixed(percentile(sorted, 0.99)),
    maxMs: fixed(sorted.at(-1) ?? 0),
    meanMs: fixed(
      samples.length === 0
        ? 0
        : samples.reduce((sum, sample) => sum + sample, 0) / samples.length,
    ),
  };
}

export function errorShape(error: unknown): JsonRecord {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack ?? null,
      ...(error instanceof SqliteUnavailableError ? { reason: error.reason } : {}),
    };
  }
  return { name: "NonError", message: String(error), stack: null };
}

export function publish(type: "phase-result" | "termination-ready", value: unknown): void {
  globalThis.postMessage({ type, value });
}

export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function trackedSqliteApi(sqliteApi: StudioSqliteApiHandle): ConstructorReceipt {
  const installedOpfsDirectories: string[] = [];
  const openedOpfsDatabaseFilenames: string[] = [];
  const openedMemoryDatabaseFilenames: string[] = [];
  const MemoryDb = new Proxy(sqliteApi.oo1.DB, {
    construct(target, args, newTarget) {
      openedMemoryDatabaseFilenames.push(String(args[0]));
      return Reflect.construct(target, args, newTarget) as StudioSqliteDatabaseHandle;
    },
  });
  const api: StudioSqliteApiHandle = {
    oo1: { DB: MemoryDb },
    async installOpfsSAHPoolVfs(options): Promise<StudioSqlitePoolUtilHandle> {
      installedOpfsDirectories.push(options.directory ?? "");
      const pool = await sqliteApi.installOpfsSAHPoolVfs(options);
      const OpfsDb = new Proxy(pool.OpfsSAHPoolDb, {
        construct(target, args, newTarget) {
          openedOpfsDatabaseFilenames.push(String(args[0]));
          return Reflect.construct(target, args, newTarget) as StudioSqliteDatabaseHandle;
        },
      });
      return { OpfsSAHPoolDb: OpfsDb };
    },
  };
  return {
    api,
    installedOpfsDirectories,
    openedOpfsDatabaseFilenames,
    openedMemoryDatabaseFilenames,
  };
}

async function walkDirectory(
  directory: FileSystemDirectoryLike,
  prefix = "",
): Promise<Array<{ path: string; kind: "directory" | "file"; sizeBytes: number | null }>> {
  const rows: Array<{
    path: string;
    kind: "directory" | "file";
    sizeBytes: number | null;
  }> = [];
  for await (const [name, entry] of directory.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (entry.kind === "file") {
      rows.push({
        path,
        kind: "file",
        sizeBytes: (await (entry as FileSystemFileLike).getFile()).size,
      });
    } else {
      rows.push({ path, kind: "directory", sizeBytes: null });
      rows.push(...await walkDirectory(entry as FileSystemDirectoryLike, path));
    }
  }
  return rows.sort((left, right) => left.path.localeCompare(right.path));
}

export async function inspectOpfs(): Promise<JsonRecord> {
  const root = await navigator.storage.getDirectory() as unknown as FileSystemDirectoryLike;
  const directory = await root.getDirectoryHandle(STUDIO_SQLITE_OPFS_DIRECTORY);
  const entries = await walkDirectory(directory);
  return {
    exists: true,
    entries,
    fileCount: entries.filter((entry) => entry.kind === "file").length,
    totalFileBytes: entries.reduce(
      (sum, entry) => sum + (entry.kind === "file" ? entry.sizeBytes ?? 0 : 0),
      0,
    ),
  };
}

export async function storageEstimate(): Promise<JsonRecord> {
  const estimate = await navigator.storage.estimate();
  const detailed = estimate as StorageEstimate & { usageDetails?: Record<string, number> };
  return {
    usageBytes: estimate.usage ?? null,
    quotaBytes: estimate.quota ?? null,
    usageDetails: detailed.usageDetails ?? null,
  };
}

export function capabilities(): JsonRecord {
  const workerScopeCtor = (globalThis as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope;
  return {
    dedicatedWorker: typeof workerScopeCtor === "function"
      && globalThis instanceof workerScopeCtor,
    secureContext: globalThis.isSecureContext,
    crossOriginIsolated: globalThis.crossOriginIsolated,
    navigatorStorageGetDirectory: typeof navigator.storage?.getDirectory === "function",
    syncAccessHandle:
      typeof (globalThis.FileSystemFileHandle?.prototype as { createSyncAccessHandle?: unknown } | undefined)?.createSyncAccessHandle === "function",
    localStorageApiPresent: "localStorage" in globalThis,
  };
}

export async function captureMemoryEvidence(): Promise<JsonRecord> {
  const measuredPerformance = performance as PerformanceWithMemory;
  const performanceMemory = measuredPerformance.memory
    ? {
        jsHeapSizeLimitBytes: measuredPerformance.memory.jsHeapSizeLimit ?? null,
        totalJSHeapSizeBytes: measuredPerformance.memory.totalJSHeapSize ?? null,
        usedJSHeapSizeBytes: measuredPerformance.memory.usedJSHeapSize ?? null,
      }
    : null;
  const specificApi = measuredPerformance.measureUserAgentSpecificMemory;
  if (typeof specificApi !== "function") {
    return {
      performanceMemoryApiExposed: performanceMemory !== null,
      performanceMemory,
      userAgentSpecificMemoryApiExposed: false,
      userAgentSpecificMemory: null,
      userAgentSpecificMemoryError: null,
    };
  }
  try {
    const result = await specificApi.call(measuredPerformance);
    return {
      performanceMemoryApiExposed: performanceMemory !== null,
      performanceMemory,
      userAgentSpecificMemoryApiExposed: true,
      userAgentSpecificMemory: {
        bytes: typeof result.bytes === "number" ? result.bytes : null,
        breakdownCount: Array.isArray(result.breakdown) ? result.breakdown.length : null,
      },
      userAgentSpecificMemoryError: null,
    };
  } catch (error) {
    return {
      performanceMemoryApiExposed: performanceMemory !== null,
      performanceMemory,
      userAgentSpecificMemoryApiExposed: true,
      userAgentSpecificMemory: null,
      userAgentSpecificMemoryError: errorShape(error),
    };
  }
}

export async function runTerminationSeed(deps: TerminationLegDependencies): Promise<void> {
  const initialized = await deps.initializeSqlite();
  if (!initialized.support.wasm || !initialized.support.opfs) {
    publish("phase-result", {
      phase: "termination-seed",
      status: "unsupported",
      pass: false,
      reason: initialized.support.reason ?? "OPFS SAH-pool unavailable",
    });
    return;
  }
  const database = await deps.openProductRuntime(initialized.tracked);
  const fixtures = deps.canonicalFixtures();
  const mannequinRepository = createStudioMannequinStateSqliteRepository();
  const bg3dRepository = createStudioBg3dLtPresetSqliteRepository();
  await mannequinRepository.save(fixtures.mannequin);
  await bg3dRepository.save(fixtures.bg3d);
  const mannequinRaw = await database.kvGet(
    STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
    STUDIO_MANNEQUIN_STATE_SQLITE_KEY,
  );
  const bg3dRaw = await database.kvGet(
    STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
    STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
  );
  publish("termination-ready", {
    phase: "termination-seed",
    status: "ready",
    pass: mannequinRaw === fixtures.mannequinRaw && bg3dRaw === fixtures.bg3dRaw,
    closeCalled: false,
    mannequin: {
      bytes: utf8Bytes(fixtures.mannequinRaw),
      sha256: await sha256(fixtures.mannequinRaw),
      persistedExact: mannequinRaw === fixtures.mannequinRaw,
    },
    bg3dLt: {
      bytes: utf8Bytes(fixtures.bg3dRaw),
      sha256: await sha256(fixtures.bg3dRaw),
      persistedExact: bg3dRaw === fixtures.bg3dRaw,
    },
    openedOpfsDatabaseFilenames: initialized.tracked.openedOpfsDatabaseFilenames,
    memoryDatabaseOpenCount: initialized.tracked.openedMemoryDatabaseFilenames.length,
    localStorageApiPresent: "localStorage" in globalThis,
  });
  // The page force-terminates this Worker after the committed receipts. No close is called here.
}

export async function runTerminationVerify(deps: TerminationLegDependencies): Promise<void> {
  const initialized = await deps.initializeSqlite();
  if (!initialized.support.wasm || !initialized.support.opfs) {
    publish("phase-result", {
      phase: "termination-verify",
      status: "unsupported",
      pass: false,
      reason: initialized.support.reason ?? "OPFS SAH-pool unavailable",
    });
    return;
  }
  const fixtures = deps.canonicalFixtures();
  let database: StudioLocalDatabase | null = null;
  try {
    const startedAt = performance.now();
    database = await deps.openProductRuntime(initialized.tracked);
    const reopenAfterTerminateMs = performance.now() - startedAt;
    const mannequinRepository = createStudioMannequinStateSqliteRepository();
    const bg3dRepository = createStudioBg3dLtPresetSqliteRepository();
    const mannequin = await mannequinRepository.load();
    const bg3d = await bg3dRepository.load();
    const mannequinRaw = await database.kvGet(
      STUDIO_MANNEQUIN_STATE_SQLITE_NAMESPACE,
      STUDIO_MANNEQUIN_STATE_SQLITE_KEY,
    );
    const bg3dRaw = await database.kvGet(
      STUDIO_BG3D_LT_PRESET_SQLITE_NAMESPACE,
      STUDIO_BG3D_LT_PRESET_SQLITE_KEY,
    );
    const mannequinSemantic =
      mannequin !== null && serializeStudioMannequinState(mannequin) === fixtures.mannequinRaw;
    const bg3dSemantic = serializeStudioBg3dLtPresetPayload(bg3d) === fixtures.bg3dRaw;
    const pass =
      mannequinRaw === fixtures.mannequinRaw
      && bg3dRaw === fixtures.bg3dRaw
      && mannequinSemantic
      && bg3dSemantic
      && initialized.tracked.openedMemoryDatabaseFilenames.length === 0;
    await closeStudioLocalDatabaseRuntime();
    database = null;
    publish("phase-result", {
      phase: "termination-verify",
      status: pass ? "ok" : "error",
      pass,
      reopenAfterTerminateMs: fixed(reopenAfterTerminateMs),
      reopenedCanonicalExact: pass,
      mannequin: {
        canonicalBytesExact: mannequinRaw === fixtures.mannequinRaw,
        semanticExact: mannequinSemantic,
        bytes: utf8Bytes(fixtures.mannequinRaw),
        expectedSha256: await sha256(fixtures.mannequinRaw),
        reopenedSha256: mannequinRaw === null ? null : await sha256(mannequinRaw),
      },
      bg3dLt: {
        canonicalBytesExact: bg3dRaw === fixtures.bg3dRaw,
        semanticExact: bg3dSemantic,
        bytes: utf8Bytes(fixtures.bg3dRaw),
        expectedSha256: await sha256(fixtures.bg3dRaw),
        reopenedSha256: bg3dRaw === null ? null : await sha256(bg3dRaw),
      },
      openedOpfsDatabaseFilenames: initialized.tracked.openedOpfsDatabaseFilenames,
      memoryDatabaseOpenCount: initialized.tracked.openedMemoryDatabaseFilenames.length,
      localStorageApiPresent: "localStorage" in globalThis,
      closeCalledAfterVerification: true,
    });
  } finally {
    await closeStudioLocalDatabaseRuntime().catch(() => undefined);
    await database?.close().catch(() => undefined);
  }
}
