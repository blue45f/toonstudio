import {
  REALTIME_CHANNELS,
  isServerEventMessage,
  utf8ByteLength,
} from "../protocol";
import { computeReplayPrefixCutoff } from "../room-core";
import {
  hasSpaceChannelRow,
  serializeRealtimeWireServerMessage,
} from "../room-space-control";

import { getChannelSequenceState } from "./room-schema-migrations";
import {
  RealtimeReceiptBudgetExceededError,
  firstRow,
  type AppendRoomEventInput,
  type AppendSystemRoomEventInput,
  type CountRow,
  type RealtimeReceiptBudget,
  type RealtimeReceiptUsage,
  type StoredRoomEvent,
  type TeardownAckReceipt,
} from "./room-store-contract";

import type { PublishReceiptFingerprints } from "../receipt-fingerprint";
import type { SqlStorageLike } from "../runtime-types";
import type {
  RealtimeWireChannel,
  ServerWireEventMessage,
} from "../space-protocol";

interface EventRow extends Record<string, unknown> {
  readonly channel: string;
  readonly sequence: number;
  readonly envelope_json: string;
  readonly target_actor_id: string | null;
  readonly target_client_id: string | null;
}

interface ReceiptRow extends EventRow {
  readonly actor_id: string;
  readonly client_id: string;
}

interface MaximumSequenceRow extends Record<string, unknown> {
  readonly maximum_sequence: number | null;
}

interface ReceiptUsageRow extends Record<string, unknown> {
  readonly receipt_count: number;
  readonly receipt_bytes: number;
}

interface TeardownAckRow extends Record<string, unknown> {
  readonly request_fingerprint: string;
  readonly sequence: number;
  readonly predecessor_token: string;
}

interface PreparedRoomEvent {
  readonly nextSequence: number;
  readonly envelopeJson: string;
  readonly receiptBytes: number;
  readonly stored: StoredRoomEvent;
}

function parseEventRow(row: EventRow): StoredRoomEvent {
  if (
    !Number.isSafeInteger(row.sequence) ||
    typeof row.envelope_json !== "string"
  ) {
    throw new Error("Realtime event log row is invalid");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.envelope_json) as unknown;
  } catch {
    throw new Error("Realtime event log JSON is invalid");
  }
  if (
    !isServerEventMessage(parsed) ||
    parsed.sequence !== row.sequence ||
    parsed.channel !== row.channel
  ) {
    throw new Error("Realtime event log envelope is invalid");
  }
  return {
    event: parsed,
    targetActorId: row.target_actor_id,
    targetClientId: row.target_client_id,
  };
}

function receiptStorageBytes(
  input: AppendSystemRoomEventInput,
  envelopeJson: string,
): number {
  const textBytes = [
    input.idempotencyKey,
    input.actorId,
    input.clientId,
    input.channel,
    envelopeJson,
  ].reduce((total, value) => total + utf8ByteLength(value), 0);
  // Include the maximum two target identifiers plus a conservative allowance
  // for SQLite row/index metadata and integer columns. That keeps pre-admission
  // independent of signaling authorization side effects.
  return textBytes + 512;
}

function findReceiptInTable(
  sql: SqlStorageLike,
  table:
    | "idempotency_receipt"
    | "teardown_idempotency_receipt",
  idempotencyKey: string,
): StoredRoomEvent | null {
  const row = firstRow(
    sql
      .exec<ReceiptRow>(
        `SELECT
           channel,
           sequence,
           envelope_json,
           target_actor_id,
           target_client_id,
           actor_id,
           client_id
         FROM ${table}
         WHERE idempotency_key = ?`,
        idempotencyKey,
      )
      .toArray(),
  );
  if (row === null) {
    return null;
  }
  const stored = parseEventRow(row);
  if (
    stored.event.actorId !== row.actor_id ||
    stored.event.clientId !== row.client_id
  ) {
    throw new Error("Realtime idempotency receipt is invalid");
  }
  return stored;
}

function readReceiptUsage(
  sql: SqlStorageLike,
  table: "receipt_usage",
): RealtimeReceiptUsage {
  const row = firstRow(
    sql
      .exec<ReceiptUsageRow>(
        `SELECT receipt_count, receipt_bytes FROM ${table} WHERE singleton = 1`,
      )
      .toArray(),
  );
  if (
    row === null ||
    !Number.isSafeInteger(row.receipt_count) ||
    row.receipt_count < 0 ||
    !Number.isSafeInteger(row.receipt_bytes) ||
    row.receipt_bytes < 0
  ) {
    throw new Error("Realtime idempotency receipt usage is invalid");
  }
  return {
    count: row.receipt_count,
    bytes: row.receipt_bytes,
  };
}

