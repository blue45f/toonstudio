import {
  P2P_MESH_SESSION_ID,
  type ScreenSignalingPayload,
} from "../protocol";

import {
  appendRoomEvent,
  appendSystemRoomEvent,
  appendTeardownRoomEvent,
} from "./event-log-receipt-store";
import {
  isScreenSignalTeardown,
  type AppendScreenSignalEventInput,
  type RealtimeReceiptBudget,
  type ScreenSignalActor,
  type ScreenSignalAuthorization,
  type ScreenSignalPublication,
  type StoredRoomEvent,
} from "./room-store-contract";
import {
  endScreenShare,
  findActiveScreenShare,
  findConnectedMemberByClientId,
  findMemberTeardownPredecessor,
  findScreenPeer,
  findScreenSessionMember,
  findScreenSessionMemberByClient,
  findScreenShare,
  findShareTeardownPredecessor,
  isApprovedScreenMember,
  listExpiredScreenShares,
  rotateMemberTeardownPredecessor,
  rotateShareTeardownPredecessor,
  screenPeerMatchesMembers,
  upsertScreenSessionMember,
} from "./screen-session-repository";

import type { PublishReceiptFingerprints } from "../receipt-fingerprint";
import type {
  SqlStorageLike,
  TransactionalSqlStorageLike,
} from "../runtime-types";

