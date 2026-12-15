/**
 * WebRTC 초저지연 듀얼스크린 독자 미러 · 음성 캔버스 디렉터 · 비생체 어댑티브 크롬 ·
 * 독자 펄스 오버레이 & 무비용 P2P 벡터 브로드캐스트 공통 계약 타입.
 */

export type WebRtcChannelRole = "reliable-control" | "unreliable-realtime";

export type ReliableChannelPurpose =
  | "qr-pairing-handshake"
  | "layer-tool-sync"
  | "reaction-pins"
  | "published-episode-p2p-cdn-chunks";

export type UnreliableChannelPurpose =
  | "stylus-240hz-pen-packets"
  | "gyro-25d-parallax-tilt"
  | "delta-tile-mirror-frames"
  | "vector-stroke-live-broadcast";

export interface WebRtcDataChannelSpec {
  readonly label: string;
  readonly role: WebRtcChannelRole;
  readonly ordered: boolean;
  readonly maxRetransmits: number | null;
  readonly priority: "high" | "realtime";
  readonly purposes: readonly (ReliableChannelPurpose | UnreliableChannelPurpose)[];
}

export const WEBRTC_DUAL_CHANNEL_TOPOLOGY = {
  "reliable-control": {
    label: "toonstudio-reliable-control",
    role: "reliable-control",
    ordered: true,
    maxRetransmits: null,
    priority: "high",
    purposes: [
      "qr-pairing-handshake",
      "layer-tool-sync",
      "reaction-pins",
      "published-episode-p2p-cdn-chunks",
    ],
  },
  "unreliable-realtime": {
    label: "toonstudio-unreliable-realtime",
    role: "unreliable-realtime",
    ordered: false,
    maxRetransmits: 0,
    priority: "realtime",
    purposes: [
      "stylus-240hz-pen-packets",
      "gyro-25d-parallax-tilt",
      "delta-tile-mirror-frames",
      "vector-stroke-live-broadcast",
    ],
  },
} as const satisfies Readonly<Record<WebRtcChannelRole, WebRtcDataChannelSpec>>;

export type CompanionDeviceOrientation = "portrait" | "landscape";

export type CompanionDeviceMode = "reader-live-mirror" | "left-hand-tourbox-palette";

export interface CompanionDeviceModeState {
  readonly orientation: CompanionDeviceOrientation;
  readonly mode: CompanionDeviceMode;
  readonly viewportAspectRatio: number;
  readonly supports240HzStylus: boolean;
  readonly activeTouchControls: readonly string[];
  readonly labelKo: string;
  readonly descriptionKo: string;
}

export interface MirrorReactionPin {
  readonly id: string;
  readonly cutIndex: number;
  readonly xNorm: number;
  readonly yNorm: number;
  readonly emojiTag: "spark" | "laugh" | "gasp" | "note";
  readonly authorLabel: string;
  readonly createdAtMs: number;
}

export interface GyroParallaxTiltPacket {
  readonly seq: number;
  readonly pitchDeg: number;
  readonly rollDeg: number;
  readonly yawDeg: number;
  readonly depthLayerGain: number;
  readonly timestampMs: number;
}

export interface DeltaTileMirrorFrame {
  readonly frameSeq: number;
  readonly cutIndex: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly encodedByteLength: number;
  readonly timestampMs: number;
}

export type ReliableControlMessage =
  | { readonly kind: "layer-sync"; readonly activeLayerId: string; readonly opacity: number }
  | { readonly kind: "tool-sync"; readonly toolId: string; readonly sizePx: number }
  | { readonly kind: "reaction-pin"; readonly pin: MirrorReactionPin }
  | { readonly kind: "cdn-chunk-request"; readonly episodeId: string; readonly chunkId: string; readonly sha256Hex: string };

export const QR_PAIRING_PROTOCOL_PREFIX = "TSRTC1" as const;
export const QR_PAIRING_VERSION = 1 as const;
export const QR_PAIRING_MIN_TTL_MS = 5_000 as const;
export const QR_PAIRING_MAX_TTL_MS = 900_000 as const;
export const QR_PAIRING_MAX_CLOCK_SKEW_MS = 60_000 as const;

