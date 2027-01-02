import {
  validatePayloadForChannel,
  type PresenceCursorPayload,
  type PresenceSnapshotEntry,
  type PresenceUpdatePayload,
} from "../protocol";
import {
  evaluateRateBudget,
  type RealtimeChannelRateLimit,
  type RealtimeRateBudgetState,
} from "../room-core";

import { appendSystemRoomEvent } from "./event-log-receipt-store";
import {
  firstRow,
  type ConnectionCleanupClaim,
  type CountRow,
  type RealtimeRateAdmission,
  type RegisterConnectionInput,
  type RegisteredConnection,
  type StoredRoomEvent,
} from "./room-store-contract";
import {
  endScreenShare,
  listOwnedScreenShares,
} from "./screen-session-repository";

import type {
  SqlStorageLike,
  TransactionalSqlStorageLike,
} from "../runtime-types";
import type {
  RealtimeWireChannel,
  RealtimeWirePayload,
  SpacePresenceUpdatePayload,
} from "../space-protocol";

interface ActorRow extends Record<string, unknown> {
  readonly actor_id: string;
}

interface PresenceRow extends Record<string, unknown> {
  readonly connection_id: string;
  readonly actor_id: string;
  readonly client_id: string;
  readonly update_json: string | null;
  readonly cursor_json: string | null;
}

interface RateBudgetRow extends Record<string, unknown> {
  readonly window_started_at_ms: number;
  readonly event_count: number;
  readonly byte_count: number;
}

interface ConnectionRegistryRow extends Record<string, unknown> {
  readonly connection_id: string;
  readonly actor_id: string;
  readonly client_id: string;
  readonly session_expires_at_ms: number;
}

interface ConnectionCleanupRow extends Record<string, unknown> {
  readonly actor_id: string;
  readonly client_id: string;
  readonly had_presence: number;
}

function parsePresencePayload<T extends RealtimeWirePayload>(
  source: string | null,
  kind: T["kind"],
): T | null {
  if (source === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source) as unknown;
  } catch {
    throw new Error("Realtime presence state JSON is invalid");
  }
  if (
    !validatePayloadForChannel("presence", parsed) ||
    parsed.kind !== kind
  ) {
    throw new Error("Realtime presence state payload is invalid");
  }
  return parsed as T;
}

export function registerRoomConnection(
  sql: SqlStorageLike,
  input: RegisterConnectionInput,
): boolean {
  const actors = sql
    .exec<ActorRow>(
      "SELECT DISTINCT actor_id FROM connection_registry WHERE client_id = ? AND session_expires_at_ms > ?",
      input.clientId,
      input.nowMs,
    )
    .toArray();
  if (
    actors.some((row) => row.actor_id !== input.actorId) ||
    actors.some((row) => typeof row.actor_id !== "string")
  ) {
    return false;
  }
  sql.exec(
    "INSERT INTO connection_registry (connection_id, actor_id, client_id, session_expires_at_ms) VALUES (?, ?, ?, ?)",
    input.connectionId,
    input.actorId,
    input.clientId,
    input.sessionExpiresAtMs,
  );
  return true;
}

export function listRoomRegisteredConnections(
  sql: SqlStorageLike,
): RegisteredConnection[] {
  return sql
    .exec<ConnectionRegistryRow>(
      `SELECT
         connection_id,
         actor_id,
         client_id,
         session_expires_at_ms
       FROM connection_registry
       ORDER BY connection_id ASC`,
    )
    .toArray()
    .map((row) => ({
      connectionId: row.connection_id,
      actorId: row.actor_id,
      clientId: row.client_id,
      sessionExpiresAtMs: row.session_expires_at_ms,
    }));
}

export function matchesRoomRegisteredConnection(
  sql: SqlStorageLike,
  connection: RegisteredConnection,
): boolean {
  const row = firstRow(
    sql
      .exec<ConnectionRegistryRow>(
        `SELECT
           connection_id,
           actor_id,
           client_id,
           session_expires_at_ms
         FROM connection_registry
         WHERE connection_id = ?`,
        connection.connectionId,
      )
      .toArray(),
  );
  return (
    row !== null &&
    row.actor_id === connection.actorId &&
    row.client_id === connection.clientId &&
    row.session_expires_at_ms ===
      connection.sessionExpiresAtMs
  );
}

export function countRoomClientConnections(
  sql: SqlStorageLike,
  actorId: string,
  clientId: string,
  nowMs: number,
): number {
  const row = firstRow(
    sql
      .exec<CountRow>(
        "SELECT COUNT(*) AS count FROM connection_registry WHERE actor_id = ? AND client_id = ? AND session_expires_at_ms > ?",
        actorId,
        clientId,
        nowMs,
      )
      .toArray(),
  );
  return row !== null && Number.isSafeInteger(row.count) ? row.count : 0;
}

