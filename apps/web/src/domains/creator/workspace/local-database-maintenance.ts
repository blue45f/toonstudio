import type {
  ManuscriptCheckpointRecord,
  ManuscriptPageDigestEntry,
  SqliteOpfsManuscriptPort,
  SqliteWalCheckpointMode,
  SqliteWalStatus,
  WalCheckpointExecResult,
} from "../runtime-resilience/sqlite-opfs-wal-scrubber";
import type { StudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioLocalDatabase, StudioSqliteBindValue } from "./local-database";

export type StudioLocalDatabaseWalCheckpointMode = SqliteWalCheckpointMode;

export interface StudioLocalDatabaseMaintenanceStats {
  readonly quickCheckPassed: boolean;
  readonly quickCheckMessage: string;
  readonly synchronousMode: number;
  readonly journalMode: string;
  readonly pageCount: number;
  readonly pageSize: number;
  readonly freelistCount: number;
  readonly totalBytes: number;
  readonly walBusy: boolean;
  readonly pendingFrames: number;
  readonly checkpointedFrames: number;
  readonly checkpointGeneration: number;
  readonly snapshotCount: number;
  readonly journalEntryCount: number;
  readonly kvEntryCount: number;
}

export interface StudioLocalDatabaseWalCheckpointResult {
  readonly mode: StudioLocalDatabaseWalCheckpointMode;
  readonly busy: boolean;
  readonly checkpointedFrames: number;
  readonly remainingFrames: number;
  readonly walBytesAfter: number;
  readonly checkpointGeneration: number;
}

/** Worker-proxied SQLite maintenance & WAL checkpoint surface (`PRAGMA synchronous` never mutated). */
export interface StudioLocalDatabaseMaintenanceDatabase extends StudioLocalDatabase, StudioEnumerableKeyValueDatabase {
  inspectMaintenanceHealth(): Promise<StudioLocalDatabaseMaintenanceStats>;
  executeWalCheckpoint(
    mode: StudioLocalDatabaseWalCheckpointMode,
  ): Promise<StudioLocalDatabaseWalCheckpointResult>;
}

const MAINTENANCE_DATABASE_METHODS = Object.freeze([
  "inspectMaintenanceHealth",
  "executeWalCheckpoint",
  "kvGet",
  "kvList",
  "kvSet",
  "kvDelete",
] as const);

/** Narrows a database handle to include real Worker maintenance RPCs, failing closed if absent. */
export function requireStudioLocalDatabaseMaintenanceDatabase(
  database: StudioLocalDatabase,
): StudioLocalDatabaseMaintenanceDatabase {
  const candidate = database as StudioLocalDatabase & Record<string, unknown>;
  const missing = MAINTENANCE_DATABASE_METHODS.filter(
    (method) => typeof candidate[method] !== "function",
  );
  if (missing.length > 0) {
    throw new Error(
      `studio local database is missing maintenance methods: ${missing.join(", ")}`,
    );
  }
  return database as StudioLocalDatabaseMaintenanceDatabase;
}

export interface SqliteMaintenanceQueryRunner {
  selectRows(
    sql: string,
    params: readonly StudioSqliteBindValue[],
    columnCount: number,
  ): unknown[][];
}

const WAL_CHECKPOINT_SQL: Readonly<Record<StudioLocalDatabaseWalCheckpointMode, string>> = Object.freeze({
  PASSIVE: "PRAGMA wal_checkpoint(PASSIVE)",
  FULL: "PRAGMA wal_checkpoint(FULL)",
  RESTART: "PRAGMA wal_checkpoint(RESTART)",
  TRUNCATE: "PRAGMA wal_checkpoint(TRUNCATE)",
});