export interface WebRtcQrPairingOfferInput {
  readonly sessionId: string;
  readonly hostPeerId: string;
  readonly roomCode: string;
  readonly sdpFingerprint: string;
  readonly iceCandidatesSummary: readonly string[];
  readonly issuedAtMs: number;
  readonly ttlMs: number;
  readonly hostDeviceName: string;
  readonly initialOrientation: CompanionDeviceOrientation;
  /** 테스트·결정적 검증 전용 논스 오버라이드. 미지정 시 128비트 CSPRNG 논스를 생성한다. */
  readonly nonceHexOverride?: string;
}

export interface WebRtcQrPairingPayload {
  readonly version: 1;
  readonly sessionId: string;
  readonly hostPeerId: string;
  readonly roomCode: string;
  readonly sdpFingerprint: string;
  readonly iceCandidatesSummary: readonly string[];
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly nonceHex: string;
  readonly macHex: string;
  readonly hostDeviceName: string;
  readonly initialOrientation: CompanionDeviceOrientation;
}

export interface WebRtcQrDecodeOptions {
  /** 소비된 논스 재사용(Replay) 차단 저장소 (`${sessionId}:${nonceHex}` -> `expiresAtMs`). */
  readonly consumedNonces?: Map<string, number>;
}

export type WebRtcQrDecodeFailureReason =
  | "invalid-secret"
  | "invalid-timestamp"
  | "invalid-prefix"
  | "malformed-payload"
  | "unsupported-version"
  | "invalid-fields"
  | "clock-skew"
  | "expired"
  | "tampered-signature"
  | "replayed";

export type WebRtcQrDecodeResult =
  | {
      readonly ok: true;
      readonly payload: WebRtcQrPairingPayload;
      readonly remainingTtlMs: number;
    }
  | {
      readonly ok: false;
      readonly reason: WebRtcQrDecodeFailureReason;
      readonly messageKo: string;
    };

export const STYLUS_DATAGRAM_BYTES = 24 as const;
export const STYLUS_DATAGRAM_VERSION = 1 as const;
export const STYLUS_TARGET_POLL_HZ = 240 as const;
export const STYLUS_MAX_FORWARD_SEQ_JUMP = 1200 as const;
export const STYLUS_HALF_SEQ_SPACE = 0x80000000 as const;

export type StylusPacketPhase = "hover" | "down" | "move" | "up";

export interface StylusDatagramPacket {
  readonly seq: number;
  readonly timestampMs: number;
  readonly phase: StylusPacketPhase;
  readonly isEraserEnd: boolean;
  readonly pointerId: number;
  readonly xNorm: number;
  readonly yNorm: number;
  readonly pressure: number;
  readonly tiltXDeg: number;
  readonly tiltYDeg: number;
  readonly barrelRollDeg: number;
}

export type StylusDatagramDecodeResult =
  | { readonly ok: true; readonly packet: StylusDatagramPacket }
  | { readonly ok: false; readonly reason: "invalid-length" | "unsupported-version" | "checksum-mismatch" };

export interface StylusStreamFilterState {
  readonly lastAcceptedSeq: number | null;
  readonly lastAcceptedSeqByPointer: Readonly<Record<number, number>>;
  readonly acceptedCount: number;
  readonly droppedStaleCount: number;
  readonly droppedDuplicateCount: number;
  readonly droppedInvalidJumpCount: number;
  readonly droppedInvalidCount: number;
  readonly resetCount: number;
}

export type StylusStreamIngestResult =
  | { readonly status: "accepted"; readonly packet: StylusDatagramPacket; readonly sequenceReset?: boolean }
  | { readonly status: "dropped-stale"; readonly seq: number; readonly lastAcceptedSeq: number; readonly pointerId: number }
  | { readonly status: "dropped-duplicate"; readonly seq: number; readonly pointerId: number }
  | { readonly status: "dropped-invalid-jump"; readonly seq: number; readonly lastAcceptedSeq: number; readonly delta: number; readonly pointerId: number }
  | { readonly status: "dropped-invalid"; readonly reason: "invalid-length" | "unsupported-version" | "checksum-mismatch" };

export const VECTOR_BROADCAST_MAX_KBPS = 15 as const;
export const VIDEO_1080P_BASELINE_KBPS = 625 as const;

export interface VectorBroadcastPoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly timestampMs: number;
}

