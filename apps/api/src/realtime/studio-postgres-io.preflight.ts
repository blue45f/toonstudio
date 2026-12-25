import { randomUUID } from "node:crypto";

import type {
  Notification,
  Pool,
  PoolClient,
  QueryConfig,
} from "pg";

export const STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE = "socket_io_attachments";
export const STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX = "toonspectrum:studio-live:v1";
export const STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL =
  "toonspectrum_studio_live_preflight_v1";
export const STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX = 2;
export const STUDIO_LIVE_POSTGRES_POOL_MIN_MAX = 2;
export const STUDIO_LIVE_POSTGRES_POOL_MAX_MAX = 10;
export const STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS = 5_000;

export interface StudioLivePostgresPreflightOptions {
  nonce?: string;
  timeoutMs?: number;
}

function releasePreflightClient(client: PoolClient, failure: unknown): unknown {
  const destroyReason =
    failure == null
      ? undefined
      : failure instanceof Error
        ? failure
        : new Error("Studio live PostgreSQL preflight failed with a non-Error value", {
            cause: failure,
          });
  try {
    client.release(destroyReason);
    return failure;
  } catch (error) {
    return mergePreflightCleanupFailure(
      failure,
      error,
      "Studio live PostgreSQL preflight and client release both failed"
    );
  }
}

function mergePreflightCleanupFailure(
  failure: unknown,
  cleanupFailure: unknown,
  message: string
): unknown {
  if (!failure) return cleanupFailure;
  return new AggregateError([failure, cleanupFailure], message, {
    cause: cleanupFailure,
  });
}

function preflightQueryTimeout(timeoutMs: number): number {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new Error("Studio live PostgreSQL preflight timeout must be between 1 and 30000 ms");
  }
  return timeoutMs;
}

type TimedQueryConfig = QueryConfig & { query_timeout: number };

// node-postgres supports per-query query_timeout at runtime, but @types/pg does not expose that
// field on QueryConfig yet (it exposes only the pool/client-level setting).
function timedPreflightQuery(
  text: string,
  timeoutMs: number,
  values?: unknown[]
): TimedQueryConfig {
  return {
    text,
    values: values as QueryConfig["values"],
    query_timeout: timeoutMs,
  };
}

async function verifyStudioLiveAttachmentRoundTrip(
  pool: Pool,
  nonce: string,
  timeoutMs: number
): Promise<void> {
  const client = await pool.connect();
  const expectedPayload = Buffer.from(`toonstudio-studio-live-preflight:${nonce}`, "utf8");
  let failure: unknown;
  let transactionOpen = false;
  try {
    await client.query(timedPreflightQuery("BEGIN", timeoutMs));
    transactionOpen = true;
    const inserted = await client.query<{ id: string }>(
      timedPreflightQuery(
        `INSERT INTO "${STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE}" ("payload") VALUES ($1) RETURNING "id"`,
        timeoutMs,
        [expectedPayload]
      )
    );
    const attachmentId = inserted.rows[0]?.id;
    if (!attachmentId) {
      throw new Error("Socket.IO attachment preflight INSERT did not return an id");
    }
    const selected = await client.query<{
      payload: Uint8Array;
      createdAt: Date | string | null;
      idType: string;
      createdAtType: string;
      payloadType: string;
    }>(
      timedPreflightQuery(
        `SELECT "payload", "created_at" AS "createdAt", pg_catalog.pg_typeof("id")::text AS "idType", pg_catalog.pg_typeof("created_at")::text AS "createdAtType", pg_catalog.pg_typeof("payload")::text AS "payloadType" FROM "${STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE}" WHERE "id" = $1`,
        timeoutMs,
        [attachmentId]
      )
    );
    const selectedAttachment = selected.rows[0];
    const actualPayload = selectedAttachment?.payload;
    if (
      !(actualPayload instanceof Uint8Array) ||
      !Buffer.from(actualPayload).equals(expectedPayload)
    ) {
      throw new Error("Socket.IO attachment preflight bytea roundtrip did not match");
    }
    if (
      selectedAttachment.createdAt == null ||
      !["bigint", "int8"].includes(selectedAttachment.idType) ||
      selectedAttachment.createdAtType !== "timestamp with time zone" ||
      selectedAttachment.payloadType !== "bytea"
    ) {
      throw new Error(
        "Socket.IO attachment preflight expected non-null created_at and int8/timestamptz/bytea columns"
      );
    }
    const deleted = await client.query(
      timedPreflightQuery(
        `DELETE FROM "${STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE}" WHERE "id" = $1`,
        timeoutMs,
        [attachmentId]
      )
    );
    if (deleted.rowCount !== 1) {
      throw new Error("Socket.IO attachment preflight DELETE did not remove its temporary row");
    }
  } catch (error) {
    failure = error;
  }
  if (transactionOpen) {
    try {
      // The temporary row is never committed, even though DELETE is executed to prove permission.
      await client.query(timedPreflightQuery("ROLLBACK", timeoutMs));
    } catch (error) {
      failure = mergePreflightCleanupFailure(
        failure,
        error,
        "Socket.IO attachment preflight and transaction cleanup both failed"
      );
    }
  }
  failure = releasePreflightClient(client, failure);
  if (failure) throw failure;
}

