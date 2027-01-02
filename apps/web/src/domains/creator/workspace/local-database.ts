/**
 * Studio 로컬 SQL 데이터베이스(OPFS + SQLite WASM).
 *
 * localStorage 키-밸류 산탄 대신 V12 전용 SQLite 파일("studio-local-v12.db")을
 * opfs-sahpool VFS 위에 둔다. React 의존이 없는 순수 모듈이며,
 * `@sqlite.org/sqlite-wasm` 은 반드시 dynamic import 로만 로드한다
 * (check:studio-bundle 이 정적 eager 포함을 잡는다).
 *
 * OPFS 를 못 쓰는 환경에서는 조용히 인메모리로 다운그레이드하지 않고
 * {@link SqliteUnavailableError} 를 던진다 — 폴백 여부는 호출자가 결정한다.
 * `vfs: "memory"` 는 테스트/노드에서 스키마·쿼리 로직 검증용으로만 쓴다.
 *
 * OPFS 디렉터리 {@link STUDIO_SQLITE_OPFS_DIRECTORY} 는
 * studio-data-destruction.ts 의 파괴 인벤토리에 등록된다(드리프트 계약은
 * studio-data-destruction.test.ts).
 */

import {
  type StudioAtomicKeyValueDatabase, type StudioCopyingKeyValueDatabase,
  type StudioEnumerableKeyValueDatabase, type StudioKeyValueListOptions,
} from "../storage/studio-local-conditional-writes";
import {
  compareAndCopyStudioKeyValue, compareAndSetStudioKeyValue,
  KV_DELETE_SQL, KV_GET_SQL, KV_SET_SQL, listStudioKeyValues,
} from "../storage/studio-local-key-values";
import type { StudioKeyValueOutline } from "../storage/studio-key-value-outline";
import {
  runSqliteMaintenanceHealthCheck, runSqliteWalCheckpoint,
  type StudioLocalDatabaseMaintenanceDatabase, type StudioLocalDatabaseMaintenanceStats,
  type StudioLocalDatabaseWalCheckpointMode, type StudioLocalDatabaseWalCheckpointResult,
} from "./local-database-maintenance";
import type {
  OpenStudioLocalDatabaseOptions, StudioAsyncKeyValueStore, StudioBrushLibraryDatabase,
  StudioBrushLibrarySqlCompareAndRestoreEntry, StudioBrushLibrarySqlPage,
  StudioBrushLibrarySqlQuery, StudioBrushLibrarySqlRecord, StudioCostSampleKind,
  StudioCostSampleRecord, StudioCrdtOutboxDatabase, StudioCrdtOutboxSqlCandidate,
  StudioCrdtOutboxSqlEnqueueResult, StudioCrdtOutboxSqlInsertRecord, StudioCrdtOutboxSqlLimits,
  StudioCrdtOutboxSqlRetryMetadata, StudioCrdtRecoveryDatabase, StudioCrdtRecoverySqlCandidate,
  StudioCrdtRecoverySqlLimits, StudioCrdtRecoverySqlRecord, StudioDeletedBrushLibrarySqlRecord,
  StudioDeletedFilterLibrarySqlRecord, StudioFilterLibraryDatabase,
  StudioFilterLibrarySqlCompareAndRestoreEntry, StudioFilterLibrarySqlPage,
  StudioFilterLibrarySqlQuery, StudioFilterLibrarySqlRecord, StudioJournalEntryRecord,
  StudioJournalSnapshotRecord, StudioKeyValueSqlCompareAndRestoreEntry, StudioLocalDatabase,
  StudioSqlCompareAndRestoreResult, StudioSqliteBindValue, StudioSqliteDatabaseHandle,
  StudioSqliteStatementHandle, StudioTournamentWinnerCandidate, StudioTournamentWinnerRecord,
} from "./local-database/contracts";
import {
  acknowledgeCrdtOutboxRecord, enqueueCrdtOutboxRecord, getCrdtRecoveryCandidate,
  listCrdtOutboxCandidates, listCrdtRecoveryCandidates, putCrdtRecoveryRecord,
  recordCrdtOutboxRetry,
} from "./local-database/crdt-repositories";
import {
  compareAndRestoreBrushLibraryRecords, compareAndRestoreFilterLibraryRecords,
  deleteBrushLibraryRecord, deleteFilterLibraryRecord, deleteFilterLibraryRecords,
  getBrushLibraryRecord, getFilterLibraryRecord, insertMissingBrushLibraryRecords,
  insertMissingFilterLibraryRecords, listBrushLibraryNames, putBrushLibraryRecord,
  putBrushLibraryRecords, putFilterLibraryRecord, putFilterLibraryRecords,
  queryBrushLibraryRecords, queryFilterLibraryRecords,
} from "./local-database/library-repositories";
import {
  getLastInstalledStudioSahPool, loadSqliteApi, openMigratedHandle, recoverCorruptStudioSqliteImage,
} from "./local-database/opfs-connection";
import {
  expectNumber, expectString, isStudioSqliteCorruption, wrapStudioSqliteStepError,
  type StudioSqliteExecutionPort,
} from "./local-database/row-codec";