export function authorizeRoomScreenSignal(
  sql: SqlStorageLike,
  payload: ScreenSignalingPayload,
  actor: ScreenSignalActor,
  nowMs: number,
): ScreenSignalAuthorization {
  if (payload.kind === "signal.announce") {
    const existing = findScreenShare(sql, payload.shareId);
    if (
      existing !== null &&
      existing.active === 1 &&
      existing.expires_at_ms > nowMs &&
      (existing.owner_actor_id !== actor.actorId ||
        existing.owner_client_id !== actor.clientId)
    ) {
      return { ok: false };
    }
    if (
      existing !== null &&
      (existing.active !== 1 || existing.expires_at_ms <= nowMs)
    ) {
      sql.exec(
        "DELETE FROM screen_peer WHERE session_id = ?",
        payload.shareId,
      );
      sql.exec(
        "DELETE FROM screen_session_member WHERE session_id = ?",
        payload.shareId,
      );
    }
    sql.exec(
      `INSERT INTO screen_share
        (share_id, owner_actor_id, owner_client_id, owner_connection_id,
         label, active, expires_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(share_id) DO UPDATE SET
         owner_actor_id = excluded.owner_actor_id,
         owner_client_id = excluded.owner_client_id,
         owner_connection_id = excluded.owner_connection_id,
         label = excluded.label,
         active = 1,
         expires_at_ms = excluded.expires_at_ms,
         updated_at_ms = excluded.updated_at_ms`,
      payload.shareId,
      actor.actorId,
      actor.clientId,
      actor.connectionId,
      payload.label,
      actor.sessionExpiresAtMs,
      nowMs,
    );
    upsertScreenSessionMember(
      sql,
      payload.shareId,
      payload.shareId,
      actor.actorId,
      actor.clientId,
      "owner",
      "approved",
      actor.sessionExpiresAtMs,
    );
    rotateShareTeardownPredecessor(sql, payload.shareId);
    return {
      ok: true,
      targetActorId: null,
      targetClientId: null,
    };
  }

  if (payload.kind === "signal.stop") {
    const share = findActiveScreenShare(sql, payload.shareId, nowMs);
    if (
      share === null ||
      share.owner_actor_id !== actor.actorId ||
      share.owner_client_id !== actor.clientId
    ) {
      return { ok: false };
    }
    const predecessorToken = findShareTeardownPredecessor(
      sql,
      payload.shareId,
    );
    if (predecessorToken === null) {
      return { ok: false };
    }
    endScreenShare(sql, payload.shareId, nowMs);
    return {
      ok: true,
      targetActorId: null,
      targetClientId: null,
      consumedPredecessorToken: predecessorToken,
    };
  }

  if (
    (payload.kind === "signal.offer" ||
      payload.kind === "signal.answer" ||
      payload.kind === "signal.ice") &&
    payload.sessionId === P2P_MESH_SESSION_ID
  ) {
    // 예약 데이터 메시 세션은 화면 공유 핸드셰이크(announce/request/access)를
    // 거치지 않는다. 입장은 룸 티켓이 이미 게이트하므로, 대상이 현재 접속 중인
    // 룸 멤버(본인 제외)인지만 확인하고 신호를 중계한다.
    const target = findConnectedMemberByClientId(
      sql,
      payload.targetClientId,
      nowMs,
    );
    if (
      target === null ||
      (target.actor_id === actor.actorId &&
        target.client_id === actor.clientId)
    ) {
      return { ok: false };
    }
    return {
      ok: true,
      targetActorId: target.actor_id,
      targetClientId: target.client_id,
    };
  }

  const share = findActiveScreenShare(sql, payload.sessionId, nowMs);
  if (share === null) {
    return { ok: false };
  }
  if (payload.kind === "signal.request") {
    if (
      payload.shareId !== share.share_id ||
      payload.targetClientId !== share.owner_client_id ||
      (actor.actorId === share.owner_actor_id &&
        actor.clientId === share.owner_client_id)
    ) {
      return { ok: false };
    }
    upsertScreenSessionMember(
      sql,
      payload.sessionId,
      payload.shareId,
      actor.actorId,
      actor.clientId,
      "viewer",
      "pending",
      Math.min(actor.sessionExpiresAtMs, share.expires_at_ms),
    );
    rotateMemberTeardownPredecessor(
      sql,
      payload.sessionId,
      actor.actorId,
      actor.clientId,
    );
    return {
      ok: true,
      targetActorId: share.owner_actor_id,
      targetClientId: share.owner_client_id,
    };
  }

  if (payload.kind === "signal.access") {
    if (payload.shareId !== share.share_id) {
      return { ok: false };
    }
    const actorIsOwner =
      actor.actorId === share.owner_actor_id &&
      actor.clientId === share.owner_client_id;
    if (!actorIsOwner && payload.decision !== "ended") {
      return { ok: false };
    }
    if (!actorIsOwner) {
      const viewer = findScreenSessionMember(
        sql,
        payload.sessionId,
        actor.actorId,
        actor.clientId,
      );
      if (
        viewer === null ||
        viewer.role !== "viewer" ||
        viewer.expires_at_ms <= nowMs ||
        (viewer.status !== "pending" &&
          viewer.status !== "approved") ||
        payload.targetClientId !== share.owner_client_id
      ) {
        return { ok: false };
      }
      const predecessorToken = findMemberTeardownPredecessor(
        sql,
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      if (predecessorToken === null) {
        return { ok: false };
      }
      sql.exec(
        "DELETE FROM screen_session_member WHERE session_id = ? AND actor_id = ? AND client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      sql.exec(
        "DELETE FROM screen_peer WHERE session_id = ? AND viewer_actor_id = ? AND viewer_client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      return {
        ok: true,
        targetActorId: share.owner_actor_id,
        targetClientId: share.owner_client_id,
        consumedPredecessorToken: predecessorToken,
      };
    }
    const viewer = findScreenSessionMemberByClient(
      sql,
      payload.sessionId,
      payload.targetClientId,
      "viewer",
    );
    if (
      viewer === null ||
      viewer.expires_at_ms <= nowMs ||
      (viewer.status !== "pending" &&
        viewer.status !== "approved")
    ) {
      return { ok: false };
    }
    if (payload.decision === "ended") {
      const predecessorToken = findMemberTeardownPredecessor(
        sql,
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      if (predecessorToken === null) {
        return { ok: false };
      }
      sql.exec(
        "DELETE FROM screen_session_member WHERE session_id = ? AND actor_id = ? AND client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      sql.exec(
        "DELETE FROM screen_peer WHERE session_id = ? AND viewer_actor_id = ? AND viewer_client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      return {
        ok: true,
        targetActorId: viewer.actor_id,
        targetClientId: viewer.client_id,
        consumedPredecessorToken: predecessorToken,
      };
    }
    sql.exec(
      "UPDATE screen_session_member SET status = ? WHERE session_id = ? AND actor_id = ? AND client_id = ?",
      payload.decision,
      payload.sessionId,
      viewer.actor_id,
      viewer.client_id,
    );
    if (payload.decision !== "approved") {
      sql.exec(
        "DELETE FROM screen_peer WHERE session_id = ? AND viewer_actor_id = ? AND viewer_client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
      sql.exec(
        "DELETE FROM screen_member_teardown_predecessor WHERE session_id = ? AND actor_id = ? AND client_id = ?",
        payload.sessionId,
        viewer.actor_id,
        viewer.client_id,
      );
    }
    return {
      ok: true,
      targetActorId: viewer.actor_id,
      targetClientId: viewer.client_id,
    };
  }

  const sender = findScreenSessionMember(
    sql,
    payload.sessionId,
    actor.actorId,
    actor.clientId,
  );
  const target = findScreenSessionMemberByClient(
    sql,
    payload.sessionId,
    payload.targetClientId,
  );
  if (
    !isApprovedScreenMember(sender) ||
    !isApprovedScreenMember(target) ||
    sender.expires_at_ms <= nowMs ||
    target.expires_at_ms <= nowMs ||
    sender.role === target.role ||
    !(
      (sender.role === "owner" && target.role === "viewer") ||
      (sender.role === "viewer" && target.role === "owner")
    )
  ) {
    return { ok: false };
  }
  const owner = sender.role === "owner" ? sender : target;
  const viewer = sender.role === "viewer" ? sender : target;
  if (payload.kind === "signal.offer") {
    const peer = findScreenPeer(
      sql,
      payload.sessionId,
      payload.peerConnectionId,
      nowMs,
    );
    if (
      peer !== null &&
      !screenPeerMatchesMembers(peer, owner, viewer)
    ) {
      return { ok: false };
    }
    if (peer === null) {
      sql.exec(
        `INSERT INTO screen_peer
          (session_id, peer_connection_id, owner_actor_id, owner_client_id,
           viewer_actor_id, viewer_client_id, expires_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        payload.sessionId,
        payload.peerConnectionId,
        owner.actor_id,
        owner.client_id,
        viewer.actor_id,
        viewer.client_id,
        Math.min(owner.expires_at_ms, viewer.expires_at_ms),
      );
    }
  } else {
    const peer = findScreenPeer(
      sql,
      payload.sessionId,
      payload.peerConnectionId,
      nowMs,
    );
    if (
      peer === null ||
      !screenPeerMatchesMembers(peer, owner, viewer)
    ) {
      return { ok: false };
    }
  }
  return {
    ok: true,
    targetActorId: target.actor_id,
    targetClientId: target.client_id,
  };
}

export function appendAuthorizedRoomScreenSignal(
  storage: TransactionalSqlStorageLike,
  input: AppendScreenSignalEventInput,
  actor: ScreenSignalActor,
  nowMs: number,
  ordinaryBudget: RealtimeReceiptBudget,
  fingerprints: PublishReceiptFingerprints,
): ScreenSignalPublication {
  const { sql } = storage;
  return storage.transactionSync(() => {
    const authorization = authorizeRoomScreenSignal(
      sql,
      input.payload,
      actor,
      nowMs,
    );
    if (!authorization.ok) {
      return { ok: false };
    }
    const teardown = isScreenSignalTeardown(input.payload);
    const targetedInput = {
      ...input,
      targetActorId:
        authorization.targetActorId ?? undefined,
      targetClientId:
        authorization.targetClientId ?? undefined,
    };
    const stored = teardown
      ? appendTeardownRoomEvent(
          sql,
          targetedInput,
          fingerprints,
          authorization.consumedPredecessorToken,
        )
      : appendRoomEvent(sql, targetedInput, ordinaryBudget);
    return { ok: true, stored };
  });
}

export function cleanupExpiredRoomSharesWithEvents(
  storage: TransactionalSqlStorageLike,
  nowMs: number,
  eventExpiresAtMs: number,
): StoredRoomEvent[] {
  const { sql } = storage;
  return storage.transactionSync(() => {
    const shares = listExpiredScreenShares(sql, nowMs);
    const events: StoredRoomEvent[] = [];
    for (const share of shares) {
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
