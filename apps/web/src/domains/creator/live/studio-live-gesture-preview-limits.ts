import {
  STUDIO_LIVE_GESTURE_PREVIEW_LIMITS,
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS,
  type StudioLiveGesturePreviewPayload,
  type StudioLiveGesturePreviewRetouch,
  type StudioLiveGesturePreviewSamples,
} from "./studio-live-gesture-preview";
import { deepFreeze } from "./studio-live-gesture-preview-freeze";

export const STUDIO_LIVE_GESTURE_PREVIEW_TTL_MS = 3_000;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_PEERS = 64;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_ACTIVE_GESTURES = 64;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_GESTURES_PER_PEER = 2;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_GESTURES = 64;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_SAMPLES =
  STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_TOMBSTONES = 128;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_AUTHORITATIVE_WITNESSES = 128;

export const STUDIO_LIVE_GESTURE_PREVIEW_PRUNE_INTERVAL_MS = 1_000;

export interface StudioLiveGesturePreviewStoreLimits {
  readonly maxPeers: number;
  readonly maxActiveGestures: number;
  readonly maxGesturesPerPeer: number;
  readonly maxSamplesPerGesture: number;
  readonly maxTotalSamples: number;
  readonly maxSettlingGestures: number;
  readonly maxSettlingSamples: number;
  readonly maxTombstones: number;
  readonly maxAuthoritativeWitnesses: number;
}

const DEFAULT_GESTURE_PREVIEW_LIMITS: StudioLiveGesturePreviewStoreLimits = Object.freeze({
  maxPeers: STUDIO_LIVE_GESTURE_PREVIEW_MAX_PEERS,
  maxActiveGestures: STUDIO_LIVE_GESTURE_PREVIEW_MAX_ACTIVE_GESTURES,
  maxGesturesPerPeer: STUDIO_LIVE_GESTURE_PREVIEW_MAX_GESTURES_PER_PEER,
  maxSamplesPerGesture: STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  // A single malicious room cannot allocate the per-gesture maximum for every active peer.
  maxTotalSamples: STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  maxSettlingGestures: STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_GESTURES,
  maxSettlingSamples: STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_SAMPLES,
  maxTombstones: STUDIO_LIVE_GESTURE_PREVIEW_MAX_TOMBSTONES,
  maxAuthoritativeWitnesses:
    STUDIO_LIVE_GESTURE_PREVIEW_MAX_AUTHORITATIVE_WITNESSES,
});

function boundedPositiveInteger(value: number | undefined, fallback: number, maximum: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(1, Math.trunc(value ?? fallback)));
}

export function resolveLimits(
  overrides: Partial<StudioLiveGesturePreviewStoreLimits> | undefined,
): StudioLiveGesturePreviewStoreLimits {
  const maxActiveGestures = boundedPositiveInteger(
    overrides?.maxActiveGestures,
    DEFAULT_GESTURE_PREVIEW_LIMITS.maxActiveGestures,
    STUDIO_LIVE_GESTURE_PREVIEW_MAX_ACTIVE_GESTURES,
  );
  const maxSamplesPerGesture = boundedPositiveInteger(
    overrides?.maxSamplesPerGesture,
    DEFAULT_GESTURE_PREVIEW_LIMITS.maxSamplesPerGesture,
    STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE,
  );
  return Object.freeze({
    maxPeers: boundedPositiveInteger(
      overrides?.maxPeers,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxPeers,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_PEERS,
    ),
    maxActiveGestures,
    maxGesturesPerPeer: boundedPositiveInteger(
      overrides?.maxGesturesPerPeer,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxGesturesPerPeer,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_GESTURES_PER_PEER,
    ),
    maxSamplesPerGesture,
    maxTotalSamples: boundedPositiveInteger(
      overrides?.maxTotalSamples,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxTotalSamples,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE * maxActiveGestures,
    ),
    maxSettlingGestures: boundedPositiveInteger(
      overrides?.maxSettlingGestures,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxSettlingGestures,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_GESTURES,
    ),
    maxSettlingSamples: boundedPositiveInteger(
      overrides?.maxSettlingSamples,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxSettlingSamples,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_SETTLING_SAMPLES,
    ),
    maxTombstones: boundedPositiveInteger(
      overrides?.maxTombstones,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxTombstones,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_TOMBSTONES,
    ),
    maxAuthoritativeWitnesses: boundedPositiveInteger(
      overrides?.maxAuthoritativeWitnesses,
      DEFAULT_GESTURE_PREVIEW_LIMITS.maxAuthoritativeWitnesses,
      STUDIO_LIVE_GESTURE_PREVIEW_MAX_AUTHORITATIVE_WITNESSES,
    ),
  });
}

function canonicalJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonicalJsonValue(child)]),
  );
}

export function payloadFingerprint(payload: StudioLiveGesturePreviewPayload): string {
  return JSON.stringify(canonicalJsonValue(payload));
}

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const point = character.codePointAt(0) ?? 0;
    if (point <= 0x1f || (point >= 0x7f && point <= 0x9f)) return true;
  }
  return false;
}

export function isSafePreviewIdentifier(value: string): boolean {
  return value.length > 0
    && value.length <= STUDIO_LIVE_GESTURE_PREVIEW_LIMITS.identifierLength
    && value === value.trim()
    && !containsControlCharacter(value);
}

export function studioLiveGesturePreviewKey(
  senderSessionId: string,
  gestureId: string,
): string {
  return `${senderSessionId.length}:${senderSessionId}${gestureId}`;
}

export function authoritativeProjectionWitnessKey(pageId: string, gestureId: string): string {
  return `${pageId.length}:${pageId}${gestureId}`;
}

export function sampleCount(samples: StudioLiveGesturePreviewSamples | undefined): number {
  return samples ? samples.points.length / 2 : 0;
}

export function retouchSampleCount(retouch: StudioLiveGesturePreviewRetouch | undefined): number {
  return retouch ? retouch.points.length / 2 : 0;
}

export function sampleChannelSchema(samples: StudioLiveGesturePreviewSamples): string {
  return STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS
    .filter((key) => samples[key] !== undefined)
    .join("|");
}

export function appendSamples(
  current: StudioLiveGesturePreviewSamples | undefined,
  suffix: StudioLiveGesturePreviewSamples,
): StudioLiveGesturePreviewSamples {
  const next: Record<string, unknown> = {
    startIndex: 0,
    points: [...(current?.points ?? []), ...suffix.points],
  };
  for (const key of STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS) {
    const channel = suffix[key];
    if (channel === undefined) continue;
    next[key] = [...((current?.[key] as readonly number[] | undefined) ?? []), ...channel];
  }
  return deepFreeze(next as unknown as StudioLiveGesturePreviewSamples);
}

export function sampleTimeSuffixIsMonotonic(
  current: StudioLiveGesturePreviewSamples | undefined,
  suffix: StudioLiveGesturePreviewSamples,
): boolean {
  const prior = current?.sampleTimeOffsets;
  const next = suffix.sampleTimeOffsets;
  if (!prior || prior.length === 0 || !next || next.length === 0) return true;
  return next[0]! >= prior[prior.length - 1]!;
}

export function sameRetouchSchema(
  current: StudioLiveGesturePreviewRetouch,
  suffix: StudioLiveGesturePreviewRetouch,
): boolean {
  return current.tool === suffix.tool
    && current.radiusNorm === suffix.radiusNorm
    && current.strength === suffix.strength;
}

export function appendRetouch(
  current: StudioLiveGesturePreviewRetouch | undefined,
  suffix: StudioLiveGesturePreviewRetouch,
): StudioLiveGesturePreviewRetouch {
  return deepFreeze({
    ...suffix,
    startIndex: 0,
    points: [...(current?.points ?? []), ...suffix.points],
  });
}
