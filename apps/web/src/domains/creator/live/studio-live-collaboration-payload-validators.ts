import {
  STUDIO_LIVE_GESTURE_PREVIEW_KIND,
  parseStudioLiveGesturePreviewPayload,
} from "./studio-live-gesture-preview";
import type {
  StudioLiveChatMessagePayload,
  StudioLiveCursorPayload,
  StudioLiveDirectRelayPayload,
  StudioLiveLockClaimPayload,
  StudioLiveLockReleasePayload,
  StudioLiveMessageKind,
  StudioLivePresencePayload,
  StudioLiveScreenAccessPayload,
  StudioLiveScreenAnnouncePayload,
  StudioLiveScreenRequestPayload,
  StudioLiveScreenStopPayload,
  StudioLiveViewportState,
  StudioLiveVoiceDescriptionPayload,
  StudioLiveVoiceIcePayload,
  StudioLiveVoiceJoinPayload,
  StudioLiveVoiceLeavePayload,
  StudioLiveVoiceStatePayload,
  StudioLiveWebRtcDescriptionPayload,
  StudioLiveWebRtcIcePayload,
} from "./studio-live-collaboration-protocol";

export const STUDIO_LIVE_MAX_ID_LENGTH = 160;
export const STUDIO_LIVE_DIRECT_RELAY_PACKET_MAX_BYTES = 64 * 1024;
export const STUDIO_LIVE_LOCK_MAX_LEASE_MS = 30_000;
export const STUDIO_LIVE_RESOURCE_MAX_LENGTH = 200;
export const STUDIO_LIVE_SDP_MAX_LENGTH = 48 * 1024;
export const STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH = 8 * 1024;
export const STUDIO_LIVE_SDP_MID_MAX_LENGTH = 256;
export const STUDIO_LIVE_USERNAME_FRAGMENT_MAX_LENGTH = 256;
export const STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH = 500;

const MAX_TOOL_LENGTH = 64;
const MAX_SHARE_LABEL_LENGTH = 80;
const STUDIO_LIVE_TEXT_ENCODER = new TextEncoder();

export function studioLiveUtf8ByteLength(value: string): number {
  return STUDIO_LIVE_TEXT_ENCODER.encode(value).byteLength;
}

/** Byte length of JSON's escaped string body, excluding the two surrounding quote bytes. */
export function studioLiveJsonEscapedContentByteLength(value: string): number {
  const serialized = JSON.stringify(value);
  return STUDIO_LIVE_TEXT_ENCODER.encode(serialized).byteLength - 2;
}

export function studioLiveStringFitsByteContract(value: string, maximumBytes: number): boolean {
  return (
    studioLiveUtf8ByteLength(value) <= maximumBytes &&
    studioLiveJsonEscapedContentByteLength(value) <= maximumBytes
  );
}

export function isPlainProtocolRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasExactProtocolKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Object.keys(value);
  return ownKeys.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function containsControlCharacter(value: string, allowSdpLineEndings = false): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (allowSdpLineEndings && (code === 10 || code === 13)) continue;
    if (code <= 31 || (code >= 127 && code <= 159)) return true;
  }
  return false;
}

export function isExactProtocolString(value: unknown, maximum: number, allowEmpty = false): value is string {
  return typeof value === "string"
    && value.length <= maximum
    && !containsControlCharacter(value)
    && (allowEmpty || (value.length > 0 && value.trim().length > 0));
}

export function isExactProtocolIdentifier(value: unknown, maximum: number): value is string {
  return isExactProtocolString(value, maximum) && value === value.trim();
}

function exactSdpString(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= STUDIO_LIVE_SDP_MAX_LENGTH
    && studioLiveStringFitsByteContract(value, STUDIO_LIVE_SDP_MAX_LENGTH)
    && value.length > 0
    && value.trim().length > 0
    && !containsControlCharacter(value, true);
}