export {
  getLastStudioSqliteRecoveryReceipt, quarantineCorruptStudioSqliteImage,
  STUDIO_SQLITE_OPFS_QUARANTINE_DIRECTORY, type StudioSqliteQuarantineReceipt,
} from "../storage/sqlite-quarantine";
export {
  requireStudioLocalDatabaseMaintenanceDatabase,
  type StudioLocalDatabaseMaintenanceDatabase, type StudioLocalDatabaseMaintenanceStats,
  type StudioLocalDatabaseWalCheckpointMode, type StudioLocalDatabaseWalCheckpointResult,
} from "./local-database-maintenance";
export {
  requireStudioBrushLibraryDatabase, requireStudioCrdtOutboxDatabase,
  requireStudioCrdtRecoveryDatabase, requireStudioFilterLibraryDatabase,
  SqliteUnavailableError, StudioCrdtOutboxSqlCapacityError,
  StudioCrdtRecoverySqlCapacityError, StudioSqliteCorruptError,
  type OpenStudioLocalDatabaseOptions, type StudioAsyncKeyValueStore,
  type StudioBrushLibraryDatabase, type StudioBrushLibrarySqlCompareAndRestoreEntry,
  type StudioBrushLibrarySqlCursor, type StudioBrushLibrarySqlPage,
  type StudioBrushLibrarySqlQuery, type StudioBrushLibrarySqlRecord,
  type StudioCostSampleKind, type StudioCostSampleRecord,
  type StudioCrdtOutboxDatabase, type StudioCrdtOutboxSqlCandidate,
  type StudioCrdtOutboxSqlEnqueueResult, type StudioCrdtOutboxSqlInsertRecord,
  type StudioCrdtOutboxSqlLimits, type StudioCrdtOutboxSqlRecord,
  type StudioCrdtOutboxSqlRetryMetadata, type StudioCrdtRecoveryDatabase,
  type StudioCrdtRecoverySqlCandidate, type StudioCrdtRecoverySqlLimits,
  type StudioCrdtRecoverySqlRecord, type StudioCrdtRecoverySqlRowKind,
  type StudioDeletedBrushLibrarySqlRecord, type StudioDeletedFilterLibrarySqlRecord,
  type StudioFilterLibraryDatabase, type StudioFilterLibrarySqlCompareAndRestoreEntry,
  type StudioFilterLibrarySqlCursor, type StudioFilterLibrarySqlPage,
  type StudioFilterLibrarySqlQuery, type StudioFilterLibrarySqlRecord,
  type StudioJournalEntryRecord, type StudioJournalSnapshotRecord,
  type StudioJournalSnapshotSlot, type StudioKeyValueSqlCompareAndRestoreEntry,
  type StudioLocalDatabase, type StudioSqlCompareAndRestoreResult,
  type StudioSqliteApiHandle, type StudioSqliteBindValue,
  type StudioSqliteDatabaseHandle, type StudioSqlitePoolUtilHandle,
  type StudioSqliteStatementHandle, type StudioSqliteSupportProbe,
  type StudioTournamentWinnerCandidate, type StudioTournamentWinnerRecord,
} from "./local-database/contracts";
export {
  runStudioLocalDatabaseMigrations, STUDIO_LOCAL_DATABASE_MIGRATIONS,
  type StudioLocalDatabaseMigration,
} from "./local-database/migrations";
export {
  probeSqliteSupport, STUDIO_SQLITE_DATABASE_FILENAME, STUDIO_SQLITE_OPFS_DIRECTORY,
  STUDIO_SQLITE_OPFS_RECOVERY_DIRECTORY, STUDIO_SQLITE_SAHPOOL_RECOVERY_VFS_NAME,
  wipeStudioSqliteOpfsDirectory,
} from "./local-database/opfs-connection";
export {
  isStudioOpfsModificationLocked, isStudioSqliteCorruption,
} from "./local-database/row-codec";

