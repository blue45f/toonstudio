/**
 * ToonMesh 제로-리크(Zero-Leak) P2P 연산 품앗이·카나리 검증·비현금성 스튜디오 크레딧 원장 및
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 컷-락 브리지 도메인 타입 계약.
 *
 * - 3단계 연산 라우팅 및 원고 보안 등급(Tier 1 로컬·홈팜 / Tier 2 커뮤니티 P2P 분할 타일 / Tier 3 옵트인 OnPod 버스트)
 * - 기기별 안전 정책(모바일: 충전·Wi-Fi·80% 이상·정상 발열·유휴 / 데스크톱: 동의·유휴·비위험 발열)
 * - 카나리 검증·비잔틴 평판·현금 환전 불가/비암호화폐 스튜디오 전용 크레딧 원장
 * - Wave 164 컷-락 리스 상태 머신을 Durable Objects JSON 프레임으로 직결하는 프로토콜 봉투 계약
 */

import type {
  AcquireCutStageLeaseRequest,
  AcquireCutStageLeaseResult,
  AssistantCapacityProfile,
  CutLockLeaseState,
  CutStagePatch,
  CutStagePatchMergeResult,
  EpisodeBurndownReport,
  EpisodeCutStageWorkItem,
  MergedCutStageSlotState,
  ReclaimExpiredLeasesResult,
  ReleaseCutStageLeaseRequest,
  ReleaseCutStageLeaseResult,
  RenewCutStageLeaseRequest,
  RenewCutStageLeaseResult,
  StudioProductionStage,
} from "../wasm64-wave164-cut-lock-lease-and-episode-burndown-orchestrator";

export const TOONMESH_COMPUTE_TIERS = [
  "tier1-private-home-farm",
  "tier2-community-p2p-split-tile",
  "tier3-onpod-burst-optin",
] as const;

export type ToonMeshComputeTier = (typeof TOONMESH_COMPUTE_TIERS)[number];

export const TOONMESH_WORKLOAD_CLASSIFICATIONS = [
  "unpublished-manuscript",
  "private-artist-lora",
  "personal-cut",
  "public-cc0-asset-bake",
  "published-episode-localization",
  "published-episode-shorts",
  "anonymized-split-tile-filter",
] as const;

export type ToonMeshWorkloadClassification = (typeof TOONMESH_WORKLOAD_CLASSIFICATIONS)[number];

export type ToonMeshExecutionTarget =
  | "local-webgpu-wasm64"
  | "private-home-farm"
  | "community-p2p-mesh"
  | "onpod-burst";

export type ToonMeshSecurityPolicyCode =
  | "PRIVACY_LOCKED_LOCAL"
  | "UNOPTED_BURST_GUARDED"
  | "COMMUNITY_SPLIT_TILE_ALLOWED"
  | "ONPOD_BURST_OPTED_IN"
  | "PRIVATE_HOME_FARM_DIRECT";

export interface ToonMeshWorkloadRequest {
  readonly jobId: string;
  readonly titleKo: string;
  readonly classification: ToonMeshWorkloadClassification;
  readonly requestedTier: ToonMeshComputeTier;
  readonly onpodBurstOptIn?: boolean;
  readonly hasPrivateHomeFarm?: boolean;
  readonly episodeId?: string;
  readonly authorId?: string;
  readonly cutIds?: readonly string[];
  readonly widthPx: number;
  readonly heightPx: number;
  readonly tileSizePx?: number;
  readonly filterKernelId?: string;
  readonly seedHex?: string;
}

export interface ToonMeshRoutingDecision {
  readonly jobId: string;
  readonly classification: ToonMeshWorkloadClassification;
  readonly requestedTier: ToonMeshComputeTier;
  readonly effectiveTier: ToonMeshComputeTier;
  readonly executionTarget: ToonMeshExecutionTarget;
  readonly wasReroutedForPrivacy: boolean;
  readonly wasBlockedPublicP2p: boolean;
  readonly wasBlockedUnoptedBurst: boolean;
  readonly metadataStripRequired: boolean;
  readonly securityPolicyCode: ToonMeshSecurityPolicyCode;
  readonly rationaleKo: string;
}

