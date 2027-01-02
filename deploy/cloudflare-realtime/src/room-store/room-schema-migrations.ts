import { ensureSpaceChannelRow } from "../room-space-control";

import {
  firstRow,
  type CountRow,
  type RoomSequenceState,
} from "./room-store-contract";

import type { RealtimeChannelSequenceStates } from "../protocol";
import type {
  SqlStorageLike,
  TransactionalSqlStorageLike,
} from "../runtime-types";
import type { RealtimeWireChannel } from "../space-protocol";

interface RoomStateRow extends Record<string, unknown> {
  readonly work_id: string | null;
  readonly room_id: string | null;
}

interface ChannelStateRow extends Record<string, unknown> {
  readonly channel: string;
  readonly current_sequence: number;
  readonly replay_floor_sequence: number;
}

interface SchemaMigrationRow extends Record<string, unknown> {
  readonly version: number;
  readonly name: string;
}

const ROOM_SCHEMA_V1 = `
  CREATE TABLE IF NOT EXISTS room_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    work_id TEXT,
    room_id TEXT
  );
  INSERT OR IGNORE INTO room_state (singleton, work_id, room_id)
    VALUES (1, NULL, NULL);

  CREATE TABLE IF NOT EXISTS channel_state (
    channel TEXT PRIMARY KEY,
    current_sequence INTEGER NOT NULL,
    replay_floor_sequence INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO channel_state
    (channel, current_sequence, replay_floor_sequence)
    VALUES
      ('presence', 0, 1),
      ('comments', 0, 1),
      ('screen-signaling', 0, 1);

  CREATE TABLE IF NOT EXISTS event_log (
    channel TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    envelope_json TEXT NOT NULL,
    target_actor_id TEXT,
    target_client_id TEXT,
    PRIMARY KEY (channel, sequence)
  );
  CREATE INDEX IF NOT EXISTS event_log_expiry_idx
    ON event_log (channel, expires_at_ms, sequence);

  CREATE TABLE IF NOT EXISTS idempotency_receipt (
    idempotency_key TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    envelope_json TEXT NOT NULL,
    target_actor_id TEXT,
    target_client_id TEXT,
    storage_bytes INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idempotency_receipt_expiry_idx
    ON idempotency_receipt (expires_at_ms);

  CREATE TABLE IF NOT EXISTS receipt_usage (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    receipt_count INTEGER NOT NULL,
    receipt_bytes INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO receipt_usage
    (singleton, receipt_count, receipt_bytes)
    VALUES (1, 0, 0);

  CREATE TABLE IF NOT EXISTS ticket_nonce (
    nonce TEXT PRIMARY KEY,
    expires_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ticket_nonce_expiry_idx
    ON ticket_nonce (expires_at_ms);

  CREATE TABLE IF NOT EXISTS connection_registry (
    connection_id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    session_expires_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS connection_registry_client_idx
    ON connection_registry (client_id, session_expires_at_ms);

  CREATE TABLE IF NOT EXISTS presence_state (
    connection_id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    update_json TEXT,
    cursor_json TEXT,
    updated_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS presence_state_client_idx
    ON presence_state (actor_id, client_id);

  CREATE TABLE IF NOT EXISTS rate_budget (
    actor_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    window_started_at_ms INTEGER NOT NULL,
    event_count INTEGER NOT NULL,
    byte_count INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    PRIMARY KEY (actor_id, channel)
  );
  CREATE INDEX IF NOT EXISTS rate_budget_expiry_idx
    ON rate_budget (expires_at_ms);

  CREATE TABLE IF NOT EXISTS screen_share (
    share_id TEXT PRIMARY KEY,
    owner_actor_id TEXT NOT NULL,
    owner_client_id TEXT NOT NULL,
    owner_connection_id TEXT NOT NULL,
    label TEXT NOT NULL,
    active INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS screen_share_expiry_idx
    ON screen_share (expires_at_ms, active);

  CREATE TABLE IF NOT EXISTS screen_session_member (
    session_id TEXT NOT NULL,
    share_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    PRIMARY KEY (session_id, actor_id, client_id)
  );
  CREATE INDEX IF NOT EXISTS screen_member_client_idx
    ON screen_session_member (session_id, client_id, status);

  CREATE TABLE IF NOT EXISTS screen_peer (
    session_id TEXT NOT NULL,
    peer_connection_id TEXT NOT NULL,
    owner_actor_id TEXT NOT NULL,
    owner_client_id TEXT NOT NULL,
    viewer_actor_id TEXT NOT NULL,
    viewer_client_id TEXT NOT NULL,
    expires_at_ms INTEGER NOT NULL,
    PRIMARY KEY (session_id, peer_connection_id)
  );
  CREATE INDEX IF NOT EXISTS screen_peer_expiry_idx
    ON screen_peer (expires_at_ms);
`;

