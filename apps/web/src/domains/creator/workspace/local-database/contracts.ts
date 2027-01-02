/**
 * Studio 로컬 SQLite 데이터베이스 계약(핸들, 레코드, 도메인 포트, 명시적 오류, 능력 가드).
 *
 * React 및 `@sqlite.org/sqlite-wasm` 정적 의존이 없는 순수 DAG 리프 모듈이다.
 */

export type StudioSqliteBindValue = string | number | null;

/**
 * sqlite-wasm oo1 API 중 이 모듈이 실제로 쓰는 표면만 구조적으로 고정한 핸들.
 * 실 모듈(Sqlite3Static)이 그대로 만족하며, 테스트는 이 표면만 스텁하면 된다.
 */
export interface StudioSqliteStatementHandle {
  bind(values: readonly StudioSqliteBindValue[]): unknown;
  step(): boolean;
  get(columnIndex: number): unknown;
  reset(): unknown;
  finalize(): unknown;
}

export interface StudioSqliteDatabaseHandle {
  exec(sql: string): unknown;
  prepare(sql: string): StudioSqliteStatementHandle;
  changes(): number;
  close(): void;
}

export interface StudioSqlitePoolUtilHandle {
  OpfsSAHPoolDb: new (filename: string) => StudioSqliteDatabaseHandle;
  wipeFiles?: () => Promise<void>;
  unlink?: (filename: string) => boolean;
  exportFile?: (filename: string) => Uint8Array;
}

export interface StudioSqliteApiHandle {
  oo1: { DB: new (filename: string, flags?: string) => StudioSqliteDatabaseHandle };
  installOpfsSAHPoolVfs(options: {
    directory?: string;
    name?: string;
    forceReinitIfPreviouslyFailed?: boolean;
  }): Promise<StudioSqlitePoolUtilHandle>;
}

/**
 * SQLite 를 열 수 없는 환경(모듈 로드 실패·OPFS 부재·VFS 설치 실패)을 알리는
 * 명시적 실패. 인메모리 다운그레이드 같은 조용한 폴백은 하지 않는다.
 */
export class SqliteUnavailableError extends Error {
  readonly reason: string;

  constructor(reason: string, options?: { cause?: unknown }) {
    super(`studio local sqlite unavailable: ${reason}`, options);
    this.name = "SqliteUnavailableError";
    this.reason = reason;
  }
}

/** The OPFS image itself is unusable. Distinct from a single corrupt JSON value in kv. */
export class StudioSqliteCorruptError extends Error {
  constructor(message = "studio local sqlite is corrupt", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StudioSqliteCorruptError";
  }
}

export type StudioCostSampleKind = "warm" | "cold";

export interface StudioTournamentWinnerRecord {
  bucket: string;
  deviceHash: string;
  providerId: string;
  expectedWarmMs: number;
  decidedAtSample: number;
  updatedAt: number;
}

export interface StudioCostSampleRecord {
  id: number;
  providerId: string;
  bucket: string;
  kind: StudioCostSampleKind;
  ms: number;
  recordedAt: number;
}

/**
 * 구조화 로드용 raw 토너먼트 우승 후보 행 — 이 계층은 타입을 단정하지 않는다.
 * 오염 행의 드롭 정책은 호출자 검증기(parsePersistedTournamentState)가
 * 소유한다(부분 필드 오염이 전체 로드를 못 깨뜨리게).
 */
export interface StudioTournamentWinnerCandidate {
  bucket: unknown;
  deviceHash: unknown;
  providerId: unknown;
  expectedWarmMs: unknown;
  decidedAtSample: unknown;
}

/** two-slot 스냅샷 슬롯 컬럼 값(0=A, 1=B) — 스키마 CHECK 와 동일한 도메인. */
export type StudioJournalSnapshotSlot = 0 | 1;

export interface StudioJournalEntryRecord {
  seq: number;
  /** 저장 계층이 해석하지 않는 직렬화된 저널 엔트리(JSON). */
  payload: string;
  /** 엔트리가 이미 지니고 있는 CRC32(기존 entryCrc 산출값의 사본). */
  crc32: number;
}