export type WorkerDeviceKind = "desktop" | "mobile";

export type WorkerThermalState = "nominal" | "fair" | "serious" | "critical";

export interface WorkerDeviceTelemetry {
  readonly deviceId: string;
  readonly kind: WorkerDeviceKind;
  readonly isCharging: boolean;
  readonly isWifi: boolean;
  readonly batteryPercent: number;
  readonly thermalState: WorkerThermalState;
  readonly isIdle: boolean;
  readonly hasWebGpu: boolean;
  readonly optInConsent: boolean;
}

export type WorkerEligibilityBlockReason =
  | "opt-in-consent-missing"
  | "device-not-idle"
  | "thermal-critical"
  | "mobile-not-charging"
  | "mobile-not-wifi"
  | "mobile-battery-below-80"
  | "mobile-thermal-not-nominal";

export interface WorkerEligibilityResult {
  readonly eligible: boolean;
  readonly deviceId: string;
  readonly kind: WorkerDeviceKind;
  readonly computeBackend: "webgpu" | "wasm64-cpu" | "none";
  readonly maxConcurrentTiles: number;
  readonly blockReasons: readonly WorkerEligibilityBlockReason[];
  readonly summaryKo: string;
}

/**
 * 외부 P2P 워커로 전송되는 익명 256×256 분할 타일 패킷.
 * 컷 좌표, 회차 ID, 작가 ID, 카나리 여부(`isCanary`) 등 원고 식별 메타데이터를 일절 포함하지 않는다.
 */
export interface ToonMeshTilePacket {
  readonly packetNonce: string;
  readonly tileIndex: number;
  readonly tileWidthPx: number;
  readonly tileHeightPx: number;
  readonly filterKernelId: string;
  readonly inputPayloadHex: string;
}

/**
 * 검증자(요청자) 로컬 메모리에만 보관하는 카나리 정답 다이제스트.
 * 외부 P2P 워커로는 절대 전송하지 않는다.
 */
export interface ToonMeshCanarySecretRecord {
  readonly packetNonce: string;
  readonly expectedOutputSha256Hex: string;
}

export interface ToonMeshTilePartitionResult {
  readonly batchId: string;
  readonly jobId: string;
  readonly routingDecision: ToonMeshRoutingDecision;
  readonly effectiveTier: ToonMeshComputeTier;
  readonly tileSizePx: number;
  readonly realTileCount: number;
  readonly canaryTileCount: number;
  readonly canaryRatio: number;
  readonly publicPackets: readonly ToonMeshTilePacket[];
  readonly canarySecrets: readonly ToonMeshCanarySecretRecord[];
  readonly spotCheckPacketNonces: readonly string[];
  readonly strippedMetadataFields: readonly string[];
}

export const STUDIO_CREDIT_REDEMPTION_CATEGORIES = [
  "store-3d-asset",
  "brush-pack",
  "font-license",
  "pro-days",
  "burst-pass",
] as const;

export type StudioCreditRedemptionCategory = (typeof STUDIO_CREDIT_REDEMPTION_CATEGORIES)[number];

export interface StudioCreditGiftCatalogItem {
  readonly itemId: string;
  readonly category: StudioCreditRedemptionCategory;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly costCredits: number;
}

export interface PeerReputationRecord {
  readonly peerId: string;
  readonly reputation: number;
  readonly verifiedBatches: number;
  readonly failedBatches: number;
  readonly totalVerifiedTiles: number;
  readonly banned: boolean;
  readonly lastUpdatedAtMs: number;
}

export interface PeerTileResultItem {
  readonly packetNonce: string;
  readonly outputSha256Hex: string;
  readonly computeMs: number;
}

export interface PeerSpotCheckConsensusItem {
  readonly peerId: string;
  readonly packetNonce: string;
  readonly outputSha256Hex: string;
}