export interface VectorStrokeBroadcastInput {
  readonly strokeId: number;
  readonly brushId: string;
  readonly colorOklch: string;
  readonly widthPx: number;
  readonly layerIndex: number;
  readonly sampleRateHz: number;
  readonly points: readonly VectorBroadcastPoint[];
}

export interface VectorStrokeBroadcastChunk {
  readonly strokeId: number;
  readonly sampleCount: number;
  readonly durationMs: number;
  readonly payload: Uint8Array;
  readonly byteLength: number;
  readonly estimatedBytesPerSec: number;
  readonly estimatedKiloBytesPerSec: number;
  readonly video1080pBaselineKiloBytesPerSec: 625;
  readonly bandwidthSavingsRatio: number;
  readonly withinUltraLowBandwidthBudget: boolean;
  readonly maxBudgetKiloBytesPerSec: 15;
}

export interface UnpackedVectorStrokeChunk {
  readonly strokeId: number;
  readonly layerIndex: number;
  readonly widthPx: number;
  readonly sampleRateHz: number;
  readonly points: readonly { readonly x: number; readonly y: number; readonly pressure: number }[];
}

export type EpisodePublicationVisibility =
  | "unpublished"
  | "private-draft"
  | "scheduled"
  | "published";

export interface EpisodeCdnChunkDescriptor {
  readonly chunkId: string;
  readonly cutIndex: number;
  readonly byteLength: number;
  readonly sha256Hex: string;
}

export interface PublicWebRtcCdnRelayInput {
  readonly episodeId: string;
  readonly visibility: EpisodePublicationVisibility;
  readonly rightsCleared: boolean;
  readonly peerIds: readonly string[];
  readonly chunks: readonly EpisodeCdnChunkDescriptor[];
  readonly originBaseUrl: string;
}

export interface PublicWebRtcCdnChunkAssignment {
  readonly chunkId: string;
  readonly cutIndex: number;
  readonly peerId: string;
  readonly sha256Hex: string;
  readonly byteLength: number;
  readonly verifyHashBeforeRender: true;
}

export type PublicWebRtcCdnBlockReason =
  | "unpublished-manuscript-blocked"
  | "rights-not-cleared"
  | "invalid-chunk-hash"
  | "no-available-peers";

export interface PublicWebRtcCdnRelayPlan {
  readonly episodeId: string;
  readonly allowed: boolean;
  readonly channelRole: "reliable-control";
  readonly failClosedPolicy: "unpublished-never-relayed";
  readonly blockedReason: PublicWebRtcCdnBlockReason | null;
  readonly assignments: readonly PublicWebRtcCdnChunkAssignment[];
  readonly originFallbackChunks: readonly string[];
  readonly p2pOffloadRatio: number;
  readonly originEgressSavedBytes: number;
  readonly summaryKo: string;
}

export const VOICE_CONFIDENCE_THRESHOLD = 0.72 as const;

export type VoiceCommandLocale = "ko" | "en" | "mixed";

export type SpeechBalloonVoiceStyle = "normal" | "shout" | "thought";

export type VoiceStudioIntent =
  | { readonly kind: "set-brush-size"; readonly sizePx: number; readonly mode: "absolute" }
  | { readonly kind: "adjust-brush-size"; readonly deltaPx: number; readonly direction: "increase" | "decrease" }
  | { readonly kind: "select-eraser"; readonly sizePx: number | null }
  | { readonly kind: "undo"; readonly steps: number }
  | { readonly kind: "redo"; readonly steps: number }
  | { readonly kind: "flip-canvas"; readonly axis: "horizontal" | "vertical" }
  | { readonly kind: "rotate-canvas"; readonly angleDeg: number; readonly relative: boolean }
  | { readonly kind: "zoom-canvas"; readonly scalePct: number | null; readonly direction: "in" | "out" | "reset" | "absolute" }
  | { readonly kind: "add-speech-balloon"; readonly dialogueText: string; readonly style: SpeechBalloonVoiceStyle }
  | { readonly kind: "switch-layer"; readonly target: string }
  | { readonly kind: "navigate-cut"; readonly direction: "next" | "prev"; readonly steps: number };

export interface VoiceCommandParseInput {
  readonly transcript: string;
  readonly confidence: number;
  readonly isPenDown?: boolean;
  readonly localeHint?: VoiceCommandLocale;
}