export interface StudioJournalSnapshotRecord {
  slot: StudioJournalSnapshotSlot;
  seq: number;
  /** 저장 계층이 해석하지 않는 직렬화된 스냅샷(JSON). */
  payload: string;
  /** 스냅샷이 이미 지니고 있는 CRC32(기존 snapshotCrc 산출값의 사본). */
  crc32: number;
  updatedAt: number;
}

/**
 * 브러시 본문은 안정적인 Studio JSON payload로 보존하고, 아래 열은 SQLite가
 * 전체 payload를 역직렬화하지 않고 검색·정렬·keyset 페이지를 수행할 수 있게
 * 중복 저장한다. 어댑터는 읽을 때 payload와 인덱스 열의 일치를 검증한다.
 */
export interface StudioBrushLibrarySqlRecord {
  id: string;
  name: string;
  brushId: string;
  category: string;
  searchText: string;
  payload: string;
  pinned: boolean;
  activityAt: number;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number | null;
}

export interface StudioBrushLibrarySqlCursor {
  pinned: boolean;
  activityAt: number;
  createdAt: number;
  id: string;
}

export interface StudioBrushLibrarySqlQuery {
  /** 페이지 크기이며 저장 상한이 아니다. */
  limit: number;
  /** NFKC·소문자 정규화가 끝난 substring 검색어. */
  search: string;
  /** null이면 모든 렌더 패밀리. */
  category: string | null;
  /** null이면 고정 여부 무관. */
  pinned: boolean | null;
  after: StudioBrushLibrarySqlCursor | null;
}

export interface StudioBrushLibrarySqlPage {
  records: StudioBrushLibrarySqlRecord[];
  hasMore: boolean;
  /** after와 무관한 현재 필터 전체 행 수. */
  totalCount: number;
}

export interface StudioDeletedBrushLibrarySqlRecord {
  record: StudioBrushLibrarySqlRecord;
  /** 삭제 직전 결정적 정렬에서의 0-based 위치. */
  index: number;
}

/**
 * A stale higher-level mutation may restore a row only while the durable value still equals the
 * exact candidate that mutation wrote. The SQLite implementation compares and restores every
 * safe candidate in one transaction while preserving conflicting user mutations.
 */
export interface StudioBrushLibrarySqlCompareAndRestoreEntry {
  readonly id: string;
  readonly expected: StudioBrushLibrarySqlRecord;
  readonly restore: StudioBrushLibrarySqlRecord | null;
}

/**
 * 필터 본문은 canonical Studio preset JSON으로 보존하고, 검색·정렬 열은
 * SQLite가 payload 역직렬화 없이 무제한 카탈로그를 탐색하도록 중복 저장한다.
 * repository는 읽을 때 payload와 모든 인덱스 열의 일치를 검증한다.
 */