export interface PeerTileBatchSubmission {
  readonly submissionId: string;
  readonly batchId: string;
  readonly peerId: string;
  readonly submittedAtMs: number;
  readonly results: readonly PeerTileResultItem[];
  readonly peerConsensusResults?: readonly PeerSpotCheckConsensusItem[];
}

export type StudioCreditLedgerEntryKind =
  | "earn-p2p-compute"
  | "redeem-studio-gift"
  | "slash-byzantine";

export interface StudioCreditLedgerEntry {
  readonly seq: number;
  readonly entryId: string;
  readonly kind: StudioCreditLedgerEntryKind;
  readonly accountId: string;
  readonly deltaCredits: number;
  readonly balanceAfter: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly category?: StudioCreditRedemptionCategory;
  readonly itemLabelKo: string;
  readonly timestampMs: number;
  readonly prevReceiptSha256Hex: string;
  readonly receiptSha256Hex: string;
}

export interface StudioCreditLedgerState {
  readonly schemaVersion: "toonmesh-credit-ledger/v1";
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly balancesByAccount: Readonly<Record<string, number>>;
  readonly peers: Readonly<Record<string, PeerReputationRecord>>;
  readonly entries: readonly StudioCreditLedgerEntry[];
  readonly headReceiptSha256Hex: string;
  readonly nextSeq: number;
}

export type TileSubmissionRejectionReason =
  | "none"
  | "peer-banned"
  | "canary-missing"
  | "canary-mismatch"
  | "spot-check-consensus-mismatch"
  | "incomplete-batch";

export interface VerifyAndSettleSubmissionResult {
  readonly accepted: boolean;
  readonly rejectionReason: TileSubmissionRejectionReason;
  readonly canaryCheckedCount: number;
  readonly canaryPassedCount: number;
  readonly spotCheckCheckedCount: number;
  readonly spotCheckPassedCount: number;
  readonly creditsAwarded: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly peerReputationAfter: PeerReputationRecord;
  readonly receipt: StudioCreditLedgerEntry | null;
  readonly state: StudioCreditLedgerState;
  readonly summaryKo: string;
}

export interface RedeemStudioCreditRequest {
  readonly accountId: string;
  readonly category: StudioCreditRedemptionCategory;
  readonly itemId: string;
  readonly itemLabelKo: string;
  readonly costCredits: number;
  readonly timestampMs: number;
}

export type RedeemStudioCreditReason =
  | "redeemed"
  | "insufficient-balance"
  | "invalid-cost"
  | "unsupported-category";

export interface RedeemStudioCreditResult {
  readonly ok: boolean;
  readonly reason: RedeemStudioCreditReason;
  readonly balanceAfter: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly receipt: StudioCreditLedgerEntry | null;
  readonly state: StudioCreditLedgerState;
  readonly summaryKo: string;
}

export const REALTIME_CUTLOCK_HOST = "realtime.toonstudio.cloud" as const;
export const REALTIME_CUTLOCK_SUBPROTOCOL = "toonstudio-realtime-v1" as const;
export const REALTIME_CUTLOCK_PROTOCOL_VERSION = "cutlock-do/v1" as const;
export const REALTIME_CUTLOCK_MAX_FRAME_BYTES = 16_384 as const;

export type CutLockDoMessageKind =
  | "acquire-lease"
  | "renew-lease"
  | "release-lease"
  | "reclaim-expired"
  | "merge-patches"
  | "sync-snapshot";

export interface CutLockDoEnvelopeBase<TKind extends CutLockDoMessageKind, TPayload> {
  readonly protocol: typeof REALTIME_CUTLOCK_PROTOCOL_VERSION;
  readonly host: typeof REALTIME_CUTLOCK_HOST;
  readonly workId: string;
  readonly roomId: string;
  readonly roomKey: string;
  readonly episodeId: string;
  readonly senderId: string;
  readonly seq: number;
  readonly sentAtMs: number;
  readonly kind: TKind;
  readonly payload: TPayload;
}