// V2 remains in the ordered history so existing objects retain duplicate ACKs
// until their legacy receipts expire. New teardown publishes never write it.
const ROOM_SCHEMA_V2 = `
  CREATE TABLE IF NOT EXISTS teardown_idempotency_receipt (
    idempotency_key TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    envelope_json TEXT NOT NULL,
    target_actor_id TEXT,
    target_client_id TEXT,
    storage_bytes INTEGER NOT NULL,
    expires_at_ms INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS teardown_receipt_expiry_idx
    ON teardown_idempotency_receipt (expires_at_ms);
  CREATE TRIGGER IF NOT EXISTS ordinary_receipt_key_conflict
    BEFORE INSERT ON idempotency_receipt
    WHEN EXISTS (
      SELECT 1
      FROM teardown_idempotency_receipt
      WHERE idempotency_key = NEW.idempotency_key
    )
    BEGIN
      SELECT RAISE(ABORT, 'realtime receipt key already reserved');
    END;
  CREATE TRIGGER IF NOT EXISTS teardown_receipt_key_conflict
    BEFORE INSERT ON teardown_idempotency_receipt
    WHEN EXISTS (
      SELECT 1
      FROM idempotency_receipt
      WHERE idempotency_key = NEW.idempotency_key
    )
    BEGIN
      SELECT RAISE(ABORT, 'realtime receipt key already ordinary');
    END;

  CREATE TABLE IF NOT EXISTS teardown_receipt_usage (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    receipt_count INTEGER NOT NULL,
    receipt_bytes INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO teardown_receipt_usage
    (singleton, receipt_count, receipt_bytes)
    VALUES (1, 0, 0);
`;

const ROOM_SCHEMA_V3 = `
  CREATE TABLE IF NOT EXISTS screen_share_teardown_predecessor (
    share_id TEXT PRIMARY KEY,
    predecessor_token TEXT NOT NULL UNIQUE
      CHECK (
        length(predecessor_token) = 32
        AND predecessor_token NOT GLOB '*[^0-9a-f]*'
      )
  );

  CREATE TABLE IF NOT EXISTS screen_member_teardown_predecessor (
    session_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    predecessor_token TEXT NOT NULL UNIQUE
      CHECK (
        length(predecessor_token) = 32
        AND predecessor_token NOT GLOB '*[^0-9a-f]*'
      ),
    PRIMARY KEY (session_id, actor_id, client_id)
  );

  CREATE TABLE IF NOT EXISTS teardown_ack_tombstone (
    idempotency_fingerprint TEXT PRIMARY KEY
      CHECK (
        length(idempotency_fingerprint) = 64
        AND idempotency_fingerprint NOT GLOB '*[^0-9a-f]*'
      ),
    request_fingerprint TEXT NOT NULL
      CHECK (
        length(request_fingerprint) = 64
        AND request_fingerprint NOT GLOB '*[^0-9a-f]*'
      ),
    predecessor_token TEXT NOT NULL UNIQUE
      CHECK (
        length(predecessor_token) = 32
        AND predecessor_token NOT GLOB '*[^0-9a-f]*'
      ),
    sequence INTEGER NOT NULL CHECK (sequence > 0),
    expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > 0)
  );
  CREATE INDEX IF NOT EXISTS teardown_ack_expiry_idx
    ON teardown_ack_tombstone (expires_at_ms);

  INSERT OR IGNORE INTO screen_share_teardown_predecessor
    (share_id, predecessor_token)
    SELECT share_id, lower(hex(randomblob(16)))
    FROM screen_share
    WHERE active = 1;

  INSERT OR IGNORE INTO screen_member_teardown_predecessor
    (session_id, actor_id, client_id, predecessor_token)
    SELECT session_id, actor_id, client_id, lower(hex(randomblob(16)))
    FROM screen_session_member
    WHERE role = 'viewer'
      AND status IN ('pending', 'approved');

  CREATE TRIGGER IF NOT EXISTS screen_share_predecessor_cleanup
    AFTER DELETE ON screen_share
    BEGIN
      DELETE FROM screen_share_teardown_predecessor
      WHERE share_id = OLD.share_id;
    END;

  CREATE TRIGGER IF NOT EXISTS screen_member_predecessor_cleanup
    AFTER DELETE ON screen_session_member
    BEGIN
      DELETE FROM screen_member_teardown_predecessor
      WHERE session_id = OLD.session_id
        AND actor_id = OLD.actor_id
        AND client_id = OLD.client_id;
    END;
`;

const ROOM_SCHEMA_V4 = `
  -- rate_budget is bounded by active actor × channel and is read by its
  -- primary key. Its expiry index is only used by periodic cleanup, but every
  -- accepted realtime publish updates expires_at_ms and therefore rewrites
  -- this index. Dropping it removes hot-path write amplification without
  -- changing rate-limit semantics.
  DROP INDEX IF EXISTS rate_budget_expiry_idx;
`;

const SCHEMA_MIGRATION_TABLE = `
  CREATE TABLE IF NOT EXISTS _sql_schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at_ms INTEGER NOT NULL
  );
`;

