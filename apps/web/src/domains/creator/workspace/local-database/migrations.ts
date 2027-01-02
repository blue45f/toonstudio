import type { StudioSqliteDatabaseHandle } from "./contracts";

export interface StudioLocalDatabaseMigration {
  /** 이 마이그레이션 적용 후의 PRAGMA user_version 값(1부터 순차). */
  toVersion: number;
  statements: readonly string[];
}

/**
 * 스키마 마이그레이션 체인.
 * - v1: kv·tournament_winners·cost_samples(+조회 인덱스).
 * - v2: CommandBus 저널 영속(journal_entries)·two-slot 스냅샷(snapshots).
 * - v3: 무제한 브러시 라이브러리의 구조화 레코드·keyset 조회 인덱스.
 * - v4: 무제한 필터 프리셋 카탈로그의 구조화 레코드·검색/keyset 인덱스.
 * - v5: CRDT 미승인 update의 순서 보존 outbox와 ACK tombstone·retry metadata.
 * - v6: 영구 거절 표식과 chunked recovery frontier의 bounded row authority.
 *   기존 v1/v2 DB 는 재개방 시 러너가 최신 버전으로 자동 전진시킨다.
 */
export const STUDIO_LOCAL_DATABASE_MIGRATIONS: readonly StudioLocalDatabaseMigration[] =
  Object.freeze([
    {
      toVersion: 1,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS kv (
          namespace TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (namespace, key)
        )`,
        `CREATE TABLE IF NOT EXISTS tournament_winners (
          bucket TEXT NOT NULL,
          device_hash TEXT NOT NULL,
          provider_id TEXT NOT NULL,
          expected_warm_ms REAL NOT NULL,
          decided_at_sample INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (bucket, device_hash)
        )`,
        `CREATE TABLE IF NOT EXISTS cost_samples (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          provider_id TEXT NOT NULL,
          bucket TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('warm', 'cold')),
          ms REAL NOT NULL,
          recorded_at INTEGER NOT NULL
        )`,
        `CREATE INDEX IF NOT EXISTS cost_samples_provider_bucket
          ON cost_samples (provider_id, bucket)`,
      ]),
    },
    {
      toVersion: 2,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS journal_entries (
          project_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          payload TEXT NOT NULL,
          crc32 INTEGER NOT NULL,
          PRIMARY KEY (project_id, seq)
        )`,
        `CREATE TABLE IF NOT EXISTS snapshots (
          project_id TEXT NOT NULL,
          slot INTEGER NOT NULL CHECK (slot IN (0, 1)),
          seq INTEGER NOT NULL,
          payload TEXT NOT NULL,
          crc32 INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (project_id, slot)
        )`,
      ]),
    },
    {
      toVersion: 3,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS brush_library_records (
          id TEXT NOT NULL PRIMARY KEY,
          name TEXT NOT NULL,
          brush_id TEXT NOT NULL,
          category TEXT NOT NULL,
          search_text TEXT NOT NULL,
          payload TEXT NOT NULL,
          pinned INTEGER NOT NULL CHECK (pinned IN (0, 1)),
          activity_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_used_at INTEGER,
          CHECK (last_used_at IS NULL OR last_used_at = activity_at),
          CHECK (last_used_at IS NOT NULL OR updated_at = activity_at)
        )`,
        `CREATE INDEX IF NOT EXISTS brush_library_keyset_order
          ON brush_library_records (
            pinned DESC, activity_at DESC, created_at DESC, id ASC
          )`,
        `CREATE INDEX IF NOT EXISTS brush_library_category_keyset
          ON brush_library_records (
            category, pinned DESC, activity_at DESC, created_at DESC, id ASC
          )`,
      ]),
    },
    {
      toVersion: 4,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS filter_library_records (
          id TEXT NOT NULL PRIMARY KEY,
          name TEXT NOT NULL,
          package_id TEXT NOT NULL,
          entry_id TEXT NOT NULL,
          engine TEXT NOT NULL,
          category TEXT NOT NULL,
          search_text TEXT NOT NULL,
          payload TEXT NOT NULL,
          favorite INTEGER NOT NULL CHECK (favorite IN (0, 1)),
          sort_order INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
        `CREATE INDEX IF NOT EXISTS filter_library_keyset_order
          ON filter_library_records (
            favorite DESC, sort_order ASC, updated_at DESC, id ASC
          )`,
        `CREATE INDEX IF NOT EXISTS filter_library_engine_keyset
          ON filter_library_records (
            engine, favorite DESC, sort_order ASC, updated_at DESC, id ASC
          )`,
        `CREATE INDEX IF NOT EXISTS filter_library_category_keyset
          ON filter_library_records (
            category, favorite DESC, sort_order ASC, updated_at DESC, id ASC
          )`,
        `CREATE INDEX IF NOT EXISTS filter_library_package_entry
          ON filter_library_records (package_id, entry_id)`,
      ]),
    },
    {
      toVersion: 5,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS crdt_outbox_v12_entries (
          scope TEXT NOT NULL,
          work_id TEXT NOT NULL,
          update_id TEXT NOT NULL,
          client_sequence INTEGER NOT NULL CHECK (client_sequence >= 0),
          request_payload TEXT NOT NULL,
          payload_bytes INTEGER NOT NULL CHECK (payload_bytes > 0),
          created_at INTEGER NOT NULL CHECK (created_at >= 0),
          updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
          attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
          last_attempt_at INTEGER CHECK (last_attempt_at IS NULL OR last_attempt_at >= 0),
          next_retry_at INTEGER CHECK (next_retry_at IS NULL OR next_retry_at >= 0),
          last_error_code TEXT,
          last_error_message TEXT,
          CHECK (
            (attempt_count = 0 AND last_attempt_at IS NULL AND next_retry_at IS NULL
              AND last_error_code IS NULL AND last_error_message IS NULL)
            OR
            (attempt_count > 0 AND last_attempt_at IS NOT NULL AND next_retry_at IS NOT NULL
              AND last_error_code IS NOT NULL AND last_error_message IS NOT NULL)
          ),
          PRIMARY KEY (scope, work_id, update_id)
        ) STRICT`,
        `CREATE INDEX IF NOT EXISTS crdt_outbox_v12_order
          ON crdt_outbox_v12_entries (
            scope, work_id, client_sequence ASC, created_at ASC, update_id ASC
          )`,
        `CREATE TABLE IF NOT EXISTS crdt_outbox_v12_acknowledgements (
          scope TEXT NOT NULL,
          work_id TEXT NOT NULL,
          update_id TEXT NOT NULL,
          acknowledged_at INTEGER NOT NULL CHECK (acknowledged_at >= 0),
          PRIMARY KEY (scope, work_id, update_id)
        ) STRICT`,
        `CREATE INDEX IF NOT EXISTS crdt_outbox_v12_ack_time
          ON crdt_outbox_v12_acknowledgements (
            scope, work_id, acknowledged_at ASC, update_id ASC
          )`,
      ]),
    },
    {
      toVersion: 6,
      statements: Object.freeze([
        `CREATE TABLE IF NOT EXISTS crdt_recovery_v12_rows (
          scope TEXT NOT NULL,
          work_id TEXT NOT NULL,
          row_key TEXT NOT NULL,
          row_kind TEXT NOT NULL CHECK (row_kind IN (
            'permanent-rejection', 'frontier-manifest', 'frontier-chunk', 'legacy-frontier'
          )),
          payload TEXT NOT NULL,
          payload_bytes INTEGER NOT NULL CHECK (payload_bytes > 0),
          updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
          PRIMARY KEY (scope, work_id, row_key)
        ) STRICT`,
        `CREATE INDEX IF NOT EXISTS crdt_recovery_v12_scope_order
          ON crdt_recovery_v12_rows (scope, work_id, row_key ASC)`,
      ]),
    },
  ]);