export function cleanupRoomConnectionWithEvents(
  storage: TransactionalSqlStorageLike,
  connectionId: string,
  nowMs: number,
  eventExpiresAtMs: number,
  expectedIdentity?: {
    readonly actorId: string;
    readonly clientId: string;
  },
): StoredRoomEvent[] {
  const { sql } = storage;
  return storage.transactionSync(() => {
    const row = firstRow(
      sql
        .exec<ConnectionCleanupRow>(
          `SELECT
             c.actor_id,
             c.client_id,
             EXISTS(
               SELECT 1
               FROM presence_state p
               WHERE p.connection_id = c.connection_id
             ) AS had_presence
           FROM connection_registry c
           WHERE c.connection_id = ?`,
          connectionId,
        )
        .toArray(),
    );
    if (
      row === null ||
      (expectedIdentity !== undefined &&
        (row.actor_id !== expectedIdentity.actorId ||
          row.client_id !== expectedIdentity.clientId))
    ) {
      return [];
    }

    sql.exec(
      "DELETE FROM presence_state WHERE connection_id = ?",
      connectionId,
    );
    sql.exec(
      "DELETE FROM connection_registry WHERE connection_id = ?",
      connectionId,
    );

    const events: StoredRoomEvent[] = [];
    if (row.had_presence === 1) {
      events.push(
        appendSystemRoomEvent(sql, {
          idempotencyKey: crypto.randomUUID(),
          actorId: row.actor_id,
          clientId: row.client_id,
          connectionId,
          channel: "presence",
          serverAtMs: nowMs,
          eventExpiresAtMs,
          payload: { kind: "presence.leave" },
        }),
      );
    }

    if (
      countRoomClientConnections(
        sql,
        row.actor_id,
        row.client_id,
        nowMs,
      ) !== 0
    ) {
      return events;
    }
    for (const share of listOwnedScreenShares(
      sql,
      row.actor_id,
      row.client_id,
    )) {
      endScreenShare(sql, share.share_id, nowMs);
      events.push(
        appendSystemRoomEvent(sql, {
          idempotencyKey: crypto.randomUUID(),
          actorId: share.owner_actor_id,
          clientId: share.owner_client_id,
          connectionId: share.owner_connection_id,
          channel: "screen-signaling",
          serverAtMs: nowMs,
          eventExpiresAtMs,
          payload: {
            kind: "signal.stop",
            shareId: share.share_id,
          },
        }),
      );
    }
    return events;
  });
}

export function reconcileRoomRegisteredConnections(
  storage: TransactionalSqlStorageLike,
  liveConnectionIds: ReadonlySet<string>,
  nowMs: number,
  eventExpiresAtMs: number,
): StoredRoomEvent[] {
  const stored: StoredRoomEvent[] = [];
  for (const connection of listRoomRegisteredConnections(storage.sql)) {
    if (!liveConnectionIds.has(connection.connectionId)) {
      stored.push(
        ...cleanupRoomConnectionWithEvents(
          storage,
          connection.connectionId,
          nowMs,
          eventExpiresAtMs,
        ),
      );
    }
  }
  return stored;
}

export function unregisterRoomConnection(
  sql: SqlStorageLike,
  connectionId: string,
): ConnectionCleanupClaim | null {
  const row = firstRow(
    sql
      .exec<ConnectionCleanupRow>(
        `SELECT
           c.actor_id,
           c.client_id,
           EXISTS(
             SELECT 1
             FROM presence_state p
             WHERE p.connection_id = c.connection_id
           ) AS had_presence
         FROM connection_registry c
         WHERE c.connection_id = ?`,
        connectionId,
      )
      .toArray(),
  );
  if (row === null) {
    return null;
  }
  sql.exec(
    "DELETE FROM presence_state WHERE connection_id = ?",
    connectionId,
  );
  sql.exec(
    "DELETE FROM connection_registry WHERE connection_id = ?",
    connectionId,
  );
  return {
    actorId: row.actor_id,
    clientId: row.client_id,
    hadPresence: row.had_presence === 1,
  };
}

export function resolveRoomActiveClientActor(
  sql: SqlStorageLike,
  clientId: string,
  nowMs: number,
): string | null {
  const actors = sql
    .exec<ActorRow>(
      "SELECT DISTINCT actor_id FROM connection_registry WHERE client_id = ? AND session_expires_at_ms > ?",
      clientId,
      nowMs,
    )
    .toArray();
  if (actors.length === 0) {
    return null;
  }
  if (
    actors.length !== 1 ||
    typeof actors[0].actor_id !== "string"
  ) {
    throw new Error("Realtime client identity is ambiguous");
  }
  return actors[0].actor_id;
}