export interface StudioFilterLibrarySqlRecord {
  id: string;
  name: string;
  packageId: string;
  entryId: string;
  engine: string;
  category: string;
  searchText: string;
  payload: string;
  favorite: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface StudioFilterLibrarySqlCursor {
  favorite: boolean;
  sortOrder: number;
  updatedAt: number;
  id: string;
}

export interface StudioFilterLibrarySqlQuery {
  /** 페이지 크기이며 저장 상한이 아니다. */
  limit: number;
  /** NFKC·소문자 정규화가 끝난 substring 검색어. */
  search: string;
  category: string | null;
  engine: string | null;
  favorite: boolean | null;
  after: StudioFilterLibrarySqlCursor | null;
}

export interface StudioFilterLibrarySqlPage {
  records: StudioFilterLibrarySqlRecord[];
  hasMore: boolean;
  /** after와 무관한 현재 필터 전체 행 수. */
  totalCount: number;
}

export interface StudioDeletedFilterLibrarySqlRecord {
  record: StudioFilterLibrarySqlRecord;
  /** 삭제 직전 결정적 정렬에서의 0-based 위치. */
  index: number;
}

export interface StudioFilterLibrarySqlCompareAndRestoreEntry {
  readonly id: string;
  readonly expected: StudioFilterLibrarySqlRecord;
  readonly restore: StudioFilterLibrarySqlRecord | null;
}

export interface StudioKeyValueSqlCompareAndRestoreEntry {
  readonly namespace: string;
  readonly key: string;
  readonly expected: string | null;
  readonly restore: string | null;
}

export interface StudioSqlCompareAndRestoreResult {
  /** Rows / sidecars that still matched the stale mutation and were restored. */
  readonly restoredIds: readonly string[];
  /** Stable row ids preserved as newer mutations, or a sidecar key that blocked the whole restore. */
  readonly conflictIds: readonly string[];
}

/**
 * V12 CRDT outbox에 쓰는 검증 완료 row. requestPayload는 상위 outbox가 만든
 * canonical StudioCrdtUpdateRequest JSON이며, 이 계층은 CRDT 스키마를 재해석하지 않는다.
 */
export interface StudioCrdtOutboxSqlRecord {
  scope: string;
  workId: string;
  updateId: string;
  clientSequence: number;
  requestPayload: string;
  payloadBytes: number;
  createdAt: number;
  updatedAt: number;
  attemptCount: number;
  lastAttemptAt: number | null;
  nextRetryAt: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export type StudioCrdtOutboxSqlInsertRecord = Omit<
  StudioCrdtOutboxSqlRecord,
  | "updatedAt"
  | "attemptCount"
  | "lastAttemptAt"
  | "nextRetryAt"
  | "lastErrorCode"
  | "lastErrorMessage"
>;

/**
 * 손상 검출을 outbox 도메인 검증기에 맡기기 위한 raw 후보. SQLite affinity나 외부
 * 비트로트가 타입을 바꾼 행을 저장 계층에서 정상 row로 단정하지 않는다.
 */
export type StudioCrdtOutboxSqlCandidate = {
  [Key in keyof StudioCrdtOutboxSqlRecord]: unknown;
} & { acknowledgedAt: unknown };

export interface StudioCrdtOutboxSqlLimits {
  maxEntries: number;
  maxBytes: number;
}

export type StudioCrdtOutboxSqlEnqueueResult =
  | "inserted"
  | "already-present"
  | "acknowledged";

export interface StudioCrdtOutboxSqlRetryMetadata {
  attemptCount: number;
  attemptedAt: number;
  nextRetryAt: number;
  errorCode: string;
  errorMessage: string;
}

/** Queue 한도를 넘겨 기존 행을 지우는 대신 write 자체를 명시적으로 거부한다. */
export class StudioCrdtOutboxSqlCapacityError extends Error {
  readonly entryCount: number;
  readonly totalBytes: number;

  constructor(entryCount: number, totalBytes: number) {
    super(
      `studio CRDT outbox capacity exceeded: ${entryCount} entries, ${totalBytes} bytes`,
    );
    this.name = "StudioCrdtOutboxSqlCapacityError";
    this.entryCount = entryCount;
    this.totalBytes = totalBytes;
  }
}

export type StudioCrdtRecoverySqlRowKind =
  | "permanent-rejection"
  | "frontier-manifest"
  | "frontier-chunk"
  | "legacy-frontier";

export interface StudioCrdtRecoverySqlRecord {
  scope: string;
  workId: string;
  rowKey: string;
  rowKind: StudioCrdtRecoverySqlRowKind;
  payload: string;
  payloadBytes: number;
}

/** Raw candidate: the recovery domain validates payload identity and canonical shape fail-closed. */
export type StudioCrdtRecoverySqlCandidate = {
  [Key in keyof StudioCrdtRecoverySqlRecord]: unknown;
} & { updatedAt: unknown };

export interface StudioCrdtRecoverySqlLimits {
  maxRows: number;
  maxBytes: number;
  maxRowBytes: number;
}

/** Recovery rows are never evicted to make room for a newer rejected frontier. */
export class StudioCrdtRecoverySqlCapacityError extends Error {
  readonly rowCount: number;
  readonly totalBytes: number;