function readScalarNumber(runner: SqliteMaintenanceQueryRunner, sql: string, fallback: number): number {
  const value = runner.selectRows(sql, [], 1)[0]?.[0];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readScalarString(runner: SqliteMaintenanceQueryRunner, sql: string, fallback: string): string {
  const value = runner.selectRows(sql, [], 1)[0]?.[0];
  return typeof value === "string" ? value : fallback;
}

function parseWalCheckpointTuple(row: readonly unknown[] | undefined): {
  readonly busy: boolean;
  readonly logFrames: number;
  readonly checkpointedFrames: number;
  readonly remainingFrames: number;
} {
  const busy = Number(row?.[0] ?? 0) !== 0;
  const rawLog = typeof row?.[1] === "number" && Number.isFinite(row[1]) ? row[1] : 0;
  const rawCheckpointed = typeof row?.[2] === "number" && Number.isFinite(row[2]) ? row[2] : 0;
  const logFrames = Math.max(0, rawLog);
  const checkpointedFrames = Math.max(0, rawCheckpointed);
  return {
    busy,
    logFrames,
    checkpointedFrames,
    remainingFrames: Math.max(0, logFrames - checkpointedFrames),
  };
}

/** Reads read-only PRAGMA integrity, synchronous mode, and WAL stats on the live SQLite handle. */
export function runSqliteMaintenanceHealthCheck(
  runner: SqliteMaintenanceQueryRunner,
  checkpointGeneration: number,
): StudioLocalDatabaseMaintenanceStats {
  const quickCheckMessage = readScalarString(runner, "PRAGMA quick_check", "unknown");
  const synchronousMode = readScalarNumber(runner, "PRAGMA synchronous", -1);
  const journalMode = readScalarString(runner, "PRAGMA journal_mode", "unknown").toLowerCase();
  const pageCount = Math.max(0, readScalarNumber(runner, "PRAGMA page_count", 0));
  const pageSize = Math.max(0, readScalarNumber(runner, "PRAGMA page_size", 0));
  const freelistCount = Math.max(0, readScalarNumber(runner, "PRAGMA freelist_count", 0));
  const walRow = runner.selectRows(WAL_CHECKPOINT_SQL.PASSIVE, [], 3)[0];
  const wal = parseWalCheckpointTuple(walRow);
  const snapshotCount = Math.max(0, readScalarNumber(runner, "SELECT COUNT(*) FROM snapshots", 0));
  const journalEntryCount = Math.max(0, readScalarNumber(runner, "SELECT COUNT(*) FROM journal_entries", 0));
  const kvEntryCount = Math.max(0, readScalarNumber(runner, "SELECT COUNT(*) FROM kv", 0));
  return {
    quickCheckPassed: quickCheckMessage.toLowerCase() === "ok",
    quickCheckMessage,
    synchronousMode,
    journalMode,
    pageCount,
    pageSize,
    freelistCount,
    totalBytes: pageCount * pageSize,
    walBusy: wal.busy,
    pendingFrames: wal.remainingFrames,
    checkpointedFrames: wal.checkpointedFrames,
    checkpointGeneration,
    snapshotCount,
    journalEntryCount,
    kvEntryCount,
  };
}

/** Executes an allowlisted WAL checkpoint PRAGMA on the live SQLite handle without altering synchronous mode. */
export function runSqliteWalCheckpoint(
  runner: SqliteMaintenanceQueryRunner,
  mode: StudioLocalDatabaseWalCheckpointMode,
  nextGeneration: number,
): StudioLocalDatabaseWalCheckpointResult {
  if (!Object.prototype.hasOwnProperty.call(WAL_CHECKPOINT_SQL, mode)) {
    throw new Error(`studio local database: unsupported wal checkpoint mode ${String(mode)}`);
  }
  const sql = WAL_CHECKPOINT_SQL[mode];
  const wal = parseWalCheckpointTuple(runner.selectRows(sql, [], 3)[0]);
  const pageSize = Math.max(0, readScalarNumber(runner, "PRAGMA page_size", 8192));
  return {
    mode,
    busy: wal.busy,
    checkpointedFrames: wal.checkpointedFrames,
    remainingFrames: wal.remainingFrames,
    walBytesAfter: wal.remainingFrames * pageSize,
    checkpointGeneration: nextGeneration,
  };
}

const CHECKPOINT_NAMESPACE = "__wal_scrubber_checkpoints__";
const DEFAULT_MANUSCRIPT_NAMESPACES = ["documents", "autosave", "studio-easy-comic-projects"] as const;
const MAX_MANUSCRIPT_LIST_LIMIT = 200;
const MAX_CHECKPOINT_SNAPSHOTS = 8;
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function encodePageId(namespace: string, key: string): string {
  return `${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`;
}

function decodePageId(pageId: string): { readonly namespace: string; readonly key: string } | null {
  const slashIndex = pageId.indexOf("/");
  if (slashIndex <= 0 || slashIndex >= pageId.length - 1) return null;
  try {
    return {
      namespace: decodeURIComponent(pageId.slice(0, slashIndex)),
      key: decodeURIComponent(pageId.slice(slashIndex + 1)),
    };
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x4000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
    const slice = bytes.subarray(offset, Math.min(offset + chunk, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

interface SerializedCheckpointEnvelope {
  readonly checkpointId: string;
  readonly generation: number;
  readonly reason: string;
  readonly capturedAtMs: number;
  readonly manifestSha256: string;
  readonly pages: readonly ManuscriptPageDigestEntry[];
  readonly pageBlobsBase64: Readonly<Record<string, string>>;
}

function serializeCheckpoint(snapshot: ManuscriptCheckpointRecord): string {
  const pageBlobsBase64: Record<string, string> = {};
  for (const [pageId, bytes] of Object.entries(snapshot.pageBlobs)) {
    pageBlobsBase64[pageId] = bytesToBase64(bytes);
  }
  const envelope: SerializedCheckpointEnvelope = {
    checkpointId: snapshot.checkpointId,
    generation: snapshot.generation,
    reason: snapshot.reason,
    capturedAtMs: snapshot.capturedAtMs,
    manifestSha256: snapshot.manifestSha256,
    pages: snapshot.pages,
    pageBlobsBase64,
  };
  return JSON.stringify(envelope);
}

function deserializeCheckpoint(raw: string): ManuscriptCheckpointRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SerializedCheckpointEnvelope>;
    if (
      typeof parsed.checkpointId !== "string"
      || typeof parsed.generation !== "number"
      || typeof parsed.reason !== "string"
      || typeof parsed.capturedAtMs !== "number"
      || typeof parsed.manifestSha256 !== "string"
      || !Array.isArray(parsed.pages)
      || !parsed.pageBlobsBase64
      || typeof parsed.pageBlobsBase64 !== "object"
    ) {
      return null;
    }
    const pageBlobs: Record<string, Uint8Array> = {};
    for (const [pageId, encoded] of Object.entries(parsed.pageBlobsBase64)) {
      if (typeof encoded !== "string") return null;
      pageBlobs[pageId] = base64ToBytes(encoded);
    }
    return {
      checkpointId: parsed.checkpointId,
      generation: parsed.generation,
      reason: parsed.reason,
      capturedAtMs: parsed.capturedAtMs,
      manifestSha256: parsed.manifestSha256,
      pages: parsed.pages,
      pageBlobs,
    };
  } catch {
    return null;
  }
}

/** Creates a `SqliteOpfsManuscriptPort` wired to the real Worker-owned `opfs-sahpool` database. */
export function createWorkerSqliteOpfsManuscriptPort(
  database: StudioLocalDatabaseMaintenanceDatabase,
  namespaces: readonly string[] = DEFAULT_MANUSCRIPT_NAMESPACES,
): SqliteOpfsManuscriptPort {
  return {
    async listPageIds(): Promise<readonly string[]> {
      const pageIds: string[] = [];
      for (const namespace of namespaces) {
        let afterKey: string | undefined;
        while (true) {
          const entries = await database.kvList(namespace, {
            limit: MAX_MANUSCRIPT_LIST_LIMIT,
            ...(afterKey !== undefined ? { afterKey } : {}),
          });
          for (const entry of entries) pageIds.push(encodePageId(namespace, entry.key));
          if (entries.length < MAX_MANUSCRIPT_LIST_LIMIT) break;
          const nextAfterKey = entries[entries.length - 1]?.key;
          if (!nextAfterKey || nextAfterKey === afterKey) break;
          afterKey = nextAfterKey;
        }
      }
      return pageIds.sort();
    },

    async readPageBytes(pageId: string): Promise<Uint8Array | null> {
      const target = decodePageId(pageId);
      if (!target) return null;
      const raw = await database.kvGet(target.namespace, target.key);
      return raw === null ? null : UTF8_ENCODER.encode(raw);
    },

    async writePageBytes(pageId: string, bytes: Uint8Array): Promise<void> {
      const target = decodePageId(pageId);
      if (!target) throw new Error(`invalid worker sqlite pageId: ${pageId}`);
      await database.kvSet(target.namespace, target.key, UTF8_DECODER.decode(bytes));
    },

    async deletePageBytes(pageId: string): Promise<void> {
      const target = decodePageId(pageId);
      if (!target) return;
      await database.kvDelete(target.namespace, target.key);
    },

    async readWalStatus(): Promise<SqliteWalStatus> {
      const stats = await database.inspectMaintenanceHealth();
      return {
        pendingFrames: stats.pendingFrames,
        walBytes: stats.pendingFrames * stats.pageSize,
        checkpointGeneration: stats.checkpointGeneration,
        uncleanShutdownDetected: !stats.quickCheckPassed,
      };
    },

    async executeWalCheckpoint(mode: SqliteWalCheckpointMode): Promise<WalCheckpointExecResult> {
      return database.executeWalCheckpoint(mode);
    },

    async saveCheckpointSnapshot(snapshot: ManuscriptCheckpointRecord): Promise<void> {
      await database.kvSet(CHECKPOINT_NAMESPACE, snapshot.checkpointId, serializeCheckpoint(snapshot));
      const stored = await this.listCheckpointSnapshots();
      if (stored.length > MAX_CHECKPOINT_SNAPSHOTS) {
        const stale = stored.slice(0, stored.length - MAX_CHECKPOINT_SNAPSHOTS);
        for (const item of stale) {
          await database.kvDelete(CHECKPOINT_NAMESPACE, item.checkpointId);
        }
      }
    },

    async listCheckpointSnapshots(): Promise<readonly ManuscriptCheckpointRecord[]> {
      const entries = await database.kvList(CHECKPOINT_NAMESPACE, { limit: 64 });
      const checkpoints: ManuscriptCheckpointRecord[] = [];
      for (const entry of entries) {
        const parsed = deserializeCheckpoint(entry.value);
        if (parsed) checkpoints.push(parsed);
      }
      return checkpoints.sort((left, right) => left.generation - right.generation);
    },

    async deleteCheckpointSnapshot(checkpointId: string): Promise<void> {
      await database.kvDelete(CHECKPOINT_NAMESPACE, checkpointId);
    },
  };
}
