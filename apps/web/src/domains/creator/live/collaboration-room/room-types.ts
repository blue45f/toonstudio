import type { StudioConversationInvalidation } from "@toonstudio/studio-project-model/world-conversation";
import type { StudioTeamCommentLiveEvent } from "../../contracts/studio-team-comment-live-event";
import type { StudioCrdtTransportMessage } from "../studio-crdt-protocol";
import type {
  StudioLiveCursorPayload,
  StudioLiveEnvelope,
  StudioLiveLockAcquireResult,
  StudioLiveLockLease,
  StudioLiveLockReleaseRequest,
  StudioLiveLockReleaseResult,
  StudioLiveParticipant,
  StudioLivePresencePayload,
  StudioLiveViewportState,
  StudioLiveVoiceDescriptionPayload,
  StudioLiveVoiceIcePayload,
} from "../studio-live-collaboration-protocol";
import type {
  StudioLiveTransportFactory,
  StudioLiveTransportStatus,
} from "../studio-live-collaboration-transport";
import type { StudioLiveGesturePreviewPayload } from "../studio-live-gesture-preview";
import type {
  StudioLiveInkMessage,
  StudioLiveInkWireMessage,
} from "../studio-live-ink-protocol";

export const DEFAULT_HEARTBEAT_MS = 10_000;
export const DEFAULT_PRESENCE_TTL_MS = 30_000;
export const DEFAULT_LOCK_LEASE_MS = 15_000;
export const DEFAULT_LOCK_ACK_TIMEOUT_MS = 10_000;
export const DEFAULT_CURSOR_INTERVAL_MS = 40;
export const STUDIO_LIVE_CHAT_HISTORY_LIMIT = 200;
export const STUDIO_LIVE_VOICE_MAX_PARTICIPANTS = 6;
export const STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_WINDOW_MS = 3_000;
export const STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_PACKETS = 90;
export const STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_BYTES = 2 * 1024 * 1024;
export const STUDIO_LIVE_GESTURE_PREVIEW_INBOUND_MAX_SENDERS = 64;

/**
 * V18 ink chunk cadence. The scheduler is deliberately independent from cursor throttling
 * (`cursorIntervalMs` stays untouched): a healthy queue streams one sample packet every 8–16ms,
 * and rising backpressure stretches the interval to 24ms then 33ms instead of dropping actuals.
 */
export const STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_FAST_MS = 8;
export const STUDIO_LIVE_INK_CHUNK_CADENCE_LOW_MS = 16;
export const STUDIO_LIVE_INK_CHUNK_CADENCE_MID_MS = 24;
export const STUDIO_LIVE_INK_CHUNK_CADENCE_HIGH_MS = 33;
export const STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_CHUNKS = 4;
export const STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_CHUNKS = 12;
export const STUDIO_LIVE_INK_BACKPRESSURE_MID_QUEUED_BYTES = 96 * 1024;
export const STUDIO_LIVE_INK_BACKPRESSURE_HIGH_QUEUED_BYTES = 256 * 1024;
/** Absolute fail-closed bound; an author must cancel the stroke when the queue is saturated. */
export const STUDIO_LIVE_INK_MAX_QUEUED_MESSAGES = 512;

type StudioLiveSignalKind =
  | "screen:announce"
  | "screen:request"
  | "screen:access"
  | "webrtc:description"
  | "webrtc:ice"
  | "screen:stop";

export type StudioLiveSignalEnvelope = {
  [K in StudioLiveSignalKind]: StudioLiveEnvelope<K>;
}[StudioLiveSignalKind];

export interface StudioLivePeer extends StudioLiveParticipant {
  visibility: StudioLivePresencePayload["visibility"];
  pageId: string | null;
  viewport?: StudioLiveViewportState;
  lastSeenAt: number;
}

/** Last live canvas pointer published by a remote peer. Cleared on leave, stale expiry, or sentinel. */
export interface StudioLivePeerCursor {
  participant: StudioLiveParticipant;
  cursor: StudioLiveCursorPayload;
  updatedAt: number;
}

export type StudioLiveLock = StudioLiveLockLease;

export interface StudioLiveVoiceMember {
  participant: StudioLiveParticipant;
  callId: string;
  muted: boolean;
}

export interface StudioLiveRoomScreenShare {
  host: StudioLiveParticipant;
  shareId: string;
  label: string;
}