export function isNullableProtocolId(value: unknown): value is string | null {
  return value === null || isExactProtocolIdentifier(value, STUDIO_LIVE_MAX_ID_LENGTH);
}

export function isFiniteProtocolInteger(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isNormalizedRatio(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isBoundedNumber(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function isViewportState(value: unknown): value is StudioLiveViewportState {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["zoom", "scrollTop", "panX", "panY"]) &&
    isBoundedNumber(value.zoom, 0.05, 16) &&
    isBoundedNumber(value.scrollTop, -100_000, 1_000_000) &&
    isBoundedNumber(value.panX, -1_000_000, 1_000_000) &&
    isBoundedNumber(value.panY, -1_000_000, 1_000_000)
  );
}

function isPresencePayload(value: unknown): value is StudioLivePresencePayload {
  return (
    isPlainProtocolRecord(value) &&
    (hasExactProtocolKeys(value, ["visibility", "pageId"]) ||
      hasExactProtocolKeys(value, ["visibility", "pageId", "tool"]) ||
      hasExactProtocolKeys(value, ["visibility", "pageId", "viewport"]) ||
      hasExactProtocolKeys(value, ["visibility", "pageId", "tool", "viewport"])) &&
    (value.visibility === "active" || value.visibility === "idle") &&
    isNullableProtocolId(value.pageId) &&
    (value.tool === undefined || value.tool === null || isExactProtocolIdentifier(value.tool, MAX_TOOL_LENGTH)) &&
    (value.viewport === undefined || isViewportState(value.viewport))
  );
}

function isEmptyPayload(value: unknown): value is Record<string, never> {
  return isPlainProtocolRecord(value) && hasExactProtocolKeys(value, []);
}

const CURSOR_ALLOWED_KEYS = new Set([
  "x", "y", "pageId", "tool", "drawing", "strokeColor", "strokeWidth", "strokeOpacity", "points",
]);

export function isStudioLiveCursorPayload(value: unknown): value is StudioLiveCursorPayload {
  if (!isPlainProtocolRecord(value)) return false;
  const keys = Object.keys(value);
  if (!keys.includes("x") || !keys.includes("y") || !keys.includes("pageId") || !keys.includes("tool")) return false;
  if (!keys.every((k) => CURSOR_ALLOWED_KEYS.has(k))) return false;
  if (!isNormalizedRatio(value.x) || !isNormalizedRatio(value.y)) return false;
  if (!isNullableProtocolId(value.pageId)) return false;
  if (value.tool !== null && value.tool !== undefined && !isExactProtocolIdentifier(value.tool, MAX_TOOL_LENGTH)) return false;
  if (value.drawing !== undefined && typeof value.drawing !== "boolean") return false;
  if (value.strokeColor !== undefined && (typeof value.strokeColor !== "string" || value.strokeColor.length > 64)) return false;
  if (value.strokeWidth !== undefined && (typeof value.strokeWidth !== "number" || !Number.isFinite(value.strokeWidth))) return false;
  if (value.strokeOpacity !== undefined && (typeof value.strokeOpacity !== "number" || !Number.isFinite(value.strokeOpacity))) return false;
  if (value.points !== undefined && (!Array.isArray(value.points) || value.points.length > 1024)) return false;
  return true;
}

function isLockClaimPayload(value: unknown, sentAt: number): value is StudioLiveLockClaimPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["resource", "claimId", "leaseUntil"]) &&
    isExactProtocolIdentifier(value.resource, STUDIO_LIVE_RESOURCE_MAX_LENGTH) &&
    isExactProtocolIdentifier(value.claimId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    typeof value.leaseUntil === "number" &&
    Number.isSafeInteger(value.leaseUntil) &&
    value.leaseUntil > sentAt &&
    value.leaseUntil <= sentAt + STUDIO_LIVE_LOCK_MAX_LEASE_MS
  );
}