  constructor(rowCount: number, totalBytes: number) {
    super(
      `studio CRDT recovery capacity exceeded: ${rowCount} rows, ${totalBytes} bytes`,
    );
    this.name = "StudioCrdtRecoverySqlCapacityError";
    this.rowCount = rowCount;
    this.totalBytes = totalBytes;
  }
}

/** 코디네이터가 토너먼트 영속 포트에 접합하는 최소 async KV 어댑터. */
export interface StudioAsyncKeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface StudioLocalDatabase {
  kvGet(namespace: string, key: string): Promise<string | null>;
  kvSet(namespace: string, key: string, value: string): Promise<void>;
  kvDelete(namespace: string, key: string): Promise<void>;
  putTournamentWinner(
    winner: Omit<StudioTournamentWinnerRecord, "updatedAt">,
  ): Promise<void>;
  getTournamentWinner(
    bucket: string,
    deviceHash: string,
  ): Promise<StudioTournamentWinnerRecord | null>;
  listTournamentWinners(): Promise<StudioTournamentWinnerRecord[]>;
  /** 검증 없는 raw 우승 후보 행 — 오염 행 드롭 정책은 호출자 검증기 몫. */
  listTournamentWinnerCandidates(): Promise<StudioTournamentWinnerCandidate[]>;
  /**
   * 우승 테이블 전체를 단일 트랜잭션으로 교체한다(upsert + 고아 삭제).
   * 중간 실패 시 전체가 롤백되어 이전 상태가 그대로 남는다.
   */
  replaceTournamentWinners(
    winners: readonly Omit<StudioTournamentWinnerRecord, "updatedAt">[],
  ): Promise<void>;
  /** provider 의 우승 기록 전부 삭제. 삭제된 행 수를 돌려준다. */
  evictTournamentProvider(providerId: string): Promise<number>;
  recordCostSample(
    providerId: string,
    bucket: string,
    kind: StudioCostSampleKind,
    ms: number,
  ): Promise<void>;
  listCostSamples(
    providerId: string,
    bucket: string,
    limit?: number,
  ): Promise<StudioCostSampleRecord[]>;
  /**
   * 프로젝트 저널에 엔트리 1개를 단일 트랜잭션으로 추가한다. 같은 seq 이상에
   * 남아 있던 잔여 꼬리(복구가 논리적으로 잘라낸 torn/부패 엔트리)는 같은
   * 트랜잭션 안에서 물리 삭제되므로, 재개 후 replay 가 두 seq 를 볼 수 없다.
   */
  appendJournalEntry(projectId: string, entry: StudioJournalEntryRecord): Promise<void>;
  /** 프로젝트의 저널 엔트리 전부(seq 오름차순). */
  listJournalEntries(projectId: string): Promise<StudioJournalEntryRecord[]>;
  /** 스냅샷이 덮은 seq 미만 엔트리 삭제(compaction). 삭제 행 수를 돌려준다. */
  deleteJournalEntriesBefore(projectId: string, seq: number): Promise<number>;
  /** (project, slot) 기준 upsert — two-slot A/B 교대는 호출자가 결정한다. */
  putJournalSnapshot(
    projectId: string,
    snapshot: Omit<StudioJournalSnapshotRecord, "updatedAt">,
  ): Promise<void>;
  /** 프로젝트의 스냅샷 슬롯 전부(slot 오름차순, 최대 2행). */
  listJournalSnapshots(projectId: string): Promise<StudioJournalSnapshotRecord[]>;
  asAsyncKeyValueStore(namespace: string): StudioAsyncKeyValueStore;
  close(): Promise<void>;
}

/**
 * 브러시 제품 lane이 요구하는 구조화 SQL 표면. 기존 테스트 double과 다른 저장
 * 소비자가 불필요하게 이 도메인 API를 구현하지 않도록 기본 DB 포트와 분리한다.
 */
export interface StudioBrushLibraryDatabase extends StudioLocalDatabase {
  queryBrushLibraryRecords(
    query: StudioBrushLibrarySqlQuery,
  ): Promise<StudioBrushLibrarySqlPage>;
  getBrushLibraryRecord(id: string): Promise<StudioBrushLibrarySqlRecord | null>;
  putBrushLibraryRecord(record: StudioBrushLibrarySqlRecord): Promise<void>;
  putBrushLibraryRecords(records: readonly StudioBrushLibrarySqlRecord[]): Promise<void>;
  compareAndRestoreBrushLibraryRecords(
    entries: readonly StudioBrushLibrarySqlCompareAndRestoreEntry[],
    sidecars?: readonly StudioKeyValueSqlCompareAndRestoreEntry[],
  ): Promise<StudioSqlCompareAndRestoreResult>;
  /** 레거시 최초 병합 전용 — 기존 SQL 행은 절대 덮어쓰지 않는다. */
  insertMissingBrushLibraryRecords(
    records: readonly StudioBrushLibrarySqlRecord[],
  ): Promise<number>;
  deleteBrushLibraryRecord(id: string): Promise<StudioDeletedBrushLibrarySqlRecord | null>;
  listBrushLibraryNames(): Promise<string[]>;
}

/** 필터 카탈로그 v4가 요구하는 구조화 SQL 표면. */
export interface StudioFilterLibraryDatabase extends StudioLocalDatabase {
  queryFilterLibraryRecords(
    query: StudioFilterLibrarySqlQuery,
  ): Promise<StudioFilterLibrarySqlPage>;
  getFilterLibraryRecord(id: string): Promise<StudioFilterLibrarySqlRecord | null>;
  putFilterLibraryRecord(record: StudioFilterLibrarySqlRecord): Promise<void>;
  putFilterLibraryRecords(records: readonly StudioFilterLibrarySqlRecord[]): Promise<void>;
  compareAndRestoreFilterLibraryRecords(
    entries: readonly StudioFilterLibrarySqlCompareAndRestoreEntry[],
  ): Promise<StudioSqlCompareAndRestoreResult>;
  /** 레거시 최초 병합 전용 — 기존 SQL 행은 절대 덮어쓰지 않는다. */
  insertMissingFilterLibraryRecords(
    records: readonly StudioFilterLibrarySqlRecord[],
  ): Promise<number>;
  deleteFilterLibraryRecord(
    id: string,
  ): Promise<StudioDeletedFilterLibrarySqlRecord | null>;
  /** 여러 id를 단일 트랜잭션으로 삭제한다. */
  deleteFilterLibraryRecords(ids: readonly string[]): Promise<number>;
}

/** CRDT outbox v5가 요구하는 구조화·트랜잭션 SQL 표면. */
export interface StudioCrdtOutboxDatabase extends StudioLocalDatabase {
  listCrdtOutboxCandidates(
    scope: string,
    workId: string,
  ): Promise<StudioCrdtOutboxSqlCandidate[]>;
  enqueueCrdtOutboxRecord(
    record: StudioCrdtOutboxSqlInsertRecord,
    limits: StudioCrdtOutboxSqlLimits,
  ): Promise<StudioCrdtOutboxSqlEnqueueResult>;
  acknowledgeCrdtOutboxRecord(
    scope: string,
    workId: string,
    updateId: string,
    acknowledgedAt: number,
  ): Promise<boolean>;
  recordCrdtOutboxRetry(
    scope: string,
    workId: string,
    updateId: string,
    metadata: StudioCrdtOutboxSqlRetryMetadata,
  ): Promise<boolean>;
}

/** CRDT recovery vault v6 structured, bounded SQL surface. */
export interface StudioCrdtRecoveryDatabase extends StudioLocalDatabase {
  listCrdtRecoveryCandidates(
    scope: string,
    workId: string,
  ): Promise<StudioCrdtRecoverySqlCandidate[]>;
  getCrdtRecoveryCandidate(
    scope: string,
    workId: string,
    rowKey: string,
  ): Promise<StudioCrdtRecoverySqlCandidate | null>;
  putCrdtRecoveryRecord(
    record: StudioCrdtRecoverySqlRecord,
    limits: StudioCrdtRecoverySqlLimits,
  ): Promise<void>;
}

const BRUSH_DATABASE_METHODS = Object.freeze([
  "queryBrushLibraryRecords", "getBrushLibraryRecord", "putBrushLibraryRecord", "putBrushLibraryRecords",
  "compareAndRestoreBrushLibraryRecords", "insertMissingBrushLibraryRecords", "deleteBrushLibraryRecord", "listBrushLibraryNames",
] as const);

function requireDatabaseMethods<T extends StudioLocalDatabase>(database: StudioLocalDatabase, methods: readonly string[], surfaceLabel: string): T {
  const candidate = database as StudioLocalDatabase & Record<string, unknown>;
  const missing = methods.filter((method) => typeof candidate[method] !== "function");
  if (missing.length > 0) throw new Error(`studio local database is missing ${surfaceLabel}: ${missing.join(", ")}`);
  return database as T;
}

/** 공유 DB 런타임에서 브러시 v3 표면을 fail-closed로 좁힌다. */
export function requireStudioBrushLibraryDatabase(database: StudioLocalDatabase): StudioBrushLibraryDatabase {
  return requireDatabaseMethods(database, BRUSH_DATABASE_METHODS, "brush-library v3 methods");
}

const FILTER_DATABASE_METHODS = Object.freeze([
  "queryFilterLibraryRecords", "getFilterLibraryRecord", "putFilterLibraryRecord", "putFilterLibraryRecords",
  "compareAndRestoreFilterLibraryRecords", "insertMissingFilterLibraryRecords", "deleteFilterLibraryRecord", "deleteFilterLibraryRecords",
] as const);

/** 공유 DB 런타임에서 필터 카탈로그 v4 표면을 fail-closed로 좁힌다. */
export function requireStudioFilterLibraryDatabase(database: StudioLocalDatabase): StudioFilterLibraryDatabase {
  return requireDatabaseMethods(database, FILTER_DATABASE_METHODS, "filter-library v4 methods");
}

const CRDT_OUTBOX_DATABASE_METHODS = Object.freeze([
  "listCrdtOutboxCandidates", "enqueueCrdtOutboxRecord", "acknowledgeCrdtOutboxRecord", "recordCrdtOutboxRetry",
] as const);

/** 공유 DB 런타임에서 CRDT outbox v5 표면을 fail-closed로 좁힌다. */
export function requireStudioCrdtOutboxDatabase(database: StudioLocalDatabase): StudioCrdtOutboxDatabase {
  return requireDatabaseMethods(database, CRDT_OUTBOX_DATABASE_METHODS, "CRDT-outbox v5 methods");
}

const CRDT_RECOVERY_DATABASE_METHODS = Object.freeze([
  "listCrdtRecoveryCandidates", "getCrdtRecoveryCandidate", "putCrdtRecoveryRecord",
] as const);

/** Shared runtime capability check; absence is a degraded durability failure, never a KV fallback. */
export function requireStudioCrdtRecoveryDatabase(database: StudioLocalDatabase): StudioCrdtRecoveryDatabase {
  return requireDatabaseMethods(database, CRDT_RECOVERY_DATABASE_METHODS, "CRDT-recovery v6 methods");
}

export interface OpenStudioLocalDatabaseOptions {
  /**
   * "opfs"(기본, 브라우저 전용) 또는 "memory"(테스트/노드에서 스키마·쿼리
   * 검증용 ":memory:" DB).
   */
  vfs?: "opfs" | "memory";
  /**
   * 테스트 전용 wasm 메모리 VFS 파일명. 같은 sqlite API와 이름으로 다시 열면
   * close/reopen 영속 계약을 검증할 수 있다. OPFS 경로에는 적용되지 않는다.
   */
  memoryFilename?: string;
  /** 테스트 시임 — sqlite-wasm 로더 대체(실패 주입 포함). */
  loadSqlite?: () => Promise<StudioSqliteApiHandle>;
  /** updated_at/recorded_at 스탬프 클럭(기본 Date.now). */
  now?: () => number;
}

export interface StudioSqliteSupportProbe {
  wasm: boolean;
  opfs: boolean;
  reason?: string;
}