export type VoiceCommandStatus =
  | "matched"
  | "deferred-while-pen-down"
  | "ignored-low-confidence"
  | "unrecognized";

export interface VoiceCommandParseResult {
  readonly status: VoiceCommandStatus;
  readonly transcript: string;
  readonly normalizedTranscript: string;
  readonly confidence: number;
  readonly confidenceThreshold: 0.72;
  readonly detectedLocale: VoiceCommandLocale;
  readonly intent: VoiceStudioIntent | null;
  readonly destructive: boolean;
  readonly deferWhilePenDown: boolean;
  readonly executionMode: "immediate" | "queue-until-pen-up" | "discarded";
  readonly summaryKo: string;
}

export const MIN_CANVAS_VIEWPORT_RATIO = 0.82 as const;
export const PRECISION_INKING_MIN_VIEWPORT_RATIO = 0.88 as const;

export type AdaptiveChromeLevel = "balanced" | "precision-inking" | "calm-recovery";

export interface NonBiometricTelemetryInput {
  readonly stylusPressureLoad: number;
  readonly viewportZoom: number;
  readonly sustainedInkingDurationSec: number;
  readonly undoBurstCountLast60s: number;
  readonly toolSwitchesLast60s: number;
  readonly activeTool: "pen" | "brush" | "eraser" | "balloon" | "select";
  readonly manualDrawerPinned?: boolean;
}

export interface NonBiometricAdaptiveChromeState {
  readonly isBiometricOrMedical: false;
  readonly cameraOrEyeTrackingUsed: false;
  readonly sensorPolicy: "stylus-and-canvas-telemetry-only";
  readonly chromeLevel: AdaptiveChromeLevel;
  readonly canvasViewportRatio: number;
  readonly collapseSidePanels: boolean;
  readonly collapseSecondaryToolbars: boolean;
  readonly visibleControlCount: number;
  readonly showUndoRecoveryHint: boolean;
  readonly collapsedPanelIds: readonly string[];
  readonly rationaleKo: string;
}

export type ReaderPulseDataSource =
  | "measured-reader-analytics"
  | "wave149-simulation-estimate";

export type CutPulseClassification = "peak-highlight" | "drop-off-risk" | "steady";

export interface CutReaderPulseSample {
  readonly cutIndex: number;
  readonly cutId: string;
  readonly avgDwellSec: number;
  readonly dropOffRatePct: number;
  readonly replayRatePct: number;
  readonly reactionCount: number;
}

export interface AnnotatedCutPulse extends CutReaderPulseSample {
  readonly classification: CutPulseClassification;
  readonly engagementScore: number;
  readonly heatOklchColor: string;
  readonly noteKo: string;
}

export interface NormalizedBoxRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CutFaceRegion extends NormalizedBoxRect {
  readonly id: string;
  readonly labelKo: string;
}

export interface BalloonLayoutRequest {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly dialogueText: string;
  readonly preferredWidth: number;
  readonly preferredHeight: number;
  readonly faceRegions: readonly CutFaceRegion[];
  readonly existingBalloons?: readonly NormalizedBoxRect[];
}

export interface SafeBalloonSlot extends NormalizedBoxRect {
  readonly anchorLabelKo: string;
  readonly faceOverlapArea: number;
  readonly existingBalloonOverlapArea: number;
  readonly hasZeroFaceOverlap: boolean;
  readonly marginFromNearestFace: number;
}

export interface BalloonLayoutSuggestion {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly dialogueText: string;
  readonly slot: SafeBalloonSlot;
}

export interface ReaderPulseAndSafeLayoutInput {
  readonly dataSource: ReaderPulseDataSource;
  readonly cuts: readonly CutReaderPulseSample[];
  readonly balloonRequests?: readonly BalloonLayoutRequest[];
}

export interface ReaderPulseAndSafeLayoutResult {
  readonly dataSource: ReaderPulseDataSource;
  readonly isMeasuredData: boolean;
  readonly sourceDisclosureBadgeKo: string;
  readonly cuts: readonly AnnotatedCutPulse[];
  readonly dropOffRiskCutIndices: readonly number[];
  readonly peakHighlightCutIndices: readonly number[];
  readonly averageDwellSec: number;
  readonly balloonSuggestions: readonly BalloonLayoutSuggestion[];
}