function isLockReleasePayload(value: unknown): value is StudioLiveLockReleasePayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["resource", "claimId"]) &&
    isExactProtocolIdentifier(value.resource, STUDIO_LIVE_RESOURCE_MAX_LENGTH) &&
    isExactProtocolIdentifier(value.claimId, STUDIO_LIVE_MAX_ID_LENGTH)
  );
}

function isShareAnnouncePayload(value: unknown): value is StudioLiveScreenAnnouncePayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["shareId", "label"]) &&
    isExactProtocolIdentifier(value.shareId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    isExactProtocolIdentifier(value.label, MAX_SHARE_LABEL_LENGTH)
  );
}

function isShareRequestPayload(value: unknown): value is StudioLiveScreenRequestPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["shareId"]) &&
    isExactProtocolIdentifier(value.shareId, STUDIO_LIVE_MAX_ID_LENGTH)
  );
}

function isScreenAccessPayload(value: unknown): value is StudioLiveScreenAccessPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["shareId", "decision"]) &&
    isExactProtocolIdentifier(value.shareId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    (value.decision === "approved" ||
      value.decision === "rejected" ||
      value.decision === "ended")
  );
}

function isDescriptionPayload(value: unknown): value is StudioLiveWebRtcDescriptionPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["shareId", "type", "sdp"]) &&
    isExactProtocolIdentifier(value.shareId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    (value.type === "offer" || value.type === "answer") &&
    exactSdpString(value.sdp)
  );
}

function isIcePayload(value: unknown): value is StudioLiveWebRtcIcePayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, [
      "shareId", "candidate", "sdpMid", "sdpMLineIndex", "usernameFragment",
    ]) &&
    isExactProtocolIdentifier(value.shareId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    isExactProtocolString(value.candidate, STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH, true) &&
    studioLiveStringFitsByteContract(value.candidate, STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH) &&
    (value.sdpMid === null || isExactProtocolString(value.sdpMid, STUDIO_LIVE_SDP_MID_MAX_LENGTH, true)) &&
    (value.sdpMLineIndex === null || isFiniteProtocolInteger(value.sdpMLineIndex, 0, 65_535)) &&
    (value.usernameFragment === null || isExactProtocolString(value.usernameFragment, STUDIO_LIVE_USERNAME_FRAGMENT_MAX_LENGTH, true))
  );
}

function isScreenStopPayload(value: unknown): value is StudioLiveScreenStopPayload {
  return isShareRequestPayload(value);
}

function isVoiceJoinPayload(value: unknown): value is StudioLiveVoiceJoinPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["callId", "muted"]) &&
    isExactProtocolIdentifier(value.callId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    typeof value.muted === "boolean"
  );
}

function isVoiceStatePayload(value: unknown): value is StudioLiveVoiceStatePayload {
  return isVoiceJoinPayload(value);
}

function isVoiceLeavePayload(value: unknown): value is StudioLiveVoiceLeavePayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["callId"]) &&
    isExactProtocolIdentifier(value.callId, STUDIO_LIVE_MAX_ID_LENGTH)
  );
}

function isVoiceDescriptionPayload(value: unknown): value is StudioLiveVoiceDescriptionPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["callId", "type", "sdp"]) &&
    isExactProtocolIdentifier(value.callId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    (value.type === "offer" || value.type === "answer") &&
    exactSdpString(value.sdp)
  );
}

