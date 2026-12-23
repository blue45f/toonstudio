import { STUDIO_TEAM_ROLES, type StudioTeamRole } from "../runtime-leaves/studio-team-roles";
import { STUDIO_LIVE_DISPLAY_NAME_MAX_LENGTH, studioLiveDisplayName } from "./studio-live-display-name";
import {
  STUDIO_LIVE_GESTURE_PREVIEW_KIND,
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_BYTES,
  type StudioLiveGesturePreviewPayload,
} from "./studio-live-gesture-preview";
import {
  STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH,
  STUDIO_LIVE_DIRECT_RELAY_PACKET_MAX_BYTES,
  STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH,
  STUDIO_LIVE_LOCK_MAX_LEASE_MS,
  STUDIO_LIVE_MAX_ID_LENGTH as MAX_ID_LENGTH,
  STUDIO_LIVE_RESOURCE_MAX_LENGTH,
  STUDIO_LIVE_SDP_MAX_LENGTH,
  STUDIO_LIVE_SDP_MID_MAX_LENGTH,
  STUDIO_LIVE_USERNAME_FRAGMENT_MAX_LENGTH,
  hasExactProtocolKeys as hasExactKeys,
  isExactProtocolIdentifier as exactIdentifier,
  isExactProtocolString as exactString,
  isFiniteProtocolInteger as isFiniteInteger,
  isNullableProtocolId as nullableId,
  isPlainProtocolRecord as isRecord,
  isStudioLiveCursorPayload as isCursorPayload,
  isStudioLiveMessageKind as isKind,
  studioLiveJsonEscapedContentByteLength,
  studioLivePayloadMatchesKind as payloadMatchesKind,
  studioLiveStringFitsByteContract,
  studioLiveTargetMatchesKind as targetMatchesKind,
  studioLiveUtf8ByteLength,
} from "./studio-live-collaboration-payload-validators";

export {
  STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH,
  STUDIO_LIVE_DIRECT_RELAY_PACKET_MAX_BYTES,
  STUDIO_LIVE_DISPLAY_NAME_MAX_LENGTH,
  STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH,
  STUDIO_LIVE_LOCK_MAX_LEASE_MS,
  STUDIO_LIVE_RESOURCE_MAX_LENGTH,
  STUDIO_LIVE_SDP_MAX_LENGTH,
  STUDIO_LIVE_SDP_MID_MAX_LENGTH,
  STUDIO_LIVE_USERNAME_FRAGMENT_MAX_LENGTH,
  studioLiveDisplayName,
  studioLiveJsonEscapedContentByteLength,
  studioLiveStringFitsByteContract,
  studioLiveUtf8ByteLength,
};

/**
 * Ephemeral collaboration protocol shared by local BroadcastChannel and future server transports.
 *
 * The protocol deliberately carries no document content, API key, auth token, email, image or
 * captured video. WebRTC SDP/ICE are memory-only signaling records and are bounded separately.
 * Server transports must still authenticate the socket and authorize every work room; accepting a
 * structurally valid envelope is not an authorization decision.
 */
export const STUDIO_LIVE_PROTOCOL_VERSION = 1 as const;
/** Socket lock-control capability negotiated independently from the local envelope version. */
export const STUDIO_LIVE_LOCK_PROTOCOL_VERSION = 2 as const;
export const STUDIO_LIVE_LOCK_REVISION_VERSION = 1 as const;
export const STUDIO_LIVE_MESSAGE_MAX_BYTES = 64 * 1024;
/**
 * Gesture payloads own a strict 64 KiB cap. The envelope needs a small, separately bounded
 * allowance for work/session metadata so a valid maximum-size payload is not rejected merely by
 * transport framing. Every non-preview kind remains on `STUDIO_LIVE_MESSAGE_MAX_BYTES`.
 */
export const STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_METADATA_MAX_BYTES = 4 * 1024;
export const STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_MAX_BYTES =
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_BYTES
  + STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_METADATA_MAX_BYTES;
/**
 * Direct-lane relay packets embed one whole studio-direct packet (bounded at 64 KiB by
 * the direct lane itself). The envelope needs a separate, larger allowance because the
 * packet travels as an escaped JSON string next to the envelope metadata.
 */
