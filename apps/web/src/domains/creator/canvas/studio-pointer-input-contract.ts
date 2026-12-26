/**
 * Pointer Events normalization contracts, limits, session types, and capture
 * boundary interfaces for Studio drawing input.
 */

export interface StudioPointerEventLike {
  pointerId?: unknown;
  pointerType?: unknown;
  isPrimary?: unknown;
  button?: unknown;
  /** Bitmask: 1 = left. Present on PointerEvent/MouseEvent during drag. */
  buttons?: unknown;
  clientX?: unknown;
  clientY?: unknown;
  pressure?: unknown;
  tangentialPressure?: unknown;
  tiltX?: unknown;
  tiltY?: unknown;
  altitudeAngle?: unknown;
  azimuthAngle?: unknown;
  twist?: unknown;
  width?: unknown;
  height?: unknown;
  timeStamp?: unknown;
  getCoalescedEvents?: unknown;
  getPredictedEvents?: unknown;
}

export const STUDIO_POINTER_SAMPLE_CHANNELS_V2_LIMITS = Object.freeze({
  maxClientCoordinateAbsolute: 1_000_000,
  maxContactDimension: 65_536,
  maxPointerId: 0xffff_ffff,
  maxSourceTimeMilliseconds: Number.MAX_SAFE_INTEGER,
} as const);

export type StudioPointerSampleAuthorityV2 =
  | "authoritative"
  | "predicted-preview";

/**
 * Plain, renderer-neutral Pointer Events channels.
 *
 * `pointerId` identifies only the active pointer stream. It is not a hardware/device identifier,
 * and this contract intentionally has no `persistentDeviceId` or vendor-specific fields.
 */
export interface StudioNormalizedPointerSampleChannelsV2 {
  readonly authority: StudioPointerSampleAuthorityV2;
  readonly persistence: "durable" | "preview-only";
  readonly pointerId: number;
  readonly pointerType: "pen" | "touch" | "mouse" | "unknown";
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  /** Pointer Events altitude in radians: 0 (parallel) through PI / 2 (perpendicular). */
  readonly altitudeAngle: number;
  /** Pointer Events clockwise azimuth in radians, normalized to [0, 2 * PI). */
  readonly azimuthAngle: number;
  /** Pointer Events clockwise barrel rotation in degrees, normalized to [0, 360). */
  readonly twist: number;
  /** Contact geometry in CSS pixels. */
  readonly contactWidth: number;
  readonly contactHeight: number;
  /** Browser event timestamp. Durable only when `authority === "authoritative"`. */
  readonly sourceTimeMilliseconds: number;
}

export type StudioPointerSampleChannelsV2FailureReason =
  | "invalid-contact-geometry"
  | "invalid-coordinate"
  | "invalid-orientation"
  | "invalid-pointer"
  | "invalid-pressure"
  | "invalid-timestamp";

export type StudioPointerSampleChannelsV2Result =
  | Readonly<{
      ok: true;
      value: StudioNormalizedPointerSampleChannelsV2;
    }>
  | Readonly<{
      ok: false;
      reason: StudioPointerSampleChannelsV2FailureReason;
    }>;

export interface StudioStrokePointerSession {
  readonly pointerId: number;
  readonly pointerType: "pen" | "touch" | "mouse" | "unknown";
  /**
   * Durable ink follows the processed Pointer Events stream. Its coalesced list restores hardware
   * samples without the extra jitter/duplicate topology of a parallel raw-update subscription.
   */
  readonly moveTransport: "pointermove";
  /** Exact normalized identity of the last stored sample, used only for adjacent deduplication. */
  readonly lastAuthoritativeSample: StudioPointerSampleIdentity;
  /**
   * Identities exposed by the immediately preceding processed delivery, in native order.
   *
   * Browser coalescing windows commonly overlap (`[a,b,c]` then `[b,c,d]`). Remembering one
   * ordered delivery lets us remove only the contiguous replay prefix. It is deliberately not a
   * whole-stroke set: reduced/zero-timestamp devices must be able to revisit the same coordinate
   * later in the delivery or after moving away.
   */
  readonly previousAuthoritativeDelivery: readonly StudioPointerSampleIdentity[];
}

export interface StudioPointerSampleIdentity {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly timeStamp: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly altitudeAngle: number;
  readonly azimuthAngle: number;
  readonly twist: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioStrokePointerBatch<T extends StudioPointerEventLike> {
  /** Hardware-backed samples safe to store in the document, in browser delivery order. */
  readonly authoritative: readonly T[];
  /** Forward estimates safe only for the transient preview. */
  readonly predicted: readonly T[];
  readonly session: StudioStrokePointerSession;
  /** Hot-path counters used by correctness/performance tests and optional input telemetry. */
  readonly diagnostics: StudioStrokePointerBatchDiagnostics;
}

export interface StudioStrokePointerBatchDiagnostics {
  /** Valid hardware candidates exposed by the browser, before replay/duplicate filtering. */
  readonly authoritativeCandidateCount: number;
  readonly authoritativeAcceptedCount: number;
  /** Adjacent exact identities repeated inside one delivery or at the authoritative endpoint. */
  readonly duplicateCount: number;
  /** Exact identities replayed from the immediately preceding coalesced delivery. */
  readonly overlapReplayCount: number;
  /** Equality comparisons spent finding the ordered overlap; bounded linearly by both deliveries. */
  readonly overlapComparisonCount: number;
  /** New coordinates whose native timestamp moved backwards. Geometry remains in delivery order. */
  readonly authoritativeTimeRegressionCount: number;
  /** Largest accepted hardware gap in CSS pixels, including the prior authoritative endpoint. */
  readonly maximumAuthoritativeGap: number;
  readonly predictedAcceptedCount: number;
  readonly predictedDuplicateCount: number;
  /** Predictions behind the authoritative timestamp are suppressed instead of kinking the tip. */
  readonly predictedBehindAuthorityCount: number;
}

export interface StudioPointerCaptureTarget {
  setPointerCapture?: (pointerId: number) => void;
  hasPointerCapture?: (pointerId: number) => boolean;
  releasePointerCapture?: (pointerId: number) => void;
}

export interface StudioStrokeMoveTransportClaim {
  readonly accepted: boolean;
  readonly session: StudioStrokePointerSession;
}

export type StudioPointerCaptureLossOutcome = "foreign" | "retain" | "finish";