function prepareRoomEvent(
  sql: SqlStorageLike,
  input: AppendSystemRoomEventInput,
): PreparedRoomEvent {
  const state = getChannelSequenceState(sql, input.channel);
  const nextSequence = state.currentSequence + 1;
  if (!Number.isSafeInteger(nextSequence)) {
    throw new Error("Realtime channel sequence is exhausted");
  }
  const event: ServerWireEventMessage = {
    version: "toonstudio.realtime.v1",
    type: "event",
    sequence: nextSequence,
    idempotencyKey: input.idempotencyKey,
    actorId: input.actorId,
    clientId: input.clientId,
    connectionId: input.connectionId,
    channel: input.channel,
    serverAtMs: input.serverAtMs,
    payload: input.payload,
  };
  const envelopeJson = serializeRealtimeWireServerMessage(event);
  const targetActorId = input.targetActorId ?? null;
  const targetClientId = input.targetClientId ?? null;
  return {
    nextSequence,
    envelopeJson,
    receiptBytes: receiptStorageBytes(input, envelopeJson),
    stored: { event, targetActorId, targetClientId },
  };
}

function insertEventLogRow(
  sql: SqlStorageLike,
  input: AppendSystemRoomEventInput,
  prepared: PreparedRoomEvent,
): void {
  sql.exec(
    `INSERT INTO event_log
      (channel, sequence, expires_at_ms, envelope_json, target_actor_id, target_client_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    input.channel,
    prepared.nextSequence,
    input.eventExpiresAtMs,
    prepared.envelopeJson,
    prepared.stored.targetActorId,
    prepared.stored.targetClientId,
  );
}

function advanceChannelSequence(
  sql: SqlStorageLike,
  channel: RealtimeWireChannel,
  nextSequence: number,
): void {
  sql.exec(
    "UPDATE channel_state SET current_sequence = ? WHERE channel = ?",
    nextSequence,
    channel,
  );
}

function synchronizeReceiptLaneUsage(
  sql: SqlStorageLike,
  receiptTable:
    | "idempotency_receipt"
    | "teardown_idempotency_receipt",
  usageTable: "receipt_usage" | "teardown_receipt_usage",
): void {
  const usage = firstRow(
    sql
      .exec<ReceiptUsageRow>(
        `SELECT
           COUNT(*) AS receipt_count,
           COALESCE(SUM(storage_bytes), 0) AS receipt_bytes
         FROM ${receiptTable}`,
      )
      .toArray(),
  );
  if (usage === null) {
    throw new Error("Realtime idempotency receipt usage is unavailable");
  }
  sql.exec(
    `UPDATE ${usageTable}
     SET receipt_count = ?, receipt_bytes = ?
     WHERE singleton = 1`,
    usage.receipt_count,
    usage.receipt_bytes,
  );
}

export function findEventReceipt(
  sql: SqlStorageLike,
  idempotencyKey: string,
): StoredRoomEvent | null {
  return (
    findReceiptInTable(sql, "idempotency_receipt", idempotencyKey) ??
    findReceiptInTable(sql, "teardown_idempotency_receipt", idempotencyKey)
  );
}

export function findTeardownAckReceipt(
  sql: SqlStorageLike,
  idempotencyFingerprint: string,
): TeardownAckReceipt | null {
  const row = firstRow(
    sql
      .exec<TeardownAckRow>(
        `SELECT
           request_fingerprint,
           sequence,
           predecessor_token
         FROM teardown_ack_tombstone
         WHERE idempotency_fingerprint = ?`,
        idempotencyFingerprint,
      )
      .toArray(),
  );
  if (row === null) {
    return null;
  }
  if (
    typeof row.request_fingerprint !== "string" ||
    !Number.isSafeInteger(row.sequence) ||
    row.sequence <= 0 ||
    typeof row.predecessor_token !== "string"
  ) {
    throw new Error("Realtime teardown ACK tombstone is invalid");
  }
  return {
    requestFingerprint: row.request_fingerprint,
    sequence: row.sequence,
    predecessorToken: row.predecessor_token,
  };
}

export function getEventReceiptUsage(
  sql: SqlStorageLike,
): RealtimeReceiptUsage {
  return readReceiptUsage(sql, "receipt_usage");
}

export function canAppendEventReceipt(
  sql: SqlStorageLike,
  input: AppendRoomEventInput,
  budget: RealtimeReceiptBudget,
): boolean {
  const prepared = prepareRoomEvent(sql, input);
  const usage = getEventReceiptUsage(sql);
  return (
    usage.count + 1 <= budget.maximumCount &&
    usage.bytes + prepared.receiptBytes <= budget.maximumBytes
  );
}

export function appendRoomEvent(
  sql: SqlStorageLike,
  input: AppendRoomEventInput,
  budget: RealtimeReceiptBudget,
): StoredRoomEvent {
  const prepared = prepareRoomEvent(sql, input);
  const usage = getEventReceiptUsage(sql);
  if (
    usage.count + 1 > budget.maximumCount ||
    usage.bytes + prepared.receiptBytes > budget.maximumBytes
  ) {
    throw new RealtimeReceiptBudgetExceededError();
  }

  // Consecutive synchronous SQLite writes are coalesced atomically by a
  // SQLite-backed Durable Object. Do not insert an await between admission
  // and these writes.
  insertEventLogRow(sql, input, prepared);
  sql.exec(
    `INSERT INTO idempotency_receipt
      (idempotency_key, actor_id, client_id, channel, sequence, envelope_json,
       target_actor_id, target_client_id, storage_bytes, expires_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.idempotencyKey,
    input.actorId,
    input.clientId,
    input.channel,
    prepared.nextSequence,
    prepared.envelopeJson,
    prepared.stored.targetActorId,
    prepared.stored.targetClientId,
    prepared.receiptBytes,
    input.receiptExpiresAtMs,
  );
  sql.exec(
    `UPDATE receipt_usage
     SET receipt_count = receipt_count + 1,
         receipt_bytes = receipt_bytes + ?
     WHERE singleton = 1`,
    prepared.receiptBytes,
  );
  advanceChannelSequence(sql, input.channel, prepared.nextSequence);
  return prepared.stored;
}

export function appendSystemRoomEvent(
  sql: SqlStorageLike,
  input: AppendSystemRoomEventInput,
): StoredRoomEvent {
  const prepared = prepareRoomEvent(sql, input);
  insertEventLogRow(sql, input, prepared);
  advanceChannelSequence(sql, input.channel, prepared.nextSequence);
  return prepared.stored;
}

export function appendTeardownRoomEvent(
  sql: SqlStorageLike,
  input: AppendRoomEventInput,
  fingerprints: PublishReceiptFingerprints,
  predecessorToken: string | undefined,
): StoredRoomEvent {
  if (predecessorToken === undefined) {
    throw new Error(
      "Realtime teardown predecessor token is unavailable",
    );
  }
  const prepared = prepareRoomEvent(sql, input);
  insertEventLogRow(sql, input, prepared);
  sql.exec(
    `INSERT INTO teardown_ack_tombstone
      (idempotency_fingerprint, request_fingerprint,
       predecessor_token, sequence, expires_at_ms)
     VALUES (?, ?, ?, ?, ?)`,
    fingerprints.idempotencyFingerprint,
    fingerprints.requestFingerprint,
    predecessorToken,
    prepared.nextSequence,
    input.receiptExpiresAtMs,
  );
  advanceChannelSequence(sql, input.channel, prepared.nextSequence);
  return prepared.stored;
}

export function readRoomEventsAfter(
  sql: SqlStorageLike,
  channel: RealtimeWireChannel,
  afterSequence: number,
  limit: number,
): StoredRoomEvent[] {
  return sql
    .exec<EventRow>(
      `SELECT
         channel,
         sequence,
         envelope_json,
         target_actor_id,
         target_client_id
       FROM event_log
       WHERE channel = ? AND sequence > ?
       ORDER BY sequence ASC
       LIMIT ?`,
      channel,
      afterSequence,
      limit,
    )
    .toArray()
    .map(parseEventRow);
}

export function synchronizeReceiptUsage(sql: SqlStorageLike): void {
  synchronizeReceiptLaneUsage(
    sql,
    "idempotency_receipt",
    "receipt_usage",
  );
}

export function synchronizeTeardownReceiptUsage(sql: SqlStorageLike): void {
  synchronizeReceiptLaneUsage(
    sql,
    "teardown_idempotency_receipt",
    "teardown_receipt_usage",
  );
}

export function pruneRoomStore(
  sql: SqlStorageLike,
  nowMs: number,
  maximumReplayEvents: number,
): void {
  const channels: readonly RealtimeWireChannel[] = hasSpaceChannelRow(sql)
    ? [...REALTIME_CHANNELS, "yjs-space"]
    : REALTIME_CHANNELS;
  for (const channel of channels) {
    const state = getChannelSequenceState(sql, channel);
    const expired = firstRow(
      sql
        .exec<MaximumSequenceRow>(
          "SELECT MAX(sequence) AS maximum_sequence FROM event_log WHERE channel = ? AND expires_at_ms <= ?",
          channel,
          nowMs,
        )
        .toArray(),
    );
    const expiredCutoff =
      expired !== null && typeof expired.maximum_sequence === "number"
        ? expired.maximum_sequence
        : 0;
    const cutoff = computeReplayPrefixCutoff(
      state.currentSequence,
      maximumReplayEvents,
      expiredCutoff,
    );
    if (cutoff > 0) {
      sql.exec(
        "DELETE FROM event_log WHERE channel = ? AND sequence <= ?",
        channel,
        cutoff,
      );
      sql.exec(
        "UPDATE channel_state SET replay_floor_sequence = MAX(replay_floor_sequence, ?) WHERE channel = ?",
        cutoff + 1,
        channel,
      );
    }
  }
  sql.exec(
    "DELETE FROM ticket_nonce WHERE expires_at_ms <= ?",
    nowMs,
  );
  sql.exec(
    "DELETE FROM idempotency_receipt WHERE expires_at_ms <= ?",
    nowMs,
  );
  sql.exec(
    "DELETE FROM teardown_idempotency_receipt WHERE expires_at_ms <= ?",
    nowMs,
  );
  sql.exec(
    "DELETE FROM teardown_ack_tombstone WHERE expires_at_ms <= ?",
    nowMs,
  );
  synchronizeReceiptUsage(sql);
  synchronizeTeardownReceiptUsage(sql);
  sql.exec(
    "DELETE FROM rate_budget WHERE expires_at_ms <= ?",
    nowMs,
  );
  sql.exec(
    "DELETE FROM presence_state WHERE connection_id NOT IN (SELECT connection_id FROM connection_registry)",
  );
  sql.exec(
    `DELETE FROM screen_peer
     WHERE expires_at_ms <= ?
        OR session_id NOT IN (
          SELECT share_id FROM screen_share WHERE active = 1
        )`,
    nowMs,
  );
  sql.exec(
    `DELETE FROM screen_session_member
     WHERE expires_at_ms <= ?
        OR share_id NOT IN (
          SELECT share_id FROM screen_share WHERE active = 1
        )`,
    nowMs,
  );
  sql.exec("DELETE FROM screen_share WHERE active <> 1");
}

export function hasRoomExpiringRows(sql: SqlStorageLike): boolean {
  // This method only needs a boolean. COUNT(*) scans every matching row and
  // turns a cleanup-scheduling probe into billable Durable Objects read
  // amplification as replay/receipt tables grow. EXISTS can stop at the
  // first row in each table while preserving the exact scheduling contract.
  const row = firstRow(
    sql
      .exec<CountRow>(
        `SELECT CASE WHEN
           EXISTS(SELECT 1 FROM event_log LIMIT 1) OR
           EXISTS(SELECT 1 FROM idempotency_receipt LIMIT 1) OR
           EXISTS(SELECT 1 FROM teardown_idempotency_receipt LIMIT 1) OR
           EXISTS(SELECT 1 FROM teardown_ack_tombstone LIMIT 1) OR
           EXISTS(SELECT 1 FROM ticket_nonce LIMIT 1) OR
           EXISTS(SELECT 1 FROM connection_registry LIMIT 1) OR
           EXISTS(SELECT 1 FROM rate_budget LIMIT 1) OR
           EXISTS(SELECT 1 FROM screen_share LIMIT 1) OR
           EXISTS(SELECT 1 FROM screen_session_member LIMIT 1) OR
           EXISTS(SELECT 1 FROM screen_peer LIMIT 1)
         THEN 1 ELSE 0 END AS count`,
      )
      .toArray(),
  );
  return row !== null && row.count > 0;
}