const DEFAULT_COST_SAMPLE_LIMIT = 100;

const WINNER_PUT_SQL = `INSERT INTO tournament_winners
  (bucket, device_hash, provider_id, expected_warm_ms, decided_at_sample, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (bucket, device_hash)
  DO UPDATE SET
    provider_id = excluded.provider_id,
    expected_warm_ms = excluded.expected_warm_ms,
    decided_at_sample = excluded.decided_at_sample,
    updated_at = excluded.updated_at`;
const WINNER_COLUMNS =
  "bucket, device_hash, provider_id, expected_warm_ms, decided_at_sample, updated_at";
const WINNER_GET_SQL = `SELECT ${WINNER_COLUMNS} FROM tournament_winners
  WHERE bucket = ? AND device_hash = ?`;
const WINNER_LIST_SQL = `SELECT ${WINNER_COLUMNS} FROM tournament_winners
  ORDER BY bucket, device_hash`;
const WINNER_EVICT_SQL = "DELETE FROM tournament_winners WHERE provider_id = ?";
const WINNER_DELETE_ALL_SQL = "DELETE FROM tournament_winners";
const COST_SAMPLE_INSERT_SQL = `INSERT INTO cost_samples
  (provider_id, bucket, kind, ms, recorded_at) VALUES (?, ?, ?, ?, ?)`;
const COST_SAMPLE_LIST_SQL = `SELECT id, provider_id, bucket, kind, ms, recorded_at
  FROM cost_samples WHERE provider_id = ? AND bucket = ?
  ORDER BY recorded_at DESC, id DESC LIMIT ?`;
const JOURNAL_DELETE_TAIL_SQL =
  "DELETE FROM journal_entries WHERE project_id = ? AND seq >= ?";
const JOURNAL_INSERT_SQL = `INSERT INTO journal_entries
  (project_id, seq, payload, crc32) VALUES (?, ?, ?, ?)`;
const JOURNAL_LIST_SQL = `SELECT seq, payload, crc32 FROM journal_entries
  WHERE project_id = ? ORDER BY seq`;
const JOURNAL_COMPACT_SQL =
  "DELETE FROM journal_entries WHERE project_id = ? AND seq < ?";
const SNAPSHOT_PUT_SQL = `INSERT INTO snapshots
  (project_id, slot, seq, payload, crc32, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (project_id, slot)
  DO UPDATE SET
    seq = excluded.seq,
    payload = excluded.payload,
    crc32 = excluded.crc32,
    updated_at = excluded.updated_at`;
const SNAPSHOT_LIST_SQL = `SELECT slot, seq, payload, crc32, updated_at
  FROM snapshots WHERE project_id = ? ORDER BY slot`;

function rowToWinner(row: readonly unknown[]): StudioTournamentWinnerRecord {
  return {
    bucket: expectString(row[0], "bucket"),
    deviceHash: expectString(row[1], "device_hash"),
    providerId: expectString(row[2], "provider_id"),
    expectedWarmMs: expectNumber(row[3], "expected_warm_ms"),
    decidedAtSample: expectNumber(row[4], "decided_at_sample"),
    updatedAt: expectNumber(row[5], "updated_at"),
  };
}

function rowToWinnerCandidate(row: readonly unknown[]): StudioTournamentWinnerCandidate {
  return {
    bucket: row[0],
    deviceHash: row[1],
    providerId: row[2],
    expectedWarmMs: row[3],
    decidedAtSample: row[4],
  };
}

