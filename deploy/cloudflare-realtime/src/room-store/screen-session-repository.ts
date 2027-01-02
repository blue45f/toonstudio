import {
  firstRow,
  type EndedScreenShare,
} from "./room-store-contract";

import type { SqlStorageLike } from "../runtime-types";

interface TeardownPredecessorRow extends Record<string, unknown> {
  readonly predecessor_token: string;
}

export interface ScreenShareRow extends Record<string, unknown> {
  readonly share_id: string;
  readonly owner_actor_id: string;
  readonly owner_client_id: string;
  readonly owner_connection_id: string;
  readonly active: number;
  readonly expires_at_ms: number;
}

export interface ScreenMemberRow extends Record<string, unknown> {
  readonly session_id: string;
  readonly share_id: string;
  readonly actor_id: string;
  readonly client_id: string;
  readonly role: string;
  readonly status: string;
  readonly expires_at_ms: number;
}

export interface ScreenPeerRow extends Record<string, unknown> {
  readonly session_id: string;
  readonly peer_connection_id: string;
  readonly owner_actor_id: string;
  readonly owner_client_id: string;
  readonly viewer_actor_id: string;
  readonly viewer_client_id: string;
  readonly expires_at_ms: number;
}

function createTeardownPredecessorToken(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

export function isApprovedScreenMember(
  row: ScreenMemberRow | null,
): row is ScreenMemberRow {
  return row !== null && row.status === "approved";
}

export function rotateShareTeardownPredecessor(
  sql: SqlStorageLike,
  shareId: string,
): void {
  sql.exec(
    `INSERT INTO screen_share_teardown_predecessor
      (share_id, predecessor_token)
     VALUES (?, ?)
     ON CONFLICT(share_id) DO UPDATE SET
       predecessor_token = excluded.predecessor_token`,
    shareId,
    createTeardownPredecessorToken(),
  );
}

export function findShareTeardownPredecessor(
  sql: SqlStorageLike,
  shareId: string,
): string | null {
  const row = firstRow(
    sql
      .exec<TeardownPredecessorRow>(
        `SELECT predecessor_token
         FROM screen_share_teardown_predecessor
         WHERE share_id = ?`,
        shareId,
      )
      .toArray(),
  );
  return row === null ? null : row.predecessor_token;
}

export function rotateMemberTeardownPredecessor(
  sql: SqlStorageLike,
  sessionId: string,
  actorId: string,
  clientId: string,
): void {
  sql.exec(
    `INSERT INTO screen_member_teardown_predecessor
      (session_id, actor_id, client_id, predecessor_token)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(session_id, actor_id, client_id) DO UPDATE SET
       predecessor_token = excluded.predecessor_token`,
    sessionId,
    actorId,
    clientId,
    createTeardownPredecessorToken(),
  );
}

export function findMemberTeardownPredecessor(
  sql: SqlStorageLike,
  sessionId: string,
  actorId: string,
  clientId: string,
): string | null {
  const row = firstRow(
    sql
      .exec<TeardownPredecessorRow>(
        `SELECT predecessor_token
         FROM screen_member_teardown_predecessor
         WHERE session_id = ?
           AND actor_id = ?
           AND client_id = ?`,
        sessionId,
        actorId,
        clientId,
      )
      .toArray(),
  );
  return row === null ? null : row.predecessor_token;
}

export function listOwnedScreenShares(
  sql: SqlStorageLike,
  actorId: string,
  clientId: string,
): ScreenShareRow[] {
  return sql
    .exec<ScreenShareRow>(
      `SELECT
         share_id,
         owner_actor_id,
         owner_client_id,
         owner_connection_id,
         active,
         expires_at_ms
       FROM screen_share
       WHERE owner_actor_id = ?
         AND owner_client_id = ?
         AND active = 1
       ORDER BY share_id ASC`,
      actorId,
      clientId,
    )
    .toArray();
}

export function listExpiredScreenShares(
  sql: SqlStorageLike,
  nowMs: number,
): ScreenShareRow[] {
  return sql
    .exec<ScreenShareRow>(
      `SELECT
         share_id,
         owner_actor_id,
         owner_client_id,
         owner_connection_id,
         active,
         expires_at_ms
       FROM screen_share
       WHERE active = 1 AND expires_at_ms <= ?
       ORDER BY share_id ASC`,
      nowMs,
    )
    .toArray();
}

export function findConnectedMemberByClientId(
  sql: SqlStorageLike,
  clientId: string,
  nowMs: number,
): { actor_id: string; client_id: string } | null {
  return firstRow(
    sql
      .exec<{ actor_id: string; client_id: string }>(
        `SELECT actor_id, client_id
         FROM connection_registry
         WHERE client_id = ? AND session_expires_at_ms > ?
         ORDER BY session_expires_at_ms DESC
         LIMIT 1`,
        clientId,
        nowMs,
      )
      .toArray(),
  );
}

export function findScreenShare(
  sql: SqlStorageLike,
  shareId: string,
): ScreenShareRow | null {
  return firstRow(
    sql
      .exec<ScreenShareRow>(
        `SELECT
           share_id,
           owner_actor_id,
           owner_client_id,
           owner_connection_id,
           active,
           expires_at_ms
         FROM screen_share
         WHERE share_id = ?`,
        shareId,
      )
      .toArray(),
  );
}

export function findActiveScreenShare(
  sql: SqlStorageLike,
  shareId: string,
  nowMs: number,
): ScreenShareRow | null {
  const share = findScreenShare(sql, shareId);
  return share !== null &&
    share.active === 1 &&
    share.expires_at_ms > nowMs
    ? share
    : null;
}

export function upsertScreenSessionMember(
  sql: SqlStorageLike,
  sessionId: string,
  shareId: string,
  actorId: string,
  clientId: string,
  role: "owner" | "viewer",
  status: "approved" | "pending",
  expiresAtMs: number,
): void {
  sql.exec(
    `INSERT INTO screen_session_member
      (session_id, share_id, actor_id, client_id, role, status, expires_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id, actor_id, client_id) DO UPDATE SET
       share_id = excluded.share_id,
       role = excluded.role,
       status = CASE
         WHEN screen_session_member.status = 'approved' THEN 'approved'
         ELSE excluded.status
       END,
       expires_at_ms = excluded.expires_at_ms`,
    sessionId,
    shareId,
    actorId,
    clientId,
    role,
    status,
    expiresAtMs,
  );
}

export function findScreenSessionMember(
  sql: SqlStorageLike,
  sessionId: string,
  actorId: string,
  clientId: string,
): ScreenMemberRow | null {
  return firstRow(
    sql
      .exec<ScreenMemberRow>(
        `SELECT
           session_id,
           share_id,
           actor_id,
           client_id,
           role,
           status,
           expires_at_ms
         FROM screen_session_member
         WHERE session_id = ? AND actor_id = ? AND client_id = ?`,
        sessionId,
        actorId,
        clientId,
      )
      .toArray(),
  );
}

export function findScreenSessionMemberByClient(
  sql: SqlStorageLike,
  sessionId: string,
  clientId: string,
  role?: "owner" | "viewer",
): ScreenMemberRow | null {
  const rows = sql
    .exec<ScreenMemberRow>(
      `SELECT
         session_id,
         share_id,
         actor_id,
         client_id,
         role,
         status,
         expires_at_ms
       FROM screen_session_member
       WHERE session_id = ? AND client_id = ?
       ORDER BY actor_id ASC`,
      sessionId,
      clientId,
    )
    .toArray()
    .filter((row) => role === undefined || row.role === role);
  if (rows.length > 1) {
    throw new Error("Realtime screen member identity is ambiguous");
  }
  return rows.length === 1 ? rows[0] : null;
}

export function findScreenPeer(
  sql: SqlStorageLike,
  sessionId: string,
  peerConnectionId: string,
  nowMs: number,
): ScreenPeerRow | null {
  return firstRow(
    sql
      .exec<ScreenPeerRow>(
        `SELECT
           session_id,
           peer_connection_id,
           owner_actor_id,
           owner_client_id,
           viewer_actor_id,
           viewer_client_id,
           expires_at_ms
         FROM screen_peer
         WHERE session_id = ? AND peer_connection_id = ? AND expires_at_ms > ?`,
        sessionId,
        peerConnectionId,
        nowMs,
      )
      .toArray(),
  );
}

export function screenPeerMatchesMembers(
  peer: ScreenPeerRow,
  owner: ScreenMemberRow,
  viewer: ScreenMemberRow,
): boolean {
  return (
    peer.owner_actor_id === owner.actor_id &&
    peer.owner_client_id === owner.client_id &&
    peer.viewer_actor_id === viewer.actor_id &&
    peer.viewer_client_id === viewer.client_id
  );
}

export function endScreenShare(
  sql: SqlStorageLike,
  shareId: string,
  nowMs: number,
): void {
  void nowMs;
  sql.exec(
    "DELETE FROM screen_peer WHERE session_id = ?",
    shareId,
  );
  sql.exec(
    "DELETE FROM screen_session_member WHERE share_id = ?",
    shareId,
  );
  sql.exec(
    "DELETE FROM screen_share WHERE share_id = ?",
    shareId,
  );
}

export function endOwnedScreenShares(
  sql: SqlStorageLike,
  actorId: string,
  clientId: string,
  nowMs: number,
): EndedScreenShare[] {
  const shares = listOwnedScreenShares(sql, actorId, clientId);
  for (const share of shares) {
    endScreenShare(sql, share.share_id, nowMs);
  }
  return shares.map((share) => ({
    shareId: share.share_id,
    ownerActorId: share.owner_actor_id,
    ownerClientId: share.owner_client_id,
    ownerConnectionId: share.owner_connection_id,
    expiresAtMs: share.expires_at_ms,
  }));
}

export function endExpiredScreenShares(
  sql: SqlStorageLike,
  nowMs: number,
): EndedScreenShare[] {
  const shares = listExpiredScreenShares(sql, nowMs);
  for (const share of shares) {
    endScreenShare(sql, share.share_id, nowMs);
  }
  return shares.map((share) => ({
    shareId: share.share_id,
    ownerActorId: share.owner_actor_id,
    ownerClientId: share.owner_client_id,
    ownerConnectionId: share.owner_connection_id,
    expiresAtMs: share.expires_at_ms,
  }));
}
