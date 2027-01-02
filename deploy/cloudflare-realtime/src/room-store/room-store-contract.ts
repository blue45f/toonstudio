import type { ScreenSignalingPayload } from "../protocol";
import type {
  RealtimeWireChannel,
  RealtimeWirePayload,
  ServerWireEventMessage,
} from "../space-protocol";

export interface CountRow extends Record<string, unknown> {
  readonly count: number;
}

export interface AppendRoomEventInput {
  readonly idempotencyKey: string;
  readonly actorId: string;
  readonly clientId: string;
  readonly connectionId: string;
  readonly channel: RealtimeWireChannel;
  readonly serverAtMs: number;
  readonly eventExpiresAtMs: number;
  readonly receiptExpiresAtMs: number;
  readonly payload: RealtimeWirePayload;
  readonly targetActorId?: string;
  readonly targetClientId?: string;
}

export type AppendScreenSignalEventInput = Omit<
  AppendRoomEventInput,
  "channel" | "payload" | "targetActorId" | "targetClientId"
> & {
  readonly channel: "screen-signaling";
  readonly payload: ScreenSignalingPayload;
};

export type AppendSystemRoomEventInput = Omit<
  AppendRoomEventInput,
  "receiptExpiresAtMs"
>;

export interface RoomSequenceState {
  readonly currentSequence: number;
  readonly replayFloorSequence: number;
}

export interface StoredRoomEvent {
  readonly event: ServerWireEventMessage;
  readonly targetActorId: string | null;
  readonly targetClientId: string | null;
}

export interface RegisterConnectionInput {
  readonly connectionId: string;
  readonly actorId: string;
  readonly clientId: string;
  readonly sessionExpiresAtMs: number;
  readonly nowMs: number;
}

export interface RealtimeRateAdmission {
  readonly ok: boolean;
  readonly retryAtMs: number;
}

export interface RealtimeReceiptBudget {
  readonly maximumCount: number;
  readonly maximumBytes: number;
}

export interface RealtimeReceiptUsage {
  readonly count: number;
  readonly bytes: number;
}

export class RealtimeReceiptBudgetExceededError extends Error {
  constructor() {
    super("Realtime idempotency receipt budget is exhausted");
    this.name = "RealtimeReceiptBudgetExceededError";
  }
}

export interface ScreenSignalActor {
  readonly actorId: string;
  readonly clientId: string;
  readonly connectionId: string;
  readonly sessionExpiresAtMs: number;
}

export type ScreenSignalAuthorization =
  | {
      readonly ok: true;
      readonly targetActorId: string | null;
      readonly targetClientId: string | null;
      readonly consumedPredecessorToken?: string;
    }
  | { readonly ok: false };

export type ScreenSignalPublication =
  | {
      readonly ok: true;
      readonly stored: StoredRoomEvent;
    }
  | { readonly ok: false };

export interface TeardownAckReceipt {
  readonly requestFingerprint: string;
  readonly sequence: number;
  readonly predecessorToken: string;
}

export interface EndedScreenShare {
  readonly shareId: string;
  readonly ownerActorId: string;
  readonly ownerClientId: string;
  readonly ownerConnectionId: string;
  readonly expiresAtMs: number;
}

export interface ConnectionCleanupClaim {
  readonly actorId: string;
  readonly clientId: string;
  readonly hadPresence: boolean;
}

export interface RegisteredConnection {
  readonly connectionId: string;
  readonly actorId: string;
  readonly clientId: string;
  readonly sessionExpiresAtMs: number;
}

export function firstRow<Row extends Record<string, unknown>>(
  rows: Row[],
): Row | null {
  return rows.length > 0 ? rows[0] : null;
}

export function isScreenSignalTeardown(
  payload: ScreenSignalingPayload,
): boolean {
  return (
    payload.kind === "signal.stop" ||
    (payload.kind === "signal.access" &&
      payload.decision === "ended")
  );
}