function rowToJournalEntry(row: readonly unknown[]): StudioJournalEntryRecord {
  return {
    seq: expectNumber(row[0], "seq"),
    payload: expectString(row[1], "payload"),
    crc32: expectNumber(row[2], "crc32"),
  };
}

function rowToJournalSnapshot(row: readonly unknown[]): StudioJournalSnapshotRecord {
  const slot = expectNumber(row[0], "slot");
  if (slot !== 0 && slot !== 1) {
    throw new Error(`studio local database: unexpected snapshot slot ${slot}`);
  }
  return {
    slot,
    seq: expectNumber(row[1], "seq"),
    payload: expectString(row[2], "payload"),
    crc32: expectNumber(row[3], "crc32"),
    updatedAt: expectNumber(row[4], "updated_at"),
  };
}

function rowToCostSample(row: readonly unknown[]): StudioCostSampleRecord {
  const kind = expectString(row[3], "kind");
  if (kind !== "warm" && kind !== "cold") {
    throw new Error(`studio local database: unexpected cost sample kind ${kind}`);
  }
  return {
    id: expectNumber(row[0], "id"),
    providerId: expectString(row[1], "provider_id"),
    bucket: expectString(row[2], "bucket"),
    kind,
    ms: expectNumber(row[4], "ms"),
    recordedAt: expectNumber(row[5], "recorded_at"),
  };
}