export type StudioLiveVoiceEvent =
  | { type: "presence"; members: StudioLiveVoiceMember[] }
  | {
      type: "voice:joined";
      participant: StudioLiveParticipant;
      callId: string;
      muted: boolean;
    }
  | {
      type: "voice:state";
      participant: StudioLiveParticipant;
      callId: string;
      muted: boolean;
    }
  | {
      type: "voice:left";
      participant: StudioLiveParticipant;
      callId: string;
    }
  | {
      type: "voice:self-left";
      callId: string;
      reason: "rejected" | "revoked" | "removed";
      message: string;
    }
  | {
      type: "voice:description";
      participant: StudioLiveParticipant;
      payload: StudioLiveVoiceDescriptionPayload;
    }
  | {
      type: "voice:ice";
      participant: StudioLiveParticipant;
      payload: StudioLiveVoiceIcePayload;
    }
  | { type: "terminal"; reason: "revoked" | "closed" | "error"; message?: string };

/** One ephemeral session chat line. History lives only in room memory and dies with the room. */
export interface StudioLiveChatMessage {
  id: string;
  participant: StudioLiveParticipant;
  text: string;
  sentAt: number;
  self: boolean;
}

/** One transient Figma-style message rendered beside the author's current cursor. */
export interface StudioLiveCursorChatMessage {
  id: string;
  participant: StudioLiveParticipant;
  text: string;
  sentAt: number;
  expiresAt: number;
}

/** A short-lived Miro-style invitation to follow the sender's current page and future moves. */
export interface StudioLiveAttentionRequest {
  requestId: string;
  participant: StudioLiveParticipant;
  pageId: string | null;
  sentAt: number;
  expiresAt: number;
}

export type StudioLiveRoomEvent =
  | { type: "presence"; peers: StudioLivePeer[] }
  | {
      type: "cursor";
      participant: StudioLiveParticipant;
      cursor: StudioLiveCursorPayload;
    }
  | { type: "locks"; locks: StudioLiveLock[] }
  | { type: "chat"; message: StudioLiveChatMessage }
  | { type: "cursor-chat"; message: StudioLiveCursorChatMessage }
  | { type: "attention"; request: StudioLiveAttentionRequest }
  | {
      type: "gesture-preview";
      participant: StudioLiveParticipant;
      payload: StudioLiveGesturePreviewPayload;
    }
  | { type: "signal"; envelope: StudioLiveSignalEnvelope }
  | { type: "comment-changed"; change: StudioTeamCommentLiveEvent }
  | { type: "acoustic-invalidation"; invalidation: StudioConversationInvalidation }
  | { type: "transport-status"; status: StudioLiveTransportStatus }
  | { type: "transport-error"; message: string };

/** Durable document events are intentionally separate from cursor/screen/presence signaling. */
export type StudioLiveCrdtRoomEvent =
  | StudioCrdtTransportMessage
  | { type: "error"; operation: "sync" | "publish"; message: string };

/** One validated remote ink message, delivered on its own channel apart from cursor events. */
export interface StudioLiveInkRoomEvent {
  type: "ink";
  participant: StudioLiveParticipant;
  message: StudioLiveInkMessage;
}

export type StudioLiveInkBackpressureLevel = "low" | "mid" | "high";

export interface StudioLiveInkBackpressure {
  level: StudioLiveInkBackpressureLevel;
  queuedMessages: number;
  /** Payload-bearing packets (chunks and still-queued predictions) awaiting send. */
  queuedChunks: number;
  queuedBytes: number;
  chunkCadenceMs: number;
  droppedPredictions: number;
}

export interface OutboundStudioLiveInkEntry {
  wire: StudioLiveInkWireMessage;
  payloadBytes: number;
  droppablePrediction: boolean;
  expiresAt: number | null;
}

export interface StudioLiveRoomDependencies {
  transportFactory?: StudioLiveTransportFactory;
  now?: () => number;
  randomId?: () => string;
  setInterval?: (handler: () => void, delay: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  setTimeout?: (handler: () => void, delay: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  heartbeatMs?: number;
  presenceTtlMs?: number;
  lockLeaseMs?: number;
  lockAckTimeoutMs?: number;
  cursorIntervalMs?: number;
}

export interface PendingStudioLiveLockClaim {
  resource: string;
  requestId: string;
  promise: Promise<StudioLiveLockAcquireResult>;
  resolve: (result: StudioLiveLockAcquireResult) => void;
  timeout: unknown;
}

export interface PendingStudioLiveLockRelease {
  request: StudioLiveLockReleaseRequest;
  promise: Promise<StudioLiveLockReleaseResult>;
  resolve: (result: StudioLiveLockReleaseResult) => void;
  timeout: unknown;
}

export interface StudioLiveRoomOptions {
  workId: string;
  participant: StudioLiveParticipant;
  initialPageId?: string | null;
  dependencies?: StudioLiveRoomDependencies;
}