export const STUDIO_LIVE_DIRECT_RELAY_ENVELOPE_MAX_BYTES = 160 * 1024;
export const STUDIO_LIVE_MESSAGE_MAX_AGE_MS = 30_000;
export const STUDIO_LIVE_MESSAGE_FUTURE_SKEW_MS = 5_000;

export interface StudioLiveParticipant {
  sessionId: string;
  displayName: string;
  role: StudioTeamRole;
}

export interface StudioLiveViewportState { zoom: number; scrollTop: number; panX: number; panY: number }

export interface StudioLivePresencePayload {
  visibility: "active" | "idle";
  pageId: string | null;
  /** Optional for v1 compatibility; server/realtime transports may publish tool and viewport. */
  tool?: string | null;
  viewport?: StudioLiveViewportState;
}

export interface StudioLiveCursorPayload {
  x: number;
  y: number;
  pageId: string | null;
  tool: string | null;
  drawing?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  points?: readonly number[];
}

export interface StudioLiveLockClaimPayload {
  resource: string;
  claimId: string;
  leaseUntil: number;
}

export interface StudioLiveLockReleasePayload {
  resource: string;
  claimId: string;
}

/** Authoritative lease returned by either the local arbiter or the authenticated server. */
export interface StudioLiveLockLease {
  resource: string;
  claimId: string;
  owner: StudioLiveParticipant;
  leaseUntil: number;
}

/**
 * One correlated request for an authoritative lock. `requestId` is the client-generated UUID
 * echoed by the server ACK; it is deliberately distinct from the server-owned lease/claim id.
 */
export interface StudioLiveLockRequest {
  resource: string;
  requestId: string;
  /** Exact server lease observed by a heartbeat; omitted for a fresh acquisition lifecycle. */
  renewLeaseId?: string;
  leaseMs: number;
}

export type StudioLiveLockAcquireResult =
  | {
      status: "acquired";
      resource: string;
      requestId: string;
      lock: StudioLiveLockLease;
    }
  | {
      status: "denied";
      resource: string;
      requestId: string;
      code: string;
      message: string;
      lock?: StudioLiveLockLease;
    }
  | {
      status: "timeout";
      resource: string;
      requestId: string;
      /** A4 D4 (R13): 잠금 결과는 조건부 구간이라 코드만 부착할 수 있게 선택 필드로 둔다. */
      code?: string;
      message: string;
    }
  | {
      status: "revoked";
      resource: string;
      requestId: string;
      code: string;
      message: string;
    };

export interface StudioLiveLockReleaseRequest {
  resource: string;
  requestId: string;
  claimId: string;
}

export type StudioLiveLockReleaseResult =
  | {
      status: "released";
      resource: string;
      requestId: string;
      claimId: string;
      /** False means the exact fence was already absent; the release intent is still settled. */
      released: boolean;
    }
  | {
      status: "denied";
      resource: string;
      requestId: string;
      claimId: string;
      code: string;
      message: string;
    }
  | {
      status: "timeout";
      resource: string;
      requestId: string;
      claimId: string;
      message: string;
    }
  | {
      status: "revoked";
      resource: string;
      requestId: string;
      claimId: string;
      code: string;
      message: string;
    };

export interface StudioLiveScreenAnnouncePayload {
  shareId: string;
  label: string;
}

export interface StudioLiveScreenRequestPayload {
  shareId: string;
}

export interface StudioLiveScreenAccessPayload {
  shareId: string;
  decision: "approved" | "rejected" | "ended";
}

export interface StudioLiveWebRtcDescriptionPayload {
  shareId: string;
  type: "offer" | "answer";
  sdp: string;
}

export interface StudioLiveWebRtcIcePayload {
  shareId: string;
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment: string | null;
}

export interface StudioLiveScreenStopPayload {
  shareId: string;
}

/** One ephemeral audio huddle within a work room. Voice media itself never crosses this protocol. */
export interface StudioLiveVoiceJoinPayload {
  callId: string;
  muted: boolean;
}

export interface StudioLiveVoiceStatePayload {
  callId: string;
  muted: boolean;
}

export interface StudioLiveVoiceLeavePayload {
  callId: string;
}