class SqliteStudioLocalDatabase implements
  StudioAtomicKeyValueDatabase,
  StudioCopyingKeyValueDatabase,
  StudioEnumerableKeyValueDatabase,
  StudioBrushLibraryDatabase,
  StudioFilterLibraryDatabase,
  StudioCrdtOutboxDatabase,
  StudioCrdtRecoveryDatabase,
  StudioLocalDatabaseMaintenanceDatabase
{
  private readonly statements = new Map<string, StudioSqliteStatementHandle>();
  private walCheckpointGeneration = 0;
  private closed = false;
  private readonly sql: StudioSqliteExecutionPort = {
    selectRows: (sql, params, count) => this.selectRows(sql, params, count),
    transaction: (work) => this.transaction(work),
    run: (sql, params) => this.run(sql, params),
    changes: () => this.handle.changes(),
    now: () => this.now(),
  };

  constructor(
    private readonly handle: StudioSqliteDatabaseHandle,
    private readonly now: () => number,
  ) {}

  private statement(sql: string): StudioSqliteStatementHandle {
    if (this.closed) {
      throw new Error("studio local database is closed");
    }
    let statement = this.statements.get(sql);
    if (statement === undefined) {
      statement = this.handle.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private run(sql: string, params: readonly StudioSqliteBindValue[]): void {
    const statement = this.statement(sql);
    try {
      if (params.length > 0) statement.bind(params);
      while (statement.step()) {
        // 이 경로의 SQL 은 행을 돌려주지 않는다 — 완료까지 소진만 한다.
      }
    } catch (error) {
      throw wrapStudioSqliteStepError(error);
    } finally {
      try {
        statement.reset();
      } catch {
        // A corrupt image can fail reset; the wrapped step error is the authority.
      }
    }
  }

  /**
   * BEGIN IMMEDIATE 트랜잭션 안에서 여러 statement 를 실행한다.
   * 중간 실패 시 ROLLBACK 후 원 에러를 전파한다(마이그레이션 러너와 동일 규약).
   */
  private transaction(work: () => void): void {
    if (this.closed) {
      throw new Error("studio local database is closed");
    }
    this.handle.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.handle.exec("COMMIT");
    } catch (error) {
      try {
        this.handle.exec("ROLLBACK");
      } catch {
        // 트랜잭션이 이미 SQLite 쪽에서 자동 롤백된 경우 — 원 에러가 우선한다.
      }
      throw error;
    }
  }

  private selectRows(
    sql: string,
    params: readonly StudioSqliteBindValue[],
    columnCount: number,
  ): unknown[][] {
    const statement = this.statement(sql);
    const rows: unknown[][] = [];
    try {
      if (params.length > 0) statement.bind(params);
      while (statement.step()) {
        const row: unknown[] = [];
        for (let index = 0; index < columnCount; index += 1) {
          row.push(statement.get(index));
        }
        rows.push(row);
      }
    } catch (error) {
      throw wrapStudioSqliteStepError(error);
    } finally {
      try {
        statement.reset();
      } catch {
        // Same as run(): keep the original step failure.
      }
    }
    return rows;
  }

  async kvGet(namespace: string, key: string): Promise<string | null> {
    const row = this.selectRows(KV_GET_SQL, [namespace, key], 1)[0];
    return row === undefined ? null : expectString(row[0], "value");
  }

  async kvCompareAndSet(namespace: string, key: string, expected: string | null, next: string | null): Promise<boolean> {
    return compareAndSetStudioKeyValue(this.sql, namespace, key, expected, next);
  }

  async kvCompareAndCopy(namespace: string, sourceKey: string, targetKey: string, expected: StudioKeyValueOutline): Promise<boolean> {
    return compareAndCopyStudioKeyValue(this.sql, namespace, sourceKey, targetKey, expected);
  }

  async kvList(namespace: string, options?: StudioKeyValueListOptions) {
    return listStudioKeyValues(this.sql.selectRows, namespace, options);
  }

  async kvSet(namespace: string, key: string, value: string): Promise<void> {
    this.run(KV_SET_SQL, [namespace, key, value, this.now()]);
  }

  async kvDelete(namespace: string, key: string): Promise<void> {
    this.run(KV_DELETE_SQL, [namespace, key]);
  }

  async putTournamentWinner(winner: Omit<StudioTournamentWinnerRecord, "updatedAt">): Promise<void> {
    this.run(WINNER_PUT_SQL, [winner.bucket, winner.deviceHash, winner.providerId, winner.expectedWarmMs, winner.decidedAtSample, this.now()]);
  }

  async getTournamentWinner(bucket: string, deviceHash: string): Promise<StudioTournamentWinnerRecord | null> {
    const first = this.selectRows(WINNER_GET_SQL, [bucket, deviceHash], 6)[0];
    return first === undefined ? null : rowToWinner(first);
  }

  async listTournamentWinners(): Promise<StudioTournamentWinnerRecord[]> {
    return this.selectRows(WINNER_LIST_SQL, [], 6).map(rowToWinner);
  }

  async listTournamentWinnerCandidates(): Promise<StudioTournamentWinnerCandidate[]> {
    return this.selectRows(WINNER_LIST_SQL, [], 6).map(rowToWinnerCandidate);
  }

  async replaceTournamentWinners(winners: readonly Omit<StudioTournamentWinnerRecord, "updatedAt">[]): Promise<void> {
    const updatedAt = this.now();
    this.transaction(() => {
      // 전체 교체 = 전삭제 + 재삽입으로 원자적 수행(updated_at 은 매 save 마다 새로 스탬프).
      this.run(WINNER_DELETE_ALL_SQL, []);
      for (const winner of winners) {
        this.run(WINNER_PUT_SQL, [winner.bucket, winner.deviceHash, winner.providerId, winner.expectedWarmMs, winner.decidedAtSample, updatedAt]);
      }
    });
  }

  async evictTournamentProvider(providerId: string): Promise<number> {
    this.run(WINNER_EVICT_SQL, [providerId]);
    return this.handle.changes();
  }

  async recordCostSample(providerId: string, bucket: string, kind: StudioCostSampleKind, ms: number): Promise<void> {
    // kind 는 JS 에서 선검증하지 않는다 — 스키마의 CHECK 제약이 단일 진실이다.
    this.run(COST_SAMPLE_INSERT_SQL, [providerId, bucket, kind, ms, this.now()]);
  }

  async listCostSamples(providerId: string, bucket: string, limit: number = DEFAULT_COST_SAMPLE_LIMIT): Promise<StudioCostSampleRecord[]> {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new Error(`studio local database: limit must be a positive integer, got ${limit}`);
    }
    return this.selectRows(COST_SAMPLE_LIST_SQL, [providerId, bucket, limit], 6).map(rowToCostSample);
  }

  async appendJournalEntry(projectId: string, entry: StudioJournalEntryRecord): Promise<void> {
    this.transaction(() => {
      this.run(JOURNAL_DELETE_TAIL_SQL, [projectId, entry.seq]);
      this.run(JOURNAL_INSERT_SQL, [projectId, entry.seq, entry.payload, entry.crc32]);
    });
  }

  async listJournalEntries(projectId: string): Promise<StudioJournalEntryRecord[]> {
    return this.selectRows(JOURNAL_LIST_SQL, [projectId], 3).map(rowToJournalEntry);
  }

  async deleteJournalEntriesBefore(projectId: string, seq: number): Promise<number> {
    this.run(JOURNAL_COMPACT_SQL, [projectId, seq]);
    return this.handle.changes();
  }

  async putJournalSnapshot(projectId: string, snapshot: Omit<StudioJournalSnapshotRecord, "updatedAt">): Promise<void> {
    this.run(SNAPSHOT_PUT_SQL, [projectId, snapshot.slot, snapshot.seq, snapshot.payload, snapshot.crc32, this.now()]);
  }

  async listJournalSnapshots(projectId: string): Promise<StudioJournalSnapshotRecord[]> {
    return this.selectRows(SNAPSHOT_LIST_SQL, [projectId], 5).map(rowToJournalSnapshot);
  }

  async queryBrushLibraryRecords(query: StudioBrushLibrarySqlQuery): Promise<StudioBrushLibrarySqlPage> { return queryBrushLibraryRecords(this.sql, query); }
  async getBrushLibraryRecord(id: string): Promise<StudioBrushLibrarySqlRecord | null> { return getBrushLibraryRecord(this.sql, id); }
  async putBrushLibraryRecord(record: StudioBrushLibrarySqlRecord): Promise<void> { putBrushLibraryRecord(this.sql, record); }
  async putBrushLibraryRecords(records: readonly StudioBrushLibrarySqlRecord[]): Promise<void> { putBrushLibraryRecords(this.sql, records); }
  async compareAndRestoreBrushLibraryRecords(
    entries: readonly StudioBrushLibrarySqlCompareAndRestoreEntry[],
    sidecars: readonly StudioKeyValueSqlCompareAndRestoreEntry[] = [],
  ): Promise<StudioSqlCompareAndRestoreResult> { return compareAndRestoreBrushLibraryRecords(this.sql, entries, sidecars); }
  async insertMissingBrushLibraryRecords(records: readonly StudioBrushLibrarySqlRecord[]): Promise<number> { return insertMissingBrushLibraryRecords(this.sql, records); }
  async deleteBrushLibraryRecord(id: string): Promise<StudioDeletedBrushLibrarySqlRecord | null> { return deleteBrushLibraryRecord(this.sql, id); }
  async listBrushLibraryNames(): Promise<string[]> { return listBrushLibraryNames(this.sql); }

  async queryFilterLibraryRecords(query: StudioFilterLibrarySqlQuery): Promise<StudioFilterLibrarySqlPage> { return queryFilterLibraryRecords(this.sql, query); }
  async getFilterLibraryRecord(id: string): Promise<StudioFilterLibrarySqlRecord | null> { return getFilterLibraryRecord(this.sql, id); }
  async putFilterLibraryRecord(record: StudioFilterLibrarySqlRecord): Promise<void> { putFilterLibraryRecord(this.sql, record); }
  async putFilterLibraryRecords(records: readonly StudioFilterLibrarySqlRecord[]): Promise<void> { putFilterLibraryRecords(this.sql, records); }
  async compareAndRestoreFilterLibraryRecords(
    entries: readonly StudioFilterLibrarySqlCompareAndRestoreEntry[],
  ): Promise<StudioSqlCompareAndRestoreResult> { return compareAndRestoreFilterLibraryRecords(this.sql, entries); }
  async insertMissingFilterLibraryRecords(records: readonly StudioFilterLibrarySqlRecord[]): Promise<number> { return insertMissingFilterLibraryRecords(this.sql, records); }
  async deleteFilterLibraryRecord(id: string): Promise<StudioDeletedFilterLibrarySqlRecord | null> { return deleteFilterLibraryRecord(this.sql, id); }
  async deleteFilterLibraryRecords(ids: readonly string[]): Promise<number> { return deleteFilterLibraryRecords(this.sql, ids); }

  async listCrdtOutboxCandidates(scope: string, workId: string): Promise<StudioCrdtOutboxSqlCandidate[]> { return listCrdtOutboxCandidates(this.sql, scope, workId); }
  async enqueueCrdtOutboxRecord(record: StudioCrdtOutboxSqlInsertRecord, limits: StudioCrdtOutboxSqlLimits): Promise<StudioCrdtOutboxSqlEnqueueResult> { return enqueueCrdtOutboxRecord(this.sql, record, limits); }
  async acknowledgeCrdtOutboxRecord(scope: string, workId: string, updateId: string, acknowledgedAt: number): Promise<boolean> { return acknowledgeCrdtOutboxRecord(this.sql, scope, workId, updateId, acknowledgedAt); }
  async recordCrdtOutboxRetry(scope: string, workId: string, updateId: string, metadata: StudioCrdtOutboxSqlRetryMetadata): Promise<boolean> { return recordCrdtOutboxRetry(this.sql, scope, workId, updateId, metadata); }

  async listCrdtRecoveryCandidates(scope: string, workId: string): Promise<StudioCrdtRecoverySqlCandidate[]> { return listCrdtRecoveryCandidates(this.sql, scope, workId); }
  async getCrdtRecoveryCandidate(scope: string, workId: string, rowKey: string): Promise<StudioCrdtRecoverySqlCandidate | null> { return getCrdtRecoveryCandidate(this.sql, scope, workId, rowKey); }
  async putCrdtRecoveryRecord(record: StudioCrdtRecoverySqlRecord, limits: StudioCrdtRecoverySqlLimits): Promise<void> { putCrdtRecoveryRecord(this.sql, record, limits); }

  async inspectMaintenanceHealth(): Promise<StudioLocalDatabaseMaintenanceStats> {
    return runSqliteMaintenanceHealthCheck(this.sql, this.walCheckpointGeneration);
  }
  async executeWalCheckpoint(mode: StudioLocalDatabaseWalCheckpointMode): Promise<StudioLocalDatabaseWalCheckpointResult> {
    const result = runSqliteWalCheckpoint(this.sql, mode, this.walCheckpointGeneration + 1);
    this.walCheckpointGeneration = result.checkpointGeneration;
    return result;
  }

  asAsyncKeyValueStore(namespace: string): StudioAsyncKeyValueStore {
    return {
      get: (key) => this.kvGet(namespace, key),
      set: (key, value) => this.kvSet(namespace, key, value),
      delete: (key) => this.kvDelete(namespace, key),
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const statement of this.statements.values()) {
      try {
        statement.finalize();
      } catch {
        // finalize 는 사실상 소멸자 — 실패해도 나머지 정리와 close 를 계속한다.
      }
    }
    this.statements.clear();
    this.handle.close();
  }
}

/**
 * Studio 로컬 SQLite DB 를 열고 스키마를 최신 버전으로 마이그레이션한다.
 * OPFS/wasm 을 못 쓰면 {@link SqliteUnavailableError} 로 명시 실패한다.
 * A corrupt OPFS image is reset through the live SAH pool (not native removeEntry)
 * and reopened empty so autosave can keep working.
 */
export async function openStudioLocalDatabase(
  options: OpenStudioLocalDatabaseOptions = {},
): Promise<StudioLocalDatabase> {
  const vfs = options.vfs ?? "opfs";
  const api = await loadSqliteApi(options.loadSqlite);
  try {
    const opened = await openMigratedHandle(api, vfs, options.memoryFilename);
    return new SqliteStudioLocalDatabase(opened.handle, options.now ?? Date.now);
  } catch (error) {
    if (vfs !== "opfs" || !isStudioSqliteCorruption(error)) throw error;
    const recovered = await recoverCorruptStudioSqliteImage(
      api,
      getLastInstalledStudioSahPool(),
    );
    return new SqliteStudioLocalDatabase(recovered, options.now ?? Date.now);
  }
}
