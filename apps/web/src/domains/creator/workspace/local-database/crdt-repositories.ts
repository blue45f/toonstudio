import {
  StudioCrdtOutboxSqlCapacityError,
  StudioCrdtRecoverySqlCapacityError,
  type StudioCrdtOutboxSqlCandidate,
  type StudioCrdtOutboxSqlEnqueueResult,
  type StudioCrdtOutboxSqlInsertRecord,
  type StudioCrdtOutboxSqlLimits,
  type StudioCrdtOutboxSqlRetryMetadata,
  type StudioCrdtRecoverySqlCandidate,
  type StudioCrdtRecoverySqlLimits,
  type StudioCrdtRecoverySqlRecord,
} from "./contracts";
import { expectNumber, type StudioSqliteExecutionPort } from "./row-codec";

const CRDT_OUTBOX_COLUMNS = `entry.scope, entry.work_id, entry.update_id,
  entry.client_sequence, entry.request_payload, entry.payload_bytes, entry.created_at,
  entry.updated_at, entry.attempt_count, entry.last_attempt_at, entry.next_retry_at,
  entry.last_error_code, entry.last_error_message`;
const CRDT_OUTBOX_LIST_SQL = `SELECT ${CRDT_OUTBOX_COLUMNS}, acknowledgement.acknowledged_at
  FROM crdt_outbox_v12_entries AS entry
  LEFT JOIN crdt_outbox_v12_acknowledgements AS acknowledgement
    ON acknowledgement.scope = entry.scope
      AND acknowledgement.work_id = entry.work_id
      AND acknowledgement.update_id = entry.update_id
  WHERE entry.scope = ? AND entry.work_id = ?
  ORDER BY entry.client_sequence ASC, entry.created_at ASC, entry.update_id ASC`;
const CRDT_OUTBOX_GET_SQL = `SELECT ${CRDT_OUTBOX_COLUMNS}
  FROM crdt_outbox_v12_entries AS entry
  WHERE entry.scope = ? AND entry.work_id = ? AND entry.update_id = ?`;
const CRDT_OUTBOX_ACK_GET_SQL = `SELECT acknowledged_at
  FROM crdt_outbox_v12_acknowledgements
  WHERE scope = ? AND work_id = ? AND update_id = ?`;
const CRDT_OUTBOX_USAGE_SQL = `SELECT COUNT(*), COALESCE(SUM(payload_bytes), 0)
  FROM crdt_outbox_v12_entries
  WHERE scope = ? AND work_id = ?`;
const CRDT_OUTBOX_INSERT_SQL = `INSERT INTO crdt_outbox_v12_entries
  (scope, work_id, update_id, client_sequence, request_payload, payload_bytes,
    created_at, updated_at, attempt_count, last_attempt_at, next_retry_at,
    last_error_code, last_error_message)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, NULL)`;
const CRDT_OUTBOX_ACK_SQL = `INSERT INTO crdt_outbox_v12_acknowledgements
  (scope, work_id, update_id, acknowledged_at) VALUES (?, ?, ?, ?)
  ON CONFLICT (scope, work_id, update_id) DO UPDATE SET
    acknowledged_at = MIN(acknowledged_at, excluded.acknowledged_at)`;
const CRDT_OUTBOX_DELETE_SQL = `DELETE FROM crdt_outbox_v12_entries
  WHERE scope = ? AND work_id = ? AND update_id = ?`;
const CRDT_OUTBOX_RETRY_SQL = `UPDATE crdt_outbox_v12_entries SET
    attempt_count = ?, last_attempt_at = ?, next_retry_at = ?,
    last_error_code = ?, last_error_message = ?, updated_at = ?
  WHERE scope = ? AND work_id = ? AND update_id = ?
    AND attempt_count <= ?
    AND NOT EXISTS (
      SELECT 1 FROM crdt_outbox_v12_acknowledgements AS acknowledgement
      WHERE acknowledgement.scope = crdt_outbox_v12_entries.scope
        AND acknowledgement.work_id = crdt_outbox_v12_entries.work_id
        AND acknowledgement.update_id = crdt_outbox_v12_entries.update_id
    )`;

const CRDT_RECOVERY_COLUMNS =
  "scope, work_id, row_key, row_kind, payload, payload_bytes, updated_at";
const CRDT_RECOVERY_LIST_SQL = `SELECT ${CRDT_RECOVERY_COLUMNS}
  FROM crdt_recovery_v12_rows
  WHERE scope = ? AND work_id = ?
  ORDER BY row_key ASC`;
const CRDT_RECOVERY_GET_SQL = `SELECT ${CRDT_RECOVERY_COLUMNS}
  FROM crdt_recovery_v12_rows
  WHERE scope = ? AND work_id = ? AND row_key = ?`;
