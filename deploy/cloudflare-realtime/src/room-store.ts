import {
  cleanupRoomConnectionWithEvents,
  clearRoomPresence,
  consumeRoomRateBudget,
  countRoomClientConnections,
  countRoomClientPresence,
  listRoomPresenceSnapshot,
  listRoomRegisteredConnections,
  matchesRoomRegisteredConnection,
  reconcileRoomRegisteredConnections,
  registerRoomConnection,
  resolveRoomActiveClientActor,
  unregisterRoomConnection,
  updateRoomPresence,
} from "./room-store/connection-presence-store";
import {
  appendRoomEvent,
  appendSystemRoomEvent,
  canAppendEventReceipt,
  findEventReceipt,
  findTeardownAckReceipt,
  getEventReceiptUsage,
  hasRoomExpiringRows,
  pruneRoomStore,
  readRoomEventsAfter,
  synchronizeReceiptUsage,
  synchronizeTeardownReceiptUsage,
} from "./room-store/event-log-receipt-store";
import {
  REALTIME_ROOM_APPLICATION_SCHEMA_VERSION,
  applyRoomSchemaMigrations,
  bindRoomScope,
  consumeRoomTicketNonce,
  getAllChannelSequenceStates,
  getChannelSequenceState,
  getRoomApplicationSchemaVersion,
} from "./room-store/room-schema-migrations";
import {
  RealtimeReceiptBudgetExceededError,
  isScreenSignalTeardown,
  type AppendRoomEventInput,
  type AppendScreenSignalEventInput,
  type AppendSystemRoomEventInput,
  type ConnectionCleanupClaim,
  type EndedScreenShare,
  type RealtimeRateAdmission,
  type RealtimeReceiptBudget,
  type RealtimeReceiptUsage,
  type RegisterConnectionInput,
  type RegisteredConnection,
  type RoomSequenceState,
  type ScreenSignalActor,
  type ScreenSignalAuthorization,
  type ScreenSignalPublication,
  type StoredRoomEvent,
  type TeardownAckReceipt,
} from "./room-store/room-store-contract";
import {
  endExpiredScreenShares,
  endOwnedScreenShares,
} from "./room-store/screen-session-repository";
import {
  appendAuthorizedRoomScreenSignal,
  authorizeRoomScreenSignal,
  cleanupExpiredRoomSharesWithEvents,
} from "./room-store/screen-signaling-authorization";

import type {
  PresenceCursorPayload,
  PresenceSnapshotEntry,
  PresenceUpdatePayload,
  RealtimeChannelSequenceStates,
  ScreenSignalingPayload,
} from "./protocol";
import type { PublishReceiptFingerprints } from "./receipt-fingerprint";
import type { RealtimeChannelRateLimit } from "./room-core";
import type {
  SqlStorageLike,
  TransactionalSqlStorageLike,
} from "./runtime-types";
import type {
  RealtimeWireChannel,
  SpacePresenceUpdatePayload,
} from "./space-protocol";

export {
  REALTIME_ROOM_APPLICATION_SCHEMA_VERSION,
  RealtimeReceiptBudgetExceededError,
  isScreenSignalTeardown,
};

export type {
  AppendRoomEventInput,
  AppendScreenSignalEventInput,
  AppendSystemRoomEventInput,
  ConnectionCleanupClaim,
  EndedScreenShare,
  RealtimeRateAdmission,
  RealtimeReceiptBudget,
  RealtimeReceiptUsage,
  RegisterConnectionInput,
  RegisteredConnection,
  RoomSequenceState,
  ScreenSignalActor,
  ScreenSignalAuthorization,
  ScreenSignalPublication,
  StoredRoomEvent,
  TeardownAckReceipt,
};

export class RealtimeRoomStore {
  private readonly sql: SqlStorageLike;

  constructor(
    private readonly storage: TransactionalSqlStorageLike,
  ) {
    this.sql = storage.sql;
  }

  initialize(): void {
    applyRoomSchemaMigrations(this.storage);
    synchronizeReceiptUsage(this.sql);
    synchronizeTeardownReceiptUsage(this.sql);
  }

  getApplicationSchemaVersion(): number {
    return getRoomApplicationSchemaVersion(this.sql);
  }

  bindScope(workId: string, roomId: string): boolean {
    return bindRoomScope(this.sql, workId, roomId);
  }

  getSequenceState(channel: RealtimeWireChannel): RoomSequenceState {
    return getChannelSequenceState(this.sql, channel);
  }

  getAllSequenceStates(
    includeSpaceChannel = false,
  ): RealtimeChannelSequenceStates {
    return getAllChannelSequenceStates(this.sql, includeSpaceChannel);
  }

  consumeTicketNonce(
    nonce: string,
    expiresAtMs: number,
    nowMs: number,
  ): boolean {
    return consumeRoomTicketNonce(this.sql, nonce, expiresAtMs, nowMs);
  }

  registerConnection(input: RegisterConnectionInput): boolean {
    return registerRoomConnection(this.sql, input);
  }

  listRegisteredConnections(): RegisteredConnection[] {
    return listRoomRegisteredConnections(this.sql);
  }

  matchesRegisteredConnection(
    connection: RegisteredConnection,
  ): boolean {
    return matchesRoomRegisteredConnection(this.sql, connection);
  }