export function updateRoomPresence(
  sql: SqlStorageLike,
  connectionId: string,
  actorId: string,
  clientId: string,
  payload:
    | PresenceUpdatePayload
    | SpacePresenceUpdatePayload
    | PresenceCursorPayload,
  nowMs: number,
): void {
  if (payload.kind === "presence.update") {
    sql.exec(
      `INSERT INTO presence_state (connection_id, actor_id, client_id, update_json, cursor_json, updated_at_ms)
       VALUES (?, ?, ?, ?, NULL, ?)
       ON CONFLICT(connection_id) DO UPDATE SET
         actor_id = excluded.actor_id, client_id = excluded.client_id,
         update_json = excluded.update_json, updated_at_ms = excluded.updated_at_ms`,
      connectionId, actorId, clientId, JSON.stringify(payload), nowMs,
    );
    return;
  }
  const { points: _points, ...snapshotCursor } = payload;
  sql.exec(
    `INSERT INTO presence_state (connection_id, actor_id, client_id, update_json, cursor_json, updated_at_ms)
     VALUES (?, ?, ?, NULL, ?, ?)
     ON CONFLICT(connection_id) DO UPDATE SET
       actor_id = excluded.actor_id, client_id = excluded.client_id,
       cursor_json = excluded.cursor_json, updated_at_ms = excluded.updated_at_ms`,
    connectionId, actorId, clientId, JSON.stringify(snapshotCursor), nowMs,
  );
}

export function clearRoomPresence(
  sql: SqlStorageLike,
  connectionId: string,
): void {
  sql.exec(
    "DELETE FROM presence_state WHERE connection_id = ?",
    connectionId,
  );
}

export function countRoomClientPresence(
  sql: SqlStorageLike,
  actorId: string,
  clientId: string,
): number {
  const row = firstRow(
    sql
      .exec<CountRow>(
        "SELECT COUNT(*) AS count FROM presence_state WHERE actor_id = ? AND client_id = ?",
        actorId,
        clientId,
      )
      .toArray(),
  );
  return row !== null && Number.isSafeInteger(row.count) ? row.count : 0;
}

export function listRoomPresenceSnapshot(
  sql: SqlStorageLike,
  nowMs: number,
): PresenceSnapshotEntry[] {
  return sql
    .exec<PresenceRow>(
      `SELECT
         p.connection_id,
         p.actor_id,
         p.client_id,
         p.update_json,
         p.cursor_json
       FROM presence_state p
       INNER JOIN connection_registry c
         ON c.connection_id = p.connection_id
       WHERE c.session_expires_at_ms > ?
       ORDER BY p.connection_id ASC`,
      nowMs,
    )
    .toArray()
    .map((row) => ({
      connectionId: row.connection_id,
      actorId: row.actor_id,
      clientId: row.client_id,
      update: parsePresencePayload<PresenceUpdatePayload>(
        row.update_json,
        "presence.update",
      ),
      cursor: parsePresencePayload<PresenceCursorPayload>(
        row.cursor_json,
        "presence.cursor",
      ),
    }));
}

export function consumeRoomRateBudget(
  sql: SqlStorageLike,
  actorId: string,
  channel: RealtimeWireChannel,
  nowMs: number,
  frameBytes: number,
  windowMs: number,
  limit: RealtimeChannelRateLimit,
): RealtimeRateAdmission {
  const row = firstRow(
    sql
      .exec<RateBudgetRow>(
        "SELECT window_started_at_ms, event_count, byte_count FROM rate_budget WHERE actor_id = ? AND channel = ?",
        actorId,
        channel,
      )
      .toArray(),
  );
  const previous: RealtimeRateBudgetState | null =
    row === null
      ? null
      : {
          windowStartedAtMs: row.window_started_at_ms,
          eventCount: row.event_count,
          byteCount: row.byte_count,
        };
  const evaluated = evaluateRateBudget(
    previous,
    nowMs,
    frameBytes,
    windowMs,
    limit,
  );
  if (!evaluated.ok) {
    return { ok: false, retryAtMs: evaluated.retryAtMs };
  }
  sql.exec(
    `INSERT INTO rate_budget
      (actor_id, channel, window_started_at_ms, event_count, byte_count, expires_at_ms)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(actor_id, channel) DO UPDATE SET
       window_started_at_ms = excluded.window_started_at_ms,
       event_count = excluded.event_count,
       byte_count = excluded.byte_count,
       expires_at_ms = excluded.expires_at_ms`,
    actorId,
    channel,
    evaluated.state.windowStartedAtMs,
    evaluated.state.eventCount,
    evaluated.state.byteCount,
    evaluated.expiresAtMs,
  );
  return { ok: true, retryAtMs: evaluated.expiresAtMs };
}