export interface StudioLiveVoiceDescriptionPayload {
  callId: string;
  type: "offer" | "answer";
  sdp: string;
}

export interface StudioLiveVoiceIcePayload {
  callId: string;
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment: string | null;
}

/** Ephemeral session chat line. Never persisted to the document, the server DB or storage. */
export interface StudioLiveChatMessagePayload {
  messageId: string;
  text: string;
}

/**
 * One studio-direct packet relayed over the primary transport when the RTC mesh lane
 * cannot carry it (STUN-only ICE: symmetric NAT, blocked UDP). The packet string is the
 * exact studio-direct-v1 encoding; receivers re-validate it against their work id and
 * hand it to the direct-lane listeners without surfacing this envelope to the room.
 */
export interface StudioLiveDirectRelayPayload {
  packet: string;
}

export interface StudioLivePayloadMap {
  "presence:hello": StudioLivePresencePayload;
  "presence:heartbeat": StudioLivePresencePayload;
  "presence:leave": Record<string, never>;
  "cursor:update": StudioLiveCursorPayload;
  "lock:claim": StudioLiveLockClaimPayload;
  "lock:release": StudioLiveLockReleasePayload;
  "screen:announce": StudioLiveScreenAnnouncePayload;
  "screen:request": StudioLiveScreenRequestPayload;
  "screen:access": StudioLiveScreenAccessPayload;
  "webrtc:description": StudioLiveWebRtcDescriptionPayload;
  "webrtc:ice": StudioLiveWebRtcIcePayload;
  "screen:stop": StudioLiveScreenStopPayload;
  "voice:join": StudioLiveVoiceJoinPayload;
  "voice:state": StudioLiveVoiceStatePayload;
  "voice:leave": StudioLiveVoiceLeavePayload;
  "voice:description": StudioLiveVoiceDescriptionPayload;
  "voice:ice": StudioLiveVoiceIcePayload;
  "chat:message": StudioLiveChatMessagePayload;
  "preview:gesture": StudioLiveGesturePreviewPayload;
  "direct:relay": StudioLiveDirectRelayPayload;
}

export type StudioLiveMessageKind = keyof StudioLivePayloadMap;

export type StudioLiveEnvelope<K extends StudioLiveMessageKind = StudioLiveMessageKind> = {
  version: typeof STUDIO_LIVE_PROTOCOL_VERSION;
  workId: string;
  sender: StudioLiveParticipant;
  sentAt: number;
  sequence: number;
  kind: K;
  targetSessionId: string | null;
  payload: StudioLivePayloadMap[K];
};

export interface ParseStudioLiveEnvelopeOptions {
  expectedWorkId: string;
  selfSessionId?: string | null;
  now?: number;
}

/** A4 D4 (R13): 생산자는 표시 문구 대신 구조화 코드만 방출한다(message = 코드, 도메인 liveProtocol). */
export type StudioLiveProtocolErrorCode = "cursor-payload-invalid" | "envelope-create-failed" | "work-id-required";

export class StudioLiveProtocolError extends Error {
  constructor(readonly code: StudioLiveProtocolErrorCode) {
    super(code);
    this.name = "StudioLiveProtocolError";
  }
}

function isRole(value: unknown): value is StudioTeamRole {
  return typeof value === "string" && (STUDIO_TEAM_ROLES as readonly string[]).includes(value);
}

function isParticipant(value: unknown): value is StudioLiveParticipant {
  return isRecord(value)
    && hasExactKeys(value, ["sessionId", "displayName", "role"])
    && exactIdentifier(value.sessionId, MAX_ID_LENGTH)
    && exactString(value.displayName, STUDIO_LIVE_DISPLAY_NAME_MAX_LENGTH)
    && isRole(value.role);
}

/** Cheap hot-path validation used before cursor throttling; full envelope/byte validation follows on send. */
export function assertStudioLiveCursorPayload(
  value: unknown,
): asserts value is StudioLiveCursorPayload {
  if (!isCursorPayload(value)) {
    throw new StudioLiveProtocolError("cursor-payload-invalid");
  }
}

/**
 * `clearCursor` publishes this sentinel so remotes drop the pointer immediately instead of
 * waiting for presence TTL. A live cursor always names a page or a tool.
 */