  reconcileRegisteredConnections(
    liveConnectionIds: ReadonlySet<string>,
    nowMs: number,
    eventExpiresAtMs: number,
  ): StoredRoomEvent[] {
    return reconcileRoomRegisteredConnections(
      this.storage,
      liveConnectionIds,
      nowMs,
      eventExpiresAtMs,
    );
  }

  cleanupConnectionWithEvents(
    connectionId: string,
    nowMs: number,
    eventExpiresAtMs: number,
    expectedIdentity?: {
      readonly actorId: string;
      readonly clientId: string;
    },
  ): StoredRoomEvent[] {
    return cleanupRoomConnectionWithEvents(
      this.storage,
      connectionId,
      nowMs,
      eventExpiresAtMs,
      expectedIdentity,
    );
  }

  unregisterConnection(
    connectionId: string,
  ): ConnectionCleanupClaim | null {
    return unregisterRoomConnection(this.sql, connectionId);
  }

  countClientConnections(
    actorId: string,
    clientId: string,
    nowMs: number,
  ): number {
    return countRoomClientConnections(this.sql, actorId, clientId, nowMs);
  }

  resolveActiveClientActor(
    clientId: string,
    nowMs: number,
  ): string | null {
    return resolveRoomActiveClientActor(this.sql, clientId, nowMs);
  }

  updatePresence(
    connectionId: string,
    actorId: string,
    clientId: string,
    payload:
      | PresenceUpdatePayload
      | SpacePresenceUpdatePayload
      | PresenceCursorPayload,
    nowMs: number,
  ): void {
    updateRoomPresence(
      this.sql,
      connectionId,
      actorId,
      clientId,
      payload,
      nowMs,
    );
  }

  clearPresence(connectionId: string): void {
    clearRoomPresence(this.sql, connectionId);
  }

  countClientPresence(actorId: string, clientId: string): number {
    return countRoomClientPresence(this.sql, actorId, clientId);
  }

  listPresenceSnapshot(nowMs: number): PresenceSnapshotEntry[] {
    return listRoomPresenceSnapshot(this.sql, nowMs);
  }

  consumeRateBudget(
    actorId: string,
    channel: RealtimeWireChannel,
    nowMs: number,
    frameBytes: number,
    windowMs: number,
    limit: RealtimeChannelRateLimit,
  ): RealtimeRateAdmission {
    return consumeRoomRateBudget(
      this.sql,
      actorId,
      channel,
      nowMs,
      frameBytes,
      windowMs,
      limit,
    );
  }

  findReceipt(idempotencyKey: string): StoredRoomEvent | null {
    return findEventReceipt(this.sql, idempotencyKey);
  }

  findTeardownAck(
    idempotencyFingerprint: string,
  ): TeardownAckReceipt | null {
    return findTeardownAckReceipt(this.sql, idempotencyFingerprint);
  }

  getReceiptUsage(): RealtimeReceiptUsage {
    return getEventReceiptUsage(this.sql);
  }

  canAppendReceipt(
    input: AppendRoomEventInput,
    budget: RealtimeReceiptBudget,
  ): boolean {
    return canAppendEventReceipt(this.sql, input, budget);
  }

  appendEvent(
    input: AppendRoomEventInput,
    budget: RealtimeReceiptBudget,
  ): StoredRoomEvent {
    return appendRoomEvent(this.sql, input, budget);
  }

  appendSystemEvent(
    input: AppendSystemRoomEventInput,
  ): StoredRoomEvent {
    return appendSystemRoomEvent(this.sql, input);
  }

  appendAuthorizedScreenSignal(
    input: AppendScreenSignalEventInput,
    actor: ScreenSignalActor,
    nowMs: number,
    ordinaryBudget: RealtimeReceiptBudget,
    fingerprints: PublishReceiptFingerprints,
  ): ScreenSignalPublication {
    return appendAuthorizedRoomScreenSignal(
      this.storage,
      input,
      actor,
      nowMs,
      ordinaryBudget,
      fingerprints,
    );
  }

  readEventsAfter(
    channel: RealtimeWireChannel,
    afterSequence: number,
    limit: number,
  ): StoredRoomEvent[] {
    return readRoomEventsAfter(this.sql, channel, afterSequence, limit);
  }

  authorizeScreenSignal(
    payload: ScreenSignalingPayload,
    actor: ScreenSignalActor,
    nowMs: number,
  ): ScreenSignalAuthorization {
    return authorizeRoomScreenSignal(this.sql, payload, actor, nowMs);
  }

  endOwnedShares(
    actorId: string,
    clientId: string,
    nowMs: number,
  ): EndedScreenShare[] {
    return endOwnedScreenShares(this.sql, actorId, clientId, nowMs);
  }

  cleanupExpiredSharesWithEvents(
    nowMs: number,
    eventExpiresAtMs: number,
  ): StoredRoomEvent[] {
    return cleanupExpiredRoomSharesWithEvents(
      this.storage,
      nowMs,
      eventExpiresAtMs,
    );
  }

  endExpiredShares(nowMs: number): EndedScreenShare[] {
    return endExpiredScreenShares(this.sql, nowMs);
  }

  prune(nowMs: number, maximumReplayEvents: number): void {
    pruneRoomStore(this.sql, nowMs, maximumReplayEvents);
  }

  hasExpiringRows(): boolean {
    return hasRoomExpiringRows(this.sql);
  }
}
