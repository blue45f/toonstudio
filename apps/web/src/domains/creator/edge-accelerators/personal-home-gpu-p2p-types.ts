/**
 * 개인 홈 CPU+GPU 암호화 WebRTC P2P 원격 렌더 팜 공용 상수·계약 타입 정의.
 */

export const HOME_P2P_PROTOCOL_VERSION = "toonstudio-home-p2p/1" as const;
export const HOME_P2P_CIPHER_SUITE = "ECDH-P256-HKDF-SHA256-AES-256-GCM" as const;
export const HOME_P2P_DEFAULT_CHUNK_BYTES = 64 * 1024;
export const HOME_P2P_MAX_CHUNK_BYTES = 64 * 1024;
export const HOME_P2P_MAX_CHUNKS_PER_JOB = 4096;
export const HOME_P2P_QR_MIN_TTL_MS = 30_000;
export const HOME_P2P_QR_MAX_TTL_MS = 10 * 60 * 1000;
export const HOME_P2P_DEFAULT_QR_TTL_MS = 3 * 60 * 1000;
export const MAX_PERSONAL_RENDER_POOL_NODES = 4;
export const MAX_CONTROL_ONLY_OVER_TURN_BYTES = 16 * 1024;
export const MAX_SESSION_TURN_CONTROL_BYTES = 256 * 1024;
export const TURN_FREE_MONTHLY_LIMIT_GB = 1_000;
export const TURN_FREE_SAFETY_CEILING_GB = 800;
export const TURN_FREE_MAX_CONFIGURABLE_CEILING_GB = 950;
export const DEFAULT_OFFLOAD_HEARTBEAT_TIMEOUT_MS = 12_000;
export const CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT = 1000;
export const CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS = 60;
export const LAN_DIRECT_ESTIMATED_RTT_MS = 2;

export const FREE_PUBLIC_STUN_SERVERS = Object.freeze([
  "stun:stun.cloudflare.com:3478",
  "stun:stun.l.google.com:19302",
] as const);

export const SAFE_SESSION_AND_PREFERENCE_STORES = Object.freeze([
  "opfs-indexeddb",
  "signed-stateless-cookie",
  "onpod-pg17-explicit",
] as const);

export const HOME_P2P_DUAL_CHANNELS = Object.freeze({
  control: Object.freeze({
    label: "control" as const,
    ordered: true,
    reliable: true,
    maxRetransmits: null,
    maxMessageBytes: MAX_CONTROL_ONLY_OVER_TURN_BYTES,
    purpose: "작업 DAG·3D 씬 패치·Blender/WebGPU 셰이더 파라미터·진행률·열/VRAM 하트비트",
  }),
  tiles: Object.freeze({
    label: "tiles" as const,
    ordered: false,
    reliable: false,
    maxRetransmits: 2,
    maxChunkBytes: HOME_P2P_MAX_CHUNK_BYTES,
    fastCdcDeltaEnabled: true,
    purpose: "4K 타일 분산 입력/출력 전송 및 64KB 청크 SHA-256 무결성 검증",
  }),
});

export type HomePeerTrustScope = "same-account-device" | "nda-authorized-teammate";
export type HomePeerRole = "initiator" | "responder";
export type HomePeerDirection = "initiator-to-responder" | "responder-to-initiator";
export type SasConfirmationChannel = "out-of-band-visual-or-voice" | "in-band-webrtc" | "signaling-server";
export type ViewportPreviewCodec = "AV1" | "VP9" | "H.264";
export type IceCandidateKind = "host" | "srflx" | "prflx" | "relay";
export type P2pTransferPayloadKind =
  | "control-signal"
  | "tile-binary"
  | "video-4k-frame"
  | "media-stream"
  | "model-weights";
export type DataChannelReadyState = "connecting" | "open" | "closing" | "closed";
export type NodeThermalState = "nominal" | "fair" | "serious" | "critical";
export type ManuscriptVisibility = "unpublished-private" | "draft-local" | "public-published";

export type RenderWorkloadKind =
  | "npr-3d-pass"
  | "blender-cycles-render"
  | "webgpu-upscale"
  | "onnx-inference"
  | "wasm64-raster-composite"
  | "audio-mixdown"
  | "batch-export-encode"
  | "hybrid-scene-tile-render";

export type RenderDestinationKind =
  | "local-webgpu"
  | "local-wasm64"
  | "home-gpu-p2p"
  | "onpod-credit-safety-pin"
  | "cloud-gpu"
  | "third-party-relay"
  | "public-cdn"
  | "cloudflare-kv";

export type StorageDataCategory =
  | "session"
  | "user-settings"
  | "draft-autosave"
  | "studio-preferences"
  | "read-only-edge-manifest";