const CRDT_RECOVERY_USAGE_SQL = `SELECT COUNT(*), COALESCE(SUM(payload_bytes), 0)
  FROM crdt_recovery_v12_rows
  WHERE scope = ? AND work_id = ?`;
const CRDT_RECOVERY_PUT_SQL = `INSERT INTO crdt_recovery_v12_rows
  (scope, work_id, row_key, row_kind, payload, payload_bytes, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (scope, work_id, row_key) DO UPDATE SET
    row_kind = excluded.row_kind,
    payload = excluded.payload,
    payload_bytes = excluded.payload_bytes,
    updated_at = excluded.updated_at`;

function rowToCrdtOutboxCandidate(
  row: readonly unknown[],
): StudioCrdtOutboxSqlCandidate {
  return {
    scope: row[0],
    workId: row[1],
    updateId: row[2],
    clientSequence: row[3],
    requestPayload: row[4],
    payloadBytes: row[5],
    createdAt: row[6],
    updatedAt: row[7],
    attemptCount: row[8],
    lastAttemptAt: row[9],
    nextRetryAt: row[10],
    lastErrorCode: row[11],
    lastErrorMessage: row[12],
    acknowledgedAt: row[13],
  };
}

function rowToCrdtRecoveryCandidate(
  row: readonly unknown[],
): StudioCrdtRecoverySqlCandidate {
  return {
    scope: row[0],
    workId: row[1],
    rowKey: row[2],
    rowKind: row[3],
    payload: row[4],
    payloadBytes: row[5],
    updatedAt: row[6],
  };
}

export function listCrdtOutboxCandidates(
  sql: StudioSqliteExecutionPort,
  scope: string,
  workId: string,
): StudioCrdtOutboxSqlCandidate[] {
  return sql.selectRows(CRDT_OUTBOX_LIST_SQL, [scope, workId], 14).map(
    rowToCrdtOutboxCandidate,
  );
}

export function enqueueCrdtOutboxRecord(
  sql: StudioSqliteExecutionPort,
  record: StudioCrdtOutboxSqlInsertRecord,
  limits: StudioCrdtOutboxSqlLimits,
): StudioCrdtOutboxSqlEnqueueResult {
  if (!Number.isSafeInteger(limits.maxEntries) || limits.maxEntries <= 0) {
    throw new Error("studio CRDT outbox maxEntries must be a positive safe integer");
  }
  if (!Number.isSafeInteger(limits.maxBytes) || limits.maxBytes <= 0) {
    throw new Error("studio CRDT outbox maxBytes must be a positive safe integer");
  }
  let result: StudioCrdtOutboxSqlEnqueueResult = "inserted";
  sql.transaction(() => {
    const key = [record.scope, record.workId, record.updateId] as const;
    const acknowledgement = sql.selectRows(CRDT_OUTBOX_ACK_GET_SQL, key, 1)[0];
    if (acknowledgement !== undefined) {
      const acknowledgedAt = expectNumber(
        acknowledgement[0],
        "crdt acknowledgement acknowledged_at",
      );
      if (!Number.isSafeInteger(acknowledgedAt) || acknowledgedAt < 0) {
        throw new Error("studio CRDT outbox acknowledgement timestamp is invalid");
      }
      result = "acknowledged";
      return;
    }
    const existing = sql.selectRows(CRDT_OUTBOX_GET_SQL, key, 13)[0];
    if (existing !== undefined) {
      const existingRecord = rowToCrdtOutboxCandidate(existing);
      if (
        existingRecord.scope !== record.scope ||
        existingRecord.workId !== record.workId ||
        existingRecord.updateId !== record.updateId ||
        existingRecord.clientSequence !== record.clientSequence ||
        existingRecord.requestPayload !== record.requestPayload ||
        existingRecord.payloadBytes !== record.payloadBytes
      ) {
        throw new Error(
          "studio CRDT outbox update id conflicts with a different durable payload",
        );
      }
      result = "already-present";
      return;
    }
    const usage = sql.selectRows(
      CRDT_OUTBOX_USAGE_SQL,
      [record.scope, record.workId],
      2,
    )[0];
    const entryCount = expectNumber(usage?.[0], "COUNT(*)") + 1;
    const totalBytes = expectNumber(usage?.[1], "SUM(payload_bytes)") + record.payloadBytes;
    if (entryCount > limits.maxEntries || totalBytes > limits.maxBytes) {
      throw new StudioCrdtOutboxSqlCapacityError(entryCount, totalBytes);
    }
    sql.run(CRDT_OUTBOX_INSERT_SQL, [
      record.scope,
      record.workId,
      record.updateId,
      record.clientSequence,
      record.requestPayload,
      record.payloadBytes,
      record.createdAt,
      sql.now(),
    ]);
  });
  return result;
}