function isVoiceIcePayload(value: unknown): value is StudioLiveVoiceIcePayload {
  if (!isPlainProtocolRecord(value)) return false;
  return (
    hasExactProtocolKeys(value, [
      "callId", "candidate", "sdpMid", "sdpMLineIndex", "usernameFragment",
    ]) &&
    isExactProtocolIdentifier(value.callId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    isExactProtocolString(value.candidate, STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH) &&
    studioLiveStringFitsByteContract(value.candidate, STUDIO_LIVE_ICE_CANDIDATE_MAX_LENGTH) &&
    (value.sdpMid === null || isExactProtocolString(value.sdpMid, STUDIO_LIVE_SDP_MID_MAX_LENGTH, true)) &&
    (value.sdpMLineIndex === null || isFiniteProtocolInteger(value.sdpMLineIndex, 0, 65_535)) &&
    (value.usernameFragment === null || isExactProtocolString(value.usernameFragment, STUDIO_LIVE_USERNAME_FRAGMENT_MAX_LENGTH, true))
  );
}

function isChatMessagePayload(value: unknown): value is StudioLiveChatMessagePayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["messageId", "text"]) &&
    isExactProtocolIdentifier(value.messageId, STUDIO_LIVE_MAX_ID_LENGTH) &&
    isExactProtocolString(value.text, STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH)
  );
}

function isDirectRelayPayload(value: unknown): value is StudioLiveDirectRelayPayload {
  return (
    isPlainProtocolRecord(value) &&
    hasExactProtocolKeys(value, ["packet"]) &&
    typeof value.packet === "string" &&
    value.packet.length > 0 &&
    studioLiveUtf8ByteLength(value.packet) <= STUDIO_LIVE_DIRECT_RELAY_PACKET_MAX_BYTES
  );
}

const MESSAGE_KINDS = new Set<StudioLiveMessageKind>([
  "presence:hello",
  "presence:heartbeat",
  "presence:leave",
  "cursor:update",
  "lock:claim",
  "lock:release",
  "screen:announce",
  "screen:request",
  "screen:access",
  "webrtc:description",
  "webrtc:ice",
  "screen:stop",
  "voice:join",
  "voice:state",
  "voice:leave",
  "voice:description",
  "voice:ice",
  "chat:message",
  STUDIO_LIVE_GESTURE_PREVIEW_KIND,
  "direct:relay",
]);

export function isStudioLiveMessageKind(value: unknown): value is StudioLiveMessageKind {
  return typeof value === "string" && MESSAGE_KINDS.has(value as StudioLiveMessageKind);
}

export function studioLivePayloadMatchesKind(
  kind: StudioLiveMessageKind,
  payload: unknown,
  sentAt: number,
): boolean {
  switch (kind) {
    case "presence:hello":
    case "presence:heartbeat":
      return isPresencePayload(payload);
    case "presence:leave":
      return isEmptyPayload(payload);
    case "cursor:update":
      return isStudioLiveCursorPayload(payload);
    case "lock:claim":
      return isLockClaimPayload(payload, sentAt);
    case "lock:release":
      return isLockReleasePayload(payload);
    case "screen:announce":
      return isShareAnnouncePayload(payload);
    case "screen:request":
      return isShareRequestPayload(payload);
    case "screen:access":
      return isScreenAccessPayload(payload);
    case "webrtc:description":
      return isDescriptionPayload(payload);
    case "webrtc:ice":
      return isIcePayload(payload);
    case "screen:stop":
      return isScreenStopPayload(payload);
    case "voice:join":
      return isVoiceJoinPayload(payload);
    case "voice:state":
      return isVoiceStatePayload(payload);
    case "voice:leave":
      return isVoiceLeavePayload(payload);
    case "voice:description":
      return isVoiceDescriptionPayload(payload);
    case "voice:ice":
      return isVoiceIcePayload(payload);
    case "chat:message":
      return isChatMessagePayload(payload);
    case "preview:gesture":
      return parseStudioLiveGesturePreviewPayload(payload) !== null;
    case "direct:relay":
      return isDirectRelayPayload(payload);
  }
}

export function studioLiveTargetMatchesKind(
  kind: StudioLiveMessageKind,
  targetSessionId: string | null,
): boolean {
  const targeted =
    kind === "screen:request" ||
    kind === "screen:access" ||
    kind === "webrtc:description" ||
    kind === "webrtc:ice" ||
    kind === "voice:description" ||
    kind === "voice:ice" ||
    kind === "direct:relay";
  return targeted ? targetSessionId !== null : targetSessionId === null;
}