export type SafeStorageTargetKind = (typeof SAFE_SESSION_AND_PREFERENCE_STORES)[number];
export type StorageTargetKind = SafeStorageTargetKind | "cloudflare-kv" | (string & {});

export interface HomePeerEcdhKeyPair {
  readonly publicKey: CryptoKey;
  readonly privateKey: CryptoKey;
  readonly publicKeyRaw: Uint8Array;
  readonly publicKeyBase64Url: string;
}

export interface DirectionalHomePeerSessionKeys {
  readonly role: HomePeerRole;
  readonly sessionId: string;
  readonly sendDirection: HomePeerDirection;
  readonly receiveDirection: HomePeerDirection;
  readonly sendKey: CryptoKey;
  readonly receiveKey: CryptoKey;
}

export interface HomePeerQrPairingPayload {
  readonly protocol: typeof HOME_P2P_PROTOCOL_VERSION;
  readonly cipherSuite: typeof HOME_P2P_CIPHER_SUITE;
  readonly sessionId: string;
  readonly issuerDeviceId: string;
  /** QR이 주장한 신뢰 범위(미검증 — 반드시 계정 인증서 또는 대면 SAS 확인으로 확정해야 함). */
  readonly unverifiedClaimedTrustScope: HomePeerTrustScope;
  readonly trustVerified: false;
  readonly publicKeyBase64Url: string;
  readonly publicKeyCommitmentHex: string;
  readonly sessionNonceHex: string;
  readonly stunServers: readonly string[];
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

export interface QrPairingDecodeResult {
  readonly ok: boolean;
  readonly payload: HomePeerQrPairingPayload | null;
  readonly reason: string | null;
}

export interface AesGcmEncryptedEnvelope {
  readonly cipherSuite: typeof HOME_P2P_CIPHER_SUITE;
  readonly sessionId: string;
  readonly direction: HomePeerDirection;
  readonly sequenceNumber: number;
  readonly ivBase64Url: string;
  readonly ciphertextBase64Url: string;
  readonly aadText: string;
}

export interface FastCdcChunkEntry {
  readonly index: number;
  readonly offset: number;
  readonly length: number;
  readonly sha256Hex: string;
  readonly changed: boolean;
  readonly bytes: Uint8Array;
}

export interface FastCdcDeltaPlan {
  readonly totalBytes: number;
  readonly totalChunks: number;
  readonly changedChunks: readonly FastCdcChunkEntry[];
  readonly reusedChunksCount: number;
  readonly bytesToTransmit: number;
  readonly bytesSavedByDelta: number;
  readonly deltaSavingsPercent: number;
}

export interface VerifiedTileChunk {
  readonly jobId: string;
  readonly sequenceIndex: number;
  readonly totalChunks: number;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly chunkSha256Hex: string;
  readonly payload: Uint8Array;
}

export interface VerifiedTileChunkBundle {
  readonly jobId: string;
  readonly totalBytes: number;
  readonly totalSha256Hex: string;
  readonly chunkSizeBytes: number;
  readonly chunks: readonly VerifiedTileChunk[];
}

export interface TileChunkReassemblyResult {
  readonly ok: boolean;
  readonly payload: Uint8Array | null;
  readonly computedTotalSha256Hex: string | null;
  readonly corruptedChunkIndexes: readonly number[];
  readonly missingChunkIndexes: readonly number[];
  readonly reason: string | null;
}

export interface HardwareViewportPreviewRequest {
  readonly supportedHardwareCodecs: readonly ViewportPreviewCodec[];
  readonly supportedSoftwareCodecs?: readonly ViewportPreviewCodec[];
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly targetFps?: number;
  readonly maxBitrateKbps?: number;
  readonly localIceCandidateType?: IceCandidateKind;
  readonly remoteIceCandidateType?: IceCandidateKind;
}

export interface HardwareViewportPreviewPlan {
  readonly enabled: boolean;
  readonly selectedCodec: ViewportPreviewCodec;
  readonly hardwareAccelerated: boolean;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly bitrateKbps: number;
  readonly lowLatencyProfile: "ultra-low-latency-p2p";
  readonly fallbackTarget?: "local-webgpu";
  readonly notes: string;
}

export interface PresenceRegisteredDevice {
  readonly deviceId: string;
  readonly accountId: string;
  readonly displayName: string;
  readonly online: boolean;
  readonly sameLanSubnet?: boolean;
  readonly lastSeenAgeMs: number;
  /** 계정 마스터 서명으로 검증된 기기 공개키 인증서 보유 여부. */
  readonly accountSignedDeviceCertVerified?: boolean;
}

export interface EffortlessPairingInput {
  readonly localAccountId: string;
  readonly targetPeerScope: HomePeerTrustScope;
  readonly presenceDevices: readonly PresenceRegisteredDevice[];
  readonly sameLanDetected?: boolean;
  readonly wakeLockApiAvailable?: boolean;
}

export interface EffortlessPairingPlan {
  readonly stage: "same-account-one-click" | "qr-sas-10s-pairing";
  readonly discoverySource: "cloudflare-durable-object-presence" | "qr-sas-handshake";
  readonly deviceKeyAuthMode: "account-signed-device-cert" | "ecdh-sas-required";
  readonly requiredUserClicks: number;
  readonly estimatedSetupSeconds: number;
  readonly requiresPortForwardingOrIpInput: false;
  readonly requiresSasConfirmation: boolean;
  readonly matchedDeviceId: string | null;
  readonly lanDirectEligible: boolean;
  readonly estimatedLatencyMs: number;
  readonly stunRoundTripRequired: boolean;
  readonly iceServers: readonly string[];
  readonly wakeLockGuidance: Readonly<{
    supported: boolean;
    recommendedAction: string;
    apiCall: "navigator.wakeLock.request('screen')" | "manual-power-setting-fallback";
  }>;
  readonly userInstructionKo: string;
}

export interface HomePoolNodeState {
  readonly nodeId: string;
  readonly label: string;
  readonly deviceClass: "desktop-pc" | "mac-studio" | "laptop";
  readonly trustScope: HomePeerTrustScope | "untrusted-third-party" | "cloud-worker";
  readonly online: boolean;
  readonly e2eeVerified: boolean;
  readonly sasVerified: boolean;
  readonly accountSignedDeviceCertVerified?: boolean;
  /** RTCPeerConnection.getStats()의 선택된 ICE 후보 쌍 — 양쪽 모두 검사해야 TURN 우회를 차단할 수 있다. */
  readonly localIceCandidateType: IceCandidateKind;
  readonly remoteIceCandidateType: IceCandidateKind;
  readonly sessionTurnBytesUsed?: number;
  readonly controlChannelState: DataChannelReadyState;
  readonly tilesChannelState: DataChannelReadyState;
  readonly rttMs: number;
  readonly queueDepth: number;
  readonly lastHeartbeatAgeMs: number;
  readonly gpu: Readonly<{
    availableVramMb: number;
    totalVramMb: number;
    vramUtilizationRatio: number;
    tflops: number;
    supportsWebGpu: boolean;
    supportsBlenderCycles: boolean;
    supportsOnnx: boolean;
  }>;
  readonly cpu: Readonly<{
    logicalCores: number;
    supportsWasm64Simd: boolean;
    freeMemoryMb: number;
  }>;
  readonly powerAndThermal: Readonly<{
    onBattery: boolean;
    batteryPercent: number;
    temperatureC: number;
    thermalState: NodeThermalState;
  }>;
}

export interface HomePoolSafetyThresholds {
  readonly heartbeatTimeoutMs?: number;
  readonly minBatteryPercentOnBattery?: number;
  readonly maxTemperatureC?: number;
  readonly maxVramUtilizationRatio?: number;
  readonly minRequiredVramMb?: number;
  readonly maxSessionTurnBytes?: number;
}

export interface IceZeroOverageDecision {
  readonly allowed: boolean;
  readonly code:
    | "ALLOWED_LAN_HOST_DIRECT"
    | "ALLOWED_STUN_DIRECT_P2P"
    | "ALLOWED_CONTROL_ONLY_OVER_TURN"
    | "BLOCKED_LARGE_RENDER_OVER_TURN"
    | "BLOCKED_HEAVY_MEDIA_OVER_TURN"
    | "BLOCKED_TURN_SESSION_BUDGET_EXCEEDED"
    | "BLOCKED_TURN_MONTHLY_FREE_CAP_REACHED"
    | "BLOCKED_UNENCRYPTED_TURN_RELAY"
    | "BLOCKED_E2EE_CHUNK_CAP_EXCEEDED"
    | "INVALID_PAYLOAD_BYTES";
  readonly transportPath: "lan-host-direct" | "stun-direct-p2p" | "turn-control-only" | "local-fallback";
  readonly fallbackTarget?: "local-webgpu" | "local-wasm64";
  readonly forceStunOnly?: boolean;
  readonly turnBytesConsumed: number;
  readonly cumulativeTurnBytes: number;
  readonly overageCostKrw: 0;
  readonly reason: string;
}

export interface P2pPayloadTurnGuardInput {
  readonly localCandidateType: IceCandidateKind;
  readonly remoteCandidateType: IceCandidateKind;
  readonly channel: "control" | "tiles";
  readonly payloadKind: P2pTransferPayloadKind;
  readonly payloadBytes: number;
  readonly chunkBytes?: number;
  readonly e2eeVerified: boolean;
  readonly sessionTurnBytesUsed?: number;
  readonly maxSessionTurnBytes?: number;
  readonly monthlyTurnUsedGb?: number | null;
  readonly monthlyTurnSafetyCeilingGb?: number;
  readonly preferCpuLocalFallback?: boolean;
}

export interface P2pPayloadTurnGuardResult extends IceZeroOverageDecision {
  readonly payloadKind: P2pTransferPayloadKind;
  readonly recommendedIceServers: readonly string[];
  readonly maxPermittedChunkBytes: number;
}

export interface RenderTileTask {
  readonly tileId: string;
  readonly estimatedPayloadBytes: number;
  readonly completed?: boolean;
}

export interface TileNodeAssignment {
  readonly tileId: string;
  readonly assignedTarget: "home-gpu-p2p" | "local-webgpu" | "local-wasm64";
  readonly nodeId: string | null;
  readonly channel: "tiles" | "local";
  readonly estimatedPayloadBytes: number;
}

export interface NodeHealthAssessment {
  readonly nodeId: string;
  readonly eligible: boolean;
  readonly weightedScore: number;
  readonly gpuScore: number;
  readonly cpuScore: number;
  readonly disqualificationCode:
    | null
    | "INVALID_TELEMETRY"
    | "UNTRUSTED_OWNERSHIP"
    | "OFFLINE_OR_TIMEOUT"
    | "E2EE_OR_AUTH_UNVERIFIED"
    | "CHANNEL_NOT_OPEN"
    | "BLOCKED_LARGE_RENDER_OVER_TURN"
    | "THERMAL_LIMIT_EXCEEDED"
    | "LOW_BATTERY_LIMIT"
    | "VRAM_LIMIT_EXCEEDED"
    | "MISSING_WORKLOAD_CAPABILITY";
  readonly reason: string;
}

export interface HonestFallbackReceipt {
  readonly executionMode: "home-p2p-pool" | "local-webgpu" | "local-wasm64" | "onpod-credit-safety-pin";
  readonly fallbackTriggered: boolean;
  readonly fallbackReasons: readonly string[];
  readonly manuscriptExposedToCloud: boolean;
  readonly turnBytesConsumed: number;
  readonly cardOverageKrw: 0;
  readonly onpodCreditEstimatedKrw: number;
  readonly onpodCreditCapEnforced: boolean;
  readonly summaryKo: string;
}

export interface HomePoolDistributionInput {
  readonly jobId: string;
  readonly workloadKind: RenderWorkloadKind;
  readonly manuscriptVisibility: ManuscriptVisibility;
  readonly tiles: readonly RenderTileTask[];
  readonly nodes: readonly HomePoolNodeState[];
  readonly thresholds?: HomePoolSafetyThresholds;
  readonly exceedsLocalWebGpuBudget?: boolean;
  readonly explicitOnpodBurstApproval?: boolean;
  readonly availableOnpodCreditKrw?: number;
  readonly monthlyOnpodCreditCapKrw?: number;
  readonly estimatedOnpodJobCreditKrw?: number;
}

export interface HomePoolDistributionPlan {
  readonly ok: boolean;
  readonly jobId: string;
  readonly workloadKind: RenderWorkloadKind;
  readonly cipherSuite: typeof HOME_P2P_CIPHER_SUITE;
  readonly activeHomeNodeIds: readonly string[];
  readonly assignments: readonly TileNodeAssignment[];
  readonly nodeAssessments: readonly NodeHealthAssessment[];
  readonly receipt: HonestFallbackReceipt;
  readonly blockedErrors: readonly string[];
}

export interface RedispatchResult {
  readonly redispatchedTileIds: readonly string[];
  readonly preservedCompletedTileIds: readonly string[];
  readonly evacuatedNodeIds: readonly string[];
  readonly updatedAssignments: readonly TileNodeAssignment[];
  readonly localFallbackTileIds: readonly string[];
  readonly reasons: readonly string[];
}

export interface ManuscriptBoundaryCheckResult {
  readonly allowed: boolean;
  readonly code: "ALLOWED_PERSONAL_BOUNDARY" | "ALLOWED_PUBLIC_ASSET" | "MANUSCRIPT_CLOUD_EXFILTRATION_BLOCKED";
  readonly reason: string;
}

export interface CloudflareKvGuardResult {
  readonly allowed: boolean;
  readonly code:
    | "ALLOWED_SAFE_STORE"
    | "ALLOWED_READ_ONLY_MANIFEST"
    | "FORBIDDEN_CLOUDFLARE_KV_SESSION_OR_SETTINGS_WRITE"
    | "FORBIDDEN_UNAPPROVED_STORE";
  readonly targetStore: StorageTargetKind;
  readonly dataCategory: StorageDataCategory;
  readonly recommendedStores: readonly SafeStorageTargetKind[];
  readonly reason: string;
}