export function isStudioLiveCursorCleared(cursor: StudioLiveCursorPayload): boolean {
  return cursor.pageId === null && cursor.tool === null;
}

export function studioLiveEnvelopeByteLength(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return null;
    return studioLiveUtf8ByteLength(serialized);
  } catch {
    return null;
  }
}

/**
 * Strictly validates an untrusted transport message. Invalid/replayed/cross-work/untargeted data is
 * rejected before it can mutate presence, lock or WebRTC state.
 */
export function parseStudioLiveEnvelope(
  value: unknown,
  options: ParseStudioLiveEnvelopeOptions
): StudioLiveEnvelope | null {
  const bytes = studioLiveEnvelopeByteLength(value);
  if (bytes === null || !isRecord(value)) return null;
  const maximumBytes = value.kind === STUDIO_LIVE_GESTURE_PREVIEW_KIND
    ? STUDIO_LIVE_GESTURE_PREVIEW_ENVELOPE_MAX_BYTES
    : value.kind === "direct:relay"
      ? STUDIO_LIVE_DIRECT_RELAY_ENVELOPE_MAX_BYTES
      : STUDIO_LIVE_MESSAGE_MAX_BYTES;
  if (bytes > maximumBytes) return null;
  if (
    !hasExactKeys(value, [
      "version",
      "workId",
      "sender",
      "sentAt",
      "sequence",
      "kind",
      "targetSessionId",
      "payload",
    ]) ||
    value.version !== STUDIO_LIVE_PROTOCOL_VERSION ||
    !exactIdentifier(value.workId, MAX_ID_LENGTH) ||
    value.workId !== options.expectedWorkId ||
    !isParticipant(value.sender) ||
    !isFiniteInteger(value.sentAt, 0, Number.MAX_SAFE_INTEGER) ||
    !isFiniteInteger(value.sequence, 1, Number.MAX_SAFE_INTEGER) ||
    !isKind(value.kind) ||
    !nullableId(value.targetSessionId)
  ) {
    return null;
  }

  const now = options.now ?? Date.now();
  if (
    value.sentAt < now - STUDIO_LIVE_MESSAGE_MAX_AGE_MS ||
    value.sentAt > now + STUDIO_LIVE_MESSAGE_FUTURE_SKEW_MS ||
    (options.selfSessionId != null && options.selfSessionId === value.sender.sessionId) ||
    (options.selfSessionId != null &&
      value.targetSessionId !== null &&
      value.targetSessionId !== options.selfSessionId) ||
    !targetMatchesKind(value.kind, value.targetSessionId) ||
    !payloadMatchesKind(value.kind, value.payload, value.sentAt)
  ) {
    return null;
  }

  return value as StudioLiveEnvelope;
}

export interface CreateStudioLiveEnvelopeInput<K extends StudioLiveMessageKind> {
  workId: string;
  sender: StudioLiveParticipant;
  sentAt: number;
  sequence: number;
  kind: K;
  targetSessionId?: string | null;
  payload: StudioLivePayloadMap[K];
}

export function createStudioLiveEnvelope<K extends StudioLiveMessageKind>(
  input: CreateStudioLiveEnvelopeInput<K>
): StudioLiveEnvelope<K> {
  const candidate: StudioLiveEnvelope<K> = { version: STUDIO_LIVE_PROTOCOL_VERSION, workId: input.workId, sender: input.sender, sentAt: input.sentAt, sequence: input.sequence, kind: input.kind, targetSessionId: input.targetSessionId ?? null, payload: input.payload };
  const parsed = parseStudioLiveEnvelope(candidate, { expectedWorkId: input.workId, now: input.sentAt });
  if (!parsed) throw new StudioLiveProtocolError("envelope-create-failed");
  return candidate;
}

/** Stable, non-secret room name. Work-id collision is still rejected by the envelope parser. */
export function studioLocalLiveChannelName(workId: string): string {
  if (!exactIdentifier(workId, MAX_ID_LENGTH)) {
    throw new StudioLiveProtocolError("work-id-required");
  }
  let hash = 2_166_136_261;
  for (const character of workId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return `toonspectrum:studio-live:v${STUDIO_LIVE_PROTOCOL_VERSION}:${(hash >>> 0).toString(16)}`;
}