export function acknowledgeCrdtOutboxRecord(
  sql: StudioSqliteExecutionPort,
  scope: string,
  workId: string,
  updateId: string,
  acknowledgedAt: number,
): boolean {
  let removed = false;
  sql.transaction(() => {
    sql.run(CRDT_OUTBOX_ACK_SQL, [scope, workId, updateId, acknowledgedAt]);
    sql.run(CRDT_OUTBOX_DELETE_SQL, [scope, workId, updateId]);
    removed = sql.changes() > 0;
  });
  return removed;
}

export function recordCrdtOutboxRetry(
  sql: StudioSqliteExecutionPort,
  scope: string,
  workId: string,
  updateId: string,
  metadata: StudioCrdtOutboxSqlRetryMetadata,
): boolean {
  sql.transaction(() => {
    sql.run(CRDT_OUTBOX_RETRY_SQL, [
      metadata.attemptCount,
      metadata.attemptedAt,
      metadata.nextRetryAt,
      metadata.errorCode,
      metadata.errorMessage,
      sql.now(),
      scope,
      workId,
      updateId,
      metadata.attemptCount,
    ]);
  });
  return sql.changes() > 0;
}

export function listCrdtRecoveryCandidates(
  sql: StudioSqliteExecutionPort,
  scope: string,
  workId: string,
): StudioCrdtRecoverySqlCandidate[] {
  return sql.selectRows(CRDT_RECOVERY_LIST_SQL, [scope, workId], 7).map(
    rowToCrdtRecoveryCandidate,
  );
}

export function getCrdtRecoveryCandidate(
  sql: StudioSqliteExecutionPort,
  scope: string,
  workId: string,
  rowKey: string,
): StudioCrdtRecoverySqlCandidate | null {
  const row = sql.selectRows(
    CRDT_RECOVERY_GET_SQL,
    [scope, workId, rowKey],
    7,
  )[0];
  return row === undefined ? null : rowToCrdtRecoveryCandidate(row);
}

export function putCrdtRecoveryRecord(
  sql: StudioSqliteExecutionPort,
  record: StudioCrdtRecoverySqlRecord,
  limits: StudioCrdtRecoverySqlLimits,
): void {
  if (!Number.isSafeInteger(limits.maxRows) || limits.maxRows <= 0) {
    throw new Error("studio CRDT recovery maxRows must be a positive safe integer");
  }
  if (!Number.isSafeInteger(limits.maxBytes) || limits.maxBytes <= 0) {
    throw new Error("studio CRDT recovery maxBytes must be a positive safe integer");
  }
  if (!Number.isSafeInteger(limits.maxRowBytes) || limits.maxRowBytes <= 0) {
    throw new Error("studio CRDT recovery maxRowBytes must be a positive safe integer");
  }
  if (!Number.isSafeInteger(record.payloadBytes) || record.payloadBytes <= 0) {
    throw new Error("studio CRDT recovery payloadBytes must be a positive safe integer");
  }
  if (record.payloadBytes > limits.maxRowBytes) {
    throw new StudioCrdtRecoverySqlCapacityError(1, record.payloadBytes);
  }

  sql.transaction(() => {
    const key = [record.scope, record.workId, record.rowKey] as const;
    const existing = sql.selectRows(CRDT_RECOVERY_GET_SQL, key, 7)[0];
    if (existing !== undefined && existing[3] !== record.rowKind) {
      throw new Error("studio CRDT recovery row key conflicts with a different row kind");
    }
    const usage = sql.selectRows(
      CRDT_RECOVERY_USAGE_SQL,
      [record.scope, record.workId],
      2,
    )[0];
    const existingBytes = existing === undefined
      ? 0
      : expectNumber(existing[5], "crdt recovery payload_bytes");
    const rowCount = expectNumber(usage?.[0], "COUNT(*)") +
      (existing === undefined ? 1 : 0);
    const totalBytes = expectNumber(usage?.[1], "SUM(payload_bytes)") -
      existingBytes + record.payloadBytes;
    if (rowCount > limits.maxRows || totalBytes > limits.maxBytes) {
      throw new StudioCrdtRecoverySqlCapacityError(rowCount, totalBytes);
    }
    sql.run(CRDT_RECOVERY_PUT_SQL, [
      record.scope,
      record.workId,
      record.rowKey,
      record.rowKind,
      record.payload,
      record.payloadBytes,
      sql.now(),
    ]);
  });
}