function waitForStudioLiveCrossSessionNotification(
  pool: Pool,
  listener: PoolClient,
  nonce: string,
  timeoutMs: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      listener.off("notification", receive);
      listener.off("error", failOnListenerError);
      listener.off("end", failOnListenerEnd);
      if (error) reject(error);
      else resolve();
    };
    const receive = (notification: Notification): void => {
      if (
        notification.channel === STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL &&
        notification.payload === nonce
      ) {
        finish();
      }
    };
    const failOnListenerError = (error: Error): void => {
      finish(error);
    };
    const failOnListenerEnd = (): void => {
      finish(new Error("PostgreSQL preflight listener ended before notification delivery"));
    };
    const timeout = setTimeout(() => {
      finish(
        new Error(
          `PostgreSQL cross-session notification was not received within ${timeoutMs} ms`
        )
      );
    }, timeoutMs);
    listener.on("notification", receive);
    listener.on("error", failOnListenerError);
    listener.on("end", failOnListenerEnd);

    // `listener` remains checked out, so Pool.query must publish through a different session.
    try {
      void pool
        .query(
          timedPreflightQuery("SELECT pg_catalog.pg_notify($1, $2)", timeoutMs, [
            STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL,
            nonce,
          ])
        )
        .catch(finish);
    } catch (error) {
      finish(error);
    }
  });
}

/**
 * Proves the real cross-session LISTEN/NOTIFY contract and the adapter role's attachment
 * INSERT/SELECT/DELETE + bytea contract. The attachment probe is rolled back, and LISTEN is always
 * removed before the checked-out listener is returned or destroyed.
 */
export async function preflightStudioLivePostgresPool(
  pool: Pool,
  options: StudioLivePostgresPreflightOptions = {}
): Promise<void> {
  const timeoutMs = preflightQueryTimeout(
    options.timeoutMs ?? STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS
  );
  const nonce = options.nonce ?? randomUUID();
  const listener = await pool.connect();
  let failure: unknown;
  let listening = false;
  try {
    const result = await listener.query<{
      attachmentTable: string | null;
      createdAtDefault: string | null;
      hasCreatedAtIndex: boolean;
      hasPrimaryKey: boolean;
    }>(
      timedPreflightQuery(
        `SELECT
          to_regclass($1)::text AS "attachmentTable",
          EXISTS (
            SELECT 1
            FROM pg_catalog.pg_constraint AS constraint_record
            WHERE constraint_record.conrelid = to_regclass($1)
              AND constraint_record.contype = 'p'
              AND cardinality(constraint_record.conkey) = 1
              AND (
                SELECT attribute.attname
                FROM pg_catalog.pg_attribute AS attribute
                WHERE attribute.attrelid = constraint_record.conrelid
                  AND attribute.attnum = constraint_record.conkey[1]
              ) = 'id'
          ) AS "hasPrimaryKey",
          EXISTS (
            SELECT 1
            FROM pg_catalog.pg_index AS index_record
            JOIN pg_catalog.pg_attribute AS attribute
              ON attribute.attrelid = index_record.indrelid
             AND attribute.attnum = ANY(index_record.indkey::smallint[])
            WHERE index_record.indrelid = to_regclass($1)
              AND index_record.indisvalid
              AND attribute.attname = 'created_at'
          ) AS "hasCreatedAtIndex",
          (
            SELECT pg_catalog.pg_get_expr(default_record.adbin, default_record.adrelid)
            FROM pg_catalog.pg_attribute AS attribute
            JOIN pg_catalog.pg_attrdef AS default_record
              ON default_record.adrelid = attribute.attrelid
             AND default_record.adnum = attribute.attnum
            WHERE attribute.attrelid = to_regclass($1)
              AND attribute.attname = 'created_at'
          ) AS "createdAtDefault"`,
        timeoutMs,
        [STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE]
      )
    );
    const catalog = result.rows[0];
    if (!catalog?.attachmentTable) {
      throw new Error(
        `${STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE} is missing; apply the database migrations first`
      );
    }
    const normalizedCreatedAtDefault = catalog.createdAtDefault
      ?.replaceAll(/\s+/gu, "")
      .toLowerCase();
    if (
      !catalog.hasPrimaryKey ||
      !catalog.hasCreatedAtIndex ||
      !["now()", "current_timestamp"].includes(normalizedCreatedAtDefault ?? "")
    ) {
      throw new Error(
        "Socket.IO attachment table must have an id primary key, a valid created_at index, and a current timestamp default"
      );
    }
    await listener.query(
      timedPreflightQuery(
        `LISTEN "${STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL}"`,
        timeoutMs
      )
    );
    listening = true;
    await waitForStudioLiveCrossSessionNotification(pool, listener, nonce, timeoutMs);
    await verifyStudioLiveAttachmentRoundTrip(pool, nonce, timeoutMs);
  } catch (error) {
    failure = error;
  }
  if (listening) {
    try {
      await listener.query(
        timedPreflightQuery(
          `UNLISTEN "${STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL}"`,
          timeoutMs
        )
      );
    } catch (error) {
      failure = mergePreflightCleanupFailure(
        failure,
        error,
        "Studio live PostgreSQL preflight and listener cleanup both failed"
      );
    }
  }
  failure = releasePreflightClient(listener, failure);
  if (failure) throw failure;
}