const APPLICATION_SCHEMA_MIGRATIONS = [
  {
    version: 1,
    name: "initial-room-schema",
    sql: ROOM_SCHEMA_V1,
  },
  {
    version: 2,
    name: "reserved-teardown-receipts",
    sql: ROOM_SCHEMA_V2,
  },
  {
    version: 3,
    name: "predecessor-bound-teardown-acks",
    sql: ROOM_SCHEMA_V3,
  },
  {
    version: 4,
    name: "drop-rate-budget-expiry-index",
    sql: ROOM_SCHEMA_V4,
  },
] as const;

export const REALTIME_ROOM_APPLICATION_SCHEMA_VERSION =
  APPLICATION_SCHEMA_MIGRATIONS[
    APPLICATION_SCHEMA_MIGRATIONS.length - 1
  ].version;

export function applyRoomSchemaMigrations(
  storage: TransactionalSqlStorageLike,
): void {
  const { sql } = storage;
  sql.exec(SCHEMA_MIGRATION_TABLE);
  const appliedRows = sql
    .exec<SchemaMigrationRow>(
      "SELECT version, name FROM _sql_schema_migrations ORDER BY version ASC",
    )
    .toArray();
  for (let index = 0; index < appliedRows.length; index += 1) {
    const row = appliedRows[index];
    const migration = APPLICATION_SCHEMA_MIGRATIONS[index];
    if (
      migration === undefined ||
      row.version !== migration.version ||
      row.name !== migration.name
    ) {
      throw new Error(
        "Realtime application schema migration history is invalid",
      );
    }
  }
  for (
    let index = appliedRows.length;
    index < APPLICATION_SCHEMA_MIGRATIONS.length;
    index += 1
  ) {
    const migration = APPLICATION_SCHEMA_MIGRATIONS[index];
    storage.transactionSync(() => {
      sql.exec(migration.sql);
      sql.exec(
        `INSERT INTO _sql_schema_migrations
          (version, name, applied_at_ms)
         VALUES (?, ?, ?)`,
        migration.version,
        migration.name,
        Date.now(),
      );
    });
  }
}

export function getRoomApplicationSchemaVersion(sql: SqlStorageLike): number {
  const row = firstRow(
    sql
      .exec<{ version: number }>(
        "SELECT COALESCE(MAX(version), 0) AS version FROM _sql_schema_migrations",
      )
      .toArray(),
  );
  if (
    row === null ||
    !Number.isSafeInteger(row.version) ||
    row.version < 0
  ) {
    throw new Error(
      "Realtime application schema version is unavailable",
    );
  }
  return row.version;
}

export function bindRoomScope(
  sql: SqlStorageLike,
  workId: string,
  roomId: string,
): boolean {
  sql.exec(
    "UPDATE room_state SET work_id = ?, room_id = ? WHERE singleton = 1 AND work_id IS NULL AND room_id IS NULL",
    workId,
    roomId,
  );
  const row = firstRow(
    sql
      .exec<RoomStateRow>(
        "SELECT work_id, room_id FROM room_state WHERE singleton = 1",
      )
      .toArray(),
  );
  return (
    row !== null &&
    row.work_id === workId &&
    row.room_id === roomId
  );
}

export function getChannelSequenceState(
  sql: SqlStorageLike,
  channel: RealtimeWireChannel,
): RoomSequenceState {
  if (channel === "yjs-space") ensureSpaceChannelRow(sql);
  const row = firstRow(
    sql
      .exec<ChannelStateRow>(
        "SELECT channel, current_sequence, replay_floor_sequence FROM channel_state WHERE channel = ?",
        channel,
      )
      .toArray(),
  );
  if (
    row === null || row.channel !== channel ||
    !Number.isSafeInteger(row.current_sequence) ||
    !Number.isSafeInteger(row.replay_floor_sequence)
  ) {
    throw new Error("Realtime channel state is unavailable");
  }
  return {
    currentSequence: row.current_sequence,
    replayFloorSequence: row.replay_floor_sequence,
  };
}

export function getAllChannelSequenceStates(
  sql: SqlStorageLike,
  includeSpaceChannel = false,
): RealtimeChannelSequenceStates {
  return {
    presence: getChannelSequenceState(sql, "presence"),
    comments: getChannelSequenceState(sql, "comments"),
    "screen-signaling": getChannelSequenceState(sql, "screen-signaling"),
    ...(includeSpaceChannel
      ? { "yjs-space": getChannelSequenceState(sql, "yjs-space") }
      : {}),
  };
}

export function consumeRoomTicketNonce(
  sql: SqlStorageLike,
  nonce: string,
  expiresAtMs: number,
  nowMs: number,
): boolean {
  sql.exec(
    "DELETE FROM ticket_nonce WHERE expires_at_ms <= ?",
    nowMs,
  );
  const existing = firstRow(
    sql
      .exec<CountRow>(
        "SELECT COUNT(*) AS count FROM ticket_nonce WHERE nonce = ?",
        nonce,
      )
      .toArray(),
  );
  if (existing === null || existing.count !== 0) {
    return false;
  }
  sql.exec(
    "INSERT INTO ticket_nonce (nonce, expires_at_ms) VALUES (?, ?)",
    nonce,
    expiresAtMs,
  );
  return true;
}