export type CutLockDoEnvelope =
  | CutLockDoEnvelopeBase<"acquire-lease", AcquireCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"renew-lease", RenewCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"release-lease", ReleaseCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"reclaim-expired", { readonly nowMs: number }>
  | CutLockDoEnvelopeBase<
      "merge-patches",
      { readonly nowMs: number; readonly patches: readonly CutStagePatch[] }
    >
  | CutLockDoEnvelopeBase<"sync-snapshot", { readonly nowMs: number }>;

export interface CutLockDoRoomState {
  readonly workId: string;
  readonly roomId: string;
  readonly roomKey: string;
  readonly endpointUrl: string;
  readonly episodeTitleKo: string;
  readonly totalWindowHours: number;
  readonly elapsedHours: number;
  readonly deadlineRemainingHours: number;
  readonly workdayHours: number;
  readonly assistants: readonly AssistantCapacityProfile[];
  readonly workItems: readonly EpisodeCutStageWorkItem[];
  readonly leaseState: CutLockLeaseState;
  readonly mergedSlots: Readonly<Record<string, MergedCutStageSlotState>>;
  readonly lastBroadcastSeq: number;
  readonly stateSha256Hex: string;
}

export interface CreateCutLockDoRoomOptions {
  readonly workId: string;
  readonly roomId: string;
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly totalWindowHours: number;
  readonly elapsedHours: number;
  readonly deadlineRemainingHours: number;
  readonly workdayHours?: number;
  readonly defaultLeaseTtlMs?: number;
  readonly enforceSkillMatch?: boolean;
  readonly assistants: readonly AssistantCapacityProfile[];
  readonly workItems: readonly EpisodeCutStageWorkItem[];
}

export type CutLockDoErrorCode =
  | "none"
  | "malformed-json"
  | "frame-too-large"
  | "invalid-protocol"
  | "invalid-envelope"
  | "invalid-payload"
  | "binary-media-forbidden"
  | "room-mismatch"
  | "lease-rejected"
  | "stale-fencing-token"
  | "patch-rejected";

export type CutLockDoDecodeResult =
  | { readonly ok: true; readonly envelope: CutLockDoEnvelope }
  | {
      readonly ok: false;
      readonly errorCode: Exclude<CutLockDoErrorCode, "none" | "room-mismatch" | "lease-rejected" | "stale-fencing-token" | "patch-rejected">;
      readonly reasonKo: string;
    };

export interface CutLockDoBroadcastEnvelope {
  readonly protocol: typeof REALTIME_CUTLOCK_PROTOCOL_VERSION;
  readonly host: typeof REALTIME_CUTLOCK_HOST;
  readonly roomKey: string;
  readonly episodeId: string;
  readonly broadcastSeq: number;
  readonly sourceKind: CutLockDoMessageKind;
  readonly emittedAtMs: number;
  readonly activeLeaseCount: number;
  readonly activeLeases: readonly {
    readonly cutId: string;
    readonly stage: StudioProductionStage;
    readonly holderId: string;
    readonly fencingToken: number;
    readonly expiresAtMs: number;
  }[];
  readonly mergedSlotCount: number;
  readonly mergeStateSha256Hex: string | null;
  readonly roomStateSha256Hex: string;
  readonly burndownSummary: {
    readonly completionRatio: number;
    readonly remainingEffortHours: number;
    readonly projectedFinishHours: number;
    readonly riskTier: EpisodeBurndownReport["riskTier"];
    readonly bottleneckStages: readonly StudioProductionStage[];
  };
}

export interface CutLockDoProcessResult {
  readonly ok: boolean;
  readonly errorCode: CutLockDoErrorCode;
  readonly reasonKo: string;
  readonly roomState: CutLockDoRoomState;
  readonly broadcastEnvelope: CutLockDoBroadcastEnvelope | null;
  readonly burndownReport: EpisodeBurndownReport;
  readonly acquireResult?: AcquireCutStageLeaseResult;
  readonly renewResult?: RenewCutStageLeaseResult;
  readonly releaseResult?: ReleaseCutStageLeaseResult;
  readonly reclaimResult?: ReclaimExpiredLeasesResult;
  readonly mergeResult?: CutStagePatchMergeResult;
}