function readUserVersion(handle: StudioSqliteDatabaseHandle): number {
  const statement = handle.prepare("PRAGMA user_version");
  try {
    if (!statement.step()) {
      throw new Error("PRAGMA user_version returned no row");
    }
    const value = statement.get(0);
    if (typeof value !== "number" || !Number.isInteger(value)) {
      throw new Error(`PRAGMA user_version returned a non-integer: ${String(value)}`);
    }
    return value;
  } finally {
    statement.finalize();
  }
}

/**
 * PRAGMA user_version 기반 순차 마이그레이션 러너. 각 버전은 단일 트랜잭션으로
 * 적용되고, 중간 실패 시 그 버전 전체가 롤백된 뒤 에러가 전파된다.
 * 이미 적용된 버전은 건너뛰므로 재개방 시 idempotent 하다.
 */
export function runStudioLocalDatabaseMigrations(
  handle: StudioSqliteDatabaseHandle,
  migrations: readonly StudioLocalDatabaseMigration[] = STUDIO_LOCAL_DATABASE_MIGRATIONS,
): number {
  let version = readUserVersion(handle);
  for (const migration of migrations) {
    if (migration.toVersion <= version) continue;
    if (migration.toVersion !== version + 1) {
      throw new Error(
        `studio local database migration chain is broken: at v${version}, ` +
          `next migration targets v${migration.toVersion}`,
      );
    }
    handle.exec("BEGIN IMMEDIATE");
    try {
      for (const statement of migration.statements) {
        handle.exec(statement);
      }
      handle.exec(`PRAGMA user_version = ${migration.toVersion}`);
      handle.exec("COMMIT");
    } catch (error) {
      try {
        handle.exec("ROLLBACK");
      } catch {
        // 트랜잭션이 이미 SQLite 쪽에서 자동 롤백된 경우 — 원 에러가 우선한다.
      }
      throw error;
    }
    version = migration.toVersion;
  }
  return version;
}
